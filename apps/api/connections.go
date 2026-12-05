package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

type Connection struct {
	ID           string     `json:"id"`
	Provider     string     `json:"provider"`
	AuthMethod   string     `json:"authMethod"`
	Mode         string     `json:"mode"`
	Label        string     `json:"label"`
	BaseURL      string     `json:"baseUrl"`
	Status       string     `json:"status"`
	LastError    string     `json:"lastError"`
	LastSyncedAt *time.Time `json:"lastSyncedAt"`
	Creators     int        `json:"creators"`
}

type Creator struct {
	ID          string   `json:"id"`
	Handle      string   `json:"handle"`
	DisplayName string   `json:"displayName"`
	AvatarURL   string   `json:"avatarUrl"`
	Platform    string   `json:"platform"`
	Active      bool     `json:"active"`
	Assigned    []string `json:"assignedUserIds"`
	Agency      string   `json:"agency"` // label of the connection (agency account) this creator came from
}

// ---- Settings (bot rules) ----

type WsSettings struct {
	BotEnabled       bool   `json:"botEnabled"`
	AutoSyncCreators bool   `json:"autoSyncCreators"`
	KillOnHumanReply bool   `json:"killOnHumanReply"`
	WarnOwnedMedia   bool   `json:"warnOwnedMedia"`
	EmailHandoffs    bool   `json:"emailHandoffs"`
	SpendKillEnabled bool   `json:"spendKillEnabled"`
	SpendKillDollars int64  `json:"spendKillDollars"`
	AfterPause       string `json:"afterPause"` // manual | 24h
	// AI features (reply ideas, fan memory). Off by default: when on, fan chats are sent to OpenRouter.
	AIEnabled bool `json:"aiEnabled"`
}

func defaultSettings() WsSettings {
	return WsSettings{BotEnabled: true, AutoSyncCreators: true, KillOnHumanReply: true, WarnOwnedMedia: true,
		SpendKillEnabled: true, SpendKillDollars: 500, AfterPause: "manual"}
}

func (s *Server) settings(ctx context.Context, wsID string) WsSettings {
	if st, ok := s.settingsC.get(wsID); ok {
		return st
	}
	st := defaultSettings()
	var raw []byte
	s.db.QueryRow(ctx, `SELECT settings FROM crm_workspaces WHERE id=$1`, wsID).Scan(&raw)
	json.Unmarshal(raw, &st)
	s.settingsC.set(wsID, st)
	return st
}

// GET /w/{ws}/settings
func (s *Server) getSettings(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, s.settings(r.Context(), currentMember(r).WorkspaceID))
}

// PUT /w/{ws}/settings — admin+.
func (s *Server) putSettings(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	var in WsSettings
	if err := readJSON(r, &in); err != nil || in.SpendKillDollars < 1 || in.SpendKillDollars > 1_000_000 || (in.AfterPause != "manual" && in.AfterPause != "24h") {
		fail(w, 400, "invalid settings")
		return
	}
	before := s.settings(r.Context(), m.WorkspaceID)
	s.settingsC.del(m.WorkspaceID)
	if _, err := s.db.Exec(r.Context(), `UPDATE crm_workspaces SET settings=$1::jsonb WHERE id=$2`, mustJSON(in), m.WorkspaceID); err != nil {
		serverError(w, r, err)
		return
	}
	if before.BotEnabled != in.BotEnabled {
		if err := s.chatbotCall(r.Context(), "/internal/crm/enabled", map[string]any{"crmWorkspaceId": m.WorkspaceID, "enabled": in.BotEnabled}); err != nil {
			writeJSON(w, 200, map[string]any{"ok": true, "warning": "Saved, but the chatbot could not be updated: " + err.Error()})
			return
		}
	}
	s.audit(r, &m.WorkspaceID, &u.ID, "settings.update", nil)
	writeJSON(w, 200, map[string]any{"ok": true})
}

// applyKillRules pauses automation on a conversation when its spend crosses the threshold.
func (s *Server) applyKillRules(ctx context.Context, wsID, convID string) {
	st := s.settings(ctx, wsID)
	if st.SpendKillEnabled {
		s.db.Exec(ctx, `UPDATE crm_conversations SET automation_paused=true, needs_human=true,
			pause_reason='Spend ≥ $'||$2::text WHERE id=$1 AND NOT automation_paused AND total_spend_cents >= $2*100`, convID, st.SpendKillDollars)
	}
}

// ---- Connections ----

