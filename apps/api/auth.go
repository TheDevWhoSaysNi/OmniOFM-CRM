package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strings"
	"time"

	firebase "firebase.google.com/go/v4"
	fbauth "firebase.google.com/go/v4/auth"
	"github.com/jackc/pgx/v5"
	"google.golang.org/api/option"
)

const (
	sessionCookie = "crm_session"
	sessionTTL    = 7 * 24 * time.Hour
)

type ctxKey int

const (
	userKey ctxKey = iota
	memberKey
)

type FirebaseVerifier struct{ client *fbauth.Client }

func newFirebaseVerifier(ctx context.Context, cfg Config) (*FirebaseVerifier, error) {
	var opt option.ClientOption
	switch {
	case cfg.FirebaseCreds != "":
		opt = option.WithCredentialsFile(cfg.FirebaseCreds)
	case cfg.FirebaseKey != "":
		js, _ := json.Marshal(map[string]string{
			"type": "service_account", "project_id": cfg.FirebaseProj,
			"client_email": cfg.FirebaseEmail, "private_key": cfg.FirebaseKey,
			"token_uri": "https://oauth2.googleapis.com/token",
		})
		opt = option.WithCredentialsJSON(js)
	default:
		return nil, errors.New("set GOOGLE_APPLICATION_CREDENTIALS or FIREBASE_* env")
	}
	app, err := firebase.NewApp(ctx, &firebase.Config{ProjectID: cfg.FirebaseProj}, opt)
	if err != nil {
		return nil, err
	}
	c, err := app.Auth(ctx)
	if err != nil {
		return nil, err
	}
	return &FirebaseVerifier{client: c}, nil
}

type User struct {
	ID       string `json:"id"`
	Email    string `json:"email"`
	Name     string `json:"name"`
	PhotoURL string `json:"photoUrl"`
	Verified bool   `json:"emailVerified"`
}

func hashToken(t string) []byte {
	h := sha256.Sum256([]byte(t))
	return h[:]
}

func newToken() string {
	b := make([]byte, 32)
	rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

func (s *Server) setCookie(w http.ResponseWriter, value string, maxAge int) {
	http.SetCookie(w, &http.Cookie{
		Name: sessionCookie, Value: value, Path: "/", MaxAge: maxAge,
		HttpOnly: true, Secure: s.cfg.CookieSecure, SameSite: http.SameSiteLaxMode,
	})
}

func (s *Server) audit(r *http.Request, wsID, userID *string, action string, detail map[string]any) {
	if detail == nil {
		detail = map[string]any{}
	}
	if _, err := s.db.Exec(r.Context(), `INSERT INTO crm_audit_log(workspace_id,user_id,action,detail,ip) VALUES ($1,$2,$3,$4::jsonb,$5)`,
		wsID, userID, action, mustJSON(detail), clientIP(r)); err != nil {
		log.Printf("audit %s: %v", action, err)
	}
}

// POST /api/crm/auth/session {idToken} — verify Firebase token, upsert user, issue session cookie.
func (s *Server) createSession(w http.ResponseWriter, r *http.Request) {
	var in struct {
		IDToken string `json:"idToken"`
		Name    string `json:"name"`
	}
	if err := readJSON(r, &in); err != nil || in.IDToken == "" || len(in.Name) > 100 {
		fail(w, 400, "invalid request")
		return
	}
	tok, err := s.auth.client.VerifyIDTokenAndCheckRevoked(r.Context(), in.IDToken)
	if err != nil {
		fail(w, 401, "invalid token")
		return
	}
	// Only accept recent sign-ins so a stolen old ID token can't mint sessions.
	if authTime, ok := tok.Claims["auth_time"].(float64); !ok || time.Since(time.Unix(int64(authTime), 0)) > 10*time.Minute {
		fail(w, 401, "please sign in again")
		return
	}
	email, _ := tok.Claims["email"].(string)
	verified, _ := tok.Claims["email_verified"].(bool)
	provider := tok.Firebase.SignInProvider
	if email == "" || (!verified && provider != "password") {
		fail(w, 401, "email not verified")
		return
	}
	name, _ := tok.Claims["name"].(string)
	if name == "" {
		name = strings.TrimSpace(in.Name)
	}
	photo, _ := tok.Claims["picture"].(string)

	var userID string
	err = s.db.QueryRow(r.Context(), `
		INSERT INTO crm_users(firebase_uid,email,name,photo_url,email_verified) VALUES ($1,lower($2),$3,$4,$5)
		ON CONFLICT (firebase_uid) DO UPDATE SET email=lower($2),
		  name=CASE WHEN $3<>'' THEN $3 ELSE crm_users.name END, photo_url=$4, email_verified=$5, last_seen_at=now()
		RETURNING id`, tok.UID, email, name, photo, verified).Scan(&userID)
	if err != nil {
		serverError(w, r, err)
		return
	}
	token := newToken()
	if _, err := s.db.Exec(r.Context(), `INSERT INTO crm_sessions(user_id,token_hash,expires_at) VALUES ($1,$2,$3)`,
		userID, hashToken(token), time.Now().Add(sessionTTL)); err != nil {
		serverError(w, r, err)
		return
	}
	s.db.Exec(r.Context(), `DELETE FROM crm_sessions WHERE expires_at < now()`)
	s.audit(r, nil, &userID, "auth.login", map[string]any{"provider": provider})
	s.setCookie(w, token, int(sessionTTL.Seconds()))
	writeJSON(w, 200, map[string]any{"ok": true})
}

// POST /api/crm/auth/logout
func (s *Server) logout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(sessionCookie); err == nil {
		s.sessions.del(string(hashToken(c.Value)))
		s.db.Exec(r.Context(), `DELETE FROM crm_sessions WHERE token_hash=$1`, hashToken(c.Value))
	}
	s.setCookie(w, "", -1)
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (s *Server) requireUser(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie(sessionCookie)
		if err != nil || c.Value == "" {
			fail(w, 401, "not signed in")
			return
		}
		key := string(hashToken(c.Value))
		if u, ok := s.sessions.get(key); ok {
			next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), userKey, &u)))
			return
		}
		var u User
		err = s.db.QueryRow(r.Context(), `
			SELECT u.id,u.email,u.name,u.photo_url,u.email_verified FROM crm_sessions s JOIN crm_users u ON u.id=s.user_id
			WHERE s.token_hash=$1 AND s.expires_at > now()`, hashToken(c.Value)).Scan(&u.ID, &u.Email, &u.Name, &u.PhotoURL, &u.Verified)
		if errors.Is(err, pgx.ErrNoRows) {
			s.setCookie(w, "", -1)
			fail(w, 401, "not signed in")
			return
		}
		if err != nil {
			serverError(w, r, err)
			return
		}
		s.sessions.set(key, u)
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), userKey, &u)))
	})
}

func currentUser(r *http.Request) *User { return r.Context().Value(userKey).(*User) }

// mustJSON encodes v as a JSON string for jsonb params (exec mode can't encode Go structs itself).
func mustJSON(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}
