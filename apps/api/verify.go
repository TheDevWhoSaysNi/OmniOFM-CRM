package main

import (
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
)

const verifyTTL = 48 * time.Hour

// sendVerification emails a one-time link that marks the user's email as verified. Max one per minute per user.
func (s *Server) sendVerification(r *http.Request, userID, name, email string) {
	var sinceLast int
	s.db.QueryRow(r.Context(), `SELECT coalesce(min(extract(epoch from now()-created_at))::int, 99999)
		FROM crm_email_verifications WHERE user_id=$1`, userID).Scan(&sinceLast)
	if sinceLast < 60 {
		return
	}
	token := newToken()
	s.db.Exec(r.Context(), `DELETE FROM crm_email_verifications WHERE expires_at < now()`)
	if _, err := s.db.Exec(r.Context(), `INSERT INTO crm_email_verifications(token_hash,user_id,expires_at) VALUES ($1,$2,$3)`,
		hashToken(token), userID, time.Now().Add(verifyTTL)); err != nil {
		return
	}
	s.notifyMail(email, "Verify your email for OmniOFM CRM", "Hi "+displayName(name, email)+",\r\n\r\n"+
		"Welcome to OmniOFM CRM. Confirm that this is your email address (the link works for 48 hours):\r\n"+
		s.cfg.WebOrigin+"/verify-email?token="+token+"\r\n\r\n"+
		"If you didn't create this account, you can ignore this email.")
}

// POST /api/crm/auth/verify/send — signed in; sends a fresh link to the user's own email.
func (s *Server) resendVerification(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	if !u.Verified {
		s.sendVerification(r, u.ID, u.Name, u.Email)
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}

// POST /api/crm/auth/verify {token} — public; single use.
func (s *Server) verifyEmail(w http.ResponseWriter, r *http.Request) {
	var in struct{ Token string }
	if err := readJSON(r, &in); err != nil || in.Token == "" {
		fail(w, 400, "invalid request")
		return
	}
	var userID string
	err := s.db.QueryRow(r.Context(), `DELETE FROM crm_email_verifications WHERE token_hash=$1 AND expires_at > now() RETURNING user_id`,
		hashToken(in.Token)).Scan(&userID)
	if errors.Is(err, pgx.ErrNoRows) {
		fail(w, 400, "This link is invalid or has expired. Sign in and ask for a new one.")
		return
	}
	if err != nil {
		serverError(w, r, err)
		return
	}
	s.db.Exec(r.Context(), `UPDATE crm_users SET email_verified=true WHERE id=$1`, userID)
	s.db.Exec(r.Context(), `DELETE FROM crm_email_verifications WHERE user_id=$1`, userID)
	s.sessions.clear() // cached sessions still say "not verified"
	s.audit(r, nil, &userID, "auth.email_verified", nil)
	writeJSON(w, 200, map[string]any{"ok": true})
}