// GET /w/{ws}/connections
func (s *Server) listConnections(w http.ResponseWriter, r *http.Request) {
	m := currentMember(r)
	rows, _ := s.db.Query(r.Context(), `
		SELECT c.id,c.provider,c.auth_method,c.mode,c.label,c.base_url,c.status,c.last_error,c.last_synced_at,
		  (SELECT count(*) FROM crm_creators x WHERE x.connection_id=c.id AND x.active)
		FROM crm_service_connections c WHERE c.workspace_id=$1 ORDER BY c.created_at`, m.WorkspaceID)
	conns, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (Connection, error) {
		var c Connection
		return c, row.Scan(&c.ID, &c.Provider, &c.AuthMethod, &c.Mode, &c.Label, &c.BaseURL, &c.Status, &c.LastError, &c.LastSyncedAt, &c.Creators)
	})
	if err != nil {
		serverError(w, r, err)
		return
	}
	writeJSON(w, 200, map[string]any{"connections": conns, "fanvueConfigured": s.cfg.FanvueClientID != "",
		"chatbotConfigured": s.cfg.ChatbotURL != "" && s.cfg.ChatbotToken != ""})
}

// POST /w/{ws}/connections/{id}/sync — admin+.
func (s *Server) syncNow(w http.ResponseWriter, r *http.Request) {
	m := currentMember(r)
	var provider string
	if err := s.db.QueryRow(r.Context(), `SELECT provider FROM crm_service_connections WHERE id=$1 AND workspace_id=$2`,
		chiParam(r, "id"), m.WorkspaceID).Scan(&provider); err != nil {
		fail(w, 404, "not found")
		return
	}
	switch provider {
	case "fanvue":
		rosterAt.Delete(chiParam(r, "id")) // manual sync also refreshes creators
		s.syncConnection(r.Context(), chiParam(r, "id"))
	case "omniofm_chatbot":
		s.provisionChatbot(r.Context(), m.WorkspaceID, chiParam(r, "id"), currentUser(r).Email)
	case "webhook_bot":
		s.testWebhookBot(r.Context(), chiParam(r, "id"))
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}

// DELETE /w/{ws}/connections/{id} — admin+. Removes creators/conversations synced through it.
func (s *Server) deleteConnection(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	var provider string
	err := s.db.QueryRow(r.Context(), `DELETE FROM crm_service_connections WHERE id=$1 AND workspace_id=$2 RETURNING provider`,
		chiParam(r, "id"), m.WorkspaceID).Scan(&provider)
	if err != nil {
		fail(w, 404, "not found")
		return
	}
	if provider == "omniofm_chatbot" {
		s.chatbotCall(r.Context(), "/internal/crm/enabled", map[string]any{"crmWorkspaceId": m.WorkspaceID, "enabled": false})
	}
	s.audit(r, &m.WorkspaceID, &u.ID, "connection.delete", map[string]any{"provider": provider})
	writeJSON(w, 200, map[string]any{"ok": true})
}

// ---- OmniOFM Chatbot (service token) ----

func (s *Server) chatbotCall(ctx context.Context, path string, body any) error {
	return s.chatbotDo(ctx, path, body, nil)
}

// chatbotDo POSTs to the Chatbot and decodes the reply into out (when not nil).
func (s *Server) chatbotDo(ctx context.Context, path string, body any, out any) error {
	if s.cfg.ChatbotURL == "" || s.cfg.ChatbotToken == "" {
		return nil // not configured: nothing to notify
	}
	var linked bool
	if m, ok := body.(map[string]any); ok {
		s.db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM crm_service_connections WHERE workspace_id=$1 AND provider='omniofm_chatbot')`, m["crmWorkspaceId"]).Scan(&linked)
		if !linked && path != "/internal/crm/provision" {
			return nil
		}
	}
	b, _ := json.Marshal(body)
	req, _ := http.NewRequestWithContext(ctx, "POST", strings.TrimRight(s.cfg.ChatbotURL, "/")+path, bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Omni-Service-Token", s.cfg.ChatbotToken)
	res, err := httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("chatbot unreachable")
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(res.Body, 4<<20))
	if res.StatusCode >= 300 {
		var e struct {
			Error string `json:"error"`
		}
		json.Unmarshal(raw, &e)
		return fmt.Errorf("chatbot: %s", firstNonEmpty(e.Error, res.Status))
	}
	if out != nil {
		return json.Unmarshal(raw, out)
	}
	return nil
}

func (s *Server) provisionChatbot(ctx context.Context, wsID, connID, ownerEmail string) error {
	err := s.chatbotCall(ctx, "/internal/crm/provision", map[string]any{"crmWorkspaceId": wsID, "entitlementCustomerId": wsID,
		"ownerEmail": ownerEmail, "enabled": s.settings(ctx, wsID).BotEnabled})
	if err != nil {
		s.db.Exec(ctx, `UPDATE crm_service_connections SET status='error', last_error=$2 WHERE id=$1`, connID, err.Error())
		return err
	}
	s.db.Exec(ctx, `UPDATE crm_service_connections SET status='connected', last_error='', last_synced_at=now() WHERE id=$1`, connID)
	return nil
}

// POST /w/{ws}/connections/chatbot — admin+. Links this workspace to OmniOFM Chatbot (owner's chatbot account by email).
func (s *Server) linkChatbot(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	if s.cfg.ChatbotURL == "" || s.cfg.ChatbotToken == "" {
		fail(w, 503, "OmniOFM Chatbot link is not configured on this server")
		return
	}
	var connID string
	err := s.db.QueryRow(r.Context(), `INSERT INTO crm_service_connections(workspace_id,provider,auth_method,label,external_id,base_url)
		VALUES ($1,'omniofm_chatbot','service_token','OmniOFM Chatbot','',$2)
		ON CONFLICT (workspace_id,provider,external_id) DO UPDATE SET base_url=$2 RETURNING id`, m.WorkspaceID, s.cfg.ChatbotURL).Scan(&connID)
	if err != nil {
		serverError(w, r, err)
		return
	}
	if err := s.provisionChatbot(r.Context(), m.WorkspaceID, connID, u.Email); err != nil {
		fail(w, 502, err.Error())
		return
	}
	s.audit(r, &m.WorkspaceID, &u.ID, "connection.chatbot", nil)
	writeJSON(w, 201, map[string]any{"id": connID})
}

// ---- External chatbot (webhook) ----

// safeURL allows only public https URLs (blocks SSRF to internal hosts).
func safeURL(raw string) error {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.Host == "" || u.User != nil {
		return fmt.Errorf("URL must be https://")
	}
	ips, err := net.LookupIP(u.Hostname())
	if err != nil || len(ips) == 0 {
		return fmt.Errorf("could not resolve host")
	}
	for _, ip := range ips {
		if ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsUnspecified() || ip.IsMulticast() {
			return fmt.Errorf("URL must be a public host")
		}
	}
	return nil
}

// POST /w/{ws}/connections/webhook {label, url, secret} — admin+.
func (s *Server) addWebhookBot(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	var in struct {
		Label  string `json:"label"`
		URL    string `json:"url"`
		Secret string `json:"secret"`
	}
	if err := readJSON(r, &in); err != nil || len(in.Label) > 80 || len(in.URL) > 500 || len(in.Secret) < 16 || len(in.Secret) > 200 {
		fail(w, 400, "label, https URL and a signing secret (16+ chars) are required")
		return
	}
	if err := safeURL(in.URL); err != nil {
		fail(w, 400, err.Error())
		return
	}
	enc, _ := s.seal.Seal(map[string]string{"secret": in.Secret})
	var id string
	err := s.db.QueryRow(r.Context(), `INSERT INTO crm_service_connections(workspace_id,provider,auth_method,label,external_id,base_url,credentials_enc)
		VALUES ($1,'webhook_bot','webhook',$2,$3,$3,$4) RETURNING id`, m.WorkspaceID, firstNonEmpty(strings.TrimSpace(in.Label), "External chatbot"), in.URL, enc).Scan(&id)
	if err != nil {
		fail(w, 409, "that bot URL is already connected")
		return
	}
	s.testWebhookBot(r.Context(), id)
	s.audit(r, &m.WorkspaceID, &u.ID, "connection.webhook", nil)
	writeJSON(w, 201, map[string]any{"id": id})
}

// testWebhookBot sends a signed ping: X-Omni-Signature: t=<unix>,v1=<hex hmac(secret, "t.body")>.
func (s *Server) testWebhookBot(ctx context.Context, id string) {
	var target string
	var enc []byte
	if s.db.QueryRow(ctx, `SELECT base_url,credentials_enc FROM crm_service_connections WHERE id=$1`, id).Scan(&target, &enc) != nil {
		return
	}
	var c map[string]string
	s.seal.Open(enc, &c)
	status, msg := "connected", ""
	if err := safeURL(target); err != nil {
		status, msg = "error", err.Error()
	} else {
		body := []byte(`{"type":"crm.ping"}`)
		ts := fmt.Sprint(time.Now().Unix())
		req, _ := http.NewRequestWithContext(ctx, "POST", target, bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Omni-Signature", fmt.Sprintf("t=%s,v1=%x", ts, hmacSHA256([]byte(c["secret"]), append([]byte(ts+"."), body...))))
		noRedirect := &http.Client{Timeout: 10 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
		res, err := noRedirect.Do(req)
		if err != nil {
			status, msg = "error", "bot did not respond"
		} else {
			res.Body.Close()
			if res.StatusCode >= 300 {
				status, msg = "error", fmt.Sprintf("bot answered %d", res.StatusCode)
			}
		}
	}
	s.db.Exec(ctx, `UPDATE crm_service_connections SET status=$2,last_error=$3,last_synced_at=now() WHERE id=$1`, id, status, msg)
}

// ---- Creators + assignments ----

// GET /w/{ws}/creators — chatters see only their assigned creators.
func (s *Server) listCreators(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	rows, _ := s.db.Query(r.Context(), `
		SELECT c.id,c.handle,c.display_name,c.avatar_url,c.platform,c.active,
		  coalesce(array_agg(a.user_id::text) FILTER (WHERE a.user_id IS NOT NULL), '{}'), coalesce(sc.label,'')
		FROM crm_creators c LEFT JOIN crm_creator_assignments a ON a.creator_id=c.id
		LEFT JOIN crm_service_connections sc ON sc.id=c.connection_id
		WHERE c.workspace_id=$1 AND ($2 OR EXISTS(SELECT 1 FROM crm_creator_assignments x WHERE x.creator_id=c.id AND x.user_id=$3))
		GROUP BY c.id, sc.label ORDER BY sc.label, c.active DESC, c.display_name`, m.WorkspaceID, roleRank[m.Role] >= roleRank["management"], u.ID)
	list, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (Creator, error) {
		var c Creator
		return c, row.Scan(&c.ID, &c.Handle, &c.DisplayName, &c.AvatarURL, &c.Platform, &c.Active, &c.Assigned, &c.Agency)
	})
	if err != nil {
		serverError(w, r, err)
		return
	}
	writeJSON(w, 200, map[string]any{"creators": list})
}

// PUT /w/{ws}/creators/{id}/assignments {userIds} — manager+.
func (s *Server) setAssignments(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	var in struct {
		UserIDs []string `json:"userIds"`
	}
	if err := readJSON(r, &in); err != nil || len(in.UserIDs) > 500 {
		fail(w, 400, "invalid request")
		return
	}
	var before []string
	var creatorName string
	err := pgx.BeginFunc(r.Context(), s.db, func(tx pgx.Tx) error {
		var ok bool
		tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM crm_creators WHERE id=$1 AND workspace_id=$2)`, chiParam(r, "id"), m.WorkspaceID).Scan(&ok)
		if !ok {
			return errNotFound
		}
		tx.QueryRow(r.Context(), `SELECT display_name FROM crm_creators WHERE id=$1`, chiParam(r, "id")).Scan(&creatorName)
		if rs, err := tx.Query(r.Context(), `SELECT user_id::text FROM crm_creator_assignments WHERE creator_id=$1`, chiParam(r, "id")); err == nil {
			for rs.Next() {
				var id string
				if rs.Scan(&id) == nil {
					before = append(before, id)
				}
			}
			rs.Close()
		}
		if _, err := tx.Exec(r.Context(), `DELETE FROM crm_creator_assignments WHERE creator_id=$1`, chiParam(r, "id")); err != nil {
			return err
		}
		// Only real members of this workspace can be assigned.
		_, err := tx.Exec(r.Context(), `INSERT INTO crm_creator_assignments(workspace_id,creator_id,user_id)
			SELECT $1,$2,user_id FROM crm_workspace_members WHERE workspace_id=$1 AND user_id::text = ANY($3)`, m.WorkspaceID, chiParam(r, "id"), in.UserIDs)
		return err
	})
	if err == errNotFound {
		fail(w, 404, "not found")
		return
	}
	if err != nil {
		serverError(w, r, err)
		return
	}
	go s.notifyAssignments(m.WorkspaceID, u.ID, creatorName, before, in.UserIDs)
	s.audit(r, &m.WorkspaceID, &u.ID, "creator.assign", map[string]any{"creatorId": chiParam(r, "id"), "count": len(in.UserIDs)})
	writeJSON(w, 200, map[string]any{"ok": true})
}

