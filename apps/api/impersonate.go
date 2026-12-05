package main

import (
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
)

const (
	adminCookie = "crm_admin_session" // the real admin session, parked while "viewing as"
	impTTL      = time.Hour
)

func (s *Server) setAdminCookie(w http.ResponseWriter, value string, maxAge int) {
	http.SetCookie(w, &http.Cookie{
		Name: adminCookie, Value: value, Path: "/", MaxAge: maxAge,
		HttpOnly: true, Secure: s.cfg.CookieSecure, SameSite: http.SameSiteLaxMode,
	})
}

// Never allowed while viewing as someone, even with edit access.
var impBlocked = []string{"/me/", "/auth/", "/members", "/invites", "/connections", "/settings", "/workspaces"}

// impersonationGuard blocks account-level changes while logged in as someone else.
func impersonationGuard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u := currentUser(r)
		if u.ImpBy != "" && r.Method != http.MethodGet && r.Method != http.MethodHead && r.Method != http.MethodOptions &&
			!strings.HasSuffix(r.URL.Path, "/auth/impersonate/exit") {
			for _, p := range impBlocked {
				if strings.Contains(r.URL.Path, p) {
					fail(w, 403, "Not allowed while logged in as another member. Exit first.")
					return
				}
			}
		}
		next.ServeHTTP(w, r)
	})
}

// POST /w/{ws}/members/{userId}/impersonate — admin+, only members ranked below you.
// The session lasts one hour and is audited.
func (s *Server) impersonate(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	target := chi.URLParam(r, "userId")
	if u.ImpBy != "" {
		fail(w, 403, "exit the current view first")
		return
	}
	cur, err := s.memberRole(r, m.WorkspaceID, target)
	if err != nil {
		fail(w, 404, "not found")
		return
	}
	if target == u.ID || roleRank[m.Role] <= roleRank[cur] {
		fail(w, 403, "you can only view as members ranked below you")
		return
	}
	c, err := r.Cookie(sessionCookie)
	if err != nil {
		fail(w, 401, "not signed in")
		return
	}
	token := newToken()
	if _, err := s.db.Exec(r.Context(), `INSERT INTO crm_sessions(user_id,token_hash,expires_at,impersonator_id) VALUES ($1,$2,$3,$4)`,
		target, hashToken(token), time.Now().Add(impTTL), u.ID); err != nil {
		serverError(w, r, err)
		return
	}
	s.audit(r, &m.WorkspaceID, &u.ID, "member.impersonate", map[string]any{"userId": target})
	go s.notify(m.WorkspaceID, target, "impersonation", displayName(u.Name, u.Email)+" viewed the CRM as you", "Security notice: a manager used \"view as\" on your account.", "")
	s.setAdminCookie(w, c.Value, int(impTTL.Seconds()))
	s.setCookie(w, token, int(impTTL.Seconds()))
	writeJSON(w, 200, map[string]any{"ok": true})
}

// POST /auth/impersonate/exit — drop the "view as" session and restore the admin's own.
func (s *Server) exitImpersonation(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	if u.ImpBy == "" {
		fail(w, 400, "not viewing as anyone")
		return
	}
	if c, err := r.Cookie(sessionCookie); err == nil {
		s.sessions.del(string(hashToken(c.Value)))
		s.db.Exec(r.Context(), `DELETE FROM crm_sessions WHERE token_hash=$1`, hashToken(c.Value))
	}
	s.setAdminCookie(w, "", -1)
	// Only restore the parked session if it really belongs to the admin who started this view.
	if a, err := r.Cookie(adminCookie); err == nil && a.Value != "" {
		var ok bool
		s.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM crm_sessions WHERE token_hash=$1 AND user_id=$2 AND expires_at>now())`,
			hashToken(a.Value), u.ImpBy).Scan(&ok)
		if ok {
			s.setCookie(w, a.Value, int(sessionTTL.Seconds()))
			writeJSON(w, 200, map[string]any{"ok": true})
			return
		}
	}
	s.setCookie(w, "", -1) // parked session gone: sign in again
	writeJSON(w, 200, map[string]any{"ok": true, "signedOut": true})
}
