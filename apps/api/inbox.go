package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
)

// ---- Live updates (SSE) ----

type event struct {
	Type string `json:"type"`
	ID   string `json:"id"`
	By   string `json:"by,omitempty"`   // presence: who is replying (user id)
	Data string `json:"data,omitempty"` // presence: their name; empty = stopped
}

type Hub struct {
	mu   sync.Mutex
	subs map[string]map[chan event]bool
}

func newHub() *Hub { return &Hub{subs: map[string]map[chan event]bool{}} }

func (h *Hub) publish(wsID string, e event) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for ch := range h.subs[wsID] {
		select {
		case ch <- e:
		default: // slow client: drop, it refetches on next event
		}
	}
}

func (h *Hub) subscribe(wsID string) (chan event, func()) {
	ch := make(chan event, 32)
	h.mu.Lock()
	if h.subs[wsID] == nil {
		h.subs[wsID] = map[chan event]bool{}
	}
	h.subs[wsID][ch] = true
	h.mu.Unlock()
	return ch, func() {
		h.mu.Lock()
		delete(h.subs[wsID], ch)
		h.mu.Unlock()
	}
}

// GET /w/{ws}/stream
func (s *Server) stream(w http.ResponseWriter, r *http.Request) {
	m := currentMember(r)
	fl, ok := w.(http.Flusher)
	if !ok {
		fail(w, 500, "streaming unsupported")
		return
	}
	rc := http.NewResponseController(w)
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("X-Accel-Buffering", "no")
	ch, done := s.hub.subscribe(m.WorkspaceID)
	defer done()
	ping := time.NewTicker(25 * time.Second)
	defer ping.Stop()
	hello, _ := json.Marshal(map[string]any{"webhooksLive": s.cfg.FanvueWebhookSecret != ""})
	fmt.Fprintf(w, "event: hello\ndata: %s\n\n", hello)
	fl.Flush()
	for {
		rc.SetWriteDeadline(time.Now().Add(time.Minute))
		select {
		case <-r.Context().Done():
			return
		case <-ping.C:
			fmt.Fprint(w, ": ping\n\n")
		case e := <-ch:
			b, _ := json.Marshal(e)
			fmt.Fprintf(w, "data: %s\n\n", b)
		}
		fl.Flush()
	}
}

// ---- Conversations ----

type Conversation struct {
	ReplyingBy       string          `json:"replyingBy"` // name of a teammate typing a reply right now
	AssignedTo       *string         `json:"assignedTo"` // split inbox: the chatter this fan belongs to
	ID               string          `json:"id"`
	CreatorID        string          `json:"creatorId"`
	CreatorName      string          `json:"creatorName"`
	Platform         string          `json:"platform"`
	FanHandle        string          `json:"fanHandle"`
	FanName          string          `json:"fanName"`
	FanAvatarURL     string          `json:"fanAvatarUrl"`
	LastMessage      string          `json:"lastMessage"`
	LastMessageAt    *time.Time      `json:"lastMessageAt"`
	LastSender       string          `json:"lastSender"`
	Unread           int             `json:"unread"`
	NeedsHuman       bool            `json:"needsHuman"`
	AutomationPaused bool            `json:"automationPaused"`
	PauseReason      string          `json:"pauseReason"`
	PausedUntil      *time.Time      `json:"pausedUntil"`
	TotalSpendCents  int64           `json:"totalSpendCents"`
	Tags             []string        `json:"tags"`
	Notes            string          `json:"notes"`
	Lawn             Lawn            `json:"lawn"`
	Insights         json.RawMessage `json:"insights"` // raw Fanvue fan insights (spending, subscription)
	Online           bool            `json:"online"`
	LastSeenAt       *time.Time      `json:"lastSeenAt"`
	TopSpender       bool            `json:"topSpender"`
}

// scopeSQL limits chatters to assigned creators. $2 = see-all flag, $3 = user id.
const scopeSQL = `($2 OR EXISTS(SELECT 1 FROM crm_creator_assignments a WHERE a.creator_id=v.creator_id AND a.user_id=$3))`

func seeAll(m *Member) bool { return roleRank[m.Role] >= roleRank["management"] }

