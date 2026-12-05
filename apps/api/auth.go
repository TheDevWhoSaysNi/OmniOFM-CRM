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
	"net/mail"
	"strings"
	"sync"
	"time"

	firebase "firebase.google.com/go/v4"
	fbauth "firebase.google.com/go/v4/auth"
	"github.com/jackc/pgx/v5"
	"golang.org/x/crypto/bcrypt"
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
	// Set only on "view as" sessions.
	ImpBy      string `json:"impersonatedBy,omitempty"`
	ImpName    string `json:"impersonatorName,omitempty"`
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
		Code    string `json:"code"`
	}
	if err := readJSON(r, &in); err != nil || in.IDToken == "" || len(in.Name) > 100 {
		fail(w, 400, "invalid request")
		return
	}
	if s.auth == nil {
		fail(w, 503, "Google sign-in is not configured")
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

	// Link to an existing email/password account with the same email, else upsert by firebase uid.
	var userID string
	created := false
	err = s.db.QueryRow(r.Context(), `
		UPDATE crm_users SET firebase_uid=$1, name=CASE WHEN name='' THEN $3 ELSE name END,
		  photo_url=$4, email_verified=$5, last_seen_at=now()
		WHERE firebase_uid IS NULL AND lower(email)=lower($2) RETURNING id`,
		tok.UID, email, name, photo, verified).Scan(&userID)
	if errors.Is(err, pgx.ErrNoRows) {
		err = s.db.QueryRow(r.Context(), `
			INSERT INTO crm_users(firebase_uid,email,name,photo_url,email_verified) VALUES ($1,lower($2),$3,$4,$5)
			ON CONFLICT (firebase_uid) DO UPDATE SET email=lower($2),
			  name=CASE WHEN $3<>'' THEN $3 ELSE crm_users.name END, photo_url=$4, email_verified=$5, last_seen_at=now()
			RETURNING id, (xmax = 0)`, tok.UID, email, name, photo, verified).Scan(&userID, &created)
	}
	if err != nil {
		serverError(w, r, err)
		return
	}
	if !s.secondFactorOK(w, r, userID, in.Code) {
		return
	}
	s.audit(r, nil, &userID, "auth.login", map[string]any{"provider": provider})
	if created {
		s.welcomeMail(name, email)
	} else {
		s.signInMail(name, email, signInMethod(provider), r)
	}
	s.issueSession(w, r, userID)
}

// secondFactorOK stops sign-in when the user has 2FA on and the code is missing or wrong.
func (s *Server) secondFactorOK(w http.ResponseWriter, r *http.Request, userID, code string) bool {
	required, err := s.checkSecondFactor(r, userID, code)
	switch {
	case err != nil && required:
		writeJSON(w, 401, map[string]any{"error": err.Error(), "twoFactor": true})
	case err != nil:
		serverError(w, r, err)
	case required:
		writeJSON(w, 401, map[string]any{"error": "Enter the 6-digit code from your authenticator app.", "twoFactor": true})
	default:
		return true
	}
	return false
}

