package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
)

// AI fan memory. When a chat is opened, a background job reads the fan's new messages in groups sized to about
// 50k tokens (a new memory reads the whole history), and keeps a facts profile plus a 1-line summary in crm_fan_memory. The cursor (last message read) moves only after a save,
// so no message is read twice and a failed call is retried the next time the chat is opened.

const (
	memoryBatch       = 5000             // most messages fetched for one AI call
	memoryMaxChars    = 200_000          // about 50k tokens per AI call; the free models take 262k+, but get slow and miss details near the limit
	memorySteps       = 20               // AI calls per job at most; a longer history carries on next open
	memoryGap         = 10 * time.Minute // an existing memory is updated at most this often (when the chat is opened)
	memoryMaxFactRune = 300
)

// memoryKeys are the fixed fact fields; the UI shows them in this order.
var memoryKeys = []string{"name", "location", "age", "work", "family", "likes", "buying", "warnings", "other"}

type FanMemory struct {
	Summary     string            `json:"summary"`
	Facts       map[string]string `json:"facts"`
	Locked      []string          `json:"locked"`
	Status      string            `json:"status"`
	ReadCount   int               `json:"readCount"`
	TotalCount  int               `json:"totalCount"`
	UpdatedAt   *time.Time        `json:"updatedAt"`
	ActiveHours string            `json:"activeHours"`
	AIEnabled   bool              `json:"aiEnabled"`
	Updating    bool              `json:"updating"` // an AI update is running in the background right now
}

func aiConfigured() bool { return os.Getenv("OPENROUTER_API_KEY") != "" }

func (s *Server) aiOn(ctx context.Context, wsID string) bool {
	return aiConfigured() && s.settings(ctx, wsID).AIEnabled
}

// ---- update when a chat is opened ----

// memoryOnOpen starts a background update when a chat is opened and the memory is missing, still building, or
// older than memoryGap with new messages. One update per chat at a time. Returns true when an update is running.
func (s *Server) memoryOnOpen(wsID, convID string) bool {
	if os.Getenv("AI_MEMORY") == "off" {
		return false
	}
	if _, busy := s.memBusy.Load(convID); busy {
		return true
	}
	ctx := context.Background()
	var need bool
	s.db.QueryRow(ctx, `SELECT fm.conversation_id IS NULL OR fm.status='building'
		OR (fm.updated_at < now() - make_interval(mins => $2) AND EXISTS (SELECT 1 FROM crm_messages m
		    WHERE m.conversation_id=$1 AND m.seq > coalesce(fm.cursor_seq, 0)))
		FROM (SELECT 1) one LEFT JOIN crm_fan_memory fm ON fm.conversation_id=$1`, convID, int(memoryGap.Minutes())).Scan(&need)
	if !need {
		return false
	}
	if _, busy := s.memBusy.LoadOrStore(convID, true); busy {
		return true
	}
	go func() {
		defer s.memBusy.Delete(convID)
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
		defer cancel()
		for i := 0; i < memorySteps; i++ {
			more, err := s.memoryStep(ctx, wsID, convID)
			if err != nil {
				log.Printf("memory %s: %v", convID, err)
				s.hub.publish(wsID, event{Type: "memory", ID: convID})
				return
			}
			if !more {
				break
			}
		}
		s.hub.publish(wsID, event{Type: "memory", ID: convID})
	}()
	return true
}

type memMsg struct {
	ID, Sender, Text string
	Seq              int64
	At               time.Time
	Price, Tip       int64
	Unlocked         bool
}

