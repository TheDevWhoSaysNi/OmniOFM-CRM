package main

import (
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/smtp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"golang.org/x/crypto/bcrypt"
)

const resetTTL = time.Hour

func (s *Server) sendMail(to, subject, body string) error {
	c := s.cfg
	if c.SMTPHost == "" || c.SMTPUser == "" {
		return errors.New("smtp not configured")
	}
	msg := "From: OmniOFM CRM <" + c.SMTPFrom + ">\r\nTo: " + to + "\r\nSubject: " + subject +
		"\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n" + body
	auth := smtp.PlainAuth("", c.SMTPUser, c.SMTPPass, c.SMTPHost)
	return smtp.SendMail(c.SMTPHost+":"+c.SMTPPort, auth, c.SMTPFrom, []string{to}, []byte(msg))
}

// POST /api/crm/auth/forgot {email} — always answers 200 so emails can't be enumerated.
func (s *Server) forgotPassword(w http.ResponseWriter, r *http.Request) {
	var in struct{ Email string }
	if err := readJSON(r, &in); err != nil {
		fail(w, 400, "invalid request")
		return
	}
	email := strings.ToLower(strings.TrimSpace(in.Email))
	ok := map[string]any{"ok": true}
	var userID string
	err := s.db.QueryRow(r.Context(), `SELECT id FROM crm_users WHERE lower(email)=$1 LIMIT 1`, email).Scan(&userID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeJSON(w, 200, ok)
		return
	}
	if err != nil {
		serverError(w, r, err)
		return
	}
	token := newToken()
	s.db.Exec(r.Context(), `DELETE FROM crm_password_resets WHERE user_id=$1 OR expires_at < now()`, userID)
	if _, err := s.db.Exec(r.Context(), `INSERT INTO crm_password_resets(token_hash,user_id,expires_at) VALUES ($1,$2,$3)`,
		hashToken(token), userID, time.Now().Add(resetTTL)); err != nil {
		serverError(w, r, err)
		return
	}
	link := fmt.Sprintf("%s/reset-password?token=%s", s.cfg.WebOrigin, token)
	body := "Someone asked to reset your OmniOFM CRM password.\r\n\r\nReset it here (valid for 1 hour):\r\n" + link +
		"\r\n\r\nIf this wasn't you, ignore this email."
	go func() { // don't make the response time reveal whether the account exists
		if err := s.sendMail(email, "Reset your OmniOFM CRM password", body); err != nil {
			log.Printf("reset mail to user %s: %v", userID, err)
		}
	}()
	s.audit(r, nil, &userID, "auth.reset_requested", nil)
	writeJSON(w, 200, ok)
}

// POST /api/crm/auth/reset {token,password} — set a new password, sign out everywhere.
func (s *Server) resetPassword(w http.ResponseWriter, r *http.Request) {
	var in struct{ Token, Password string }
	if err := readJSON(r, &in); err != nil || in.Token == "" {
		fail(w, 400, "invalid request")
		return
	}
	if len(in.Password) < 8 || len(in.Password) > 72 {
		fail(w, 400, "Password must be 8-72 characters.")
		return
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(in.Password), bcrypt.DefaultCost)
	if err != nil {
		serverError(w, r, err)
		return
	}
	var userID string
	// Single-use: deleting the row claims the token.
	err = s.db.QueryRow(r.Context(), `DELETE FROM crm_password_resets WHERE token_hash=$1 AND expires_at > now() RETURNING user_id`,
		hashToken(in.Token)).Scan(&userID)
	if errors.Is(err, pgx.ErrNoRows) {
		fail(w, 400, "This reset link is invalid or has expired.")
		return
	}
	if err != nil {
		serverError(w, r, err)
		return
	}
	if _, err := s.db.Exec(r.Context(), `UPDATE crm_users SET password_hash=$2 WHERE id=$1`, userID, string(hash)); err != nil {
		serverError(w, r, err)
		return
	}
	s.db.Exec(r.Context(), `DELETE FROM crm_sessions WHERE user_id=$1`, userID)
	s.sessions.clear()
	s.audit(r, nil, &userID, "auth.password_reset", nil)
	writeJSON(w, 200, map[string]any{"ok": true})
}
