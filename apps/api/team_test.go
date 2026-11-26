package main

// Integration tests against the real DATABASE_URL. Sessions are seeded directly (no Firebase).
// All rows use a random "test-" prefix and are deleted at the end.

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/joho/godotenv"
)

const origin = "http://localhost:4100"

type tc struct {
	t   *testing.T
	s   *Server
	h   http.Handler
	run string
}

func setup(t *testing.T) *tc {
	godotenv.Load()
	if os.Getenv("DATABASE_URL") == "" {
		t.Skip("DATABASE_URL not set")
	}
	ctx := context.Background()
	db, err := openDB(ctx, os.Getenv("DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	if err := migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	seal, _ := newSealer("test-key-0123456789abcdef")
	s := &Server{cfg: Config{WebOrigin: origin}, db: db, seal: seal, hub: newHub()}
	s.initCaches()
	c := &tc{t: t, s: s, h: s.routes(), run: fmt.Sprintf("test-%x", time.Now().UnixNano())}
	t.Cleanup(func() {
		db.Exec(ctx, `DELETE FROM crm_workspaces WHERE slug LIKE $1`, c.run+"%")
		db.Exec(ctx, `DELETE FROM crm_users WHERE firebase_uid LIKE $1`, c.run+"%")
		db.Close()
	})
	return c
}

// user creates a user + session and returns the session cookie value.
func (c *tc) user(name string, verified bool) (id, cookie string) {
	ctx := context.Background()
	email := c.run + "-" + name + "@example.com"
	if err := c.s.db.QueryRow(ctx, `INSERT INTO crm_users(firebase_uid,email,name,email_verified) VALUES ($1,$2,$3,$4) RETURNING id`,
		c.run+"-"+name, email, name, verified).Scan(&id); err != nil {
		c.t.Fatal(err)
	}
	cookie = newToken()
	c.s.db.Exec(ctx, `INSERT INTO crm_sessions(user_id,token_hash,expires_at) VALUES ($1,$2,$3)`, id, hashToken(cookie), time.Now().Add(time.Hour))
	return id, cookie
}

func (c *tc) do(cookie, method, path string, body any) (int, map[string]any) {
	var buf bytes.Buffer
	if body != nil {
		json.NewEncoder(&buf).Encode(body)
	}
	req := httptest.NewRequest(method, "/api/crm"+path, &buf)
	req.Header.Set("Origin", origin)
	if cookie != "" {
		req.AddCookie(&http.Cookie{Name: sessionCookie, Value: cookie})
	}
	rec := httptest.NewRecorder()
	c.h.ServeHTTP(rec, req)
	out := map[string]any{}
	json.Unmarshal(rec.Body.Bytes(), &out)
	return rec.Code, out
}

func (c *tc) expect(want int, got int, out map[string]any, what string) {
	c.t.Helper()
	if got != want {
		c.t.Fatalf("%s: want %d got %d %v", what, want, got, out)
	}
}

func TestTeamFlow(t *testing.T) {
	c := setup(t)
	_, owner := c.user("owner", true)
	chatterID, chatter := c.user("chatter", true)
	_, unverified := c.user("unverified", false)
	_, outsider := c.user("outsider", true)
	slug := c.run + "-ws"
	ws := "/w/" + slug

	code, out := c.do(owner, "POST", "/workspaces", map[string]string{"name": "Test WS", "slug": slug, "kind": "agency"})
	c.expect(201, code, out, "create workspace")

	// Outsider can't see the workspace at all.
	code, out = c.do(outsider, "GET", ws+"/members", nil)
	c.expect(404, code, out, "outsider members")

	// CSRF: wrong origin blocked.
	req := httptest.NewRequest("POST", "/api/crm"+ws+"/invites", strings.NewReader(`{}`))
	req.Header.Set("Origin", "https://evil.com")
	rec := httptest.NewRecorder()
	c.h.ServeHTTP(rec, req)
	c.expect(403, rec.Code, nil, "bad origin")

	// Owner can't invite an owner; invalid email rejected.
	code, out = c.do(owner, "POST", ws+"/invites", map[string]string{"email": "x@example.com", "role": "owner"})
	c.expect(403, code, out, "invite owner role")
	code, out = c.do(owner, "POST", ws+"/invites", map[string]string{"email": "nope", "role": "chatter"})
	c.expect(400, code, out, "bad email")

	// Invite the chatter.
	chatterEmail := c.run + "-chatter@example.com"
	code, out = c.do(owner, "POST", ws+"/invites", map[string]string{"email": strings.ToUpper(chatterEmail), "role": "chatter"})
	c.expect(201, code, out, "invite chatter")
	link := out["link"].(string)
	token := link[strings.LastIndex(link, "/")+1:]
	code, out = c.do(owner, "POST", ws+"/invites", map[string]string{"email": chatterEmail, "role": "chatter"})
	c.expect(409, code, out, "duplicate invite")

	// Resend rotates the token: old link dies.
	_, list := c.do(owner, "GET", ws+"/members", nil)
	id := list["invites"].([]any)[0].(map[string]any)["id"].(string)
	code, out = c.do(owner, "POST", ws+"/invites/"+id+"/resend", nil)
	c.expect(200, code, out, "resend")
	link = out["link"].(string)
	code, out = c.do("", "GET", "/invites/"+token, nil)
	c.expect(404, code, out, "old token after resend")
	token = link[strings.LastIndex(link, "/")+1:]

	// Public preview works.
	code, out = c.do("", "GET", "/invites/"+token, nil)
	c.expect(200, code, out, "preview")
	if out["status"] != "pending" || out["role"] != "chatter" {
		t.Fatalf("preview: %v", out)
	}

	// Wrong user / unverified / signed out can't accept.
	code, out = c.do(outsider, "POST", "/invites/"+token+"/accept", nil)
	c.expect(403, code, out, "wrong email accept")
	code, out = c.do(unverified, "POST", "/invites/"+token+"/accept", nil)
	c.expect(403, code, out, "unverified accept")
	code, out = c.do("", "POST", "/invites/"+token+"/accept", nil)
	c.expect(401, code, out, "signed out accept")

	// Right user accepts once.
	code, out = c.do(chatter, "POST", "/invites/"+token+"/accept", nil)
	c.expect(200, code, out, "accept")
	if out["slug"] != slug {
		t.Fatalf("accept slug: %v", out)
	}
	code, out = c.do(chatter, "POST", "/invites/"+token+"/accept", nil)
	c.expect(410, code, out, "reuse")

	// Chatter is a member now, but can't manage.
	code, out = c.do(chatter, "GET", ws+"/members", nil)
	c.expect(200, code, out, "chatter members")
	if len(out["invites"].([]any)) != 0 {
		t.Fatal("chatter must not see invites")
	}
	code, out = c.do(chatter, "POST", ws+"/invites", map[string]string{"email": "y@example.com", "role": "chatter"})
	c.expect(403, code, out, "chatter invite")
	code, out = c.do(chatter, "PATCH", ws, map[string]string{"name": "Hacked", "kind": "agency", "timezone": "UTC"})
	c.expect(403, code, out, "chatter settings")

	// Owner promotes chatter to admin, transfers ownership, then new owner can't be removed.
	code, out = c.do(owner, "PATCH", ws+"/members/"+chatterID, map[string]string{"role": "admin"})
	c.expect(200, code, out, "promote")
	code, out = c.do(owner, "POST", ws+"/transfer", map[string]string{"userId": chatterID})
	c.expect(200, code, out, "transfer")
	code, out = c.do(owner, "DELETE", ws+"/members/"+chatterID, nil)
	c.expect(403, code, out, "remove new owner")

	// Settings update by (now) owner; delete needs confirm.
	code, out = c.do(chatter, "PATCH", ws, map[string]string{"name": "Renamed", "kind": "creator", "timezone": "America/New_York"})
	c.expect(200, code, out, "settings")
	code, out = c.do(chatter, "DELETE", ws, map[string]string{"confirm": "wrong"})
	c.expect(400, code, out, "delete no confirm")
	code, out = c.do(chatter, "DELETE", ws, map[string]string{"confirm": slug})
	c.expect(200, code, out, "delete")
}