// memoryStep reads the next group of messages after the cursor and merges what the AI learns into the memory.
func (s *Server) memoryStep(ctx context.Context, wsID, convID string) (bool, error) {
	var mem FanMemory
	var cursor *int64 // seq of the last message read (save order, so late-synced messages are never skipped)
	var factsRaw []byte
	err := s.db.QueryRow(ctx, `SELECT summary, facts, locked, read_count, cursor_seq FROM crm_fan_memory WHERE conversation_id=$1`, convID).
		Scan(&mem.Summary, &factsRaw, &mem.Locked, &mem.ReadCount, &cursor)
	if err != nil && err != pgx.ErrNoRows {
		return false, err
	}
	json.Unmarshal(factsRaw, &mem.Facts)
	if mem.Facts == nil {
		mem.Facts = map[string]string{} // never save JSON null
	}
	start := int64(0) // a new memory reads the whole history, from the first message
	if cursor != nil {
		start = *cursor
	}

	rows, err := s.db.Query(ctx, `SELECT id::text, seq, sender, text, created_at, price_cents, tip_cents, unlocked FROM crm_messages
		WHERE conversation_id=$1 AND seq > $2 ORDER BY seq LIMIT $3`, convID, start, memoryBatch)
	if err != nil {
		return false, err
	}
	msgs, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (memMsg, error) {
		var m memMsg
		return m, r.Scan(&m.ID, &m.Seq, &m.Sender, &m.Text, &m.At, &m.Price, &m.Tip, &m.Unlocked)
	})
	if err != nil || len(msgs) == 0 {
		if err == nil && cursor != nil {
			_, err = s.db.Exec(ctx, `UPDATE crm_fan_memory SET status='ready', updated_at=now() WHERE conversation_id=$1`, convID)
		}
		return false, err
	}
	done := len(msgs) < memoryBatch
	// Group by size, not count: keep as many messages as fit in memoryMaxChars; the rest go in the next group.
	size := 0
	for i, m := range msgs {
		size += len(m.Text) + 40 // + date and sender label
		if size > memoryMaxChars && i > 0 {
			msgs, done = msgs[:i], false
			break
		}
	}
	last := msgs[len(msgs)-1]                                                        // highest seq = new bookmark
	slices.SortStableFunc(msgs, func(a, b memMsg) int { return a.At.Compare(b.At) }) // the AI reads them in time order

	lines := memoryLines(msgs)
	if len(lines) > 0 {
		c, err := s.convByID(ctx, convID)
		if err != nil {
			return false, err
		}
		if err := s.memoryAsk(ctx, wsID, c, &mem, lines); err != nil {
			s.db.Exec(ctx, `UPDATE crm_fan_memory SET error=$2 WHERE conversation_id=$1`, convID, truncate(err.Error(), 200))
			return false, err
		}
	}
	status := "building"
	if done {
		status = "ready"
	}
	_, err = s.db.Exec(ctx, `INSERT INTO crm_fan_memory(conversation_id, summary, facts, locked, cursor_at, cursor_id, cursor_seq, read_count, status, error, updated_at)
		VALUES ($1,$2,$3,$4,$5,$6::uuid,$7,$8,$9,'',now())
		ON CONFLICT (conversation_id) DO UPDATE SET summary=$2, facts=$3, cursor_at=$5, cursor_id=$6::uuid, cursor_seq=$7, read_count=$8, status=$9, error='', updated_at=now()`,
		convID, mem.Summary, mustJSON(mem.Facts), nonNil(mem.Locked), last.At, last.ID, last.Seq, mem.ReadCount+len(msgs), status)
	if err == nil && len(lines) > 0 {
		s.hub.publish(wsID, event{Type: "memory", ID: convID})
	}
	return !done && err == nil, err
}

func nonNil(v []string) []string {
	if v == nil {
		return []string{}
	}
	return v
}

// memoryLines keeps what can hold facts about the fan: his own messages (minus filler and test lines) and the
// creator's sale lines (PPV unlocked or not, tips) for buying habits.
func memoryLines(msgs []memMsg) []string {
	filler := map[string]bool{"hi": true, "hey": true, "hii": true, "hello": true, "hy": true, "?": true, "ok": true, "okay": true, "lol": true, "yes": true, "no": true, "thanks": true, "ty": true}
	var out []string
	for _, m := range msgs {
		t := strings.TrimSpace(m.Text)
		at := m.At.Format("2006-01-02")
		switch {
		case m.Tip > 0:
			out = append(out, fmt.Sprintf("[%s] fan tipped $%.2f %s", at, float64(m.Tip)/100, t))
		case m.Price > 0 && m.Sender != "fan":
			state := "did NOT buy"
			if m.Unlocked {
				state = "BOUGHT"
			}
			out = append(out, fmt.Sprintf("[%s] creator sent pay-to-view $%.2f, fan %s", at, float64(m.Price)/100, state))
		case m.Sender == "fan":
			if t == "" || noiseRe.MatchString(t) || filler[strings.ToLower(strings.Trim(t, "!.? "))] || utf8.RuneCountInString(t) < 3 {
				continue
			}
			out = append(out, fmt.Sprintf("[%s] fan: %s", at, t))
		}
	}
	return out
}

