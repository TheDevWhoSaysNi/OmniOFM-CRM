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
	"os"
	"regexp"
	"strconv"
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
	ScheduledAt *time.Time `json:"scheduledAt"`
	AutoUnsend  bool       `json:"autoUnsend"`
	UnsentCount int        `json:"unsentCount"`
	CreatedAt   time.Time  `json:"createdAt"`
	// Random lists, and when to unsend unanswered messages (8-20h, before Fanvue's 24h limit).
	AudienceLimit    int  `json:"audienceLimit"`
	UnsendAfterHours int  `json:"unsendAfterHours"`
	UnsendRead       bool `json:"unsendRead"` // also unsend messages the fan read but did not answer
}

// segmentSQL picks the audience. Ryan's rule: whales get personal messages only, and the
// "No mass" list is never mass messaged, so both are always left out.
func segmentSQL(seg string, _ int64) string {
	const never = ` AND NOT ('Whale' = ANY(v.tags)) AND v.total_spend_cents < 200000 AND NOT ('No mass' = ANY(v.tags))`
	switch seg {
	case "spenders":
		return "v.total_spend_cents > 0" + never
	case "no_spend":
		return "v.total_spend_cents = 0" + never
	case "ghosts":
		return "'Ghost' = ANY(v.tags)" + never
	case "all", "random":
		return "true" + never
	// Smart Lists (from the synced Fanvue insights).
	case "spend100":
		return "v.total_spend_cents >= 10000" + never
	case "spend500":
		return "v.total_spend_cents >= 50000" + never
	case "sub3m":
		return "v.fan_insights->>'status'='subscriber' AND (v.fan_insights->'subscription'->>'createdAt')::timestamptz <= now() - interval '90 days'" + never
	case "renewing":
		return "v.fan_insights->>'status'='subscriber' AND (v.fan_insights->'subscription'->>'renewsAt')::timestamptz <= now() + interval '7 days'" + never
	case "expired":
		return "v.fan_insights->>'status'='expired'" + never
	}
	return ""
}

// A random list picks `limit` fans at random each time it is built.
func (s *Server) audienceIDs(ctx context.Context, wsID string, creatorID *string, seg string, limit int) []string {
	whale := s.settings(ctx, wsID).SpendKillDollars * 100
	tail := ""
	if seg == "random" && limit > 0 {
		tail = fmt.Sprintf(" ORDER BY random() LIMIT %d", limit)
	}
	rows, err := s.db.Query(ctx, `SELECT v.id FROM crm_conversations v JOIN crm_creators c ON c.id=v.creator_id
		WHERE v.workspace_id=$1 AND c.active AND ($2::uuid IS NULL OR v.creator_id=$2) AND `+segmentSQL(seg, whale)+tail, wsID, creatorID)
	if err != nil {
		return nil
	}
	ids, _ := pgx.CollectRows(rows, pgx.RowTo[string])
	return ids
}

func (s *Server) listCampaigns(w http.ResponseWriter, r *http.Request) {
	m := currentMember(r)
	rows, _ := s.db.Query(r.Context(), `SELECT k.id,k.name,k.creator_id,coalesce(c.display_name,'All creators'),k.segment,k.message,k.status,
		k.sent_count,k.failed_count,k.sent_at,k.created_at,k.scheduled_at,k.auto_unsend,k.unsent_count,k.audience_limit,k.unsend_after_hours,k.unsend_read FROM crm_campaigns k LEFT JOIN crm_creators c ON c.id=k.creator_id
		WHERE k.workspace_id=$1 ORDER BY k.created_at DESC`, m.WorkspaceID)
	list, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (Campaign, error) {
		var x Campaign
		return x, row.Scan(&x.ID, &x.Name, &x.CreatorID, &x.CreatorName, &x.Segment, &x.Message, &x.Status, &x.SentCount, &x.FailedCount, &x.SentAt, &x.CreatedAt, &x.ScheduledAt, &x.AutoUnsend, &x.UnsentCount, &x.AudienceLimit, &x.UnsendAfterHours, &x.UnsendRead)
	})
	if err != nil {
		serverError(w, r, err)
		return
	}
	for i := range list {
		if list[i].Status == "draft" {
			list[i].Audience = len(s.audienceIDs(r.Context(), m.WorkspaceID, list[i].CreatorID, list[i].Segment, list[i].AudienceLimit))
		}
	}
	writeJSON(w, 200, map[string]any{"campaigns": list})
}

