package main

// Scripts, campaigns, analytics, shifts and billing (Phases 6-8).

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
)

// ---- Scripts ----

type Script struct {
	ID         string `json:"id"`
	Shortcut   string `json:"shortcut"`
	Category   string `json:"category"`
	Body       string `json:"body"`
	PriceCents int64  `json:"priceCents"`
}

var shortcutRe = regexp.MustCompile(`^/[a-z0-9_-]{1,30}$`)

func (s *Server) listScripts(w http.ResponseWriter, r *http.Request) {
	rows, _ := s.db.Query(r.Context(), `SELECT id,shortcut,category,body,price_cents FROM crm_scripts WHERE workspace_id=$1 ORDER BY shortcut`, currentMember(r).WorkspaceID)
	list, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (Script, error) {
		var x Script
		return x, row.Scan(&x.ID, &x.Shortcut, &x.Category, &x.Body, &x.PriceCents)
	})
	if err != nil {
		serverError(w, r, err)
		return
	}
	writeJSON(w, 200, map[string]any{"scripts": list})
}

// POST /w/{ws}/scripts — manager+.
func (s *Server) createScript(w http.ResponseWriter, r *http.Request) {
	var in Script
	if err := readJSON(r, &in); err != nil {
		fail(w, 400, "invalid request")
		return
	}
	in.Shortcut = strings.ToLower(strings.TrimSpace(in.Shortcut))
	if !strings.HasPrefix(in.Shortcut, "/") {
		in.Shortcut = "/" + in.Shortcut
	}
	if !shortcutRe.MatchString(in.Shortcut) || strings.TrimSpace(in.Body) == "" || len(in.Body) > 2000 || len(in.Category) > 40 || in.PriceCents < 0 {
		fail(w, 400, "shortcut like /welcome and a message are required")
		return
	}
	var id string
	err := s.db.QueryRow(r.Context(), `INSERT INTO crm_scripts(workspace_id,shortcut,category,body,price_cents) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
		currentMember(r).WorkspaceID, in.Shortcut, strings.TrimSpace(in.Category), strings.TrimSpace(in.Body), in.PriceCents).Scan(&id)
	if err != nil {
		fail(w, 409, "that shortcut already exists")
		return
	}
	writeJSON(w, 201, map[string]any{"id": id})
}

// DELETE /w/{ws}/scripts/{id} — manager+.
func (s *Server) deleteScript(w http.ResponseWriter, r *http.Request) {
	tag, _ := s.db.Exec(r.Context(), `DELETE FROM crm_scripts WHERE id::text=$1 AND workspace_id=$2`, chiParam(r, "id"), currentMember(r).WorkspaceID)
	if tag.RowsAffected() == 0 {
		fail(w, 404, "not found")
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}

// ---- Campaigns (mass message) ----

type Campaign struct {
	ID          string     `json:"id"`
	Name        string     `json:"name"`
	CreatorID   *string    `json:"creatorId"`
	CreatorName string     `json:"creatorName"`
	Segment     string     `json:"segment"`
	Message     string     `json:"message"`
	Status      string     `json:"status"`
	SentCount   int        `json:"sentCount"`
	FailedCount int        `json:"failedCount"`
	Audience    int        `json:"audience"`
	SentAt      *time.Time `json:"sentAt"`
	CreatedAt   time.Time  `json:"createdAt"`
}

func segmentSQL(seg string, whaleCents int64) string {
	switch seg {
	case "spenders":
		return "v.total_spend_cents > 0"
	case "whales":
		return fmt.Sprintf("v.total_spend_cents >= %d", whaleCents)
	case "no_spend":
		return "v.total_spend_cents = 0"
	}
	return "true"
}

func (s *Server) audienceIDs(ctx context.Context, wsID string, creatorID *string, seg string) []string {
	whale := s.settings(ctx, wsID).SpendKillDollars * 100
	rows, err := s.db.Query(ctx, `SELECT v.id FROM crm_conversations v JOIN crm_creators c ON c.id=v.creator_id
		WHERE v.workspace_id=$1 AND c.active AND ($2::uuid IS NULL OR v.creator_id=$2) AND `+segmentSQL(seg, whale), wsID, creatorID)
	if err != nil {
		return nil
	}
	ids, _ := pgx.CollectRows(rows, pgx.RowTo[string])
	return ids
}

func (s *Server) listCampaigns(w http.ResponseWriter, r *http.Request) {
	m := currentMember(r)
	rows, _ := s.db.Query(r.Context(), `SELECT k.id,k.name,k.creator_id,coalesce(c.display_name,'All creators'),k.segment,k.message,k.status,
		k.sent_count,k.failed_count,k.sent_at,k.created_at FROM crm_campaigns k LEFT JOIN crm_creators c ON c.id=k.creator_id
		WHERE k.workspace_id=$1 ORDER BY k.created_at DESC`, m.WorkspaceID)
	list, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (Campaign, error) {
		var x Campaign
		return x, row.Scan(&x.ID, &x.Name, &x.CreatorID, &x.CreatorName, &x.Segment, &x.Message, &x.Status, &x.SentCount, &x.FailedCount, &x.SentAt, &x.CreatedAt)
	})
	if err != nil {
		serverError(w, r, err)
		return
	}
	for i := range list {
		if list[i].Status == "draft" {
			list[i].Audience = len(s.audienceIDs(r.Context(), m.WorkspaceID, list[i].CreatorID, list[i].Segment))
		}
	}
	writeJSON(w, 200, map[string]any{"campaigns": list})
}

// POST /w/{ws}/campaigns {name, creatorId?, segment, message} — manager+. Creates a draft.
func (s *Server) createCampaign(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	var in struct {
		Name      string  `json:"name"`
		CreatorID *string `json:"creatorId"`
		Segment   string  `json:"segment"`
		Message   string  `json:"message"`
	}
	if err := readJSON(r, &in); err != nil {
		fail(w, 400, "invalid request")
		return
	}
	in.Name, in.Message = strings.TrimSpace(in.Name), strings.TrimSpace(in.Message)
	if in.Name == "" || len(in.Name) > 80 || in.Message == "" || len(in.Message) > 2000 || segmentSQL(in.Segment, 0) == "true" && in.Segment != "all" {
		fail(w, 400, "name, audience and message are required")
		return
	}
	if in.CreatorID != nil && *in.CreatorID == "" {
		in.CreatorID = nil
	}
	if in.CreatorID != nil {
		var ok bool
		s.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM crm_creators WHERE id::text=$1 AND workspace_id=$2)`, *in.CreatorID, m.WorkspaceID).Scan(&ok)
		if !ok {
			fail(w, 400, "unknown creator")
			return
		}
	}
	var id string
	if err := s.db.QueryRow(r.Context(), `INSERT INTO crm_campaigns(workspace_id,name,creator_id,segment,message,created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
		m.WorkspaceID, in.Name, in.CreatorID, in.Segment, in.Message, u.ID).Scan(&id); err != nil {
		serverError(w, r, err)
		return
	}
	writeJSON(w, 201, map[string]any{"id": id})
}

// POST /w/{ws}/campaigns/{id}/send — manager+. Sends in the background, ~1 msg/sec to respect Fanvue limits.
func (s *Server) sendCampaign(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	var k Campaign
	err := s.db.QueryRow(r.Context(), `UPDATE crm_campaigns SET status='sending' WHERE id::text=$1 AND workspace_id=$2 AND status='draft'
		RETURNING id,creator_id,segment,message`, chiParam(r, "id"), m.WorkspaceID).Scan(&k.ID, &k.CreatorID, &k.Segment, &k.Message)
	if err != nil {
		fail(w, 409, "campaign not found or already sent")
		return
	}
	ids := s.audienceIDs(r.Context(), m.WorkspaceID, k.CreatorID, k.Segment)
	s.audit(r, &m.WorkspaceID, &u.ID, "campaign.send", map[string]any{"id": k.ID, "audience": len(ids)})
	go func() {
		ctx := context.Background()
		sent, failed := 0, 0
		for _, convID := range ids {
			extID, err := s.sendFanvue(ctx, convID, k.Message)
			if err != nil {
				failed++
				log.Printf("campaign %s: %v", k.ID, err)
			} else {
				sent++
				s.db.Exec(ctx, `INSERT INTO crm_messages(workspace_id,conversation_id,external_id,sender,sent_by,text) VALUES ($1,$2,$3,'chatter',$4,$5) ON CONFLICT DO NOTHING`,
					m.WorkspaceID, convID, extID, u.ID, k.Message)
			}
			s.db.Exec(ctx, `UPDATE crm_campaigns SET sent_count=$2, failed_count=$3 WHERE id=$1`, k.ID, sent, failed)
			time.Sleep(time.Second)
		}
		status := "sent"
		if sent == 0 && failed > 0 {
			status = "failed"
		}
		s.db.Exec(ctx, `UPDATE crm_campaigns SET status=$2, sent_at=now() WHERE id=$1`, k.ID, status)
	}()
	writeJSON(w, 202, map[string]any{"ok": true, "audience": len(ids)})
}

// DELETE /w/{ws}/campaigns/{id} — drafts only.
func (s *Server) deleteCampaign(w http.ResponseWriter, r *http.Request) {
	tag, _ := s.db.Exec(r.Context(), `DELETE FROM crm_campaigns WHERE id::text=$1 AND workspace_id=$2 AND status='draft'`, chiParam(r, "id"), currentMember(r).WorkspaceID)
	if tag.RowsAffected() == 0 {
		fail(w, 404, "only drafts can be deleted")
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}

// ---- Shifts ----

// POST /w/{ws}/shift {on: bool} — clock in/out.
func (s *Server) setShift(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	var in struct {
		On bool `json:"on"`
	}
	if err := readJSON(r, &in); err != nil {
		fail(w, 400, "invalid request")
		return
	}
	if in.On {
		s.db.Exec(r.Context(), `INSERT INTO crm_chatter_shifts(workspace_id,user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, m.WorkspaceID, u.ID)
	} else {
		s.db.Exec(r.Context(), `UPDATE crm_chatter_shifts SET ended_at=now() WHERE workspace_id=$1 AND user_id=$2 AND ended_at IS NULL`, m.WorkspaceID, u.ID)
	}
	writeJSON(w, 200, map[string]any{"onShift": in.On})
}