// memoryAsk sends the facts so far plus the new lines and merges the answer into mem.
func (s *Server) memoryAsk(ctx context.Context, wsID string, c *Conversation, mem *FanMemory, lines []string) error {
	system := `You keep a memory profile about one fan of an 18+ content creator, for the creator's chat team.
Read the new messages and update the profile. Keep every fact that is still true, add new ones, and correct facts the fan contradicts.
STRICT RULES:
- Only write what the fan himself clearly said or did in these messages. If a field is not mentioned, return "" for it.
- Never guess, never fill a field just to fill it, never repeat these instructions as a value.
- "name" is a real first name or nickname he gave himself. Usernames and handles are NOT names.
- "warnings" only for things that really happened in the messages (he asked if she is a bot, haggled, mentioned a refund or chargeback, was abusive, or said he is under 18). Quote the reason briefly.
- Do not write subscription status, tags, spend totals or dates the CRM already tracks.
Fields: name, location, age, work, family, likes, buying (what he bought or refused and at what price), warnings, other.
Each value is short: a few words or a short comma list.
Also write "summary": ONE line (max 25 words) a chatter can read in 3 seconds, about him as a person.
Return ONLY JSON: {"facts": {"name": "", "location": "", ...}, "summary": "..."}.`
	if who := s.creatorPersona(ctx, wsID, c.CreatorID).prompt(); who != "" {
		// Knowing who the creator is stops her own details (city, age, content) being saved as the fan's.
		system += "\nThe creator (NOT the fan) is " + firstNonEmpty(c.CreatorName, "the creator") + ":\n" + who +
			"Never save the creator's details as facts about the fan."
	}
	cur, _ := json.Marshal(mem.Facts)
	user := "Profile so far:\n" + string(cur) + "\nSummary so far: " + mem.Summary +
		"\n\nNew messages (oldest first):\n" + strings.Join(lines, "\n")

	var ans struct {
		Facts   map[string]any `json:"facts"`
		Summary string         `json:"summary"`
	}
	ctx = s.withAI(ctx, "memory", wsID, c.CreatorID, c.ID, "")
	_, err := aiComplete(ctx, system, user, 0.2, func(out string) bool {
		i, k := strings.Index(out, "{"), strings.LastIndex(out, "}")
		return i >= 0 && k > i && json.Unmarshal([]byte(out[i:k+1]), &ans) == nil && (len(ans.Facts) > 0 || ans.Summary != "")
	})
	if err != nil {
		return err
	}
	mem.Facts = mergeFacts(mem.Facts, ans.Facts, mem.Locked)
	if sm := strings.TrimSpace(ans.Summary); sm != "" {
		mem.Summary = truncate(sm, 300)
	}
	return nil
}

// mergeFacts adds or corrects facts from the AI. It never deletes a fact (an empty answer keeps the old value)
// and never touches a fact a chatter locked.
func mergeFacts(old map[string]string, upd map[string]any, locked []string) map[string]string {
	out := map[string]string{}
	for k, v := range old {
		out[k] = v
	}
	for k, v := range upd {
		if !slices.Contains(memoryKeys, k) || slices.Contains(locked, k) {
			continue
		}
		var val string
		switch x := v.(type) {
		case string:
			val = x
		case []any:
			var parts []string
			for _, p := range x {
				parts = append(parts, fmt.Sprint(p))
			}
			val = strings.Join(parts, ", ")
		case nil:
		default:
			val = fmt.Sprint(x)
		}
		val = strings.TrimSpace(val)
		if val == "" || strings.EqualFold(val, "unknown") || strings.EqualFold(val, "n/a") {
			continue
		}
		if utf8.RuneCountInString(val) > memoryMaxFactRune {
			val = string([]rune(val)[:memoryMaxFactRune])
		}
		out[k] = val
	}
	return out
}

func (s *Server) convByID(ctx context.Context, id string) (*Conversation, error) {
	rows, _ := s.db.Query(ctx, `SELECT `+convCols+` FROM crm_conversations v JOIN crm_creators c ON c.id=v.creator_id WHERE v.id=$1`, id)
	c, err := pgx.CollectExactlyOneRow(rows, scanConv)
	if err != nil {
		return nil, err
	}
	return &c, nil
}

// ---- active hours ----

