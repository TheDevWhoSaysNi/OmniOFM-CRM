package main

import (
	"context"
	"log"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"
)

// Ryan's chatter workflow (2026-11-28): LAWN fan profile, automatic Whale / Ghost tags, shift hand-over notes.

// Lawn is the fan profile chatters fill in: Location, Age, Work, Name, Birthday.
type Lawn struct {
	Location string `json:"location"`
	Age      string `json:"age"`
	Work     string `json:"work"`
	Name     string `json:"name"`
	Birthday string `json:"birthday"`
	Country  string `json:"country"`
	Tz       string `json:"tz"` // IANA timezone, for the fan's local time
}

func (l Lawn) valid() bool {
	for _, v := range []string{l.Location, l.Age, l.Work, l.Name, l.Birthday, l.Country, l.Tz} {
		if utf8.RuneCountInString(v) > 80 {
			return false
		}
	}
	return true
}

func (l Lawn) clean() Lawn {
	return Lawn{
		Location: strings.TrimSpace(l.Location),
		Age:      strings.TrimSpace(l.Age),
		Work:     strings.TrimSpace(l.Work),
		Name:     strings.TrimSpace(l.Name),
		Birthday: strings.TrimSpace(l.Birthday),
		Country:  strings.TrimSpace(l.Country),
		Tz:       strings.TrimSpace(l.Tz),
	}
}

// Fan types and behavior tags Ryan listed. Free tags still work; these are offered as presets.
var presetTags = []string{"Whale", "GFE", "Time Waster", "Lonely One", "Quick Buyer", "Content-Only", "Ghost", "No mass"}

const (
	whaleSessionCents     = 50000  // $500 in one sitting
	whaleTotalCents       = 200000 // $2,000 total
	ghostDaysDefault      = 7
	behaviorMinSpendCents = 2000 // $20 spent before Content-Only applies
)

