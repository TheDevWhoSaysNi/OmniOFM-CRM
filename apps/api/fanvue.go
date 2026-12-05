package main

// Fanvue API client + OAuth (PKCE) + roster/chat sync. Mirrors OmniOFM-Chatbot packages/core/src/fanvue.ts.

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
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

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

const (
	fanvueAPI        = "https://api.fanvue.com"
	fanvueAuthURL    = "https://auth.fanvue.com/oauth2/auth"
	fanvueTokenURL   = "https://auth.fanvue.com/oauth2/token"
	fanvueAPIVersion = "2025-06-26"
	scopesCreator    = "openid offline_access offline read:self read:insights read:chat write:chat read:fan read:media write:media write:creator"
	scopesAgency     = "openid offline_access offline read:self read:agency read:creator read:insights read:chat write:chat read:fan read:media write:media write:creator"
)

var httpClient = &http.Client{Timeout: 30 * time.Second}

type fanvueCreds struct {
	AccessToken  string    `json:"accessToken"`
	RefreshToken string    `json:"refreshToken"`
	ExpiresAt    time.Time `json:"expiresAt"`
}

type obj = map[string]any

func str(m obj, keys ...string) string {
	for _, k := range keys {
		if v, ok := m[k]; ok && v != nil {
			switch x := v.(type) {
			case string:
				if x != "" {
					return x
				}
			case float64:
				return strconv.FormatFloat(x, 'f', -1, 64)
			}
		}
	}
	return ""
}

func sub(m obj, keys ...string) obj {
	for _, k := range keys {
		if v, ok := m[k].(map[string]any); ok {
			return v
		}
	}
	return obj{}
}

func num(m obj, keys ...string) float64 {
	for _, k := range keys {
		if v, ok := m[k].(float64); ok {
			return v
		}
	}
	return 0
}

func fanvueTime(m obj) time.Time {
	t, err := time.Parse(time.RFC3339, str(m, "sentAt", "sent_at", "createdAt", "created_at"))
	if err != nil {
		return time.Now()
	}
	return t
}

// fanvueDo calls the Fanvue API with retries on 429/5xx.
func fanvueDo(ctx context.Context, token, method, path string, query url.Values, body any) (obj, error) {
	u := fanvueAPI + path
	if len(query) > 0 {
		u += "?" + query.Encode()
	}
	for attempt := 0; ; attempt++ {
		var rd io.Reader
		if body != nil {
			b, _ := json.Marshal(body)
			rd = bytes.NewReader(b)
		}
		req, _ := http.NewRequestWithContext(ctx, method, u, rd)
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("X-Fanvue-API-Version", fanvueAPIVersion)
		req.Header.Set("Accept", "application/json")
		if body != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		res, err := httpClient.Do(req)
		if err != nil {
			return nil, err
		}
		data, _ := io.ReadAll(io.LimitReader(res.Body, 10<<20))
		res.Body.Close()
		if (res.StatusCode == 429 || res.StatusCode >= 502) && attempt < 4 {
			wait := time.Duration(1<<attempt) * time.Second
			if ra, _ := strconv.Atoi(res.Header.Get("Retry-After")); ra > 0 {
				wait = time.Duration(ra) * time.Second
			}
			select {
			case <-time.After(wait):
				continue
			case <-ctx.Done():
				return nil, ctx.Err()
			}
		}
		if res.StatusCode >= 300 {
			return nil, fmt.Errorf("fanvue %s %d: %.200s", path, res.StatusCode, data)
		}
		out := obj{}
		json.Unmarshal(data, &out)
		if d, ok := out["data"].(map[string]any); ok && out["uuid"] == nil {
			return d, nil
		}
		return out, nil
	}
}

func list(m obj) []obj {
	arr, _ := m["data"].([]any)
	out := make([]obj, 0, len(arr))
	for _, x := range arr {
		if o, ok := x.(map[string]any); ok {
			out = append(out, o)
		}
	}
	return out
}

func hasMore(m obj) bool { b, _ := sub(m, "pagination")["hasMore"].(bool); return b }

// ---- OAuth ----

func b64url(b []byte) string { return base64.RawURLEncoding.EncodeToString(b) }

// GET /w/{ws}/connections/fanvue/start → {url}. Admin+.
func (s *Server) fanvueStart(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	if s.cfg.FanvueClientID == "" {
		fail(w, 503, "Fanvue is not configured on this server")
		return
	}
	var kind string
	s.db.QueryRow(r.Context(), `SELECT kind FROM crm_workspaces WHERE id=$1`, m.WorkspaceID).Scan(&kind)
	state, verifier := newToken(), newToken()
	challenge := sha256.Sum256([]byte(verifier))
	s.db.Exec(r.Context(), `DELETE FROM crm_oauth_states WHERE expires_at < now()`)
	returnTo := "connections"
	if r.URL.Query().Get("return") == "setup" {
		returnTo = "setup"
	}
	if _, err := s.db.Exec(r.Context(), `INSERT INTO crm_oauth_states(state,workspace_id,user_id,provider,verifier,expires_at,return_to)
		VALUES ($1,$2,$3,'fanvue',$4,$5,$6)`, state, m.WorkspaceID, u.ID, verifier, time.Now().Add(15*time.Minute), returnTo); err != nil {
		serverError(w, r, err)
		return
	}
	scopes := scopesCreator
	if kind == "agency" {
		scopes = scopesAgency
	}
	// The Tracking links page needs this extra permission. It is opt-in because the Fanvue app must allow it first,
	// otherwise Fanvue refuses the whole connect request.
	if os.Getenv("FANVUE_TRACKING_LINKS") == "1" {
		scopes += " read:tracking_links"
	}
	q := url.Values{"client_id": {s.cfg.FanvueClientID}, "redirect_uri": {s.cfg.FanvueRedirect}, "response_type": {"code"},
		"scope": {scopes}, "state": {state}, "code_challenge": {b64url(challenge[:])}, "code_challenge_method": {"S256"}, "prompt": {"login"}}
	writeJSON(w, 200, map[string]string{"url": fanvueAuthURL + "?" + q.Encode()})
}

