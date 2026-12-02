package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strings"
	"time"
)

// AI reply suggestions for the inbox (OpenRouter, free models). The chatter picks one; nothing is sent automatically.
// No vector store: the prompt gets the current chat plus a few of the workspace's best-selling chats as style examples.

var defaultSuggestModels = []string{"google/gemma-4-31b-it:free", "nvidia/nemotron-3.5-lightning:free"}

// Bot test noise in the test account; not real chat.
var noiseRe = regexp.MustCompile(`(?i)^(ni-|ekki ekki)`)

type chatLine struct{ Sender, Text string }

// chatLines returns the last `limit` messages of a chat (up to `upTo` if set), oldest first.
func (s *Server) chatLines(ctx context.Context, convID string, limit int, upTo *time.Time) []chatLine {
	rows, err := s.db.Query(ctx, `SELECT sender, text, price_cents, unlocked, tip_cents FROM (
		SELECT sender, text, price_cents, unlocked, tip_cents, created_at FROM crm_messages
		WHERE conversation_id=$1 AND ($3::timestamptz IS NULL OR created_at <= $3) ORDER BY created_at DESC LIMIT $2
	) x ORDER BY created_at`, convID, limit, upTo)
	if err != nil {
		return nil
	}
	defer rows.Close()
	var out []chatLine
	seen := map[string]bool{} // repeated canned lines would make the AI copy them
	for rows.Next() {
		var sender, text string
		var price, tip int64
		var unlocked bool
		if rows.Scan(&sender, &text, &price, &unlocked, &tip) != nil {
			continue
		}
		text = strings.TrimSpace(text)
		if price > 0 {
			state := "not unlocked"
			if unlocked {
				state = "unlocked"
			}
			text = strings.TrimSpace(text + fmt.Sprintf(" [pay-to-view $%.2f, %s]", float64(price)/100, state))
		}
		if tip > 0 {
			text = strings.TrimSpace(text + fmt.Sprintf(" [tipped $%.2f]", float64(tip)/100))
		}
		key := strings.ToLower(text)
		if text == "" || noiseRe.MatchString(text) || (sender != "fan" && seen[key]) {
			continue
		}
		seen[key] = true
		if sender != "fan" {
			sender = "creator"
		}
		out = append(out, chatLine{sender, text})
	}
	return out
}

func formatChat(lines []chatLine) string {
	var b strings.Builder
	for _, l := range lines {
		b.WriteString(l.Sender + ": " + l.Text + "\n")
	}
	return b.String()
}

// fanProfile is everything the CRM knows about the fan, as plain text for the prompt.
func (s *Server) fanProfile(ctx context.Context, wsID string, c *Conversation) string {
	var b strings.Builder
	line := func(k, v string) {
		if v = strings.TrimSpace(v); v != "" {
			b.WriteString("- " + k + ": " + v + "\n")
		}
	}
	line("Display name", c.FanName)
	line("Handle", c.FanHandle)
	line("Total spend", fmt.Sprintf("$%.2f", float64(c.TotalSpendCents)/100))
	line("Tags", strings.Join(c.Tags, ", "))
	l := c.Lawn
	line("Real name / nickname", l.Name)
	line("Location", strings.TrimSpace(l.Location+" "+l.Country))
	line("Age", l.Age)
	line("Work", l.Work)
	line("Birthday", l.Birthday)
	if l.Tz != "" {
		if loc, err := time.LoadLocation(l.Tz); err == nil {
			line("Fan's local time now", time.Now().In(loc).Format("Mon 3:04 PM"))
		}
	}
	line("Chatter notes", c.Notes)
	// Fanvue's own note on this fan (short timeout; skipped if Fanvue is slow).
	if token, base, _, fanExt, err := s.fanvueTarget(ctx, c.ID); err == nil {
		nctx, cancel := context.WithTimeout(ctx, 3*time.Second)
		if res, err := fanvueDo(nctx, token, "GET", base+"/chats/"+url.PathEscape(fanExt)+"/notes", nil, nil); err == nil {
			line("Fanvue note", str(res, "notes"))
		}
		cancel()
	}
	ld := s.ladder(ctx, wsID, c.ID)
	if ld.BoughtCount > 0 {
		line("PPV bought in chat", fmt.Sprintf("%d, highest $%.2f", ld.BoughtCount, float64(ld.LastBoughtCents)/100))
	} else {
		line("PPV bought in chat", "none yet")
	}
	if ld.NextCents > 0 {
		line("Next price on the ladder", fmt.Sprintf("$%.2f", float64(ld.NextCents)/100))
	}
	if len(c.Insights) > 2 { // raw Fanvue insights: spending split and subscription
		ins := string(c.Insights)
		if len(ins) > 1500 {
			ins = ins[:1500]
		}
		line("Fanvue insights (JSON)", ins)
	}
	if c.LastSeenAt != nil {
		line("Last seen", c.LastSeenAt.Format("2006-01-02 15:04"))
	}
	if c.Online {
		line("Online", "yes, right now")
	}
	return b.String()
}

