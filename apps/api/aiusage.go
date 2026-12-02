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

// aiWhere is the shared filter (alias a): workspace, user ("system" = background job), model, type, from/to dates.
const aiWhere = `($1='' OR a.workspace_id::text=$1) AND ($2='' OR a.user_id::text=$2 OR ($2='system' AND a.user_id IS NULL))
	AND ($3='' OR a.model=$3) AND ($4='' OR a.kind=$4) AND ($5='' OR a.created_at >= $5::date) AND ($6='' OR a.created_at < $6::date + 1)`

// memberOrNil returns the workspace member when the request runs inside /w/{ws}, else nil.
func memberOrNil(r *http.Request) *Member {
	m, _ := r.Context().Value(memberKey).(*Member)
	return m
}

// aiWs is the workspace filter to enforce: the member's workspace on /w/{ws}/ai/* routes,
// or the ?ws= choice on the super-admin /admin/ai/* routes.
func aiWs(r *http.Request) string {
	if m := memberOrNil(r); m != nil {
		return m.WorkspaceID
	}
	return r.URL.Query().Get("ws")
}

func aiArgs(r *http.Request) []any {
	q := r.URL.Query()
	return []any{aiWs(r), q.Get("user"), q.Get("model"), q.Get("kind"), q.Get("from"), q.Get("to")}
}

// GET /admin/ai/usage — cards for 24h / 7d / 30d (other filters apply), and breakdowns for the chosen dates (default 30 days).
func (s *Server) aiUsage(w http.ResponseWriter, r *http.Request) {
	args := aiArgs(r)
	noDates := append(append([]any{}, args[:4]...), "", "")
	type tot struct {
		Calls, TokensIn, TokensOut, Errors int
		CostMicro                          int64
	}
	get := func(iv string) tot {
		var t tot
		s.db.QueryRow(r.Context(), `SELECT count(*), coalesce(sum(tokens_in),0), coalesce(sum(tokens_out),0), count(*) FILTER (WHERE error<>''), coalesce(sum(cost_micro),0)
			FROM crm_ai_calls a WHERE `+aiWhere+` AND a.created_at > now() - $7::interval`, append(noDates, iv)...).Scan(&t.Calls, &t.TokensIn, &t.TokensOut, &t.Errors, &t.CostMicro)
		return t
	}
	rng := append([]any{}, args...)
	if rng[4] == "" {
		rng[4] = time.Now().AddDate(0, 0, -30).Format("2006-01-02")
	}
	group := func(sel, order string) []map[string]any {
		out := []map[string]any{}
		rows, err := s.db.Query(r.Context(), `SELECT `+sel+`, count(*), coalesce(sum(tokens_in+tokens_out),0)::int, coalesce(sum(cost_micro),0)::bigint, count(*) FILTER (WHERE error<>'')
			FROM crm_ai_calls a WHERE `+aiWhere+` GROUP BY 1 ORDER BY `+order, rng...)
		if err != nil {
			return out
		}
		defer rows.Close()
		for rows.Next() {
			var k string
			var n, tk, er int
			var c int64
			if rows.Scan(&k, &n, &tk, &c, &er) == nil {
				out = append(out, map[string]any{"key": k, "calls": n, "tokens": tk, "costMicro": c, "errors": er})
			}
		}
		return out
	}
	writeJSON(w, 200, map[string]any{
		"today": get("1 day"), "week": get("7 days"), "month": get("30 days"),
		"byModel":     group(`a.model`, `2 DESC`),
		"byKind":      group(`a.kind`, `2 DESC`),
		"byCreator":   group(`coalesce((SELECT coalesce(nullif(display_name,''),handle) FROM crm_creators c WHERE c.id=a.creator_id),'—')`, `2 DESC`),
		"byUser":      group(`coalesce((SELECT coalesce(nullif(name,''),email) FROM crm_users u WHERE u.id=a.user_id),'Background job')`, `2 DESC`),
		"byWorkspace": group(`coalesce((SELECT name FROM crm_workspaces w WHERE w.id=a.workspace_id),'—')`, `2 DESC`),
		"byDay":       group(`to_char(a.created_at::date,'MM-DD')`, `1`),
	})
}