func (s *Server) fanvueToken(ctx context.Context, form url.Values) (*fanvueCreds, error) {
	req, _ := http.NewRequestWithContext(ctx, "POST", fanvueTokenURL, strings.NewReader(form.Encode()))
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.SetBasicAuth(s.cfg.FanvueClientID, s.cfg.FanvueSecret)
	res, err := httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	var body struct {
		AccessToken  string `json:"access_token"`
		RefreshToken string `json:"refresh_token"`
		ExpiresIn    int    `json:"expires_in"`
		Error        string `json:"error"`
	}
	json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&body)
	if res.StatusCode >= 300 || body.AccessToken == "" {
		return nil, fmt.Errorf("token exchange failed (%d %s)", res.StatusCode, body.Error)
	}
	return &fanvueCreds{AccessToken: body.AccessToken, RefreshToken: body.RefreshToken,
		ExpiresAt: time.Now().Add(time.Duration(body.ExpiresIn) * time.Second)}, nil
}

// GET /oauth/fanvue/callback — public; the single-use state binds it to a workspace + user.
func (s *Server) fanvueCallback(w http.ResponseWriter, r *http.Request) {
	var wsID, userID, verifier, slug, returnTo string
	err := s.db.QueryRow(r.Context(), `DELETE FROM crm_oauth_states o USING crm_workspaces w
		WHERE o.state=$1 AND o.provider='fanvue' AND o.expires_at > now() AND w.id=o.workspace_id
		RETURNING o.workspace_id, o.user_id, o.verifier, w.slug, o.return_to`, r.URL.Query().Get("state")).Scan(&wsID, &userID, &verifier, &slug, &returnTo)
	if err != nil {
		http.Redirect(w, r, s.cfg.WebOrigin+"/crm/new?error=oauth_expired", http.StatusFound)
		return
	}
	back := s.cfg.WebOrigin + "/crm/" + slug + "/connections"
	if returnTo == "setup" {
		back = s.cfg.WebOrigin + "/crm/new?ws=" + url.QueryEscape(slug) + "&step=1"
	}
	sep := "?"
	if strings.Contains(back, "?") {
		sep = "&"
	}
	if r.URL.Query().Get("error") != "" || r.URL.Query().Get("code") == "" {
		http.Redirect(w, r, back+sep+"error=fanvue_denied", http.StatusFound)
		return
	}
	creds, err := s.fanvueToken(r.Context(), url.Values{"grant_type": {"authorization_code"}, "code": {r.URL.Query().Get("code")},
		"redirect_uri": {s.cfg.FanvueRedirect}, "code_verifier": {verifier}})
	if err != nil {
		log.Printf("fanvue callback: %v", err)
		http.Redirect(w, r, back+sep+"error=fanvue_token", http.StatusFound)
		return
	}
	me, err := fanvueDo(r.Context(), creds.AccessToken, "GET", "/users/me", nil, nil)
	if err != nil || str(me, "uuid") == "" {
		log.Printf("fanvue /users/me: %v", err)
		http.Redirect(w, r, back+sep+"error=fanvue_profile", http.StatusFound)
		return
	}
	var kind string
	s.db.QueryRow(r.Context(), `SELECT kind FROM crm_workspaces WHERE id=$1`, wsID).Scan(&kind)
	enc, _ := s.seal.Seal(creds)
	var connID string
	err = s.db.QueryRow(r.Context(), `
		INSERT INTO crm_service_connections(workspace_id,provider,auth_method,mode,label,external_id,credentials_enc,status,last_error)
		VALUES ($1,'fanvue','oauth',$2,$3,$4,$5,'connected','')
		ON CONFLICT (workspace_id,provider,external_id) DO UPDATE SET credentials_enc=$5, label=$3, mode=$2, status='connected', last_error=''
		RETURNING id`, wsID, kind, firstNonEmpty(str(me, "displayName"), str(me, "handle")), str(me, "uuid"), enc).Scan(&connID)
	if err != nil {
		serverError(w, r, err)
		return
	}
	s.audit(r, &wsID, &userID, "connection.fanvue", map[string]any{"mode": kind})
	go s.syncConnection(context.Background(), connID)
	http.Redirect(w, r, back+sep+"connected=fanvue", http.StatusFound)
}

func firstNonEmpty(v ...string) string {
	for _, x := range v {
		if x != "" {
			return x
		}
	}
	return ""
}