// activeHours finds when the fan is usually around, from his messages and online sessions (last 90 days),
// in his own timezone when we know it. Empty when there is too little data.
func (s *Server) activeHours(ctx context.Context, convID, tz string) string {
	loc := time.UTC
	if l, err := time.LoadLocation(tz); tz != "" && err == nil {
		loc = l
	}
	rows, err := s.db.Query(ctx, `SELECT created_at FROM crm_messages WHERE conversation_id=$1 AND sender='fan' AND created_at > now() - interval '90 days'
		UNION ALL SELECT online_at FROM crm_fan_sessions WHERE conversation_id=$1 AND online_at > now() - interval '90 days' LIMIT 2000`, convID)
	if err != nil {
		return ""
	}
	times, _ := pgx.CollectRows(rows, pgx.RowTo[time.Time])
	if len(times) < 5 {
		return ""
	}
	var hours [24]int
	var days [7]int
	for _, t := range times {
		t = t.In(loc)
		hours[t.Hour()]++
		days[t.Weekday()]++
	}
	// Best 3-hour window (wraps past midnight).
	best, start := -1, 0
	for h := 0; h < 24; h++ {
		if n := hours[h] + hours[(h+1)%24] + hours[(h+2)%24]; n > best {
			best, start = n, h
		}
	}
	type d struct{ day, n int }
	var ds []d
	for i, n := range days {
		ds = append(ds, d{i, n})
	}
	slices.SortStableFunc(ds, func(a, b d) int { return b.n - a.n })
	hour := func(h int) string { return time.Date(2000, 1, 1, h%24, 0, 0, 0, time.UTC).Format("3 PM") }
	out := hour(start) + "–" + hour(start+3)
	var top []string
	for _, x := range ds[:2] {
		if x.n*5 >= len(times) { // a day counts if it has at least 20% of the activity
			top = append(top, time.Weekday(x.day).String()[:3])
		}
	}
	if len(top) > 0 {
		out += ", mostly " + strings.Join(top, " & ")
	}
	if loc == time.UTC {
		out += " (UTC)"
	} else {
		out += " (his time)"
	}
	return out
}

// ---- API ----

func (s *Server) loadMemory(ctx context.Context, wsID string, c *Conversation) FanMemory {
	mem := FanMemory{Facts: map[string]string{}, Locked: []string{}, Status: "none", AIEnabled: s.aiOn(ctx, wsID)}
	var factsRaw []byte
	var at time.Time
	if s.db.QueryRow(ctx, `SELECT summary, facts, locked, status, read_count, updated_at FROM crm_fan_memory WHERE conversation_id=$1`, c.ID).
		Scan(&mem.Summary, &factsRaw, &mem.Locked, &mem.Status, &mem.ReadCount, &at) == nil {
		json.Unmarshal(factsRaw, &mem.Facts)
		mem.UpdatedAt = &at
	}
	s.db.QueryRow(ctx, `SELECT count(*) FROM crm_messages WHERE conversation_id=$1`, c.ID).Scan(&mem.TotalCount)
	mem.ActiveHours = s.activeHours(ctx, c.ID, c.Lawn.Tz)
	return mem
}

// GET /w/{ws}/conversations/{id}/memory
func (s *Server) getMemory(w http.ResponseWriter, r *http.Request) {
	c, err := s.loadConv(r)
	if err != nil {
		fail(w, 404, "conversation not found")
		return
	}
	wsID := currentMember(r).WorkspaceID
	mem := s.loadMemory(r.Context(), wsID, c)
	if mem.AIEnabled {
		mem.Updating = s.memoryOnOpen(wsID, c.ID) // opening a chat is what keeps its memory fresh
	}
	writeJSON(w, 200, mem)
}

