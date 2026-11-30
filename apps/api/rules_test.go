package main

import (
	"context"
	"testing"
)

// Ryan's pilot rules: only QC (admin and up) mass messages; random lists and the 8-20h unsend window are validated;
// everyone can open every chat and sees who is replying; a PPV that was already sent is flagged, never blocked.
func TestMassRulesAndPresence(t *testing.T) {
	c := setup(t)
	ctx := context.Background()
	_, owner := c.user("owner", true)
	mgrID, mgr := c.user("manager", true)
	slug := c.run + "-mass"
	ws := "/w/" + slug
	code, out := c.do(owner, "POST", "/workspaces", map[string]string{"name": "Mass WS", "slug": slug, "kind": "agency"})
	c.expect(201, code, out, "create workspace")
	wsID := out["id"].(string)
	c.s.db.Exec(ctx, `INSERT INTO crm_workspace_members(workspace_id,user_id,role) VALUES ($1,$2,'management')`, wsID, mgrID)

	// Managers can look at campaigns but not schedule, send or unsend them.
	code, out = c.do(mgr, "GET", ws+"/campaigns", nil)
	c.expect(200, code, out, "manager list campaigns")
	code, out = c.do(mgr, "POST", ws+"/campaigns", map[string]any{"name": "x", "segment": "all", "message": "hi"})
	c.expect(403, code, out, "manager create campaign")
	code, out = c.do(mgr, "POST", ws+"/campaigns/00000000-0000-0000-0000-000000000000/unsend", nil)
	c.expect(403, code, out, "manager unsend")

	// Random list size and unsend window are validated.
	base := map[string]any{"name": "R", "segment": "random", "message": "hi"}
	with := func(extra map[string]any) map[string]any {
		m := map[string]any{}
		for k, v := range base {
			m[k] = v
		}
		for k, v := range extra {
			m[k] = v
		}
		return m
	}
	code, out = c.do(owner, "POST", ws+"/campaigns", with(map[string]any{"audienceLimit": 3}))
	c.expect(400, code, out, "random list too small")
	code, out = c.do(owner, "POST", ws+"/campaigns", with(map[string]any{"audienceLimit": 50, "unsendAfterHours": 24}))
	c.expect(400, code, out, "unsend after 24h")
	code, out = c.do(owner, "POST", ws+"/campaigns", with(map[string]any{"audienceLimit": 50, "unsendAfterHours": 7}))
	c.expect(400, code, out, "unsend after 7h")
	code, out = c.do(owner, "POST", ws+"/campaigns", with(map[string]any{"audienceLimit": 50, "unsendAfterHours": 10, "unsendRead": true}))
	c.expect(201, code, out, "random campaign")
	_, out = c.do(owner, "GET", ws+"/campaigns", nil)
	k := out["campaigns"].([]any)[0].(map[string]any)
	if k["unsendAfterHours"].(float64) != 10 || k["unsendRead"] != true || k["audienceLimit"].(float64) != 50 {
		t.Fatalf("campaign rules not saved: %v", k)
	}

	// Presence: the other member sees who is typing, the typist does not see themself.
	enc, _ := c.s.seal.Seal(fanvueCreds{AccessToken: "x"})
	var connID, crID, convID, assetID string
	c.s.db.QueryRow(ctx, `INSERT INTO crm_service_connections(workspace_id,provider,auth_method,mode,label,external_id,credentials_enc)
		VALUES ($1,'fanvue','oauth','agency','Agency','ext-mass',$2) RETURNING id`, wsID, enc).Scan(&connID)
	c.s.db.QueryRow(ctx, `INSERT INTO crm_creators(workspace_id,connection_id,external_id,display_name) VALUES ($1,$2,'cM','Mia') RETURNING id`, wsID, connID).Scan(&crID)
	c.s.db.QueryRow(ctx, `INSERT INTO crm_conversations(workspace_id,creator_id,fan_external_id,fan_handle,last_message_at)
		VALUES ($1,$2,'fm','sam',now()) RETURNING id`, wsID, crID).Scan(&convID)
	code, out = c.do(owner, "POST", ws+"/conversations/"+convID+"/typing", nil)
	c.expect(204, code, out, "typing")
	replying := func(cookie string) string {
		_, o := c.do(cookie, "GET", ws+"/conversations", nil)
		s, _ := o["conversations"].([]any)[0].(map[string]any)["replyingBy"].(string)
		return s
	}
	if replying(mgr) == "" {
		t.Fatal("manager should see that the owner is replying")
	}
	if replying(owner) != "" {
		t.Fatal("the typist should not see their own typing")
	}
	c.s.clearReplying(wsID, convID)
	if replying(mgr) != "" {
		t.Fatal("replying should clear after the message is sent")
	}

	// A PPV that was already sent is flagged in the chat's prior assets.
	c.s.db.QueryRow(ctx, `INSERT INTO crm_vault_assets(workspace_id,creator_id,r2_key,title,media_type,content_type,size_bytes,price_cents)
		VALUES ($1,$2,$3,'Set','image','image/png',1,500) RETURNING id`, wsID, crID, c.run+"-mass-asset").Scan(&assetID)
	c.s.db.Exec(ctx, `INSERT INTO crm_messages(workspace_id,conversation_id,external_id,sender,vault_asset_id,price_cents,unlocked) VALUES ($1,$2,'pm1','chatter',$3,500,true)`, wsID, convID, assetID)
	prior := c.s.priorAssets(ctx, convID)
	if prior[assetID] != "bought" {
		t.Fatalf("prior assets: %v", prior)
	}
}