// ---- OmniOFM Chatbot: "Connect" opens the Chatbot, the user approves there, and it signs the result ----

// GET /w/{ws}/connections/chatbot/start?return=setup → {url} of the Chatbot approve page. Admin+.
func (s *Server) chatbotStart(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	if s.cfg.ChatbotWebURL == "" || s.cfg.ChatbotToken == "" {
		fail(w, 503, "OmniOFM Chatbot link is not configured on this server")
		return
	}
	returnTo := "connections"
	if r.URL.Query().Get("return") == "setup" {
		returnTo = "setup"
	}
	state := newToken()
	if _, err := s.db.Exec(r.Context(), `INSERT INTO crm_oauth_states(state,workspace_id,user_id,provider,verifier,expires_at,return_to)
		VALUES ($1,$2,$3,'chatbot','',$4,$5)`, state, m.WorkspaceID, u.ID, time.Now().Add(15*time.Minute), returnTo); err != nil {
		serverError(w, r, err)
		return
	}
	var name string
	s.db.QueryRow(r.Context(), `SELECT name FROM crm_workspaces WHERE id=$1`, m.WorkspaceID).Scan(&name)
	q := url.Values{"state": {state}, "ws": {m.WorkspaceID}, "name": {name}}
	writeJSON(w, 200, map[string]string{"url": s.cfg.ChatbotWebURL + "/crm-connect?" + q.Encode()})
}