// POST /w/{ws}/campaigns {name, creatorId?, segment, message} — manager+. Creates a draft.
func (s *Server) createCampaign(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	var in struct {
		Name        string  `json:"name"`
		CreatorID   *string `json:"creatorId"`
		Segment     string  `json:"segment"`
		Message     string  `json:"message"`
		ScheduledAt string  `json:"scheduledAt"` // RFC3339; empty = draft to send by hand
		AutoUnsend  *bool   `json:"autoUnsend"`  // default true: unsend unanswered messages
		// Random list size, and when to unsend (8-20h after sending, default 12h).
		AudienceLimit    int  `json:"audienceLimit"`
		UnsendAfterHours int  `json:"unsendAfterHours"`
		UnsendRead       bool `json:"unsendRead"`
	}
	if err := readJSON(r, &in); err != nil {
		fail(w, 400, "invalid request")
		return
	}
	in.Name, in.Message = strings.TrimSpace(in.Name), strings.TrimSpace(in.Message)
	if in.Name == "" || len(in.Name) > 80 || in.Message == "" || len(in.Message) > 2000 || segmentSQL(in.Segment, 0) == "" {
		fail(w, 400, "name, audience and message are required (whales are never mass messaged)")
		return
	}
	if in.UnsendAfterHours == 0 {
		in.UnsendAfterHours = 12
	}
	if in.UnsendAfterHours < 8 || in.UnsendAfterHours > 20 {
		fail(w, 400, "unsend time must be 8 to 20 hours after sending")
		return
	}
	if in.Segment == "random" && (in.AudienceLimit < 10 || in.AudienceLimit > 5000) {
		fail(w, 400, "a random list needs 10 to 5000 fans")
		return
	}
	var when *time.Time
	if in.ScheduledAt != "" {
		t, err := time.Parse(time.RFC3339, in.ScheduledAt)
		if err != nil || t.Before(time.Now().Add(-time.Minute)) || t.After(time.Now().AddDate(0, 1, 0)) {
			fail(w, 400, "schedule must be a time within the next month")
			return
		}
		when = &t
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
	status := "draft"
	if when != nil {
		status = "scheduled"
	}
	if err := s.db.QueryRow(r.Context(), `INSERT INTO crm_campaigns(workspace_id,name,creator_id,segment,message,created_by,scheduled_at,status,auto_unsend,audience_limit,unsend_after_hours,unsend_read)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
		m.WorkspaceID, in.Name, in.CreatorID, in.Segment, in.Message, u.ID, when, status, in.AutoUnsend == nil || *in.AutoUnsend,
		in.AudienceLimit, in.UnsendAfterHours, in.UnsendRead).Scan(&id); err != nil {
		serverError(w, r, err)
		return
	}
	writeJSON(w, 201, map[string]any{"id": id})
}

// POST /w/{ws}/campaigns/{id}/send — manager+. Sends in the background, ~1 msg/sec to respect Fanvue limits.
func (s *Server) sendCampaign(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	var k Campaign
	err := s.db.QueryRow(r.Context(), `UPDATE crm_campaigns SET status='sending' WHERE id::text=$1 AND workspace_id=$2 AND status IN ('draft','scheduled')
		RETURNING id,creator_id,segment,message,audience_limit`, chiParam(r, "id"), m.WorkspaceID).Scan(&k.ID, &k.CreatorID, &k.Segment, &k.Message, &k.AudienceLimit)
	if err != nil {
		fail(w, 409, "campaign not found or already sent")
		return
	}
	ids := s.audienceIDs(r.Context(), m.WorkspaceID, k.CreatorID, k.Segment, k.AudienceLimit)
	s.audit(r, &m.WorkspaceID, &u.ID, "campaign.send", map[string]any{"id": k.ID, "audience": len(ids)})
	go s.runCampaign(m.WorkspaceID, &u.ID, k, ids)
	writeJSON(w, 202, map[string]any{"ok": true, "audience": len(ids)})
}

// runCampaign sends one message per fan, ~1/sec to respect Fanvue limits.
func (s *Server) runCampaign(wsID string, userID *string, k Campaign, ids []string) (int, int) {
	ctx := context.Background()
	sent, failed := 0, 0
	for _, convID := range ids {
		extID, err := s.sendFanvue(ctx, convID, k.Message)
		if err != nil {
			failed++
			log.Printf("campaign %s: %v", k.ID, err)
		} else {
			sent++
			s.db.Exec(ctx, `INSERT INTO crm_messages(workspace_id,conversation_id,external_id,sender,sent_by,text,campaign_id) VALUES ($1,$2,$3,'chatter',$4,$5,$6) ON CONFLICT DO NOTHING`,
				wsID, convID, extID, userID, k.Message, k.ID)
		}
		s.db.Exec(ctx, `UPDATE crm_campaigns SET sent_count=$2, failed_count=$3 WHERE id=$1`, k.ID, sent, failed)
		time.Sleep(time.Second)
	}
	status := "sent"
	if sent == 0 && failed > 0 {
		status = "failed"
	}
	s.db.Exec(ctx, `UPDATE crm_campaigns SET status=$2, sent_at=now() WHERE id=$1`, k.ID, status)
	return sent, failed
}

// campaignLoop sends scheduled campaigns when due and unsends unread mass messages after ~24h.
func (s *Server) campaignLoop(ctx context.Context) {
	t := time.NewTicker(time.Minute)
	defer t.Stop()
	for n := 0; ; n++ {
		rows, err := s.db.Query(ctx, `UPDATE crm_campaigns SET status='sending' WHERE status='scheduled' AND scheduled_at <= now()
			RETURNING id, workspace_id, creator_id, segment, message, created_by, audience_limit`)
		if err == nil {
			type due struct {
				k    Campaign
				ws   string
				user *string
			}
			var list []due
			for rows.Next() {
				var d due
				if rows.Scan(&d.k.ID, &d.ws, &d.k.CreatorID, &d.k.Segment, &d.k.Message, &d.user, &d.k.AudienceLimit) == nil {
					list = append(list, d)
				}
			}
			rows.Close()
			for _, d := range list {
				go func(d due) {
					sent, failed := s.runCampaign(d.ws, d.user, d.k, s.audienceIDs(ctx, d.ws, d.k.CreatorID, d.k.Segment, d.k.AudienceLimit))
					s.notifyCampaignDone(d.ws, d.user, d.k.Message, sent, failed)
				}(d)
			}
		}
		if n%10 == 0 {
			s.unsendUnread(ctx)
		}
		if n%30 == 5 {
			s.checkLowCredits(ctx)
		}
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}

// unsendUnread is the cleanup job (Ryan): each mass message is unsent 8-20h after sending (the campaign's own setting), before
// Fanvue's 24h limit, so daily messages do not pile up. A fan who answered keeps their message. Unread messages are always
// unsent; read-but-unanswered ones only when the campaign has "also unsend read" on.
func (s *Server) unsendUnread(ctx context.Context) {
	s.unsendMessages(ctx, false, `k.auto_unsend AND m.created_at < now() - make_interval(hours => k.unsend_after_hours)`)
}

// unsendMessages unsends unanswered mass messages that match `where`. manual = the Unsend button: read-but-unanswered go too.
func (s *Server) unsendMessages(ctx context.Context, manual bool, where string, args ...any) int {
	rows, err := s.db.Query(ctx, `SELECT m.id, m.conversation_id, m.external_id, m.campaign_id, k.unsend_read,
			EXISTS(SELECT 1 FROM crm_messages f WHERE f.conversation_id=m.conversation_id AND f.sender='fan' AND f.created_at > m.created_at)
		FROM crm_messages m JOIN crm_campaigns k ON k.id=m.campaign_id
		WHERE m.unsent_at IS NULL AND m.external_id IS NOT NULL AND m.created_at > now() - interval '24 hours' AND `+where+` LIMIT 200`, args...)
	if err != nil {
		return 0
	}
	type row struct {
		id, conv, ext, camp string
		unsendRead, replied bool
	}
	var list []row
	for rows.Next() {
		var x row
		if rows.Scan(&x.id, &x.conv, &x.ext, &x.camp, &x.unsendRead, &x.replied) == nil {
			list = append(list, x)
		}
	}
	rows.Close()
	done := 0
	for _, x := range list {
		if x.replied { // the fan answered: keep it, never check again
			s.db.Exec(ctx, `UPDATE crm_messages SET unsent_at='epoch' WHERE id=$1`, x.id)
			continue
		}
		token, base, _, fanExt, err := s.fanvueTarget(ctx, x.conv)
		if err != nil {
			continue
		}
		path := "/v1" + base + "/chats/" + url.PathEscape(fanExt) + "/messages/" + url.PathEscape(x.ext)
		msg, err := fanvueDo(ctx, token, "GET", path, nil, nil)
		if err != nil {
			continue
		}
		read, _ := msg["isRead"].(bool)
		if read && !manual && !x.unsendRead {
			s.db.Exec(ctx, `UPDATE crm_messages SET unsent_at='epoch' WHERE id=$1`, x.id) // read and this campaign keeps those
			continue
		}
		if _, err := fanvueDo(ctx, token, "DELETE", path, nil, nil); err != nil {
			log.Printf("unsend %s: %v", x.id, err)
			continue
		}
		label := "[unsent: not opened]"
		if read {
			label = "[unsent: read, no reply]"
		}
		s.db.Exec(ctx, `UPDATE crm_messages SET unsent_at=now(), text=$2 WHERE id=$1`, x.id, label)
		s.db.Exec(ctx, `UPDATE crm_campaigns SET unsent_count=unsent_count+1 WHERE id=$1`, x.camp)
		done++
		time.Sleep(500 * time.Millisecond)
	}
	return done
}

// POST /w/{ws}/campaigns/{id}/unsend — admin+. Unsends this campaign's unanswered messages now (read or not), in the background.
func (s *Server) unsendCampaign(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	var ok bool
	s.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM crm_campaigns WHERE id::text=$1 AND workspace_id=$2 AND status IN ('sent','sending'))`, chiParam(r, "id"), m.WorkspaceID).Scan(&ok)
	if !ok {
		fail(w, 404, "campaign not found or not sent yet")
		return
	}
	id := chiParam(r, "id")
	s.audit(r, &m.WorkspaceID, &u.ID, "campaign.unsend", map[string]any{"id": id})
	go s.unsendMessages(context.Background(), true, `m.campaign_id::text=$1`, id)
	writeJSON(w, 202, map[string]any{"ok": true})
}

// DELETE /w/{ws}/campaigns/{id} — drafts only.
func (s *Server) deleteCampaign(w http.ResponseWriter, r *http.Request) {
	tag, _ := s.db.Exec(r.Context(), `DELETE FROM crm_campaigns WHERE id::text=$1 AND workspace_id=$2 AND status IN ('draft','scheduled')`, chiParam(r, "id"), currentMember(r).WorkspaceID)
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
		s.db.Exec(r.Context(), `INSERT INTO crm_chatter_shifts(workspace_id,user_id,last_active_at) VALUES ($1,$2,now()) ON CONFLICT DO NOTHING`, m.WorkspaceID, u.ID)
	} else {
		s.db.Exec(r.Context(), `UPDATE crm_chatter_shifts SET ended_at=now() WHERE workspace_id=$1 AND user_id=$2 AND ended_at IS NULL`, m.WorkspaceID, u.ID)
	}
	writeJSON(w, 200, map[string]any{"onShift": in.On})
}