// ---- Analytics / overview ----

// GET /w/{ws}/analytics?days=30 — manager+.
func (s *Server) analytics(w http.ResponseWriter, r *http.Request) {
	m := currentMember(r)
	days := 30
	if r.URL.Query().Get("days") == "7" {
		days = 7
	}
	ctx, ws := r.Context(), m.WorkspaceID
	since := time.Now().AddDate(0, 0, -days)

	type Day struct {
		Day      string `json:"day"`
		TipCents int64  `json:"tipCents"`
		FanMsgs  int    `json:"fanMsgs"`
		Replies  int    `json:"replies"`
	}
	type Chatter struct {
		UserID      string  `json:"userId"`
		Name        string  `json:"name"`
		Messages    int     `json:"messages"`
		AvgReplySec float64 `json:"avgReplySec"`
		Hours       float64 `json:"hours"`
		OnShift     bool    `json:"onShift"`
	}
	type CreatorStat struct {
		ID            string `json:"id"`
		Name          string `json:"name"`
		Conversations int    `json:"conversations"`
		TipCents      int64  `json:"tipCents"`
	}
	var kpi struct {
		TipCents      int64 `json:"tipCents"`
		Conversations int   `json:"conversations"`
		NeedsHuman    int   `json:"needsHuman"`
		Unread        int   `json:"unread"`
		Creators      int   `json:"creators"`
		FanSpendCents int64 `json:"fanSpendCents"`
	}
	var (
		wg       sync.WaitGroup
		series   []Day
		chatters []Chatter
		creators []CreatorStat
		cErr     error
	)
	wg.Add(4)
	// The DB is remote, so run the independent queries in parallel.
	go func() {
		defer wg.Done()
		rows, _ := s.db.Query(ctx, `SELECT to_char(d,'Mon DD'),
		coalesce(sum(m.tip_cents),0), count(*) FILTER (WHERE m.sender='fan'), count(*) FILTER (WHERE m.sender IN ('chatter','creator','bot'))
		FROM generate_series($2::date, now()::date, '1 day') d
		LEFT JOIN crm_messages m ON m.workspace_id=$1 AND m.created_at::date = d
		GROUP BY d ORDER BY d`, ws, since)
		series, _ = pgx.CollectRows(rows, func(row pgx.CollectableRow) (Day, error) {
			var x Day
			return x, row.Scan(&x.Day, &x.TipCents, &x.FanMsgs, &x.Replies)
		})
	}()

	go func() {
		defer wg.Done()
		s.db.QueryRow(ctx, `SELECT
			(SELECT coalesce(sum(tip_cents),0) FROM crm_messages WHERE workspace_id=$1 AND created_at >= $2),
			count(*), count(*) FILTER (WHERE needs_human OR automation_paused), coalesce(sum(unread),0), coalesce(sum(total_spend_cents),0),
			(SELECT count(*) FROM crm_creators WHERE workspace_id=$1 AND active)
			FROM crm_conversations WHERE workspace_id=$1`, ws, since).
			Scan(&kpi.TipCents, &kpi.Conversations, &kpi.NeedsHuman, &kpi.Unread, &kpi.FanSpendCents, &kpi.Creators)
	}()

	go func() {
		defer wg.Done()
		rows, _ := s.db.Query(ctx, `
		SELECT u.id, coalesce(nullif(u.name,''),u.email),
		  (SELECT count(*) FROM crm_messages x WHERE x.workspace_id=$1 AND x.sent_by=u.id AND x.created_at >= $2),
		  coalesce((SELECT avg(extract(epoch FROM x.created_at - f.created_at)) FROM crm_messages x
		    JOIN LATERAL (SELECT max(created_at) created_at FROM crm_messages f WHERE f.conversation_id=x.conversation_id AND f.sender='fan' AND f.created_at < x.created_at) f ON true
		    WHERE x.workspace_id=$1 AND x.sent_by=u.id AND x.created_at >= $2 AND f.created_at IS NOT NULL), 0),
		  coalesce((SELECT sum(extract(epoch FROM coalesce(sh.ended_at, now()) - sh.started_at))/3600 FROM crm_chatter_shifts sh
		    WHERE sh.workspace_id=$1 AND sh.user_id=u.id AND sh.started_at >= $2), 0),
		  EXISTS(SELECT 1 FROM crm_chatter_shifts sh WHERE sh.workspace_id=$1 AND sh.user_id=u.id AND sh.ended_at IS NULL)
		FROM crm_workspace_members mb JOIN crm_users u ON u.id=mb.user_id WHERE mb.workspace_id=$1 ORDER BY 3 DESC`, ws, since)
		chatters, cErr = pgx.CollectRows(rows, func(row pgx.CollectableRow) (Chatter, error) {
			var x Chatter
			return x, row.Scan(&x.UserID, &x.Name, &x.Messages, &x.AvgReplySec, &x.Hours, &x.OnShift)
		})
	}()

	go func() {
		defer wg.Done()
		rows, _ := s.db.Query(ctx, `SELECT c.id,c.display_name,(SELECT count(*) FROM crm_conversations v WHERE v.creator_id=c.id),
		coalesce((SELECT sum(m.tip_cents) FROM crm_messages m JOIN crm_conversations v ON v.id=m.conversation_id WHERE v.creator_id=c.id AND m.created_at >= $2),0)
		FROM crm_creators c WHERE c.workspace_id=$1 AND c.active ORDER BY 4 DESC`, ws, since)
		creators, _ = pgx.CollectRows(rows, func(row pgx.CollectableRow) (CreatorStat, error) {
			var x CreatorStat
			return x, row.Scan(&x.ID, &x.Name, &x.Conversations, &x.TipCents)
		})
	}()
	wg.Wait()
	if cErr != nil {
		serverError(w, r, cErr)
		return
	}
	writeJSON(w, 200, map[string]any{"kpi": kpi, "series": series, "chatters": chatters, "creators": creators})
}