// fanvueAccess returns a valid access token for a connection, refreshing if needed.
func (s *Server) fanvueAccess(ctx context.Context, connID string) (token, mode, wsID string, err error) {
	var enc []byte
	if err = s.db.QueryRow(ctx, `SELECT credentials_enc,mode,workspace_id FROM crm_service_connections WHERE id=$1 AND provider='fanvue'`, connID).
		Scan(&enc, &mode, &wsID); err != nil {
		return
	}
	var c fanvueCreds
	if err = s.seal.Open(enc, &c); err != nil {
		return
	}
	if time.Until(c.ExpiresAt) > 2*time.Minute {
		return c.AccessToken, mode, wsID, nil
	}
	nc, err := s.fanvueToken(ctx, url.Values{"grant_type": {"refresh_token"}, "refresh_token": {c.RefreshToken}})
	if err != nil {
		s.db.Exec(ctx, `UPDATE crm_service_connections SET status='error', last_error='Reconnect Fanvue: session expired' WHERE id=$1`, connID)
		return "", "", "", err
	}
	if nc.RefreshToken == "" {
		nc.RefreshToken = c.RefreshToken
	}
	enc, _ = s.seal.Seal(nc)
	s.db.Exec(ctx, `UPDATE crm_service_connections SET credentials_enc=$1 WHERE id=$2`, enc, connID)
	return nc.AccessToken, mode, wsID, nil
}

// ---- Sync ----

// rosterAt remembers when each connection's creator list was last refreshed.
var rosterAt sync.Map

