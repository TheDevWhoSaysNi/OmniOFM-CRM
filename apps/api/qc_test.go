package main

import (
	"context"
	"fmt"
	"io"
	"sync"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// seedQC creates a workspace with an agency connection and one creator (external id "cA") and returns the ids.
func seedQC(t *testing.T, c *tc, suffix string) (wsID, ws, crID, owner, ownerID string) {
	ctx := context.Background()
	ownerID, owner = c.user("owner"+suffix, true)
	slug := c.run + "-" + suffix
	code, out := c.do(owner, "POST", "/workspaces", map[string]string{"name": "QC WS", "slug": slug, "kind": "agency"})
	c.expect(201, code, out, "create workspace")
	wsID = out["id"].(string)
	enc, _ := c.s.seal.Seal(fanvueCreds{AccessToken: "x"})
	var connID string
	c.s.db.QueryRow(ctx, `INSERT INTO crm_service_connections(workspace_id,provider,auth_method,mode,label,external_id,credentials_enc)
		VALUES ($1,'fanvue','oauth','agency','Agency','ext-'||$2,$3) RETURNING id`, wsID, suffix, enc).Scan(&connID)
	if err := c.s.db.QueryRow(ctx, `INSERT INTO crm_creators(workspace_id,connection_id,external_id,display_name) VALUES ($1,$2,'cA','Ava') RETURNING id`, wsID, connID).Scan(&crID); err != nil {
		t.Fatal(err)
	}
	return wsID, "/w/" + slug, crID, owner, ownerID
}

func (c *tc) conv(wsID, crID, fan string, spend int, insights string) (id string) {
	if err := c.s.db.QueryRow(context.Background(), `INSERT INTO crm_conversations(workspace_id,creator_id,fan_external_id,fan_handle,last_message_at,total_spend_cents,fan_insights)
		VALUES ($1,$2,$3,$3,now(),$4,$5::jsonb) RETURNING id`, wsID, crID, fan, spend, insights).Scan(&id); err != nil {
		c.t.Fatal(err)
	}
	return id
}

func (c *tc) msg(wsID, conv, ext, sender string, sentBy *string, priceCents int, ago time.Duration, fanRead bool) {
	if _, err := c.s.db.Exec(context.Background(), `INSERT INTO crm_messages(workspace_id,conversation_id,external_id,sender,sent_by,text,price_cents,created_at,fan_read)
		VALUES ($1,$2,$3,$4,$5,'x',$6,now()-make_interval(secs => $7),$8)`, wsID, conv, ext, sender, sentBy, priceCents, ago.Seconds(), fanRead); err != nil {
		c.t.Fatal(err)
	}
}

func hasFan(list []any, fan string) (map[string]any, bool) {
	for _, x := range list {
		if m := x.(map[string]any); m["fan"] == fan {
			return m, true
		}
	}
	return nil, false
}

// The two QC panels: PPV with no follow-up in 2 minutes, and new subscribers (followed up? did they read the welcome message?).
func TestQCDashboard(t *testing.T) {
	c := setup(t)
	wsID, ws, crID, owner, ownerID := seedQC(t, c, "qc")

	// PPV sent 5 minutes ago and nobody wrote after it -> missed. A second one followed up 30 s later -> fine.
	missed := c.conv(wsID, crID, "missed", 0, "{}")
	c.msg(wsID, missed, "p1", "chatter", &ownerID, 500, 5*time.Minute, false)
	ok := c.conv(wsID, crID, "followed", 0, "{}")
	c.msg(wsID, ok, "p2", "chatter", &ownerID, 500, 5*time.Minute, false)
	c.msg(wsID, ok, "p2b", "chatter", &ownerID, 0, 5*time.Minute-30*time.Second, false)
	// A PPV sent a minute ago is still inside the 2 minute window.
	fresh := c.conv(wsID, crID, "fresh", 0, "{}")
	c.msg(wsID, fresh, "p3", "chatter", &ownerID, 500, time.Minute, false)

	joined := fmt.Sprintf(`{"subscription":{"createdAt":%q}}`, time.Now().Add(-30*time.Minute).UTC().Format(time.RFC3339))
	read := c.conv(wsID, crID, "read-nobody", 0, joined) // welcome message read, no human follow-up
	c.msg(wsID, read, "w1", "bot", nil, 0, 29*time.Minute, true)
	unread := c.conv(wsID, crID, "unread", 0, joined) // welcome message not read
	c.msg(wsID, unread, "w2", "bot", nil, 0, 29*time.Minute, false)
	done := c.conv(wsID, crID, "handled", 0, joined) // a chatter wrote to them
	c.msg(wsID, done, "w3", "bot", nil, 0, 29*time.Minute, true)
	c.msg(wsID, done, "w3b", "chatter", &ownerID, 0, 20*time.Minute, false)

	code, out := c.do(owner, "GET", ws+"/messages-dashboard/qc", nil)
	c.expect(200, code, out, "qc")
	ppv := out["missedPpv"].([]any)
	if _, found := hasFan(ppv, "missed"); !found {
		t.Fatalf("missed PPV not flagged: %v", ppv)
	}
	for _, f := range []string{"followed", "fresh"} {
		if _, found := hasFan(ppv, f); found {
			t.Fatalf("%s should not be flagged: %v", f, ppv)
		}
	}
	subs := out["newSubs"].([]any)
	if m, _ := hasFan(subs, "read-nobody"); m == nil || m["seen"] != true || m["followedUp"] != false {
		t.Fatalf("read, no follow-up: %v", m)
	}
	if m, _ := hasFan(subs, "unread"); m == nil || m["seen"] != false || m["followedUp"] != false {
		t.Fatalf("unread welcome message: %v", m)
	}
	if m, _ := hasFan(subs, "handled"); m == nil || m["followedUp"] != true {
		t.Fatalf("followed up: %v", m)
	}
}

// Fanvue's read receipt (creator.message.read_by_fan) marks our messages read, but only up to read_at, and never the fan's own.
func TestFanReadReceipt(t *testing.T) {
	c := setup(t)
	wsID, _, crID, _, _ := seedQC(t, c, "rr")
	c.s.cfg.FanvueWebhookSecret = "test-secret"
	conv := c.conv(wsID, crID, "fan-1", 0, "{}")
	c.msg(wsID, conv, "old", "bot", nil, 0, 10*time.Minute, false)
	c.msg(wsID, conv, "later", "bot", nil, 0, 1*time.Minute, false)
	c.msg(wsID, conv, "theirs", "fan", nil, 0, 9*time.Minute, false)

	readAt := time.Now().Add(-5 * time.Minute).UTC().Format(time.RFC3339)
	body := fmt.Sprintf(`{"id":%q,"type":"creator.message.read_by_fan","data":{"object":"creator_message_read","read_messages_count":1,"read_at":%q,"fan":{"uuid":"fan-1"},"creator":{"uuid":"cA"}}}`, c.run+"-ev", readAt)
	ts := fmt.Sprint(time.Now().Unix())
	sig := fmt.Sprintf("t=%s,v0=%x", ts, hmacSHA256([]byte("test-secret"), []byte(ts+"."+body)))
	post := func(sig string) int {
		req := httptest.NewRequest(http.MethodPost, "/webhooks/fanvue", strings.NewReader(body))
		req.Header.Set("X-Fanvue-Signature", sig)
		rec := httptest.NewRecorder()
		c.h.ServeHTTP(rec, req)
		return rec.Code
	}
	if code := post("t=" + ts + ",v0=deadbeef"); code != 401 {
		t.Fatalf("bad signature: %d", code)
	}
	if code := post(sig); code != 200 {
		t.Fatalf("webhook: %d", code)
	}
	state := func(ext string) (read bool) {
		c.s.db.QueryRow(context.Background(), `SELECT fan_read FROM crm_messages WHERE conversation_id=$1 AND external_id=$2`, conv, ext).Scan(&read)
		return
	}
	if !state("old") || state("later") || state("theirs") {
		t.Fatalf("read flags: old=%v later=%v theirs=%v", state("old"), state("later"), state("theirs"))
	}
}

// Split a creator's fans between two chatters: best spenders dealt out first, so each gets a fair mix; empty list clears it.
func TestSplitInbox(t *testing.T) {
	c := setup(t)
	ctx := context.Background()
	wsID, ws, crID, owner, _ := seedQC(t, c, "sp")
	aID, _ := c.user("chatterA", true)
	bID, _ := c.user("chatterB", true)
	for _, id := range []string{aID, bID} {
		c.s.db.Exec(ctx, `INSERT INTO crm_workspace_members(workspace_id,user_id,role) VALUES ($1,$2,'member')`, wsID, id)
	}
	spend := map[string]int{"f400": 40000, "f300": 30000, "f200": 20000, "f100": 10000}
	for fan, cents := range spend {
		c.conv(wsID, crID, fan, cents, "{}")
	}
	assignee := func(fan string) (who string) {
		c.s.db.QueryRow(ctx, `SELECT coalesce(assigned_to::text,'') FROM crm_conversations WHERE creator_id=$1 AND fan_external_id=$2`, crID, fan).Scan(&who)
		return
	}

	code, out := c.do(owner, "POST", ws+"/creators/"+crID+"/split", map[string]any{"userIds": []string{aID, bID}})
	c.expect(200, code, out, "split")
	if out["fans"].(float64) != 4 {
		t.Fatalf("fans split: %v", out)
	}
	counts := map[string]int{}
	for fan := range spend {
		counts[assignee(fan)]++
	}
	if counts[aID] != 2 || counts[bID] != 2 {
		t.Fatalf("even split: %v", counts)
	}
	if assignee("f400") == assignee("f300") || assignee("f400") != assignee("f200") {
		t.Fatalf("best spenders should alternate: 400=%s 300=%s 200=%s", assignee("f400"), assignee("f300"), assignee("f200"))
	}
	// A user who is not on the team cannot split the inbox.
	_, chatter := c.user("outsider", true)
	code, out = c.do(chatter, "POST", ws+"/creators/"+crID+"/split", map[string]any{"userIds": []string{aID}})
	if code == 200 {
		t.Fatalf("a non-member split the inbox: %v", out)
	}

	code, out = c.do(owner, "POST", ws+"/creators/"+crID+"/split", map[string]any{"userIds": []string{}})
	c.expect(200, code, out, "clear split")
	for fan := range spend {
		if assignee(fan) != "" {
			t.Fatalf("%s still assigned after clearing", fan)
		}
	}
}

// Alerts go to the Discord webhook once each: a missed PPV follow-up and a new subscriber nobody wrote to.
func TestQCAlerts(t *testing.T) {
	c := setup(t)
	ctx := context.Background()
	wsID, _, crID, _, ownerID := seedQC(t, c, "al")
	var mu sync.Mutex
	var posts []string
	hook := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		mu.Lock()
		posts = append(posts, string(b))
		mu.Unlock()
		w.WriteHeader(204)
	}))
	defer hook.Close()
	c.s.cfg.QCWebhook = hook.URL
	t.Cleanup(func() { // runs before the workspace is deleted; drop the alert log rows this test created
		c.s.db.Exec(ctx, `DELETE FROM crm_qc_alerts WHERE ref IN (SELECT id::text FROM crm_messages WHERE workspace_id=$1 UNION SELECT id::text FROM crm_conversations WHERE workspace_id=$1)`, wsID)
	})

	missed := c.conv(wsID, crID, "alert-ppv", 0, "{}")
	c.msg(wsID, missed, "a1", "chatter", &ownerID, 700, 5*time.Minute, false)
	followed := c.conv(wsID, crID, "alert-ok", 0, "{}")
	c.msg(wsID, followed, "a2", "chatter", &ownerID, 700, 5*time.Minute, false)
	c.msg(wsID, followed, "a2b", "chatter", &ownerID, 0, 4*time.Minute, false)
	joined := fmt.Sprintf(`{"subscription":{"createdAt":%q}}`, time.Now().Add(-20*time.Minute).UTC().Format(time.RFC3339))
	sub := c.conv(wsID, crID, "alert-sub", 0, joined)
	c.msg(wsID, sub, "a3", "bot", nil, 0, 19*time.Minute, true)
	newer := fmt.Sprintf(`{"subscription":{"createdAt":%q}}`, time.Now().Add(-3*time.Minute).UTC().Format(time.RFC3339))
	c.conv(wsID, crID, "alert-too-new", 0, newer) // joined 3 minutes ago: not late yet

	c.s.qcAlerts(ctx, wsID)
	c.s.qcAlerts(ctx, wsID) // second run must not post again
	mu.Lock()
	defer mu.Unlock()
	if len(posts) != 2 {
		t.Fatalf("want 2 alerts, got %d: %v", len(posts), posts)
	}
	all := strings.Join(posts, " ")
	if !strings.Contains(all, "Missed PPV follow-up") || !strings.Contains(all, "$7.00") || !strings.Contains(all, "alert-ppv") {
		t.Fatalf("ppv alert: %s", all)
	}
	if !strings.Contains(all, "New subscriber, no follow-up") || !strings.Contains(all, "viewed the welcome message") || !strings.Contains(all, "alert-sub") {
		t.Fatalf("new subscriber alert: %s", all)
	}
	if strings.Contains(all, "alert-ok") || strings.Contains(all, "alert-too-new") {
		t.Fatalf("flagged something that is fine: %s", all)
	}
}