const convCols = `v.id,v.creator_id,c.display_name,c.platform,v.fan_handle,v.fan_name,v.fan_avatar_url,v.last_message_text,v.last_message_at,
	v.last_sender,v.unread,v.needs_human,v.automation_paused,v.pause_reason,v.paused_until,v.total_spend_cents,v.tags,v.notes,v.lawn,
	v.fan_insights,v.fan_online,v.fan_last_seen_at,v.fan_top_spender,v.assigned_to`

func scanConv(row pgx.CollectableRow) (Conversation, error) {
	var x Conversation
	return x, row.Scan(&x.ID, &x.CreatorID, &x.CreatorName, &x.Platform, &x.FanHandle, &x.FanName, &x.FanAvatarURL, &x.LastMessage,
		&x.LastMessageAt, &x.LastSender, &x.Unread, &x.NeedsHuman, &x.AutomationPaused, &x.PauseReason, &x.PausedUntil, &x.TotalSpendCents, &x.Tags, &x.Notes, &x.Lawn,
		&x.Insights, &x.Online, &x.LastSeenAt, &x.TopSpender, &x.AssignedTo)
}

// GET /w/{ws}/conversations?filter=all|shift|unread|human|whales|followup&q=&creator=
// shift: fans waiting on a reply (unread or last 24h), whales first, then oldest first (Ryan: reply speed sells).
// followup: fans who went quiet after our message, or got a PPV and didn't buy.
func (s *Server) listConversations(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	q := r.URL.Query()
	where := []string{"v.workspace_id=$1", scopeSQL}
	args := []any{m.WorkspaceID, seeAll(m), u.ID}
	order := "v.last_message_at DESC NULLS LAST"
	switch q.Get("filter") {
	case "unread":
		where = append(where, "v.unread > 0")
	case "mine":
		where = append(where, "v.assigned_to=$3")
	case "human":
		where = append(where, "(v.needs_human OR v.automation_paused)")
	case "whales":
		where = append(where, "('Whale' = ANY(v.tags) OR v.total_spend_cents >= 200000)")
	case "shift":
		where = append(where, "v.last_sender='fan' AND (v.unread > 0 OR v.last_message_at > now() - interval '24 hours')")
		order = "('Whale' = ANY(v.tags)) DESC, v.total_spend_cents DESC, v.last_message_at ASC NULLS LAST"
	case "followup":
		where = append(where, `NOT ('Time Waster' = ANY(v.tags)) AND (
			(v.last_sender IN ('creator','chatter','bot') AND v.last_message_at < now() - interval '24 hours' AND v.last_message_at > now() - interval '30 days')
			OR EXISTS(SELECT 1 FROM crm_messages pm WHERE pm.conversation_id=v.id AND pm.sender<>'fan' AND pm.price_cents > 0 AND NOT pm.unlocked
				AND pm.created_at < now() - interval '6 hours' AND pm.created_at > now() - interval '14 days'))`)
		order = "v.total_spend_cents DESC, v.last_message_at ASC NULLS LAST"
	}
	if c := q.Get("creator"); c != "" {
		args = append(args, c)
		where = append(where, fmt.Sprintf("v.creator_id::text=$%d", len(args)))
	}
	if t := strings.TrimSpace(q.Get("q")); t != "" && len(t) < 100 {
		args = append(args, "%"+strings.ReplaceAll(strings.ReplaceAll(t, `\`, `\\`), "%", `\%`)+"%")
		where = append(where, fmt.Sprintf("(v.fan_handle ILIKE $%[1]d OR v.fan_name ILIKE $%[1]d OR v.last_message_text ILIKE $%[1]d)", len(args)))
	}
	rows, _ := s.db.Query(r.Context(), `SELECT `+convCols+` FROM crm_conversations v JOIN crm_creators c ON c.id=v.creator_id
		WHERE `+strings.Join(where, " AND ")+` ORDER BY `+order+` LIMIT 200`, args...)
	list, err := pgx.CollectRows(rows, scanConv)
	if err != nil {
		serverError(w, r, err)
		return
	}
	for i := range list {
		list[i].ReplyingBy = replyingBy(list[i].ID, u.ID)
	}
	writeJSON(w, 200, map[string]any{"conversations": list})
}

// loadConv fetches one conversation if the member may see it.
func (s *Server) loadConv(r *http.Request) (*Conversation, error) {
	m, u := currentMember(r), currentUser(r)
	rows, _ := s.db.Query(r.Context(), `SELECT `+convCols+` FROM crm_conversations v JOIN crm_creators c ON c.id=v.creator_id
		WHERE v.workspace_id=$1 AND `+scopeSQL+` AND v.id::text=$4`, m.WorkspaceID, seeAll(m), u.ID, chiParam(r, "id"))
	c, err := pgx.CollectExactlyOneRow(rows, scanConv)
	if err != nil {
		return nil, err
	}
	return &c, nil
}

type Message struct {
	ID         string    `json:"id"`
	Sender     string    `json:"sender"`
	SentByName string    `json:"sentByName"`
	Text       string    `json:"text"`
	TipCents   int64     `json:"tipCents"`
	PriceCents int64     `json:"priceCents"`
	VaultTitle string    `json:"vaultTitle"`
	MediaCount int       `json:"mediaCount"`
	MediaType  string    `json:"mediaType"`
	GifURL     string    `json:"gifUrl"`
	Unlocked   bool      `json:"unlocked"`
	CreatedAt  time.Time `json:"createdAt"`
}

// GET /w/{ws}/conversations/{id} — conversation + messages (refreshed from Fanvue).
func (s *Server) getConversation(w http.ResponseWriter, r *http.Request) {
	c, err := s.loadConv(r)
	if err != nil {
		fail(w, 404, "not found")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	syncErr := s.fetchMessages(ctx, c.ID)
	if syncErr != nil {
		log.Printf("fetch messages %s: %v", c.ID, syncErr)
	}
	cancel()
	s.db.Exec(r.Context(), `UPDATE crm_conversations SET unread=0 WHERE id=$1`, c.ID)
	msgs, err := s.queryMessages(r.Context(), c.ID, nil, 200)
	if err != nil {
		serverError(w, r, err)
		return
	}
	c.Unread = 0
	if len(msgs) > 0 {
		last := msgs[len(msgs)-1]
		if c.LastMessageAt == nil || last.CreatedAt.After(*c.LastMessageAt) {
			txt := last.Text
			if txt == "" {
				txt = "[media]"
			}
			c.LastMessage = truncate(txt, 500)
			t := last.CreatedAt
			c.LastMessageAt = &t
			c.LastSender = last.Sender
		}
	}
	c.ReplyingBy = replyingBy(c.ID, currentUser(r).ID)
	out := map[string]any{"conversation": c, "messages": msgs, "ladder": s.ladder(r.Context(), currentMember(r).WorkspaceID, c.ID), "priorAssets": s.priorAssets(r.Context(), c.ID)}
	if syncErr != nil {
		out["syncWarning"] = "Could not refresh from Fanvue; showing saved messages."
	}
	writeJSON(w, 200, out)
}

// POST /w/{ws}/conversations/{id}/messages {text, vaultAssetId?}
func (s *Server) sendMessage(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	c, err := s.loadConv(r)
	if err != nil {
		fail(w, 404, "not found")
		return
	}
	var in struct {
		Text          string   `json:"text"`
		VaultAssetID  string   `json:"vaultAssetId"`
		VaultAssetIDs []string `json:"vaultAssetIds"`  // bundle: several items in one PPV
		PriceCents    int64    `json:"priceCents"`     // PPV price; 0 = the vault price (sum for a bundle)
		FanvueMedia   []string `json:"fanvueMediaIds"` // items already in Fanvue (creator's vault, or a device upload)
		MediaType     string   `json:"mediaType"`      // for FanvueMedia: image | video | audio
		Gif           *GifItem `json:"gif"`
	}
	if err := readJSON(r, &in); err != nil {
		fail(w, 400, "invalid request")
		return
	}
	in.Text = strings.TrimSpace(in.Text)
	ids := in.VaultAssetIDs
	if len(ids) == 0 && in.VaultAssetID != "" {
		ids = []string{in.VaultAssetID}
	}
	var gifURL string
	if in.Gif != nil {
		in.Gif.URL = strings.TrimSpace(in.Gif.URL)
		in.Gif.ID = strings.TrimSpace(in.Gif.ID)
		if in.Gif.Format != "WEBP" {
			in.Gif.Format = "GIF"
		}
		if in.Gif.ID == "" || !strings.HasPrefix(in.Gif.URL, "https://") {
			fail(w, 400, "invalid gif")
			return
		}
		gifURL = in.Gif.URL
	}
	for _, id := range in.FanvueMedia {
		if !uuidRe.MatchString(id) {
			fail(w, 400, "invalid media")
			return
		}
	}
	if (in.Text == "" && len(ids) == 0 && len(in.FanvueMedia) == 0 && in.Gif == nil) || len(in.Text) > 4000 || len(ids)+len(in.FanvueMedia) > 10 {
		fail(w, 400, "message must be 1-4000 characters and at most 10 items")
		return
	}
	var mediaType, warning string
	if len(ids) > 0 {
		var vaultPrice, n int64
		if err := s.db.QueryRow(r.Context(), `SELECT coalesce(sum(a.price_cents),0), count(*), coalesce(min(a.media_type),'') FROM crm_vault_assets a JOIN crm_conversations v ON v.id=$3
			WHERE a.id::text = ANY($1) AND a.workspace_id=$2 AND (a.creator_id IS NULL OR a.creator_id=v.creator_id)`,
			ids, m.WorkspaceID, c.ID).Scan(&vaultPrice, &n, &mediaType); err != nil || int(n) != len(ids) {
			fail(w, 404, "vault item not found for this creator")
			return
		}
		if in.PriceCents == 0 {
			in.PriceCents = vaultPrice
		}
		if in.PriceCents != 0 && (in.PriceCents < 300 || in.PriceCents > 50000) {
			fail(w, 400, "price must be $3 to $500")
			return
		}
		// Ryan (pilot): show clearly whether this was already sent or bought, but never block the send.
		for _, id := range ids {
			if sent, bought := s.priorSend(r.Context(), c.ID, id); sent {
				warning = "You already sent this to this fan."
				if bought {
					warning = "This fan already bought this. Resending it can cause a refund."
				}
			}
		}
	} else if len(in.FanvueMedia) > 0 {
		switch in.MediaType {
		case "image", "video", "audio":
			mediaType = in.MediaType
		default:
			mediaType = "image"
		}
		if in.PriceCents != 0 && (in.PriceCents < 300 || in.PriceCents > 50000) {
			fail(w, 400, "price must be $3 to $500")
			return
		}
	} else {
		in.PriceCents = 0
	}
	var bundle []string
	if len(ids) > 1 {
		bundle = ids
	}
	firstID := ""
	if len(ids) > 0 {
		firstID = ids[0]
	}
	extID, err := s.sendFanvueMedia(r.Context(), c.ID, in.Text, ids, in.FanvueMedia, in.PriceCents, in.Gif)
	if err != nil {
		log.Printf("send %s: %v", c.ID, err)
		msg := "Fanvue did not accept the message"
		if strings.HasPrefix(err.Error(), "Fanvue ") {
			msg = err.Error()
		}
		fail(w, 502, msg)
		return
	}
	st := s.settings(r.Context(), m.WorkspaceID)
	msg := Message{
		ID:         newToken(),
		Sender:     "chatter",
		SentByName: firstNonEmpty(u.Name, u.Email),
		Text:       in.Text,
		GifURL:     gifURL,
		CreatedAt:  time.Now(),
	}
	var dbID string
	var dbAt time.Time
	if err := s.db.QueryRow(r.Context(), `INSERT INTO crm_messages(workspace_id,conversation_id,external_id,sender,sent_by,text,vault_asset_id,price_cents,media_type,bundle_asset_ids,gif_url,media_uuids)
		VALUES ($1,$2,$3,'chatter',$4,$5,NULLIF($6,'')::uuid,$7,$8,$9::uuid[],$10,$11::text[])
		ON CONFLICT (conversation_id,external_id) DO UPDATE SET sender='chatter', sent_by=$4, vault_asset_id=EXCLUDED.vault_asset_id, bundle_asset_ids=EXCLUDED.bundle_asset_ids, gif_url=EXCLUDED.gif_url
		RETURNING id, created_at`, m.WorkspaceID, c.ID, extID, u.ID, in.Text, firstID, in.PriceCents, mediaType, bundle, gifURL, append([]string{}, in.FanvueMedia...)).Scan(&dbID, &dbAt); err == nil {
		msg.ID = dbID
		msg.CreatedAt = dbAt
	}
	preview := "Sent media"
	if gifURL != "" {
		preview = "Sent a GIF"
	}
	s.db.Exec(r.Context(), `UPDATE crm_conversations SET last_message_text=$2, last_message_at=now(), last_sender='chatter', unread=0, needs_human=false,
		automation_paused = automation_paused OR $3, pause_reason = CASE WHEN $3 AND NOT automation_paused THEN 'Human replied' ELSE pause_reason END
		WHERE id=$1`, c.ID, truncate(firstNonEmpty(in.Text, preview), 500), st.KillOnHumanReply)
	s.hub.publish(m.WorkspaceID, event{Type: "message", ID: c.ID})
	s.clearReplying(m.WorkspaceID, c.ID)
	writeJSON(w, 201, map[string]any{"ok": true, "message": msg, "warning": warning})
}

// PATCH /w/{ws}/conversations/{id} {tags?, notes?, automationPaused?, pauseMinutes?}
// pauseMinutes: 0/absent = paused until resumed, else 5..10080. Pausing also takes over (clears needs-human).
func (s *Server) updateConversation(w http.ResponseWriter, r *http.Request) {
	m := currentMember(r)
	c, err := s.loadConv(r)
	if err != nil {
		fail(w, 404, "not found")
		return
	}
	var in struct {
		Tags             *[]string `json:"tags"`
		Notes            *string   `json:"notes"`
		Lawn             *Lawn     `json:"lawn"`
		AutomationPaused *bool     `json:"automationPaused"`
		PauseMinutes     int       `json:"pauseMinutes"`
	}
	if err := readJSON(r, &in); err != nil {
		fail(w, 400, "invalid request")
		return
	}
	if in.Tags != nil {
		if len(*in.Tags) > 20 {
			fail(w, 400, "too many tags")
			return
		}
		clean := []string{}
		for _, t := range *in.Tags {
			if t = strings.TrimSpace(t); t != "" && len(t) <= 30 {
				clean = append(clean, t)
			}
		}
		s.db.Exec(r.Context(), `UPDATE crm_conversations SET tags=$2 WHERE id=$1`, c.ID, clean)
	}
	if in.Notes != nil {
		if len(*in.Notes) > 5000 {
			fail(w, 400, "notes too long")
			return
		}
		s.db.Exec(r.Context(), `UPDATE crm_conversations SET notes=$2 WHERE id=$1`, c.ID, *in.Notes)
	}
	if in.Lawn != nil {
		if !in.Lawn.valid() {
			fail(w, 400, "profile fields are too long")
			return
		}
		s.db.Exec(r.Context(), `UPDATE crm_conversations SET lawn=$2::jsonb WHERE id=$1`, c.ID, mustJSON(in.Lawn.clean()))
	}
	warning := ""
	if in.AutomationPaused != nil {
		paused, mins := *in.AutomationPaused, in.PauseMinutes
		if paused && mins != 0 && (mins < 5 || mins > 7*24*60) {
			fail(w, 400, "pause must be 5 minutes to 7 days")
			return
		}
		reason, until := "", (*time.Time)(nil)
		if paused {
			reason = "Paused by " + currentUser(r).Name
			if mins > 0 {
				t := time.Now().Add(time.Duration(mins) * time.Minute)
				until = &t
			}
		}
		s.db.Exec(r.Context(), `UPDATE crm_conversations SET automation_paused=$2, pause_reason=$3, paused_until=$4, needs_human=false WHERE id=$1`,
			c.ID, paused, reason, until)
		if err := s.botControl(r.Context(), m.WorkspaceID, c.ID, paused, mins, currentUser(r).Name); err != nil {
			warning = "Saved here, but the Chatbot could not be updated: " + err.Error()
		}
		who, fan := displayName(currentUser(r).Name, currentUser(r).Email), firstNonEmpty(c.FanName, c.FanHandle)
		if paused {
			go s.notifyChatPeople(m.WorkspaceID, currentUser(r).ID, c, "bot-paused", who+" took over "+fan, "Bot paused on "+c.CreatorName)
		} else {
			go s.notifyChatPeople(m.WorkspaceID, currentUser(r).ID, c, "bot-resumed", who+" resumed the bot for "+fan, c.CreatorName)
		}
	}
	s.hub.publish(m.WorkspaceID, event{Type: "conversation", ID: c.ID})
	writeJSON(w, 200, map[string]any{"ok": true, "warning": warning})
}

// resumeLoop auto-resumes paused conversations after 24h of inactivity when the workspace chose "24h".
func (s *Server) resumeLoop(ctx context.Context) {
	t := time.NewTicker(time.Minute)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			s.db.Exec(ctx, `UPDATE crm_conversations v SET automation_paused=false, pause_reason='', needs_human=false
				FROM crm_workspaces w WHERE w.id=v.workspace_id AND w.settings->>'afterPause'='24h'
				AND v.automation_paused AND v.paused_until IS NULL AND v.last_message_at < now() - interval '24 hours'`)
			// Timed pauses that ran out, unless a chatter replied in the last 10 minutes (still handling the chat).
			s.db.Exec(ctx, `UPDATE crm_conversations SET automation_paused=false, pause_reason='', paused_until=NULL
				WHERE automation_paused AND paused_until <= now()
				AND NOT (last_sender='chatter' AND last_message_at > now() - interval '10 minutes')`)
		}
	}
}

// queryMessages returns up to limit stored messages (oldest first), optionally only those before a time.
func (s *Server) queryMessages(ctx context.Context, convID string, before *time.Time, limit int) ([]Message, error) {
	rows, _ := s.db.Query(ctx, `SELECT m.id,m.sender,coalesce(nullif(u.name,''),u.email,''),m.text,m.tip_cents,m.price_cents,coalesce(a.title,''),
		  cardinality(m.media_uuids),m.media_type,m.gif_url,m.unlocked,m.created_at
		FROM crm_messages m LEFT JOIN crm_users u ON u.id=m.sent_by LEFT JOIN crm_vault_assets a ON a.id=m.vault_asset_id
		WHERE m.conversation_id=$1 AND ($2::timestamptz IS NULL OR m.created_at < $2) ORDER BY m.created_at DESC LIMIT $3`, convID, before, limit)
	msgs, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (Message, error) {
		var x Message
		return x, row.Scan(&x.ID, &x.Sender, &x.SentByName, &x.Text, &x.TipCents, &x.PriceCents, &x.VaultTitle,
			&x.MediaCount, &x.MediaType, &x.GifURL, &x.Unlocked, &x.CreatedAt)
	})
	for i, j := 0, len(msgs)-1; i < j; i, j = i+1, j-1 {
		msgs[i], msgs[j] = msgs[j], msgs[i]
	}
	return msgs, err
}

// GET /w/{ws}/conversations/{id}/messages?before=<RFC3339> — 50 older messages for scroll-up.
// Uses saved messages first; when they run out, pulls older Fanvue pages (50 each) and saves them.
func (s *Server) olderMessages(w http.ResponseWriter, r *http.Request) {
	c, err := s.loadConv(r)
	if err != nil {
		fail(w, 404, "not found")
		return
	}
	before, err := time.Parse(time.RFC3339Nano, r.URL.Query().Get("before"))
	if err != nil {
		fail(w, 400, "before must be a time")
		return
	}
	const want = 50
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	msgs, err := s.queryMessages(ctx, c.ID, &before, want)
	if err != nil {
		serverError(w, r, err)
		return
	}
	more := len(msgs) == want
	if !more {
		// Fanvue pages are newest first, 50 per page: start just past what we already have (overlap is harmless).
		var stored int
		s.db.QueryRow(ctx, `SELECT count(*) FROM crm_messages WHERE conversation_id=$1`, c.ID).Scan(&stored)
		page := stored/50 + 1
		for tries := 0; tries < 3 && len(msgs) < want; tries++ {
			fvMore, err := s.fetchMessagesPage(ctx, c.ID, page)
			if err != nil {
				log.Printf("older messages %s page %d: %v", c.ID, page, err)
				break
			}
			if msgs, err = s.queryMessages(ctx, c.ID, &before, want); err != nil {
				serverError(w, r, err)
				return
			}
			more = fvMore || len(msgs) == want
			if !fvMore {
				break
			}
			page++
		}
	}
	writeJSON(w, 200, map[string]any{"messages": msgs, "hasMore": more})
}