// GET /admin/ai/filters — choices for the filter bar. A workspace member only sees their workspace.
func (s *Server) aiFilters(w http.ResponseWriter, r *http.Request) {
	ws := aiWs(r)
	pairs := func(q string) []map[string]string {
		out := []map[string]string{}
		rows, err := s.db.Query(r.Context(), q, ws)
		if err != nil {
			return out
		}
		defer rows.Close()
		for rows.Next() {
			var a, b string
			if rows.Scan(&a, &b) == nil {
				out = append(out, map[string]string{"id": a, "name": b})
			}
		}
		return out
	}
	writeJSON(w, 200, map[string]any{
		"workspaces": pairs(`SELECT id::text, name FROM crm_workspaces WHERE ($1='' OR id::text=$1) AND id IN (SELECT workspace_id FROM crm_ai_calls) ORDER BY name`),
		"users":      pairs(`SELECT id::text, coalesce(nullif(name,''),email) FROM crm_users WHERE id IN (SELECT user_id FROM crm_ai_calls WHERE ($1='' OR workspace_id::text=$1)) ORDER BY 2`),
		"models":     pairs(`SELECT DISTINCT model, model FROM crm_ai_calls WHERE model<>'' AND ($1='' OR workspace_id::text=$1) ORDER BY 1`),
	})
}

// GET /admin/ai/calls?…filters&errors=1&before=id — latest calls without the prompt text.
func (s *Server) aiCalls(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	before, _ := strconv.ParseInt(q.Get("before"), 10, 64)
	args := append(aiArgs(r), q.Get("errors"), before)
	rows, err := s.db.Query(r.Context(), `SELECT a.id, a.created_at, a.kind, coalesce(nullif(c.display_name,''),c.handle,''), coalesce(nullif(u.name,''),u.email,''), (SELECT name FROM crm_workspaces w WHERE w.id=a.workspace_id), a.model, a.tokens_in, a.tokens_out, a.cost_micro, a.ms, a.error
		FROM crm_ai_calls a LEFT JOIN crm_creators c ON c.id=a.creator_id LEFT JOIN crm_users u ON u.id=a.user_id
		WHERE `+aiWhere+` AND ($7='' OR a.error<>'') AND ($8=0 OR a.id<$8)
		ORDER BY a.id DESC LIMIT 50`, args...)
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

// GET /admin/ai/calls/{id} — one call with the full prompt and answer. A workspace member can
// only read calls that belong to their workspace.
func (s *Server) aiCall(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil {
		fail(w, 404, "not found")
		return
	}
	q := `SELECT prompt_system, prompt_user, answer, coalesce(conversation_id::text,'') FROM crm_ai_calls WHERE id=$1`
	args := []any{id}
	if m := memberOrNil(r); m != nil {
		q += ` AND workspace_id=$2`
		args = append(args, m.WorkspaceID)
	}
	var sys, usr, ans, conv string
	if err := s.db.QueryRow(r.Context(), q, args...).Scan(&sys, &usr, &ans, &conv); err != nil {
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

// isSuperAdmin: platform owners listed in SUPER_ADMIN_EMAILS (comma separated). Not a workspace role.
func isSuperAdmin(email string) bool {
	email = strings.ToLower(email)
	for _, e := range strings.Split(os.Getenv("SUPER_ADMIN_EMAILS"), ",") {
		if e = strings.ToLower(strings.TrimSpace(e)); e != "" && e == email {
			return true
		}
	}
	return false
}

func (s *Server) requireSuperAdmin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !isSuperAdmin(currentUser(r).Email) {
			fail(w, 403, "super admin only")
			return
		}
		next.ServeHTTP(w, r)
	})
}
