package main

import (
	"bytes"
	"context"
	"encoding/json"
	"log"
	"net/http"
	"time"
)

// Discord handoff alerts for the pilot (Ryan, 2026-11-27). Set DISCORD_HANDOFF_WEBHOOK_URL to turn on.

type handoffAlert struct{ CreatorUUID, FanUUID, Reason string }

// discordHandoff posts one message to the Discord webhook when the bot hands a chat to a human.
func (s *Server) discordHandoff(ctx context.Context, wsID string, a handoffAlert) {
	if s.cfg.DiscordWebhook == "" {
		return
	}
	var creator, fan, slug, convID string
	if err := s.db.QueryRow(ctx, `SELECT c.display_name, coalesce(nullif(v.fan_name,''), v.fan_handle), w.slug, v.id
		FROM crm_conversations v JOIN crm_creators c ON c.id=v.creator_id JOIN crm_workspaces w ON w.id=v.workspace_id
		WHERE v.workspace_id=$1 AND c.external_id=$2 AND v.fan_external_id=$3`, wsID, a.CreatorUUID, a.FanUUID).
		Scan(&creator, &fan, &slug, &convID); err != nil {
		return
	}
	text := "🙋 **Handoff** — " + creator + " ↔ " + fan + "\nReason: " + a.Reason
	if s.cfg.WebOrigin != "" {
		text += "\n" + s.cfg.WebOrigin + "/crm/" + slug + "/inbox?c=" + convID
	}
	if err := postDiscord(ctx, s.cfg.DiscordWebhook, text); err != nil {
		log.Printf("discord handoff: %v", err)
	}
}

func postDiscord(ctx context.Context, url, text string) error {
	body, _ := json.Marshal(map[string]string{"content": text})
	c, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(c, "POST", url, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	res.Body.Close()
	return nil
}