// ---- Billing (entitlement service, read-only) ----

// GET /w/{ws}/billing — admin+. Credits balance + recent ledger for this workspace's entitlement account.
func (s *Server) billing(w http.ResponseWriter, r *http.Request) {
	m := currentMember(r)
	if s.cfg.EntitlementURL == "" || s.cfg.EntitlementKey == "" {
		writeJSON(w, 200, map[string]any{"configured": false})
		return
	}
	get := func(path string, out any) error {
		req, _ := http.NewRequestWithContext(r.Context(), "GET", strings.TrimRight(s.cfg.EntitlementURL, "/")+path, nil)
		req.Header.Set("Authorization", "Bearer "+s.cfg.EntitlementKey)
		res, err := httpClient.Do(req)
		if err != nil {
			return err
		}
		defer res.Body.Close()
		if res.StatusCode >= 300 {
			return fmt.Errorf("entitlement %d", res.StatusCode)
		}
		return json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(out)
	}
	acct := url.PathEscape(m.WorkspaceID)
	var bal struct {
		BalanceCredits int64 `json:"balanceCredits"`
	}
	var led struct {
		Entries []map[string]any `json:"entries"`
	}
	if err := get("/v1/balance/"+acct, &bal); err != nil {
		writeJSON(w, 200, map[string]any{"configured": true, "error": "Credits service is unreachable right now."})
		return
	}
	get("/v1/ledger/"+acct, &led)
	// Usage over last 7 days → days remaining estimate.
	var used7 int64
	for _, e := range led.Entries {
		amt, _ := e["amount"].(float64)
		ts, _ := e["created_at"].(string)
		if t, err := time.Parse(time.RFC3339, ts); err == nil && time.Since(t) < 7*24*time.Hour && amt < 0 {
			used7 += int64(-amt)
		}
	}
	daysLeft := -1.0
	if used7 > 0 {
		daysLeft = float64(bal.BalanceCredits) / (float64(used7) / 7)
	}
	if len(led.Entries) > 50 {
		led.Entries = led.Entries[:50]
	}
	writeJSON(w, 200, map[string]any{"configured": true, "accountId": m.WorkspaceID, "balanceCredits": bal.BalanceCredits,
		"used7d": used7, "daysLeft": daysLeft, "ledger": led.Entries})
}