// syncLoop checks every Fanvue connection for changed chats every 8s (like the Chatbot's poller);
// the creator roster is refreshed every 2 minutes. A Fanvue webhook makes it instant in production.
func (s *Server) syncLoop(ctx context.Context) {
	t := time.NewTicker(8 * time.Second)
	defer t.Stop()
	for {
		rows, err := s.db.Query(ctx, `SELECT id FROM crm_service_connections WHERE provider='fanvue' AND status<>'disabled'`)
		if err == nil {
			var ids []string
			for rows.Next() {
				var id string
				rows.Scan(&id)
				ids = append(ids, id)
			}
			rows.Close()
			for _, id := range ids {
				s.syncConnection(ctx, id)
			}
		}
		s.mirrorAllBotState(ctx)
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}

func (s *Server) syncConnection(ctx context.Context, connID string) {
	sctx, cancel := context.WithTimeout(ctx, 3*time.Minute)
	defer cancel()
	err := s.syncFanvue(sctx, connID)
	ctx = context.Background()
	if err != nil {
		log.Printf("sync %s: %v", connID, err)
		s.db.Exec(ctx, `UPDATE crm_service_connections SET status='error', last_error=$2 WHERE id=$1`, connID, truncate(err.Error(), 200))
		s.notifyConnectionBroke(ctx, connID, truncate(err.Error(), 120))
		return
	}
	s.db.Exec(ctx, `UPDATE crm_service_connections SET status='connected', last_error='', last_synced_at=now() WHERE id=$1`, connID)
}

func truncate(s string, n int) string {
	if len(s) > n {
		return s[:n]
	}
	return s
}

func (s *Server) syncFanvue(ctx context.Context, connID string) error {
	token, mode, wsID, err := s.fanvueAccess(ctx, connID)
	if err != nil {
		return err
	}
	// 1. Roster (every 2 min). With auto-sync off, only creators already in the CRM are refreshed.
	if last, ok := rosterAt.Load(connID); !ok || time.Since(last.(time.Time)) > 2*time.Minute {
		autoAdd := s.settings(ctx, wsID).AutoSyncCreators
		if mode == "agency" {
			seen := []string{}
			complete := false
			for page := 1; page <= 40; page++ {
				body, err := fanvueDo(ctx, token, "GET", "/creators", url.Values{"page": {strconv.Itoa(page)}, "size": {"50"}}, nil)
				if err != nil {
					return err
				}
				for _, c := range list(body) {
					if id := str(c, "uuid"); id != "" {
						seen = append(seen, id)
						s.upsertCreator(ctx, wsID, connID, c, autoAdd)
					}
				}
				if !hasMore(body) {
					complete = true
					break
				}
			}
			if complete {
				s.db.Exec(ctx, `UPDATE crm_creators SET active = (external_id = ANY($2)) WHERE connection_id=$1`, connID, seen)
			}
		} else {
			me, err := fanvueDo(ctx, token, "GET", "/users/me", nil, nil)
			if err != nil {
				return err
			}
			s.upsertCreator(ctx, wsID, connID, me, true)
		}
		rosterAt.Store(connID, time.Now())
	}

	// 2. Recent chats.
	var since *time.Time
	s.db.QueryRow(ctx, `SELECT last_synced_at FROM crm_service_connections WHERE id=$1`, connID).Scan(&since)
	creatorIDs, anyCreator := map[string]string{}, ""
	if rows, err := s.db.Query(ctx, `SELECT external_id,id FROM crm_creators WHERE connection_id=$1 AND active`, connID); err == nil {
		for rows.Next() {
			var ext, id string
			rows.Scan(&ext, &id)
			creatorIDs[ext], anyCreator = id, id
		}
		rows.Close()
	}
	for page := 1; page <= 5; page++ {
		q := url.Values{"page": {strconv.Itoa(page)}, "size": {"50"}}
		path := "/chats"
		if mode == "agency" {
			path = "/agencies/chats"
			q.Set("sortBy", "most_unanswered_chats")
			q.Set("sortDirection", "desc")
			if since != nil {
				q.Set("updatedAfter", since.Add(-5*time.Minute).UTC().Format(time.RFC3339))
			}
		}
		body, err := fanvueDo(ctx, token, "GET", path, q, nil)
		if err != nil {
			return err
		}
		// Whole page in one DB round trip (the DB is remote).
		batch := &pgx.Batch{}
		for _, chat := range list(body) {
			creatorExt := firstNonEmpty(str(chat, "creatorUuid"), str(sub(chat, "creator"), "uuid"))
			creatorID := creatorIDs[creatorExt]
			if creatorExt == "" {
				creatorID = anyCreator
			}
			if args := chatArgs(wsID, creatorID, chat); creatorID != "" && args != nil {
				batch.Queue(upsertChatSQL, args...)
			}
		}
		if batch.Len() > 0 {
			br := s.db.SendBatch(ctx, batch)
			for i := 0; i < batch.Len(); i++ {
				var convID string
				if br.QueryRow().Scan(&convID) == nil {
					s.hub.publish(wsID, event{Type: "conversation", ID: convID})
				}
			}
			if err := br.Close(); err != nil {
				return err
			}
		}
		if !hasMore(body) {
			break
		}
	}
	s.refreshSpend(ctx, connID, token, mode)
	return nil
}

var spendAt sync.Map

// refreshSpend pulls each fan's lifetime spend from Fanvue fan insights (20 fans per call), oldest-refreshed first.
// Best effort: a failure (for example a connection without the read:insights scope) never breaks the chat sync.
func (s *Server) refreshSpend(ctx context.Context, connID, token, mode string) {
	if last, ok := spendAt.Load(connID); ok && time.Since(last.(time.Time)) < 3*time.Minute {
		return
	}
	spendAt.Store(connID, time.Now())
	rows, err := s.db.Query(ctx, `SELECT v.id::text, v.fan_external_id, c.external_id FROM crm_conversations v
		JOIN crm_creators c ON c.id=v.creator_id
		WHERE c.connection_id=$1 AND c.active AND (v.spend_synced_at IS NULL OR v.spend_synced_at < now() - interval '1 hour')
		ORDER BY v.spend_synced_at NULLS FIRST, v.last_message_at DESC NULLS LAST LIMIT 100`, connID)
	if err != nil {
		return
	}
	type fan struct{ conv, ext string }
	byCreator := map[string][]fan{}
	for rows.Next() {
		var conv, ext, creator string
		if rows.Scan(&conv, &ext, &creator) == nil {
			byCreator[creator] = append(byCreator[creator], fan{conv, ext})
		}
	}
	rows.Close()
	for creator, fans := range byCreator {
		base := ""
		if mode == "agency" {
			base = "/creators/" + url.PathEscape(creator)
		}
		for i := 0; i < len(fans); i += 20 {
			chunk := fans[i:min(i+20, len(fans))]
			ids := make([]string, len(chunk))
			for j, f := range chunk {
				ids[j] = f.ext
			}
			res, err := fanvueDo(ctx, token, "GET", base+"/insights/fans", url.Values{"fanUuids": {strings.Join(ids, ",")}}, nil)
			if err != nil {
				log.Printf("spend %s: %v", connID, err)
				return
			}
			results := sub(res, "results")
			batch := &pgx.Batch{}
			for _, f := range chunk {
				if r, ok := results[f.ext].(map[string]any); ok {
					cents := int64(num(sub(sub(r, "spending"), "total"), "total"))
					batch.Queue(`UPDATE crm_conversations SET total_spend_cents=$2, fan_insights=$3::jsonb, spend_synced_at=now() WHERE id=$1`, f.conv, cents, jsonText(r))
				} else {
					batch.Queue(`UPDATE crm_conversations SET spend_synced_at=now() WHERE id=$1`, f.conv)
				}
			}
			if err := s.db.SendBatch(ctx, batch).Close(); err != nil {
				log.Printf("spend save %s: %v", connID, err)
			}
		}
	}
}

func (s *Server) upsertCreator(ctx context.Context, wsID, connID string, c obj, allowNew bool) {
	avatar := firstNonEmpty(str(c, "avatarUrl", "avatar_url"), str(sub(c, "avatar"), "url"))
	if !allowNew {
		s.db.Exec(ctx, `UPDATE crm_creators SET handle=$3, display_name=$4, avatar_url=$5, active=true WHERE workspace_id=$1 AND external_id=$2`,
			wsID, str(c, "uuid"), str(c, "handle"), firstNonEmpty(str(c, "displayName", "display_name"), str(c, "handle")), avatar)
		return
	}
	s.db.Exec(ctx, `INSERT INTO crm_creators(workspace_id,connection_id,external_id,handle,display_name,avatar_url)
		VALUES ($1,$2,$3,$4,$5,$6)
		ON CONFLICT (workspace_id,platform,external_id) DO UPDATE SET handle=$4, display_name=$5, avatar_url=$6, connection_id=$2, active=true`,
		wsID, connID, str(c, "uuid"), str(c, "handle"), firstNonEmpty(str(c, "displayName", "display_name"), str(c, "handle")), avatar)
}

const upsertChatSQL = `INSERT INTO crm_conversations(workspace_id,creator_id,fan_external_id,fan_handle,fan_name,fan_avatar_url,
		last_message_text,last_message_at,last_sender,unread,needs_human,fan_online,fan_last_seen_at,fan_top_spender)
	VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
	ON CONFLICT (creator_id,fan_external_id) DO UPDATE SET fan_handle=$4, fan_name=$5, fan_avatar_url=$6,
		fan_online=$12, fan_last_seen_at=coalesce($13, crm_conversations.fan_last_seen_at), fan_top_spender=$14,
		last_message_text=$7, last_message_at=$8,
		last_sender = CASE
			WHEN crm_conversations.last_sender='chatter' AND $9<>'fan' AND crm_conversations.last_message_at IS NOT NULL
			     AND abs(extract(epoch FROM crm_conversations.last_message_at - $8)) < 15
			THEN 'chatter' ELSE $9 END,
		unread = CASE
			WHEN crm_conversations.last_sender='chatter' AND $9<>'fan' AND crm_conversations.last_message_at IS NOT NULL
			     AND abs(extract(epoch FROM crm_conversations.last_message_at - $8)) < 15
			THEN 0 ELSE $10 END,
		needs_human = CASE
			WHEN crm_conversations.last_sender='chatter' AND $9<>'fan' AND crm_conversations.last_message_at IS NOT NULL
			     AND abs(extract(epoch FROM crm_conversations.last_message_at - $8)) < 15
			THEN false ELSE $11 END
	WHERE crm_conversations.last_message_at IS DISTINCT FROM $8
		OR crm_conversations.fan_online IS DISTINCT FROM $12 OR crm_conversations.fan_top_spender IS DISTINCT FROM $14
	RETURNING id`

// chatArgs maps a Fanvue chat object to upsertChatSQL params (nil if it has no fan).
func chatArgs(wsID, creatorID string, chat obj) []any {
	fan := sub(chat, "user", "fan")
	if str(fan, "uuid") == "" {
		return nil
	}
	last := sub(chat, "lastMessage")
	sender := ""
	switch {
	case str(last, "senderRole") == "FAN":
		sender = "fan"
	case len(last) > 0:
		sender = "creator"
	}
	// Chats with no messages yet (new subscribers) have no lastMessage: use the chat's own times, no text.
	text := str(last, "text")
	if text == "" && len(last) > 0 {
		text = "[media]"
	}
	at, err := time.Parse(time.RFC3339, firstNonEmpty(str(last, "sentAt", "createdAt"), str(chat, "lastMessageAt", "createdAt")))
	if err != nil {
		at = time.Now()
	}
	return []any{wsID, creatorID, str(fan, "uuid"), str(fan, "handle"), firstNonEmpty(str(fan, "displayName", "display_name"), str(fan, "handle")),
		firstNonEmpty(str(fan, "avatarUrl", "avatar_url"), str(sub(fan, "avatar"), "url")),
		truncate(text, 500), at, sender,
		int(num(chat, "unreadMessagesCount", "unreadCount", "unread")), sender == "fan",
		chat["online"] == true, timeOrNil(str(chat, "lastSeenAt")), fan["isTopSpender"] == true}
}

// timeOrNil parses an RFC3339 time, or returns nil when empty/invalid.
func timeOrNil(v string) *time.Time {
	t, err := time.Parse(time.RFC3339, v)
	if err != nil {
		return nil
	}
	return &t
}

func (s *Server) upsertChat(ctx context.Context, wsID, creatorID string, chat obj) {
	args := chatArgs(wsID, creatorID, chat)
	if args == nil {
		return
	}
	var convID string
	if s.db.QueryRow(ctx, upsertChatSQL, args...).Scan(&convID) == nil {
		s.hub.publish(wsID, event{Type: "conversation", ID: convID})
	}
}

// fetchMessages pulls the latest messages for a conversation from Fanvue and stores new ones.
func (s *Server) fetchMessages(ctx context.Context, convID string) error {
	_, err := s.fetchMessagesPage(ctx, convID, 1)
	return err
}

// fetchMessagesPage stores one page (50, newest first) of a chat's Fanvue messages. more = Fanvue has older pages.
func (s *Server) fetchMessagesPage(ctx context.Context, convID string, page int) (more bool, err error) {
	var connID, creatorExt, fanExt, wsID string
	if err := s.db.QueryRow(ctx, `SELECT c.connection_id,c.external_id,v.fan_external_id,v.workspace_id FROM crm_conversations v
		JOIN crm_creators c ON c.id=v.creator_id WHERE v.id=$1`, convID).Scan(&connID, &creatorExt, &fanExt, &wsID); err != nil {
		return false, err
	}
	token, mode, _, err := s.fanvueAccess(ctx, connID)
	if err != nil {
		return false, err
	}
	path := "/chats/" + url.PathEscape(fanExt) + "/messages"
	if mode == "agency" {
		path = "/creators/" + url.PathEscape(creatorExt) + "/chats/" + url.PathEscape(fanExt) + "/messages"
	}
	body, err := fanvueDo(ctx, token, "GET", path, url.Values{"page": {strconv.Itoa(page)}, "size": {"50"}, "markAsRead": {"false"}}, nil)
	if err != nil {
		return false, err
	}
	more = hasMore(body)
	batch := &pgx.Batch{}
	for _, m := range list(body) {
		sender := "creator"
		if str(m, "senderRole") == "FAN" || str(sub(m, "sender"), "uuid") == fanExt || str(m, "senderUuid") == fanExt {
			sender = "fan"
		} else if b, _ := m["isAutomated"].(bool); b || strings.HasPrefix(str(m, "messageType", "message_type", "type"), "AUTOMATED") {
			sender = "bot"
		}
		tip := int64(num(sub(m, "tip"), "price", "amount"))
		mediaIDs := []string{}
		if arr, ok := m["mediaUuids"].([]any); ok {
			for _, x := range arr {
				if id, _ := x.(string); uuidRe.MatchString(id) && len(mediaIDs) < 20 {
					mediaIDs = append(mediaIDs, id)
				}
			}
		}
		mediaType := ""
		if b, _ := m["hasMedia"].(bool); b || len(mediaIDs) > 0 {
			mediaType = firstNonEmpty(str(m, "mediaType"), "media")
		}
		gif := str(sub(m, "gif"), "url")
		if !strings.HasPrefix(gif, "https://") {
			gif = ""
		}
		price := int64(num(sub(sub(m, "pricing"), "USD"), "price"))
		unlocked := str(m, "purchasedAt") != ""
		fanRead, _ := m["isRead"].(bool) // Fanvue: the recipient read this message (only meaningful on our outbound messages)
		// Fanvue is the source of truth: refresh media/unlock state on every fetch. A message never goes back to unread.
		batch.Queue(`INSERT INTO crm_messages(workspace_id,conversation_id,external_id,sender,text,tip_cents,price_cents,media_uuids,media_type,gif_url,unlocked,created_at,fan_read)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
			ON CONFLICT (conversation_id,external_id) DO UPDATE SET media_uuids=$8, media_type=$9, gif_url=$10, unlocked=$11, price_cents=$7,
			  fan_read=crm_messages.fan_read OR $13,
			  text=CASE WHEN crm_messages.text='[media]' THEN $5 ELSE crm_messages.text END`,
			wsID, convID, str(m, "uuid"), sender, str(m, "text"), tip, price, mediaIDs, mediaType, gif, unlocked, fanvueTime(m), fanRead)
	}
	if batch.Len() == 0 {
		return false, nil
	}
	if err := s.db.SendBatch(ctx, batch).Close(); err != nil {
		return more, err
	}
	s.db.Exec(ctx, `UPDATE crm_conversations v SET
		last_message_text = CASE WHEN m.text <> '' THEN left(m.text, 500) ELSE '[media]' END,
		last_message_at = m.created_at,
		last_sender = m.sender
	FROM (
		SELECT text, created_at, sender FROM crm_messages
		WHERE conversation_id = $1 ORDER BY created_at DESC LIMIT 1
	) m
	WHERE v.id = $1 AND (v.last_message_at IS NULL OR m.created_at > v.last_message_at)`, convID)
	return more, nil
}

var uuidRe = regexp.MustCompile(`^[0-9a-fA-F-]{36}$`)

type MediaItem struct {
	ID    string `json:"id"`
	Type  string `json:"type"`
	Thumb string `json:"thumb"`
	Main  string `json:"main"`
}

// GET /w/{ws}/conversations/{id}/messages/{mid}/media — fresh Fanvue links for one message's media (cached 2 min).
func (s *Server) messageMedia(w http.ResponseWriter, r *http.Request) {
	c, err := s.loadConv(r)
	if err != nil {
		fail(w, 404, "not found")
		return
	}
	var connID, creatorExt, fanExt, msgExt string
	var ids []string
	err = s.db.QueryRow(r.Context(), `SELECT cr.connection_id, cr.external_id, v.fan_external_id, m.external_id, m.media_uuids
		FROM crm_messages m JOIN crm_conversations v ON v.id=m.conversation_id JOIN crm_creators cr ON cr.id=v.creator_id
		WHERE m.id::text=$1 AND m.conversation_id=$2`, chiParam(r, "mid"), c.ID).Scan(&connID, &creatorExt, &fanExt, &msgExt, &ids)
	if err != nil || len(ids) == 0 {
		fail(w, 404, "not found")
		return
	}
	key := msgExt + "|" + strings.Join(ids, ",")
	if items, ok := s.mediaC.get(key); ok {
		writeJSON(w, 200, map[string]any{"items": items})
		return
	}
	token, _, _, err := s.fanvueAccess(r.Context(), connID)
	if err != nil {
		fail(w, 502, "Fanvue is not reachable")
		return
	}
	body, err := fanvueDo(r.Context(), token, "GET", "/creators/"+url.PathEscape(creatorExt)+"/chats/"+url.PathEscape(fanExt)+"/messages/"+url.PathEscape(msgExt)+"/media",
		url.Values{"mediaUuids": {strings.Join(ids, ",")}, "variants": {"thumbnail,thumbnail_gallery,main,blurred"}}, nil)
	if err != nil {
		fail(w, 502, "could not load media from Fanvue")
		return
	}
	results := sub(body, "results")
	items := make([]MediaItem, 0, len(ids))
	for _, id := range ids {
		res := sub(results, id)
		pick := func(t string) obj {
			arr, _ := res["variants"].([]any)
			for _, v := range arr {
				if o, ok := v.(map[string]any); ok && str(o, "variantType") == t {
					return o
				}
			}
			return obj{}
		}
		thumb := firstNonEmpty(str(pick("thumbnail"), "url"), str(pick("thumbnail_gallery"), "url"), str(pick("blurred"), "url"))
		items = append(items, MediaItem{ID: id, Type: firstNonEmpty(str(res, "mediaType"), "image"), Thumb: thumb, Main: str(pick("main"), "url")})
	}
	s.mediaC.set(key, items)
	writeJSON(w, 200, map[string]any{"items": items})
}

// sendFanvue sends a text message as the creator.
func (s *Server) sendFanvue(ctx context.Context, convID, text string) (string, error) {
	return s.sendFanvueMedia(ctx, convID, text, nil, nil, 0, nil)
}

// sendFanvueMedia sends text and, optionally, vault assets (with optional PPV price in cents) or a GIF.
func (s *Server) sendFanvueMedia(ctx context.Context, convID, text string, assetIDs, fvIDs []string, priceCents int64, gif *GifItem) (string, error) {
	token, base, creatorID, fanExt, err := s.fanvueTarget(ctx, convID)
	if err != nil {
		return "", err
	}
	body := map[string]any{}
	if text != "" {
		body["text"] = text
	}
	if gif != nil {
		body["gif"] = gif
	}
	if len(assetIDs) > 0 || len(fvIDs) > 0 {
		uuids := make([]string, 0, len(assetIDs)+len(fvIDs))
		uuids = append(uuids, fvIDs...) // already in Fanvue (creator's own vault or a fresh upload)
		for _, id := range assetIDs {
			media, err := s.fanvueMediaFor(ctx, token, base, creatorID, id)
			if err != nil {
				return "", err
			}
			uuids = append(uuids, media)
		}
		body["mediaUuids"] = uuids
		if priceCents > 0 {
			body["price"] = priceCents
		}
	}
	res, err := fanvueDo(ctx, token, "POST", base+"/chats/"+url.PathEscape(fanExt)+"/message", nil, body)
	if err != nil && gif != nil && len(assetIDs) == 0 && len(fvIDs) == 0 {
		// Fanvue rejects `gif` blocks from non-whitelisted CDN providers/dimensions; fall back to uploading the GIF natively.
		if mediaUUID, upErr := uploadRemoteGif(ctx, token, base, gif.URL); upErr == nil {
			delete(body, "gif")
			body["mediaUuids"] = []string{mediaUUID}
			res, err = fanvueDo(ctx, token, "POST", base+"/chats/"+url.PathEscape(fanExt)+"/message", nil, body)
		} else {
			log.Printf("gif fallback upload: %v", upErr)
		}
	}
	if err != nil {
		return "", err
	}
	return firstNonEmpty(str(res, "uuid", "messageUuid"), newToken()), nil
}

func uploadRemoteGif(ctx context.Context, token, base, gifURL string) (string, error) {
	cctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(cctx, "GET", gifURL, nil)
	if err != nil {
		return "", err
	}
	res, err := httpClient.Do(req)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return "", fmt.Errorf("gif fetch failed (%d)", res.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, 10*1024*1024+1))
	if err != nil {
		return "", err
	}
	if len(data) == 0 || len(data) > 10*1024*1024 {
		return "", errors.New("gif size out of bounds")
	}
	ext := "gif"
	if strings.Contains(strings.ToLower(res.Header.Get("Content-Type")), "webp") || strings.Contains(strings.ToLower(gifURL), ".webp") {
		ext = "webp"
	}
	return uploadFanvueMediaBytes(ctx, token, base, fmt.Sprintf("gif-%d.%s", time.Now().UnixMilli(), ext), "image", data)
}