// POST /w/{ws}/shift/ping — the web app calls this while the chatter is really using it (mouse, keys).
// onShift:false means there is no open shift (for example it was closed for inactivity), so the app refreshes its state.
func (s *Server) shiftPing(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	tag, _ := s.db.Exec(r.Context(), `UPDATE crm_chatter_shifts SET last_active_at=now() WHERE workspace_id=$1 AND user_id=$2 AND ended_at IS NULL`, m.WorkspaceID, u.ID)
	writeJSON(w, 200, map[string]any{"onShift": tag.RowsAffected() > 0})
}

// idleClockOutMinutes: with no activity for this long, the shift is closed at the last active moment (idle time is not counted).
const idleClockOutMinutes = 10

func (s *Server) idleShiftLoop(ctx context.Context) {
	t := time.NewTicker(time.Minute)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			rows, err := s.db.Query(ctx, `UPDATE crm_chatter_shifts SET ended_at=coalesce(last_active_at, started_at)
				WHERE ended_at IS NULL AND coalesce(last_active_at, started_at) < now() - make_interval(mins => $1)
				RETURNING workspace_id::text, user_id::text`, idleClockOutMinutes)
			if err != nil {
				continue
			}
			type who struct{ ws, user string }
			var closed []who
			for rows.Next() {
				var x who
				if rows.Scan(&x.ws, &x.user) == nil {
					closed = append(closed, x)
				}
			}
			rows.Close()
			for _, x := range closed {
				s.notify(x.ws, x.user, "shift", "Clocked out for inactivity", fmt.Sprintf("You had no activity for %d minutes, so your shift was ended at your last activity. Clock in again to continue.", idleClockOutMinutes), "/schedule")
			}
		}
	}
}