// GET /oauth/chatbot/callback?state&chatbotWorkspaceId&sig — the Chatbot signs with the shared service token.
func (s *Server) chatbotCallback(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	var wsID, userID, slug, returnTo string
	err := s.db.QueryRow(r.Context(), `DELETE FROM crm_oauth_states o USING crm_workspaces w
		WHERE o.state=$1 AND o.provider='chatbot' AND o.expires_at > now() AND w.id=o.workspace_id
		RETURNING o.workspace_id, o.user_id, w.slug, o.return_to`, q.Get("state")).Scan(&wsID, &userID, &slug, &returnTo)
	if err != nil {
		http.Redirect(w, r, s.cfg.WebOrigin+"/crm/new?error=oauth_expired", http.StatusFound)
		return
	}
	back := s.cfg.WebOrigin + "/crm/" + slug + "/connections?"
	if returnTo == "setup" {
		back = s.cfg.WebOrigin + "/crm/new?ws=" + url.QueryEscape(slug) + "&step=1&"
	}
	botWs := q.Get("chatbotWorkspaceId")
	if q.Get("error") != "" || botWs == "" {
		http.Redirect(w, r, back+"error=chatbot_denied", http.StatusFound)
		return
	}
	want := fmt.Sprintf("%x", hmacSHA256([]byte(s.cfg.ChatbotToken), []byte(q.Get("state")+"|"+wsID+"|"+botWs)))
	if !constantEqual(q.Get("sig"), want) {
		http.Redirect(w, r, back+"error=chatbot_signature", http.StatusFound)
		return
	}
	var connID string
	err = s.db.QueryRow(r.Context(), `INSERT INTO crm_service_connections(workspace_id,provider,auth_method,label,external_id,base_url)
		VALUES ($1,'omniofm_chatbot','service_token','OmniOFM Chatbot','',$2)
		ON CONFLICT (workspace_id,provider,external_id) DO UPDATE SET base_url=$2 RETURNING id`, wsID, s.cfg.ChatbotURL).Scan(&connID)
	if err != nil {
		serverError(w, r, err)
		return
	}
	perr := s.chatbotCall(r.Context(), "/internal/crm/provision", map[string]any{"crmWorkspaceId": wsID, "entitlementCustomerId": wsID,
		"chatbotWorkspaceId": botWs, "enabled": s.settings(r.Context(), wsID).BotEnabled})
	if perr != nil {
		s.db.Exec(r.Context(), `UPDATE crm_service_connections SET status='error', last_error=$2 WHERE id=$1`, connID, perr.Error())
		http.Redirect(w, r, back+"error=chatbot_provision", http.StatusFound)
		return
	}
	s.db.Exec(r.Context(), `UPDATE crm_service_connections SET status='connected', last_error='', last_synced_at=now(), label='OmniOFM Chatbot' WHERE id=$1`, connID)
	s.audit(r, &wsID, &userID, "connection.chatbot", map[string]any{"chatbotWorkspaceId": botWs})
	http.Redirect(w, r, back+"connected=chatbot", http.StatusFound)
}