// POST /webhooks/fanvue — X-Fanvue-Signature: t=<unix>,v0=<hex hmac of "t.body">.
func (s *Server) fanvueWebhook(w http.ResponseWriter, r *http.Request) {
	raw, err := io.ReadAll(r.Body)
	if err != nil {
		fail(w, 400, "bad body")
		return
	}
	var ev obj
	json.Unmarshal(raw, &ev)
	if str(ev, "type") == "fanvue.webhook.verification" {
		w.WriteHeader(200)
		return
	}
	if s.cfg.FanvueWebhookSecret == "" || !verifyFanvueSig(raw, r.Header.Get("X-Fanvue-Signature"), s.cfg.FanvueWebhookSecret) {
		fail(w, 401, "bad signature")
		return
	}
	typ := str(ev, "type")
	if typ == "creator.message.read_by_fan" {
		s.fanReadReceipt(r.Context(), ev)
		w.WriteHeader(200)
		return
	}
	if typ != "creator.message.received" && typ != "creator.message.sent" {
		w.WriteHeader(200)
		return
	}
	if tag, _ := s.db.Exec(r.Context(), `INSERT INTO crm_webhook_events(event_id) VALUES ($1) ON CONFLICT DO NOTHING`, "fanvue:"+str(ev, "id")); tag.RowsAffected() == 0 {
		w.WriteHeader(200)
		return
	}
	d := sub(ev, "data")
	creatorExt, fan := str(sub(d, "creator"), "uuid"), sub(d, "fan")
	rows, _ := s.db.Query(r.Context(), `SELECT id,workspace_id FROM crm_creators WHERE external_id=$1 AND active`, creatorExt)
	type cr struct{ id, ws string }
	var crs []cr
	for rows.Next() {
		var c cr
		rows.Scan(&c.id, &c.ws)
		crs = append(crs, c)
	}
	rows.Close()
	sender := "creator"
	if typ == "creator.message.received" {
		sender = "fan"
	} else if b, _ := d["is_automated"].(bool); b || strings.HasPrefix(str(d, "message_type"), "AUTOMATED_") {
		sender = "bot"
	}
	text := firstNonEmpty(str(d, "text"), "[media]")
	for _, c := range crs {
		chat := obj{"user": obj{"uuid": str(fan, "uuid"), "handle": str(fan, "handle"), "displayName": str(fan, "display_name")},
			"lastMessage": obj{"text": text, "senderRole": map[bool]string{true: "FAN", false: "CREATOR"}[sender == "fan"], "createdAt": str(d, "created_at")}}
		s.upsertChat(r.Context(), c.ws, c.id, chat)
		var convID string
		s.db.QueryRow(r.Context(), `SELECT id FROM crm_conversations WHERE creator_id=$1 AND fan_external_id=$2`, c.id, str(fan, "uuid")).Scan(&convID)
		if convID == "" {
			continue
		}
		tip := int64(num(sub(d, "tip"), "price"))
		s.db.Exec(r.Context(), `INSERT INTO crm_messages(workspace_id,conversation_id,external_id,sender,text,tip_cents,created_at)
			VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`, c.ws, convID, str(d, "uuid"), sender, text, tip, fanvueTime(d))
		if tip > 0 {
			s.db.Exec(r.Context(), `UPDATE crm_conversations SET total_spend_cents=total_spend_cents+$2 WHERE id=$1`, convID, tip)
		}
		if sender == "fan" {
			s.applyKillRules(r.Context(), c.ws, convID)
		}
		s.hub.publish(c.ws, event{Type: "message", ID: convID})
	}
	w.WriteHeader(200)
}

