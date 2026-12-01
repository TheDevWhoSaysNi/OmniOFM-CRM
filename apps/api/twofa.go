package main

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1"
	"crypto/subtle"
	"encoding/base32"
	"encoding/binary"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

// Two-factor sign-in (TOTP, RFC 6238): 6 digits, 30 s steps, works with Google Authenticator, 1Password, Authy.

var b32 = base32.StdEncoding.WithPadding(base32.NoPadding)

func totpCode(secret []byte, t time.Time) string {
	var msg [8]byte
	binary.BigEndian.PutUint64(msg[:], uint64(t.Unix()/30))
	h := hmac.New(sha1.New, secret)
	h.Write(msg[:])
	sum := h.Sum(nil)
	off := sum[len(sum)-1] & 0x0f
	n := (binary.BigEndian.Uint32(sum[off:off+4]) & 0x7fffffff) % 1000000
	return fmt.Sprintf("%06d", n)
}

// totpValid accepts the current code and one step either side (clock drift).
func totpValid(secret []byte, code string) bool {
	code = strings.ReplaceAll(strings.TrimSpace(code), " ", "")
	if len(code) != 6 {
		return false
	}
	now := time.Now()
	ok := false
	for _, d := range []time.Duration{-30 * time.Second, 0, 30 * time.Second} {
		if subtle.ConstantTimeCompare([]byte(totpCode(secret, now.Add(d))), []byte(code)) == 1 {
			ok = true
		}
	}
	return ok
}

// userSecret returns the user's TOTP secret and whether 2FA is switched on.
func (s *Server) userSecret(r *http.Request, userID string) (secret []byte, enabled bool, err error) {
	var sealed []byte
	err = s.db.QueryRow(r.Context(), `SELECT totp_secret, totp_enabled FROM crm_users WHERE id=$1`, userID).Scan(&sealed, &enabled)
	if err != nil || sealed == nil {
		return nil, enabled, err
	}
	var str string
	if err := s.seal.Open(sealed, &str); err != nil {
		return nil, enabled, err
	}
	secret, err = b32.DecodeString(str)
	return secret, enabled, err
}

// needsSecondFactor reports whether sign-in must stop for a code. It returns an error text when the code is wrong.
func (s *Server) checkSecondFactor(r *http.Request, userID, code string) (required bool, err error) {
	secret, enabled, e := s.userSecret(r, userID)
	if e != nil && !errors.Is(e, pgx.ErrNoRows) {
		return false, e
	}
	if !enabled || secret == nil {
		return false, nil
	}
	if strings.TrimSpace(code) == "" {
		return true, nil
	}
	if !totpValid(secret, code) {
		return true, errors.New("Wrong code. Try again.")
	}
	return false, nil
}

// POST /me/2fa/setup — creates a new secret (not active until confirmed with a code).
func (s *Server) twoFASetup(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	if _, enabled, _ := s.userSecret(r, u.ID); enabled {
		fail(w, 409, "Two-factor is already on. Turn it off first to set it up again.")
		return
	}
	raw := make([]byte, 20)
	rand.Read(raw)
	str := b32.EncodeToString(raw)
	sealed, err := s.seal.Seal(str)
	if err != nil {
		serverError(w, r, err)
		return
	}
	if _, err := s.db.Exec(r.Context(), `UPDATE crm_users SET totp_secret=$2, totp_enabled=false WHERE id=$1`, u.ID, sealed); err != nil {
		serverError(w, r, err)
		return
	}
	uri := "otpauth://totp/" + url.PathEscape("OmniOFM CRM:"+u.Email) + "?secret=" + str + "&issuer=" + url.QueryEscape("OmniOFM CRM")
	writeJSON(w, 200, map[string]any{"secret": str, "uri": uri})
}

// POST /me/2fa/enable {code}
func (s *Server) twoFAEnable(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var in struct{ Code string }
	if readJSON(r, &in) != nil {
		fail(w, 400, "invalid request")
		return
	}
	secret, enabled, err := s.userSecret(r, u.ID)
	if err != nil || secret == nil || enabled {
		fail(w, 400, "Start setup first.")
		return
	}
	if !totpValid(secret, in.Code) {
		fail(w, 400, "Wrong code. Check the app and try again.")
		return
	}
	s.db.Exec(r.Context(), `UPDATE crm_users SET totp_enabled=true WHERE id=$1`, u.ID)
	s.audit(r, nil, &u.ID, "auth.2fa_on", nil)
	writeJSON(w, 200, map[string]any{"ok": true})
}

// POST /me/2fa/disable {code}
func (s *Server) twoFADisable(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var in struct{ Code string }
	if readJSON(r, &in) != nil {
		fail(w, 400, "invalid request")
		return
	}
	secret, enabled, _ := s.userSecret(r, u.ID)
	if !enabled || secret == nil || !totpValid(secret, in.Code) {
		fail(w, 400, "Wrong code.")
		return
	}
	s.db.Exec(r.Context(), `UPDATE crm_users SET totp_enabled=false, totp_secret=NULL WHERE id=$1`, u.ID)
	s.audit(r, nil, &u.ID, "auth.2fa_off", nil)
	writeJSON(w, 200, map[string]any{"ok": true})
}