type ChatterShift struct {
	ID          string     `json:"id"`
	UserID      string     `json:"userId"`
	UserName    string     `json:"userName"`
	UserEmail   string     `json:"userEmail"`
	Role        string     `json:"role"`
	StartedAt   time.Time  `json:"startedAt"`
	EndedAt     *time.Time `json:"endedAt"`
	DurationSec int        `json:"durationSec"`
}

// GET /w/{ws}/shifts?days=30 — clock-in/out shift history (management+ sees all; member sees own).
func (s *Server) listShifts(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	days := 30
	switch r.URL.Query().Get("days") {
	case "7":
		days = 7
	case "90":
		days = 90
	case "365":
		days = 365
	}
	since := time.Now().AddDate(0, 0, -days)
	onlySelf := m.Role == "member"

	rows, err := s.db.Query(r.Context(), `
		SELECT sh.id, sh.user_id, coalesce(NULLIF(u.name,''), u.email), u.email, coalesce(mb.role, 'member'),
		  sh.started_at, sh.ended_at,
		  greatest(0, extract(epoch FROM coalesce(sh.ended_at, now()) - sh.started_at))::int
		FROM crm_chatter_shifts sh
		JOIN crm_users u ON u.id = sh.user_id
		LEFT JOIN crm_workspace_members mb ON mb.workspace_id = sh.workspace_id AND mb.user_id = sh.user_id
		WHERE sh.workspace_id=$1
		  AND (sh.started_at >= $2 OR sh.ended_at IS NULL)
		  AND ($3::boolean = false OR sh.user_id = $4)
		ORDER BY sh.started_at DESC
		LIMIT 200`, m.WorkspaceID, since, onlySelf, u.ID)
	if err != nil {
		serverError(w, r, err)
		return
	}
	shifts, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (ChatterShift, error) {
		var x ChatterShift
		return x, row.Scan(&x.ID, &x.UserID, &x.UserName, &x.UserEmail, &x.Role, &x.StartedAt, &x.EndedAt, &x.DurationSec)
	})
	if err != nil {
		serverError(w, r, err)
		return
	}
	writeJSON(w, 200, map[string]any{"shifts": shifts})
}