// POST /w/{ws}/conversations/{id}/suggest -> {suggestions: [...]}
// replyTypes are the optional goals a chatter can pick on the 💡 button (?type=...).
var replyTypes = map[string]string{
	"casual":   "keep it casual and friendly, just keep him talking; no selling.",
	"reengage": "he went quiet; win him back with a short, curious or teasing message that is easy to answer.",
	"tip":      "clearly ask him to send a tip (use the word tip, or 'spoil me'), playful and tied to what you are talking about; never pushy.",
	"flirty":   "flirty and sexual teasing that matches his energy; build tension, stay explicit only as far as he already went.",
	"upsell":   "lead into a PPV: tease what she has for him and make him want to unlock it; do not invent a price or a link.",
}

func (s *Server) suggestReplies(w http.ResponseWriter, r *http.Request) {
	if !s.aiOn(r.Context(), currentMember(r).WorkspaceID) {
		fail(w, 403, "AI features are off for this workspace (Settings)")
		return
	}
	c, err := s.loadConv(r)
	if err != nil {
		fail(w, 404, "conversation not found")
		return
	}
	ctx := r.Context()
	chat := s.chatLines(ctx, c.ID, 30, nil)
	if len(chat) == 0 {
		fail(w, 400, "no messages to reply to yet")
		return
	}

	// Money examples: the biggest real sales in stored chats (unlocked PPV or a tip), same creator first,
	// one per fan, with the 15 messages that led up to the sale. Shows the AI what was said before a fan paid.
	var examples strings.Builder
	rows, err := s.db.Query(ctx, `SELECT conversation_id, created_at, amount FROM (
		SELECT DISTINCT ON (m.conversation_id) m.conversation_id, m.created_at,
			(m.tip_cents + CASE WHEN m.unlocked AND m.sender<>'fan' THEN m.price_cents ELSE 0 END) AS amount, v.creator_id
		FROM crm_messages m JOIN crm_conversations v ON v.id=m.conversation_id
		WHERE v.workspace_id=$1 AND v.id<>$2 AND (m.tip_cents > 0 OR (m.unlocked AND m.price_cents > 0 AND m.sender<>'fan'))
		ORDER BY m.conversation_id, amount DESC
	) x ORDER BY (creator_id=$3) DESC, amount DESC LIMIT 3`, currentMember(r).WorkspaceID, c.ID, c.CreatorID)
	if err == nil {
		type sale struct {
			conv   string
			at     time.Time
			amount int64
		}
		var sales []sale
		for rows.Next() {
			var x sale
			if rows.Scan(&x.conv, &x.at, &x.amount) == nil {
				sales = append(sales, x)
			}
		}
		rows.Close()
		used := []string{c.ID}
		for i, x := range sales {
			used = append(used, x.conv)
			if ex := s.chatLines(ctx, x.conv, 15, &x.at); len(ex) > 2 {
				fmt.Fprintf(&examples, "--- example %d: this chat made $%.2f ---\n%s", i+1, float64(x.amount)/100, formatChat(ex))
			}
		}
		// Few stored sales: fill up with chats from the top-spending fans (spend from Fanvue).
		if n := 3 - len(sales); n > 0 {
			rows, err := s.db.Query(ctx, `SELECT id, total_spend_cents FROM crm_conversations WHERE workspace_id=$1 AND NOT (id = ANY($2::uuid[]))
				AND total_spend_cents > 0 ORDER BY (creator_id=$3) DESC, total_spend_cents DESC LIMIT $4`, currentMember(r).WorkspaceID, used, c.CreatorID, n)
			if err == nil {
				type top struct {
					id    string
					spend int64
				}
				var tops []top
				for rows.Next() {
					var t top
					if rows.Scan(&t.id, &t.spend) == nil {
						tops = append(tops, t)
					}
				}
				rows.Close()
				for _, t := range tops {
					if ex := s.chatLines(ctx, t.id, 15, nil); len(ex) > 2 {
						fmt.Fprintf(&examples, "--- example: fan who spent $%.2f in total ---\n%s", float64(t.spend)/100, formatChat(ex))
					}
				}
			}
		}
	}

	creator := firstNonEmpty(c.CreatorName, "the creator")
	fan := firstNonEmpty(c.FanName, c.FanHandle, "the fan")
	system := `You help a chatter reply as ` + creator + `, an 18+ content creator, to a paying fan on a subscription site.
Write exactly like the creator writes in the chats below: mostly lowercase, short, casual texting, few or no apostrophes, pet names like bby/babe, soft emojis (💗 ✨ 💕 ☺ 😘 🥺 🤭), and usually end with a question to keep the fan talking.
Be warm and flirty and build a personal connection. Stay in character. If the fan asks if you are AI or asks something off-topic (coding, history, math), dodge playfully and steer back to him.
Never promise to meet in person or do calls. Do not invent prices or links. Do not beg for tips or repeat the same line. Build the connection first; tease paid content only when the mood is right.
Reply in the fan's language.
Return ONLY a JSON array of 3 different reply options (strings), nothing else.`
	if who := s.creatorPersona(ctx, currentMember(r).WorkspaceID, c.CreatorID).prompt(); who != "" {
		// Persona set by the team in Settings: stay true to it; its NEVER rules win over everything else.
		system += "\nWho " + creator + " is (stay true to this, never contradict it, and follow ALWAYS/NEVER strictly; they win over the style of the example chats, even if the creator wrote differently there):\n" + who
	}
	if goal := replyTypes[r.URL.Query().Get("type")]; goal != "" {
		// The chatter picked a goal on the 💡 button: it wins over "build the connection first" and "do not beg for
		// tips", but never over the meet-up, call, price and link rules.
		system += "\nThe chatter picked a goal for this reply, and it wins over the style rules above (still never promise meetups or calls, never invent prices or links). Every option MUST: " + goal
	}
	user := "What we know about this fan (use it; never mention that you have this data):\n" + s.fanProfile(ctx, currentMember(r).WorkspaceID, c) + "\n"
	if mem := s.memoryPrompt(ctx, currentMember(r).WorkspaceID, c); mem != "" {
		user += "Memory from his whole chat history:\n" + mem + "\n"
	}
	if examples.Len() > 0 {
		user += "Real chats that made money (copy this style and how the sale was set up):\n" + examples.String() + "\n"
	}
	user += "--- current chat with " + fan + " (oldest first) ---\n" + formatChat(chat) + "\nWrite 3 options for the creator's next message."
	if goal := replyTypes[r.URL.Query().Get("type")]; goal != "" {
		user += "\nIMPORTANT - each of the 3 options MUST do this: " + goal
	}

	var sugg []string
	ctx = s.withAI(ctx, "suggest", currentMember(r).WorkspaceID, c.CreatorID, c.ID, currentUser(r).ID)
	model, err := aiComplete(ctx, system, user, 0.9, func(out string) bool { sugg = parseSuggestions(out); return len(sugg) > 0 })
	if err != nil {
		log.Printf("suggest: %v", err)
		fail(w, 502, "AI is busy right now, try again in a moment")
		return
	}
	writeJSON(w, 200, map[string]any{"suggestions": sugg, "model": model})
}