// PUT /w/{ws}/conversations/{id}/memory {key, value} — a chatter sets a fact; the AI will not change it.
// An empty value clears the fact and gives it back to the AI.
func (s *Server) putMemory(w http.ResponseWriter, r *http.Request) {
	c, err := s.loadConv(r)
	if err != nil {
		fail(w, 404, "conversation not found")
		return
	}
	var in struct{ Key, Value string }
	if readJSON(r, &in) != nil || !slices.Contains(memoryKeys, in.Key) || utf8.RuneCountInString(in.Value) > memoryMaxFactRune {
		fail(w, 400, "invalid fact")
		return
	}
	in.Value = strings.TrimSpace(in.Value)
	q := `INSERT INTO crm_fan_memory(conversation_id, facts, locked, status) VALUES ($1, jsonb_build_object($2::text, $3::text), ARRAY[$2::text], 'building')
		ON CONFLICT (conversation_id) DO UPDATE SET facts = crm_fan_memory.facts || jsonb_build_object($2::text, $3::text),
		locked = array_append(array_remove(crm_fan_memory.locked, $2::text), $2::text), updated_at=now()`
	if in.Value == "" {
		q = `UPDATE crm_fan_memory SET facts = facts - $2::text, locked = array_remove(locked, $2::text), updated_at=now() WHERE conversation_id=$1 AND $3::text = ''`
	}
	if _, err := s.db.Exec(r.Context(), q, c.ID, in.Key, in.Value); err != nil {
		serverError(w, r, err)
		return
	}
	wsID := currentMember(r).WorkspaceID
	if s.aiOn(r.Context(), wsID) {
		go s.refreshSummary(context.Background(), wsID, c.ID) // the edit saves now; the summary catches up in a few seconds
	}
	writeJSON(w, 200, s.loadMemory(r.Context(), wsID, c))
}

// refreshSummary rewrites the 1-line summary from the saved facts only (no messages), after a chatter edits a fact.
func (s *Server) refreshSummary(ctx context.Context, wsID, convID string) {
	ctx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	var raw []byte
	var old string
	if s.db.QueryRow(ctx, `SELECT facts, summary FROM crm_fan_memory WHERE conversation_id=$1`, convID).Scan(&raw, &old) != nil {
		return
	}
	system := `Rewrite a ONE-line summary (max 25 words) of a fan for a chat team, using ONLY the facts given.
The facts are correct and win over the old summary. Return only the summary text, no quotes.`
	var out string
	ctx = s.withAI(ctx, "summary", wsID, "", convID, "")
	_, err := aiComplete(ctx, system, "Facts: "+string(raw)+"\nOld summary: "+old, 0.2, func(a string) bool {
		out = strings.Trim(strings.TrimSpace(a), `"`)
		return out != "" && !strings.HasPrefix(out, "{")
	})
	if err != nil {
		log.Printf("memory summary %s: %v", convID, err)
		return
	}
	if _, err := s.db.Exec(ctx, `UPDATE crm_fan_memory SET summary=$2, updated_at=now() WHERE conversation_id=$1`, convID, truncate(out, 300)); err == nil {
		s.hub.publish(wsID, event{Type: "memory", ID: convID})
	}
}

// POST /w/{ws}/conversations/{id}/memory/rebuild — start over from the first message; facts set by chatters are kept.
func (s *Server) rebuildMemory(w http.ResponseWriter, r *http.Request) {
	c, err := s.loadConv(r)
	if err != nil {
		fail(w, 404, "conversation not found")
		return
	}
	if _, err := s.db.Exec(r.Context(), `UPDATE crm_fan_memory SET summary='', cursor_at=NULL, cursor_id=NULL, cursor_seq=NULL, read_count=0, status='building', updated_at=now(),
		facts = coalesce((SELECT jsonb_object_agg(k, v) FROM jsonb_each(facts) AS e(k, v) WHERE k = ANY(locked)), '{}'::jsonb)
		WHERE conversation_id=$1`, c.ID); err != nil {
		serverError(w, r, err)
		return
	}
	wsID := currentMember(r).WorkspaceID
	mem := s.loadMemory(r.Context(), wsID, c)
	if mem.AIEnabled {
		mem.Updating = s.memoryOnOpen(wsID, c.ID)
	}
	writeJSON(w, 200, mem)
}

// memoryPrompt is the memory block for reply suggestions.
func (s *Server) memoryPrompt(ctx context.Context, wsID string, c *Conversation) string {
	mem := s.loadMemory(ctx, wsID, c)
	var b strings.Builder
	if mem.Summary != "" {
		b.WriteString("- Summary: " + mem.Summary + "\n")
	}
	for _, k := range memoryKeys {
		if v := mem.Facts[k]; v != "" {
			b.WriteString("- " + k + ": " + v + "\n")
		}
	}
	if mem.ActiveHours != "" {
		b.WriteString("- Usually active: " + mem.ActiveHours + "\n")
	}
	return b.String()
}