// ---- Analytics / overview ----

// GET /w/{ws}/analytics?days=30 — manager+.
func (s *Server) analytics(w http.ResponseWriter, r *http.Request) {
	m := currentMember(r)
	days := 30
	switch r.URL.Query().Get("days") {
	case "7":
		days = 7
	case "90":
		days = 90
	}
	ctx, ws := r.Context(), m.WorkspaceID
	since := time.Now().AddDate(0, 0, -days)
	prevSince := time.Now().AddDate(0, 0, -2*days)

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
		// Previous period of the same length, for the comparison.
		PrevMessages    int     `json:"prevMessages"`
		PrevAvgReplySec float64 `json:"prevAvgReplySec"`
		PrevHours       float64 `json:"prevHours"`
		SalesCents      int64   `json:"salesCents"` // unlocked PPV + tips on messages this person sent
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
	// Earnings summary: tips + unlocked PPV for this period and the one before it (for the % change).
	var earn struct {
		TipCents, PpvCents, PrevTipCents, PrevPpvCents int64
	}
	var (
		wg       sync.WaitGroup
		series   []Day
		chatters []Chatter
		creators []CreatorStat
		cErr     error
	)
	wg.Add(5)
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
		  EXISTS(SELECT 1 FROM crm_chatter_shifts sh WHERE sh.workspace_id=$1 AND sh.user_id=u.id AND sh.ended_at IS NULL),
		  (SELECT count(*) FROM crm_messages x WHERE x.workspace_id=$1 AND x.sent_by=u.id AND x.created_at >= $3 AND x.created_at < $2),
		  coalesce((SELECT avg(extract(epoch FROM x.created_at - f.created_at)) FROM crm_messages x
		    JOIN LATERAL (SELECT max(created_at) created_at FROM crm_messages f WHERE f.conversation_id=x.conversation_id AND f.sender='fan' AND f.created_at < x.created_at) f ON true
		    WHERE x.workspace_id=$1 AND x.sent_by=u.id AND x.created_at >= $3 AND x.created_at < $2 AND f.created_at IS NOT NULL), 0),
		  coalesce((SELECT sum(extract(epoch FROM coalesce(sh.ended_at, now()) - sh.started_at))/3600 FROM crm_chatter_shifts sh
		    WHERE sh.workspace_id=$1 AND sh.user_id=u.id AND sh.started_at >= $3 AND sh.started_at < $2), 0),
		  coalesce((SELECT sum(CASE WHEN x.unlocked THEN x.price_cents ELSE 0 END + x.tip_cents) FROM crm_messages x
		    WHERE x.workspace_id=$1 AND x.sent_by=u.id AND x.created_at >= $2), 0)
		FROM crm_workspace_members mb JOIN crm_users u ON u.id=mb.user_id WHERE mb.workspace_id=$1 ORDER BY 3 DESC`, ws, since, prevSince)
		chatters, cErr = pgx.CollectRows(rows, func(row pgx.CollectableRow) (Chatter, error) {
			var x Chatter
			return x, row.Scan(&x.UserID, &x.Name, &x.Messages, &x.AvgReplySec, &x.Hours, &x.OnShift, &x.PrevMessages, &x.PrevAvgReplySec, &x.PrevHours, &x.SalesCents)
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
	go func() {
		defer wg.Done()
		s.db.QueryRow(ctx, `SELECT
			coalesce(sum(tip_cents) FILTER (WHERE created_at >= $2),0),
			coalesce(sum(price_cents) FILTER (WHERE created_at >= $2 AND unlocked AND sender<>'fan'),0),
			coalesce(sum(tip_cents) FILTER (WHERE created_at < $2),0),
			coalesce(sum(price_cents) FILTER (WHERE created_at < $2 AND unlocked AND sender<>'fan'),0)
			FROM crm_messages WHERE workspace_id=$1 AND created_at >= $3`, ws, since, prevSince).
			Scan(&earn.TipCents, &earn.PpvCents, &earn.PrevTipCents, &earn.PrevPpvCents)
	}()
	wg.Wait()
	if cErr != nil {
		serverError(w, r, cErr)
		return
	}
	writeJSON(w, 200, map[string]any{"kpi": kpi, "series": series, "chatters": chatters, "creators": creators, "earnings": earn})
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
		"used7d": used7, "daysLeft": daysLeft, "ledger": led.Entries, "perCreator": s.creditsPerCreator(r.Context(), m.WorkspaceID)})
}

// creditsPerCreator: bot replies per creator in the last 7 and 30 days × credits per message (Ryan: one shared
// pool, usage shown per creator). The Chatbot charges a flat CREDITS_PER_MESSAGE per bot reply.
func (s *Server) creditsPerCreator(ctx context.Context, wsID string) []map[string]any {
	per, _ := strconv.Atoi(os.Getenv("CREDITS_PER_MESSAGE"))
	per = max(per, 1)
	rows, err := s.db.Query(ctx, `SELECT c.id, c.display_name,
		count(*) FILTER (WHERE m.created_at > now() - interval '7 days'), count(*)
		FROM crm_messages m JOIN crm_conversations v ON v.id=m.conversation_id JOIN crm_creators c ON c.id=v.creator_id
		WHERE m.workspace_id=$1 AND m.sender='bot' AND m.created_at > now() - interval '30 days'
		GROUP BY c.id, c.display_name ORDER BY count(*) DESC`, wsID)
	out := []map[string]any{}
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var id, name string
		var d7, d30 int64
		if rows.Scan(&id, &name, &d7, &d30) == nil {
			out = append(out, map[string]any{"creatorId": id, "name": name, "credits7d": d7 * int64(per), "credits30d": d30 * int64(per)})
		}
	}
	return out
}

// GET /w/{ws}/messages-dashboard?chatter=<userId> — management+. Recent messages sent from the CRM, so managers can review
// chatters without opening each chat.
func (s *Server) messagesDashboard(w http.ResponseWriter, r *http.Request) {
	m := currentMember(r)
	type Row struct {
		ID        string    `json:"id"`
		ConvID    string    `json:"conversationId"`
		Chatter   string    `json:"chatter"`
		Creator   string    `json:"creator"`
		Fan       string    `json:"fan"`
		Text      string    `json:"text"`
		PriceCent int64     `json:"priceCents"`
		TipCents  int64     `json:"tipCents"`
		CreatedAt time.Time `json:"createdAt"`
	}
	rows, err := s.db.Query(r.Context(), `
		SELECT x.id, x.conversation_id, coalesce(nullif(u.name,''),u.email,'Bot'), c.display_name,
		  coalesce(nullif(v.fan_name,''),v.fan_handle), x.text, x.price_cents, x.tip_cents, x.created_at
		FROM crm_messages x
		JOIN crm_conversations v ON v.id=x.conversation_id
		JOIN crm_creators c ON c.id=v.creator_id
		LEFT JOIN crm_users u ON u.id=x.sent_by
		WHERE x.workspace_id=$1 AND x.sender IN ('chatter','creator','bot')
		  AND ($2='' OR x.sent_by::text=$2)
		ORDER BY x.created_at DESC LIMIT 100`, m.WorkspaceID, r.URL.Query().Get("chatter"))
	if err != nil {
		serverError(w, r, err)
		return
	}
	out, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (Row, error) {
		var x Row
		return x, row.Scan(&x.ID, &x.ConvID, &x.Chatter, &x.Creator, &x.Fan, &x.Text, &x.PriceCent, &x.TipCents, &x.CreatedAt)
	})
	if err != nil {
		serverError(w, r, err)
		return
	}
	writeJSON(w, 200, map[string]any{"messages": out})
}

// GET /w/{ws}/spender-report — management+. Fans with spend and subscription info from the synced Fanvue insights.
func (s *Server) spenderReport(w http.ResponseWriter, r *http.Request) {
	m := currentMember(r)
	type Row struct {
		ID         string     `json:"id"`
		Fan        string     `json:"fan"`
		Creator    string     `json:"creator"`
		SpendCents int64      `json:"spendCents"`
		Status     string     `json:"status"`
		SubSince   *string    `json:"subSince"`
		RenewsAt   *string    `json:"renewsAt"`
		LastSeenAt *time.Time `json:"lastSeenAt"`
	}
	rows, err := s.db.Query(r.Context(), `
		SELECT v.id, coalesce(nullif(v.fan_name,''),v.fan_handle), c.display_name, v.total_spend_cents,
		  coalesce(v.fan_insights->>'status',''), v.fan_insights->'subscription'->>'createdAt',
		  v.fan_insights->'subscription'->>'renewsAt', v.fan_last_seen_at
		FROM crm_conversations v JOIN crm_creators c ON c.id=v.creator_id
		WHERE v.workspace_id=$1 ORDER BY v.total_spend_cents DESC LIMIT 500`, m.WorkspaceID)
	if err != nil {
		serverError(w, r, err)
		return
	}
	out, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (Row, error) {
		var x Row
		return x, row.Scan(&x.ID, &x.Fan, &x.Creator, &x.SpendCents, &x.Status, &x.SubSince, &x.RenewsAt, &x.LastSeenAt)
	})
	if err != nil {
		serverError(w, r, err)
		return
	}
	writeJSON(w, 200, map[string]any{"fans": out})
}

// GET /w/{ws}/messages-dashboard/qc — management+. QC view: PPVs with no follow-up inside 2 minutes (last 7 days),
// and new subscribers (last 48h) with whether a human has written to them yet.
func (s *Server) messagesQC(w http.ResponseWriter, r *http.Request) {
	m := currentMember(r)
	type Missed struct {
		ConvID    string    `json:"conversationId"`
		Chatter   string    `json:"chatter"`
		Creator   string    `json:"creator"`
		Fan       string    `json:"fan"`
		PriceCent int64     `json:"priceCents"`
		SentAt    time.Time `json:"sentAt"`
	}
	rows, err := s.db.Query(r.Context(), `
		SELECT x.conversation_id, coalesce(nullif(u.name,''),u.email,'Unknown'), c.display_name,
		  coalesce(nullif(v.fan_name,''),v.fan_handle), x.price_cents, x.created_at
		FROM crm_messages x
		JOIN crm_conversations v ON v.id=x.conversation_id
		JOIN crm_creators c ON c.id=v.creator_id
		LEFT JOIN crm_users u ON u.id=x.sent_by
		WHERE x.workspace_id=$1 AND x.sender='chatter' AND x.price_cents>0
		  AND x.created_at > now()-interval '7 days' AND x.created_at < now()-interval '2 minutes'
		  AND NOT EXISTS (SELECT 1 FROM crm_messages f WHERE f.conversation_id=x.conversation_id
		    AND f.sender IN ('chatter','creator') AND f.created_at > x.created_at
		    AND f.created_at <= x.created_at + interval '2 minutes')
		ORDER BY x.created_at DESC LIMIT 200`, m.WorkspaceID)
	if err != nil {
		serverError(w, r, err)
		return
	}
	missed, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (Missed, error) {
		var x Missed
		return x, row.Scan(&x.ConvID, &x.Chatter, &x.Creator, &x.Fan, &x.PriceCent, &x.SentAt)
	})
	if err != nil {
		serverError(w, r, err)
		return
	}

	type NewSub struct {
		ConvID    string    `json:"conversationId"`
		Creator   string    `json:"creator"`
		Fan       string    `json:"fan"`
		JoinedAt  time.Time `json:"joinedAt"`
		Seen      bool      `json:"seen"`
		FanReply  bool      `json:"fanReplied"`
		FollowUp  bool      `json:"followedUp"`
		FollowBy  string    `json:"followedBy"`
	}
	rows, err = s.db.Query(r.Context(), `
		SELECT v.id, c.display_name, coalesce(nullif(v.fan_name,''),v.fan_handle), j.at,
		  EXISTS(SELECT 1 FROM crm_messages o WHERE o.conversation_id=v.id AND o.sender<>'fan' AND o.created_at >= j.at AND o.fan_read), -- Fanvue read receipt
		  EXISTS(SELECT 1 FROM crm_messages f WHERE f.conversation_id=v.id AND f.sender='fan' AND f.created_at >= j.at),
		  h.id IS NOT NULL, coalesce(nullif(u.name,''),u.email,'')
		FROM crm_conversations v
		JOIN crm_creators c ON c.id=v.creator_id
		CROSS JOIN LATERAL (SELECT (v.fan_insights->'subscription'->>'createdAt')::timestamptz AS at) j
		LEFT JOIN LATERAL (SELECT f.id, f.sent_by FROM crm_messages f WHERE f.conversation_id=v.id
		    AND f.sender IN ('chatter','creator') AND f.created_at >= j.at ORDER BY f.created_at LIMIT 1) h ON true
		LEFT JOIN crm_users u ON u.id=h.sent_by
		WHERE v.workspace_id=$1 AND j.at > now()-interval '48 hours'
		ORDER BY j.at DESC LIMIT 200`, m.WorkspaceID)
	if err != nil {
		serverError(w, r, err)
		return
	}
	subs, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (NewSub, error) {
		var x NewSub
		return x, row.Scan(&x.ConvID, &x.Creator, &x.Fan, &x.JoinedAt, &x.Seen, &x.FanReply, &x.FollowUp, &x.FollowBy)
	})
	if err != nil {
		serverError(w, r, err)
		return
	}
	writeJSON(w, 200, map[string]any{"missedPpv": missed, "newSubs": subs})
}