// aiComplete tries each model in turn (OPENROUTER_MODEL first, then the free defaults) until ok() accepts the answer.
func aiComplete(ctx context.Context, system, user string, temp float64, ok func(string) bool) (string, error) {
	models := defaultSuggestModels
	if m := strings.TrimSpace(os.Getenv("OPENROUTER_MODEL")); m != "" {
		models = append([]string{m}, models...)
	}
	var errs []string
	for _, m := range models {
		out, err := openRouterChat(ctx, m, system, user, temp)
		if err != nil {
			errs = append(errs, err.Error())
			continue
		}
		if ok(out) {
			return m, nil
		}
		errs = append(errs, fmt.Sprintf("%s: unreadable answer %.200q", m, out))
	}
	return "", fmt.Errorf("%s", strings.Join(errs, " | "))
}

func openRouterChat(ctx context.Context, model, system, user string, temp float64) (string, error) {
	t0 := time.Now()
	var in, out int
	var cost float64
	ans, err := openRouterCall(ctx, model, system, user, temp, &in, &out, &cost)
	logAICall(ctx, model, system, user, ans, in, out, cost, time.Since(t0), err)
	return ans, err
}

func openRouterCall(ctx context.Context, model, system, user string, temp float64, tin, tout *int, cost *float64) (string, error) {
	body, _ := json.Marshal(map[string]any{
		"model":       model,
		"temperature": temp,
		"max_tokens":  2000,                              // some free models think first; a small limit cuts the answer off
		"reasoning":   map[string]bool{"enabled": false}, // thinking adds ~15s; plain replies don't need it
		"usage":       map[string]bool{"include": true},  // OpenRouter returns tokens and cost
		"messages":    []map[string]string{{"role": "system", "content": system}, {"role": "user", "content": user}},
	})
	wait := 20 * time.Second // the web proxy gives up at ~30s; a rate-limited model fails fast
	if dl, ok := ctx.Deadline(); ok && time.Until(dl) > time.Minute {
		wait = 90 * time.Second // background memory jobs send big groups of messages and can wait longer
	}
	ctx, cancel := context.WithTimeout(ctx, wait)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, "POST", "https://openrouter.ai/api/v1/chat/completions", bytes.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+os.Getenv("OPENROUTER_API_KEY"))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Title", "OmniOFM CRM")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		b, _ := io.ReadAll(io.LimitReader(res.Body, 300))
		return "", fmt.Errorf("%s: status %d %s", model, res.StatusCode, strings.Join(strings.Fields(string(b)), " "))
	}
	var j struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
		Usage struct {
			In   int     `json:"prompt_tokens"`
			Out  int     `json:"completion_tokens"`
			Cost float64 `json:"cost"`
		} `json:"usage"`
	}
	if err := json.NewDecoder(res.Body).Decode(&j); err != nil || len(j.Choices) == 0 {
		return "", fmt.Errorf("%s: bad response", model)
	}
	*tin, *tout, *cost = j.Usage.In, j.Usage.Out, j.Usage.Cost
	return j.Choices[0].Message.Content, nil
}

// parseSuggestions pulls the JSON array out of the model's answer (it may wrap it in ```json fences).
func parseSuggestions(s string) []string {
	i, k := strings.Index(s, "["), strings.LastIndex(s, "]")
	if i < 0 || k <= i {
		return nil
	}
	var arr any
	if json.Unmarshal([]byte(s[i:k+1]), &arr) != nil {
		return nil
	}
	// Models sometimes nest the list ([[...]]) or wrap items ({"text": ...}); collect every string.
	var out []string
	var walk func(v any)
	walk = func(v any) {
		switch x := v.(type) {
		case string:
			if x = strings.TrimSpace(x); x != "" && len(out) < 3 {
				out = append(out, x)
			}
		case []any:
			for _, e := range x {
				walk(e)
			}
		case map[string]any:
			for _, e := range x {
				walk(e)
			}
		}
	}
	walk(arr)
	return out
}