// fanReadReceipt: the fan read our messages (creator.message.read_by_fan). Marks every outbound message up to read_at as read,
// so the QC dashboard knows exactly when a new subscriber viewed the welcome message.
func (s *Server) fanReadReceipt(ctx context.Context, ev obj) {
	d := sub(ev, "data")
	creatorExt, fanExt := str(sub(d, "creator"), "uuid"), str(sub(d, "fan"), "uuid")
	if creatorExt == "" || fanExt == "" {
		return
	}
	readAt := time.Now()
	if t, err := time.Parse(time.RFC3339, str(d, "read_at")); err == nil {
		readAt = t
	}
	rows, err := s.db.Query(ctx, `UPDATE crm_messages x SET fan_read=true
		FROM crm_conversations v JOIN crm_creators c ON c.id=v.creator_id
		WHERE x.conversation_id=v.id AND c.external_id=$1 AND v.fan_external_id=$2
		  AND x.sender<>'fan' AND NOT x.fan_read AND x.created_at <= $3
		RETURNING v.id::text, v.workspace_id::text`, creatorExt, fanExt, readAt.Add(5*time.Second))
	if err != nil {
		return
	}
	seen := map[string]bool{}
	for rows.Next() {
		var conv, ws string
		if rows.Scan(&conv, &ws) == nil && !seen[conv] {
			seen[conv] = true
			s.hub.publish(ws, event{Type: "conversation", ID: conv})
		}
	}
	rows.Close()
}