// issueSession creates a session row and sets the cookie.
func (s *Server) issueSession(w http.ResponseWriter, r *http.Request, userID string) {
	token := newToken()
	if _, err := s.db.Exec(r.Context(), `INSERT INTO crm_sessions(user_id,token_hash,expires_at) VALUES ($1,$2,$3)`,
		userID, hashToken(token), time.Now().Add(sessionTTL)); err != nil {
		serverError(w, r, err)
		return
	}
	s.db.Exec(r.Context(), `DELETE FROM crm_sessions WHERE expires_at < now()`)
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
	s.setAdminCookie(w, "", -1)
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (s *Server) requireUser(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		next := impersonationGuard(next)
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
			SELECT u.id,u.email,u.name,u.photo_url,u.email_verified,
			  coalesce(s.impersonator_id::text,''), coalesce((SELECT coalesce(nullif(a.name,''),a.email) FROM crm_users a WHERE a.id=s.impersonator_id),'')
			FROM crm_sessions s JOIN crm_users u ON u.id=s.user_id
			WHERE s.token_hash=$1 AND s.expires_at > now()`, hashToken(c.Value)).Scan(&u.ID, &u.Email, &u.Name, &u.PhotoURL, &u.Verified, &u.ImpBy, &u.ImpName)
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

func validEmail(e string) bool {
	a, err := mail.ParseAddress(e)
	return err == nil && a.Address == e && len(e) <= 254
}

// POST /api/crm/auth/register {name,email,password}
func (s *Server) register(w http.ResponseWriter, r *http.Request) {
	var in struct{ Name, Email, Password string }
	if err := readJSON(r, &in); err != nil {
		fail(w, 400, "invalid request")
		return
	}
	in.Email = strings.ToLower(strings.TrimSpace(in.Email))
	in.Name = strings.TrimSpace(in.Name)
	if !validEmail(in.Email) || len(in.Name) > 100 {
		fail(w, 400, "invalid email or name")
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
	err = s.db.QueryRow(r.Context(), `
		INSERT INTO crm_users(email,name,password_hash) VALUES ($1,$2,$3)
		ON CONFLICT DO NOTHING RETURNING id`, in.Email, in.Name, string(hash)).Scan(&userID)
	if errors.Is(err, pgx.ErrNoRows) {
		fail(w, 409, "An account with this email already exists. Log in instead.")
		return
	}
	if err != nil {
		serverError(w, r, err)
		return
	}
	s.audit(r, nil, &userID, "auth.register", map[string]any{"provider": "password"})
	s.sendVerification(r, userID, in.Name, in.Email) // welcome + verify link in one email
	s.issueSession(w, r, userID)
}

// POST /api/crm/auth/login {email,password}
func (s *Server) login(w http.ResponseWriter, r *http.Request) {
	var in struct{ Email, Password, Code string }
	if err := readJSON(r, &in); err != nil {
		fail(w, 400, "invalid request")
		return
	}
	email := strings.ToLower(strings.TrimSpace(in.Email))
	if !loginAllowed(email) {
		fail(w, 429, "Too many attempts. Try again in 15 minutes.")
		return
	}
	var userID, name string
	var hash *string
	err := s.db.QueryRow(r.Context(), `SELECT id,password_hash,coalesce(nullif(name,''),email) FROM crm_users WHERE lower(email)=$1 ORDER BY (password_hash IS NULL) LIMIT 1`, email).Scan(&userID, &hash, &name)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		serverError(w, r, err)
		return
	}
	// Always run bcrypt so response time doesn't reveal whether the email exists.
	h := dummyHash
	if hash != nil {
		h = *hash
	}
	ok := bcrypt.CompareHashAndPassword([]byte(h), []byte(in.Password)) == nil && hash != nil
	if !ok {
		loginFailed(email)
		fail(w, 401, "Wrong email or password.")
		return
	}
	if !s.secondFactorOK(w, r, userID, in.Code) {
		return
	}
	loginReset(email)
	s.db.Exec(r.Context(), `UPDATE crm_users SET last_seen_at=now() WHERE id=$1`, userID)
	s.audit(r, nil, &userID, "auth.login", map[string]any{"provider": "password"})
	s.signInMail(name, email, "Password", r)
	s.issueSession(w, r, userID)
}

var dummyHash = func() string {
	b, _ := bcrypt.GenerateFromPassword([]byte("dummy-password"), bcrypt.DefaultCost)
	return string(b)
}()

// Per-email brute-force guard: 5 failed logins lock the email for 15 minutes (per instance).
const (
	maxLoginFails = 5
	loginLockFor  = 15 * time.Minute
)

type loginState struct {
	fails int
	until time.Time
	last  time.Time
}

var (
	loginMu     sync.Mutex
	loginStates = map[string]*loginState{}
)

func loginAllowed(email string) bool {
	loginMu.Lock()
	defer loginMu.Unlock()
	for k, v := range loginStates { // opportunistic cleanup keeps the map small
		if time.Since(v.last) > loginLockFor {
			delete(loginStates, k)
		}
	}
	st := loginStates[email]
	return st == nil || time.Now().After(st.until)
}

func loginFailed(email string) {
	loginMu.Lock()
	defer loginMu.Unlock()
	st := loginStates[email]
	if st == nil || time.Since(st.last) > loginLockFor {
		st = &loginState{}
		loginStates[email] = st
	}
	st.fails++
	st.last = time.Now()
	if st.fails >= maxLoginFails {
		st.until = time.Now().Add(loginLockFor)
		st.fails = 0
	}
}

func loginReset(email string) {
	loginMu.Lock()
	delete(loginStates, email)
	loginMu.Unlock()
}
