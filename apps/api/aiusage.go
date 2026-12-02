package main

import (
	"context"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
)

// aiMeta rides on the context so openRouterChat can log who asked and why.
type aiMeta struct {
	s                             *Server
	kind, ws, creator, conv, user string
}
type aiMetaKey struct{}

func (s *Server) withAI(ctx context.Context, kind, ws, creator, conv, user string) context.Context {
	return context.WithValue(ctx, aiMetaKey{}, &aiMeta{s, kind, ws, creator, conv, user})
}

// logAICall stores one call (best effort). Cost is in millionths of a dollar.
func logAICall(ctx context.Context, model, system, user, answer string, in, out int, cost float64, took time.Duration, callErr error) {
	m, _ := ctx.Value(aiMetaKey{}).(*aiMeta)
	if m == nil {
		return
	}
	e := ""
	if callErr != nil {
		e = callErr.Error()
	}
	nz := func(v string) any {
		if v == "" {
			return nil
		}
		return v
	}
	// Detached context: the request may already be done.
	c, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	m.s.db.Exec(c, `INSERT INTO crm_ai_calls (workspace_id,kind,creator_id,conversation_id,user_id,model,tokens_in,tokens_out,cost_micro,ms,error,prompt_system,prompt_user,answer)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
		m.ws, m.kind, nz(m.creator), nz(m.conv), nz(m.user), model, in, out, int64(cost*1e6), int(took.Milliseconds()), e, system, user, answer)
}

// GET /w/{ws}/ai/usage — totals for today / 7 / 30 days, plus per model, creator and day.
func (s *Server) aiUsage(w http.ResponseWriter, r *http.Request) {
	ws := r.URL.Query().Get("ws") // workspace id; empty = all workspaces
	type tot struct {
		Calls, TokensIn, TokensOut, Errors int
		CostMicro                          int64
	}
	get := func(iv string) tot {
		var t tot
		s.db.QueryRow(r.Context(), `SELECT count(*), coalesce(sum(tokens_in),0), coalesce(sum(tokens_out),0), count(*) FILTER (WHERE error<>''), coalesce(sum(cost_micro),0)
			FROM crm_ai_calls WHERE ($1='' OR workspace_id::text=$1) AND created_at > now() - $2::interval`, ws, iv).Scan(&t.Calls, &t.TokensIn, &t.TokensOut, &t.Errors, &t.CostMicro)
		return t
	}
	group := func(q string) []map[string]any {
		out := []map[string]any{}
		rows, err := s.db.Query(r.Context(), q, ws)
		if err != nil {
			return out
		}
		defer rows.Close()
		for rows.Next() {
			var k string
			var n, tk int
			var c int64
			if rows.Scan(&k, &n, &tk, &c) == nil {
				out = append(out, map[string]any{"key": k, "calls": n, "tokens": tk, "costMicro": c})
			}
		}
		return out
	}
	const agg = `count(*), coalesce(sum(tokens_in+tokens_out),0)::int, coalesce(sum(cost_micro),0)::bigint FROM crm_ai_calls a `
	writeJSON(w, 200, map[string]any{
		"today": get("1 day"), "week": get("7 days"), "month": get("30 days"),
		"byModel":   group(`SELECT model, ` + agg + `WHERE ($1='' OR workspace_id::text=$1) AND created_at > now() - interval '30 days' GROUP BY 1 ORDER BY 2 DESC`),
		"byKind":    group(`SELECT kind, ` + agg + `WHERE ($1='' OR workspace_id::text=$1) AND created_at > now() - interval '30 days' GROUP BY 1 ORDER BY 2 DESC`),
		"byCreator": group(`SELECT coalesce((SELECT coalesce(nullif(display_name,''),handle) FROM crm_creators c WHERE c.id=a.creator_id),'—'), ` + agg + `WHERE ($1='' OR workspace_id::text=$1) AND created_at > now() - interval '30 days' GROUP BY 1 ORDER BY 2 DESC`),
		"byDay":     group(`SELECT to_char(created_at::date,'MM-DD'), ` + agg + `WHERE ($1='' OR workspace_id::text=$1) AND created_at > now() - interval '14 days' GROUP BY created_at::date, 1 ORDER BY created_at::date`),
	})
}

// GET /w/{ws}/ai/calls?kind=&errors=1&before=id — latest calls without the prompt text.
func (s *Server) aiCalls(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	before, _ := strconv.ParseInt(q.Get("before"), 10, 64)
	rows, err := s.db.Query(r.Context(), `SELECT a.id, a.created_at, a.kind, coalesce(nullif(c.display_name,''),c.handle,''), coalesce(u.name,''), (SELECT name FROM crm_workspaces w WHERE w.id=a.workspace_id), a.model, a.tokens_in, a.tokens_out, a.cost_micro, a.ms, a.error
		FROM crm_ai_calls a LEFT JOIN crm_creators c ON c.id=a.creator_id LEFT JOIN crm_users u ON u.id=a.user_id
		WHERE ($1='' OR a.workspace_id::text=$1) AND ($2='' OR a.kind=$2) AND ($3='' OR a.error<>'') AND ($4=0 OR a.id<$4)
		ORDER BY a.id DESC LIMIT 50`, q.Get("ws"), q.Get("kind"), q.Get("errors"), before)
	if err != nil {
		serverError(w, r, err)
		return
	}
	defer rows.Close()
	out := []map[string]any{}
	for rows.Next() {
		var id int64
		var at time.Time
		var kind, creator, user, wsName, model, e string
		var ti, to, ms int
		var cost int64
		if rows.Scan(&id, &at, &kind, &creator, &user, &wsName, &model, &ti, &to, &cost, &ms, &e) == nil {
			out = append(out, map[string]any{"id": id, "at": at, "kind": kind, "creator": creator, "user": user, "workspace": wsName, "model": model, "tokensIn": ti, "tokensOut": to, "costMicro": cost, "ms": ms, "error": e})
		}
	}
	writeJSON(w, 200, map[string]any{"calls": out})
}

// GET /w/{ws}/ai/calls/{id} — one call with the full prompt and answer.
func (s *Server) aiCall(w http.ResponseWriter, r *http.Request) {
	var sys, usr, ans, conv string
	err := s.db.QueryRow(r.Context(), `SELECT prompt_system, prompt_user, answer, coalesce(conversation_id::text,'') FROM crm_ai_calls WHERE id=$1`,
		chi.URLParam(r, "id")).Scan(&sys, &usr, &ans, &conv)
	if err != nil {
		fail(w, 404, "not found")
		return
	}
	writeJSON(w, 200, map[string]string{"system": sys, "user": usr, "answer": ans, "conversationId": conv})
}

// pruneAICalls drops prompt and answer text after 14 days (it holds private chats); the numbers stay.
func (s *Server) pruneAICalls() {
	for {
		s.db.Exec(context.Background(), `UPDATE crm_ai_calls SET prompt_system='', prompt_user='', answer='' WHERE created_at < now() - interval '14 days' AND prompt_user<>''`)
		time.Sleep(6 * time.Hour)
	}
}

// superAdmin: platform owners listed in SUPER_ADMIN_EMAILS (comma separated). Not a workspace role.
func (s *Server) requireSuperAdmin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		email := strings.ToLower(currentUser(r).Email)
		for _, e := range strings.Split(os.Getenv("SUPER_ADMIN_EMAILS"), ",") {
			if e = strings.ToLower(strings.TrimSpace(e)); e != "" && e == email {
				next.ServeHTTP(w, r)
				return
			}
		}
		fail(w, 403, "super admin only")
	})
}