func verifyFanvueSig(raw []byte, header, secret string) bool {
	var ts string
	var macs []string
	for _, f := range strings.Split(header, ",") {
		k, v, _ := strings.Cut(strings.TrimSpace(f), "=")
		if k == "t" {
			ts = v
		} else if k == "v0" {
			macs = append(macs, v)
		}
	}
	sec, err := strconv.ParseInt(ts, 10, 64)
	if err != nil || len(macs) == 0 || absDur(time.Since(time.Unix(sec, 0))) > 5*time.Minute {
		return false
	}
	want := fmt.Sprintf("%x", hmacSHA256([]byte(secret), []byte(ts+"."+string(raw))))
	for _, m := range macs {
		if constantEqual(m, want) {
			return true
		}
	}
	return false
}

func absDur(d time.Duration) time.Duration {
	if d < 0 {
		return -d
	}
	return d
}

var errNotFound = errors.New("not found")

// chiParam is a tiny helper for readability.
func chiParam(r *http.Request, k string) string { return chi.URLParam(r, k) }

// jsonText encodes v as a JSON string (the DB pooler can't infer jsonb params from Go maps).
func jsonText(v any) string {
	b, err := json.Marshal(v)
	if err != nil {
		return "{}"
	}
	return string(b)
}

// GET /w/{ws}/conversations/{id}/extras — Infloww-style extras for the fan panel:
// spending power (rank among this workspace's paying fans) and subscription price/tier from Fanvue (one call, on demand).
func (s *Server) fanExtras(w http.ResponseWriter, r *http.Request) {
	c, err := s.loadConv(r)
	if err != nil {
		fail(w, 404, "not found")
		return
	}
	out := map[string]any{"spendTopPct": nil, "subscription": nil}
	if c.TotalSpendCents > 0 {
		var higher, payers int
		s.db.QueryRow(r.Context(), `SELECT count(*) FILTER (WHERE total_spend_cents > $2), count(*) FILTER (WHERE total_spend_cents > 0)
			FROM crm_conversations WHERE workspace_id=$1`, currentMember(r).WorkspaceID, c.TotalSpendCents).Scan(&higher, &payers)
		if payers > 0 {
			out["spendTopPct"] = max(1, (higher+1)*100/payers)
		}
	}
	var connID, creatorExt, fanExt string
	if s.db.QueryRow(r.Context(), `SELECT cr.connection_id, cr.external_id, v.fan_external_id FROM crm_conversations v
		JOIN crm_creators cr ON cr.id=v.creator_id WHERE v.id=$1`, c.ID).Scan(&connID, &creatorExt, &fanExt) == nil {
		if token, mode, _, err := s.fanvueAccess(r.Context(), connID); err == nil {
			path := "/subscribers/" + url.PathEscape(fanExt)
			if mode == "agency" {
				path = "/creators/" + url.PathEscape(creatorExt) + path
			}
			// A 404 just means the fan is not a subscriber; leave subscription empty.
			if body, err := fanvueDo(r.Context(), token, "GET", path, nil, nil); err == nil {
				if sub := sub(body, "subscription"); len(sub) > 0 {
					out["subscription"] = map[string]any{
						"status": str(sub, "status"), "priceCents": num(sub, "price"), "paidCents": num(sub, "amountPaid"),
						"intervalMonths": num(sub, "intervalMonths"),
					}
				}
			}
		}
	}
	writeJSON(w, 200, out)
}
