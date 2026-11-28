package main

import (
	"context"
	"strings"
	"testing"
	"time"
)

// Seeds a Fanvue connection, two creators and conversations directly (no Fanvue calls),
// then checks chatter scoping, inbox updates, settings, scripts, campaigns, analytics and connections.
func TestOpsFlow(t *testing.T) {
	c := setup(t)
	ctx := context.Background()
	_, owner := c.user("owner", true)
	chatterID, chatter := c.user("chatter", true)
	slug := c.run + "-ops"
	ws := "/w/" + slug
	code, out := c.do(owner, "POST", "/workspaces", map[string]string{"name": "Ops WS", "slug": slug, "kind": "agency"})
	c.expect(201, code, out, "create workspace")
	wsID := out["id"].(string)
	c.s.db.Exec(ctx, `INSERT INTO crm_workspace_members(workspace_id,user_id,role) VALUES ($1,$2,'member')`, wsID, chatterID)

	enc, _ := c.s.seal.Seal(fanvueCreds{AccessToken: "x"})
	var connID, crA, crB, convA, convB string
	c.s.db.QueryRow(ctx, `INSERT INTO crm_service_connections(workspace_id,provider,auth_method,mode,label,external_id,credentials_enc)
		VALUES ($1,'fanvue','oauth','agency','Agency','ext-agency',$2) RETURNING id`, wsID, enc).Scan(&connID)
	c.s.db.QueryRow(ctx, `INSERT INTO crm_creators(workspace_id,connection_id,external_id,display_name) VALUES ($1,$2,'cA','Ava') RETURNING id`, wsID, connID).Scan(&crA)
	c.s.db.QueryRow(ctx, `INSERT INTO crm_creators(workspace_id,connection_id,external_id,display_name) VALUES ($1,$2,'cB','Bea') RETURNING id`, wsID, connID).Scan(&crB)
	c.s.db.QueryRow(ctx, `INSERT INTO crm_conversations(workspace_id,creator_id,fan_external_id,fan_handle,last_message_at,unread,total_spend_cents)
		VALUES ($1,$2,'f1','mike',now(),2,200000) RETURNING id`, wsID, crA).Scan(&convA)
	c.s.db.QueryRow(ctx, `INSERT INTO crm_conversations(workspace_id,creator_id,fan_external_id,fan_handle,last_message_at)
		VALUES ($1,$2,'f2','jo',now()) RETURNING id`, wsID, crB).Scan(&convB)
	c.s.db.Exec(ctx, `INSERT INTO crm_messages(workspace_id,conversation_id,external_id,sender,text,tip_cents) VALUES ($1,$2,'m1','fan','hi',500)`, wsID, convA)

	// Owner sees both; chatter sees none until assigned.
	_, out = c.do(owner, "GET", ws+"/conversations", nil)
	if n := len(out["conversations"].([]any)); n != 2 {
		t.Fatalf("owner convs: %d", n)
	}
	_, out = c.do(chatter, "GET", ws+"/conversations", nil)
	if n := len(out["conversations"].([]any)); n != 0 {
		t.Fatalf("unassigned chatter convs: %d", n)
	}
	code, out = c.do(chatter, "PUT", ws+"/creators/"+crA+"/assignments", map[string]any{"userIds": []string{chatterID}})
	c.expect(403, code, out, "chatter assigns")
	code, out = c.do(owner, "PUT", ws+"/creators/"+crA+"/assignments", map[string]any{"userIds": []string{chatterID, "00000000-0000-0000-0000-000000000000"}})
	c.expect(200, code, out, "assign")
	_, out = c.do(chatter, "GET", ws+"/conversations", nil)
	if n := len(out["conversations"].([]any)); n != 1 {
		t.Fatalf("assigned chatter convs: %d", n)
	}
	_, out = c.do(chatter, "GET", ws+"/creators", nil)
	if n := len(out["creators"].([]any)); n != 1 {
		t.Fatalf("chatter creators: %d", n)
	}
	code, out = c.do(chatter, "PATCH", ws+"/conversations/"+convB, map[string]any{"notes": "x"})
	c.expect(404, code, out, "chatter other creator conv")

	// Filters.
	_, out = c.do(owner, "GET", ws+"/conversations?filter=whales", nil)
	if n := len(out["conversations"].([]any)); n != 1 {
		t.Fatalf("whales: %d", n)
	}
	// Shift view: fans waiting (last sender fan), whale first. Follow-up: we spoke last over a day ago.
	c.s.db.Exec(ctx, `UPDATE crm_conversations SET last_sender='fan', tags='{Whale}' WHERE id=$1`, convA)
	c.s.db.Exec(ctx, `UPDATE crm_conversations SET last_sender='fan', last_message_at=now()-interval '2 hours' WHERE id=$1`, convB)
	_, out = c.do(owner, "GET", ws+"/conversations?filter=shift", nil)
	if l := out["conversations"].([]any); len(l) != 2 || l[0].(map[string]any)["id"] != convA {
		t.Fatalf("shift view: %v", l)
	}
	c.s.db.Exec(ctx, `UPDATE crm_conversations SET last_sender='chatter', last_message_at=now()-interval '2 days' WHERE id=$1`, convB)
	_, out = c.do(owner, "GET", ws+"/conversations?filter=followup", nil)
	if l := out["conversations"].([]any); len(l) != 1 || l[0].(map[string]any)["id"] != convB {
		t.Fatalf("followup view: %v", l)
	}
	// LAWN profile.
	code, out = c.do(owner, "PATCH", ws+"/conversations/"+convA, map[string]any{"lawn": map[string]string{"location": " Texas ", "age": "34", "work": "Nurse", "name": "Mike"}})
	c.expect(200, code, out, "lawn")
	_, out = c.do(owner, "GET", ws+"/conversations?q=mik", nil)
	if l := out["conversations"].([]any)[0].(map[string]any)["lawn"].(map[string]any); l["location"] != "Texas" || l["work"] != "Nurse" {
		t.Fatalf("lawn saved: %v", l)
	}
	code, out = c.do(owner, "PATCH", ws+"/conversations/"+convA, map[string]any{"lawn": map[string]string{"name": strings.Repeat("x", 81)}})
	c.expect(400, code, out, "lawn too long")
	// Shift hand-over notes (any member).
	code, out = c.do(chatter, "POST", ws+"/shift-notes", map[string]any{"text": "Follow up with Mike, promised a custom"})
	c.expect(201, code, out, "shift note")
	code, out = c.do(chatter, "POST", ws+"/shift-notes", map[string]any{"text": "  "})
	c.expect(400, code, out, "empty shift note")
	_, out = c.do(owner, "GET", ws+"/shift-notes", nil)
	if n := len(out["notes"].([]any)); n != 1 {
		t.Fatalf("shift notes: %d", n)
	}
	_, out = c.do(owner, "GET", ws+"/conversations?q=mik", nil)
	if n := len(out["conversations"].([]any)); n != 1 {
		t.Fatalf("search: %d", n)
	}

	// Notes, tags, pause.
	code, out = c.do(chatter, "PATCH", ws+"/conversations/"+convA, map[string]any{"notes": "likes beach", "tags": []string{"VIP", " "}, "automationPaused": true})
	c.expect(200, code, out, "patch conv")
	code, out = c.do(chatter, "GET", ws+"/conversations/"+convA, nil)
	c.expect(200, code, out, "get conv")
	conv := out["conversation"].(map[string]any)
	if conv["notes"] != "likes beach" || len(conv["tags"].([]any)) != 1 || conv["automationPaused"] != true || len(out["messages"].([]any)) != 1 {
		t.Fatalf("conv: %v", out)
	}
	// Sending without real Fanvue fails cleanly; empty text rejected.
	code, out = c.do(chatter, "POST", ws+"/conversations/"+convA+"/messages", map[string]any{"text": " "})
	c.expect(400, code, out, "empty message")

	// Settings: chatter can read, only admin can write.
	code, out = c.do(chatter, "PUT", ws+"/settings", defaultSettings())
	c.expect(403, code, out, "chatter settings")
	st := defaultSettings()
	st.SpendKillDollars = 100
	code, out = c.do(owner, "PUT", ws+"/settings", st)
	c.expect(200, code, out, "settings")
	_, out = c.do(chatter, "GET", ws+"/settings", nil)
	if out["spendKillDollars"].(float64) != 100 {
		t.Fatalf("settings: %v", out)
	}
	c.s.applyKillRules(ctx, wsID, convB) // 0 spend: stays active
	c.s.db.Exec(ctx, `UPDATE crm_conversations SET total_spend_cents=20000, automation_paused=false WHERE id=$1`, convB)
	c.s.applyKillRules(ctx, wsID, convB)
	var paused bool
	c.s.db.QueryRow(ctx, `SELECT automation_paused FROM crm_conversations WHERE id=$1`, convB).Scan(&paused)
	if !paused {
		t.Fatal("spend kill rule did not pause")
	}

	// Scripts.
	code, out = c.do(chatter, "POST", ws+"/scripts", map[string]any{"shortcut": "/hi", "body": "hey"})
	c.expect(403, code, out, "chatter script")
	code, out = c.do(owner, "POST", ws+"/scripts", map[string]any{"shortcut": "Welcome", "body": "hey babe", "category": "Opener"})
	c.expect(201, code, out, "script")
	code, out = c.do(owner, "POST", ws+"/scripts", map[string]any{"shortcut": "/welcome", "body": "dup"})
	c.expect(409, code, out, "dup script")
	_, out = c.do(chatter, "GET", ws+"/scripts", nil)
	if s := out["scripts"].([]any); len(s) != 1 || s[0].(map[string]any)["shortcut"] != "/welcome" {
		t.Fatalf("scripts: %v", out)
	}

	// Campaign draft + audience count.
	code, out = c.do(owner, "POST", ws+"/campaigns", map[string]any{"name": "Drop", "segment": "spenders", "message": "new set!"})
	c.expect(201, code, out, "campaign")
	_, out = c.do(owner, "GET", ws+"/campaigns", nil)
	// Whale (convA) is never mass messaged, so only convB is in the audience.
	if k := out["campaigns"].([]any)[0].(map[string]any); k["audience"].(float64) != 1 || k["status"] != "draft" || k["autoUnsend"] != true {
		t.Fatalf("campaign: %v", k)
	}
	code, out = c.do(owner, "POST", ws+"/campaigns", map[string]any{"name": "W", "segment": "whales", "message": "hi"})
	c.expect(400, code, out, "whale campaign")
	c.s.db.Exec(ctx, `UPDATE crm_conversations SET tags='{No mass}' WHERE id=$1`, convB)
	code, out = c.do(owner, "POST", ws+"/campaigns", map[string]any{"name": "Later", "segment": "all", "message": "hey you",
		"scheduledAt": time.Now().Add(time.Hour).Format(time.RFC3339)})
	c.expect(201, code, out, "scheduled campaign")
	_, out = c.do(owner, "GET", ws+"/campaigns", nil)
	if k := out["campaigns"].([]any)[0].(map[string]any); k["status"] != "scheduled" || k["audience"].(float64) != 0 {
		t.Fatalf("scheduled campaign (no-mass list excluded): %v", k)
	}
	code, out = c.do(chatter, "GET", ws+"/campaigns", nil)
	c.expect(403, code, out, "chatter campaigns")

	// Analytics + connections + billing permissions.
	code, out = c.do(owner, "GET", ws+"/analytics?days=7", nil)
	c.expect(200, code, out, "analytics")
	if out["kpi"].(map[string]any)["tipCents"].(float64) != 500 || len(out["series"].([]any)) < 7 {
		t.Fatalf("analytics: %v", out["kpi"])
	}
	code, out = c.do(chatter, "GET", ws+"/analytics", nil)
	c.expect(403, code, out, "chatter analytics")
	code, out = c.do(owner, "GET", ws+"/connections", nil)
	c.expect(200, code, out, "connections")
	if cs := out["connections"].([]any); len(cs) != 1 || cs[0].(map[string]any)["creators"].(float64) != 2 {
		t.Fatalf("connections: %v", out)
	}
	code, out = c.do(chatter, "GET", ws+"/connections", nil)
	c.expect(403, code, out, "chatter connections")
	code, out = c.do(owner, "POST", ws+"/connections/webhook", map[string]any{"label": "x", "url": "https://127.0.0.1/hook", "secret": "0123456789abcdef"})
	c.expect(400, code, out, "ssrf webhook")

	// Shift on/off shows in analytics.
	code, out = c.do(chatter, "POST", ws+"/shift", map[string]any{"on": true})
	c.expect(200, code, out, "shift on")
	_, out = c.do(owner, "GET", ws+"/analytics", nil)
	found := false
	for _, ch := range out["chatters"].([]any) {
		if m := ch.(map[string]any); m["userId"] == chatterID && m["onShift"] == true {
			found = true
		}
	}
	if !found {
		t.Fatal("chatter not on shift")
	}

	// Vault list works without storage configured.
	code, out = c.do(chatter, "GET", ws+"/vault", nil)
	c.expect(200, code, out, "vault")

	// Encrypted credentials never leak.
	_, out = c.do(owner, "GET", ws+"/connections", nil)
	if _, leaked := out["connections"].([]any)[0].(map[string]any)["credentials"]; leaked {
		t.Fatal("credentials leaked")
	}

	// Bundles: more than 10 items, or an item from another workspace, is rejected before any Fanvue call.
	many := make([]string, 11)
	for i := range many {
		many[i] = "00000000-0000-0000-0000-00000000000" + string(rune('a'+i%6))
	}
	code, out = c.do(owner, "POST", ws+"/conversations/"+convA+"/messages", map[string]any{"vaultAssetIds": many})
	c.expect(400, code, out, "bundle over 10")
	code, out = c.do(owner, "POST", ws+"/conversations/"+convA+"/messages", map[string]any{"vaultAssetIds": []string{"00000000-0000-0000-0000-000000000001"}})
	c.expect(404, code, out, "bundle unknown item")

	// Admin-only first test: members are blocked, the owner is not.
	c.s.cfg.AdminOnly = true
	code, out = c.do(chatter, "GET", ws+"/conversations", nil)
	c.expect(403, code, out, "admin-only blocks member")
	code, out = c.do(owner, "GET", ws+"/conversations", nil)
	c.expect(200, code, out, "admin-only allows owner")
	c.s.cfg.AdminOnly = false
}