// autoTagLoop keeps last_fan_at fresh and adds Whale / Ghost tags. Whale is never removed automatically;
// Ghost is removed once the fan writes again.
func (s *Server) autoTagLoop(ctx context.Context) {
	t := time.NewTicker(2 * time.Minute)
	defer t.Stop()
	for {
		s.autoTag(ctx)
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}

func (s *Server) autoTag(ctx context.Context) {
	c, cancel := context.WithTimeout(ctx, time.Minute)
	defer cancel()
	stmts := []string{
		`UPDATE crm_conversations v SET last_fan_at = f.at FROM (
			SELECT conversation_id, max(created_at) AS at FROM crm_messages WHERE sender='fan' AND created_at > now() - interval '1 day' GROUP BY 1
		) f WHERE f.conversation_id = v.id AND v.last_fan_at IS DISTINCT FROM f.at`,
		// Spend = tips + unlocked PPV. Whale: $500 in the last 4 hours, or $2,000 total.
		`UPDATE crm_conversations v SET tags = array_append(v.tags, 'Whale') FROM (
			SELECT conversation_id,
				sum(tip_cents + CASE WHEN unlocked AND sender<>'fan' THEN price_cents ELSE 0 END) AS total,
				sum(tip_cents + CASE WHEN unlocked AND sender<>'fan' THEN price_cents ELSE 0 END) FILTER (WHERE created_at > now() - interval '4 hours') AS session
			FROM crm_messages WHERE tip_cents > 0 OR (unlocked AND price_cents > 0) GROUP BY 1
		) sp WHERE sp.conversation_id = v.id AND NOT ('Whale' = ANY(v.tags))
			AND (coalesce(sp.session,0) >= $1 OR sp.total >= $2 OR v.total_spend_cents >= $2)`,
		`UPDATE crm_conversations v SET tags = array_append(v.tags, 'Ghost') FROM crm_workspaces w
			WHERE w.id = v.workspace_id AND NOT ('Ghost' = ANY(v.tags))
			AND coalesce(v.last_fan_at, v.last_message_at, v.created_at) < now() - make_interval(days => coalesce((w.settings->>'ghostDays')::int, $3))`,
		`UPDATE crm_conversations v SET tags = array_remove(v.tags, 'Ghost') FROM crm_workspaces w
			WHERE w.id = v.workspace_id AND 'Ghost' = ANY(v.tags)
			AND coalesce(v.last_fan_at, v.last_message_at) >= now() - make_interval(days => coalesce((w.settings->>'ghostDays')::int, $3))`,
	}
	// Behavior tags (default rules, Ryan's list): Content-Only buys but barely talks; Quick Buyer buys repeatedly with little chat.
	// Never removed automatically: a chatter can remove them by hand.
	stmts = append(stmts,
		`UPDATE crm_conversations v SET tags = array_append(v.tags, 'Content-Only') FROM (
			SELECT conversation_id, count(*) FILTER (WHERE sender='fan') AS fan_msgs,
				sum(tip_cents + CASE WHEN unlocked AND sender<>'fan' THEN price_cents ELSE 0 END) AS spent
			FROM crm_messages GROUP BY 1
		) b WHERE b.conversation_id = v.id AND NOT ('Content-Only' = ANY(v.tags)) AND NOT ('Time Waster' = ANY(v.tags))
			AND b.spent >= $1 AND b.fan_msgs <= 3`,
		`UPDATE crm_conversations v SET tags = array_append(v.tags, 'Quick Buyer') FROM (
			SELECT conversation_id, count(*) FILTER (WHERE sender='fan') AS fan_msgs,
				count(*) FILTER (WHERE unlocked AND sender<>'fan' AND price_cents > 0) AS buys
			FROM crm_messages GROUP BY 1
		) b WHERE b.conversation_id = v.id AND NOT ('Quick Buyer' = ANY(v.tags)) AND NOT ('Time Waster' = ANY(v.tags))
			AND b.buys >= 2 AND b.fan_msgs BETWEEN 4 AND 3 * b.buys`)
	args := [][]any{nil, {whaleSessionCents, whaleTotalCents}, {ghostDaysDefault}, {ghostDaysDefault}, {behaviorMinSpendCents}, nil}
	for i, q := range stmts {
		if _, err := s.db.Exec(c, strings.ReplaceAll(q, "$3", "$1"), args[i]...); err != nil {
			log.Printf("auto-tag: %v", err)
		}
	}
}

// GET /w/{ws}/shift-notes → latest hand-over notes and the preset tags.
func (s *Server) listShiftNotes(w http.ResponseWriter, r *http.Request) {
	m := currentMember(r)
	rows, err := s.db.Query(r.Context(), `SELECT n.id, n.text, n.created_at, coalesce(NULLIF(u.name,''), u.email, '') FROM crm_shift_notes n
		LEFT JOIN crm_users u ON u.id = n.user_id WHERE n.workspace_id=$1 ORDER BY n.created_at DESC LIMIT 10`, m.WorkspaceID)
	if err != nil {
		serverError(w, r, err)
		return
	}
	defer rows.Close()
	type note struct {
		ID     string    `json:"id"`
		Text   string    `json:"text"`
		At     time.Time `json:"at"`
		Author string    `json:"author"`
	}
	out := []note{}
	for rows.Next() {
		var n note
		if rows.Scan(&n.ID, &n.Text, &n.At, &n.Author) == nil {
			out = append(out, n)
		}
	}
	writeJSON(w, 200, map[string]any{"notes": out, "presetTags": presetTags})
}

// POST /w/{ws}/shift-notes {text} — hand-over note for the next shift.
func (s *Server) addShiftNote(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	var in struct {
		Text string `json:"text"`
	}
	if err := readJSON(r, &in); err != nil {
		fail(w, 400, "invalid request")
		return
	}
	in.Text = strings.TrimSpace(in.Text)
	if in.Text == "" || utf8.RuneCountInString(in.Text) > 2000 {
		fail(w, 400, "note must be 1 to 2000 characters")
		return
	}
	if _, err := s.db.Exec(r.Context(), `INSERT INTO crm_shift_notes(workspace_id,user_id,text) VALUES ($1,$2,$3)`, m.WorkspaceID, u.ID, in.Text); err != nil {
		serverError(w, r, err)
		return
	}
	s.hub.publish(m.WorkspaceID, event{Type: "shift-note"})
	go s.notifyShiftNote(m.WorkspaceID, u.ID, displayName(u.Name, u.Email), in.Text)
	writeJSON(w, 201, map[string]any{"ok": true})
}
