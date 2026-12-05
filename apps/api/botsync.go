package main

import (
	"context"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
)

// Bot pause / takeover / handoffs shared with OmniOFM Chatbot (Ryan, 2026-11-27).
// The Chatbot is the source of truth (its bot obeys it). The CRM sends pause/resume and mirrors its state.

// botControl tells the Chatbot to pause (mins 0 = until resumed) or resume the bot for one fan.
// No-op when the workspace has no Chatbot link or the chat is not a Fanvue chat.
func (s *Server) botControl(ctx context.Context, wsID, convID string, paused bool, mins int, by string) error {
	var creatorUUID, fanUUID, platform string
	if err := s.db.QueryRow(ctx, `SELECT c.external_id, v.fan_external_id, c.platform FROM crm_conversations v
		JOIN crm_creators c ON c.id=v.creator_id WHERE v.id=$1`, convID).Scan(&creatorUUID, &fanUUID, &platform); err != nil || platform != "fanvue" {
		return nil
	}
	body := map[string]any{"crmWorkspaceId": wsID, "creatorUuid": creatorUUID, "fanUuid": fanUUID}
	if !paused {
		return s.chatbotCall(ctx, "/internal/crm/resume", body)
	}
	body["by"] = by
	if mins > 0 {
		body["minutes"] = mins
	}
	return s.chatbotCall(ctx, "/internal/crm/pause", body)
}

type botStateReply struct {
	Conversations []struct {
		CreatorUUID string     `json:"creatorUuid"`
		FanUUID     string     `json:"fanUuid"`
		Status      string     `json:"status"`
		Reason      string     `json:"reason"`
		PausedUntil *time.Time `json:"pausedUntil"`
		UpdatedAt   time.Time  `json:"updatedAt"`
	} `json:"conversations"`
	Handoffs []struct {
		CreatorUUID string `json:"creatorUuid"`
		FanUUID     string `json:"fanUuid"`
		Reason      string `json:"reason"`
	} `json:"handoffs"`
}

var botSince sync.Map // workspace id -> last updatedAt seen

const matchConv = `FROM crm_creators c WHERE c.id=v.creator_id AND v.workspace_id=$1 AND c.external_id=$2 AND v.fan_external_id=$3`

// mirrorBotState copies the Chatbot's per-fan bot state and open handoffs into crm_conversations.
func (s *Server) mirrorBotState(ctx context.Context, wsID string) {
	body := map[string]any{"crmWorkspaceId": wsID}
	if t, ok := botSince.Load(wsID); ok {
		body["since"] = t.(time.Time).Format(time.RFC3339Nano)
	}
	var st botStateReply
	if err := s.chatbotDo(ctx, "/internal/crm/bot-state", body, &st); err != nil {
		if !strings.Contains(err.Error(), "workspace_not_found") { // linked to a creator account, not an agency
			log.Printf("bot-state %s: %v", wsID, err)
		}
		return
	}
	b := &pgx.Batch{}
	var newest time.Time
	alerts := map[int]handoffAlert{} // batch index -> handoff, sent to Discord when the row actually flipped
	for _, c := range st.Conversations {
		if c.UpdatedAt.After(newest) {
			newest = c.UpdatedAt
		}
		switch c.Status {
		case "human": // paused / chatter has it
			b.Queue(`UPDATE crm_conversations v SET automation_paused=true, pause_reason=$4, paused_until=$5, needs_human=false `+matchConv+
				` AND (NOT v.automation_paused OR v.paused_until IS DISTINCT FROM $5 OR v.needs_human)`, wsID, c.CreatorUUID, c.FanUUID, c.Reason, c.PausedUntil)
		case "escalated": // bot handed off
			alerts[b.Len()] = handoffAlert{c.CreatorUUID, c.FanUUID, firstNonEmpty(c.Reason, "Bot handed off")}
			b.Queue(`UPDATE crm_conversations v SET automation_paused=true, needs_human=true, pause_reason=$4, paused_until=NULL `+matchConv+
				` AND NOT v.needs_human`, wsID, c.CreatorUUID, c.FanUUID, firstNonEmpty(c.Reason, "Bot handed off"))
		case "active", "watching": // bot is on
			b.Queue(`UPDATE crm_conversations v SET automation_paused=false, needs_human=false, pause_reason='', paused_until=NULL `+matchConv+
				` AND (v.automation_paused OR v.needs_human)`, wsID, c.CreatorUUID, c.FanUUID)
		}
	}
	for _, h := range st.Handoffs {
		alerts[b.Len()] = handoffAlert{h.CreatorUUID, h.FanUUID, firstNonEmpty(h.Reason, "Bot handed off")}
		b.Queue(`UPDATE crm_conversations v SET needs_human=true, automation_paused=true, pause_reason=$4 `+matchConv+
			` AND NOT v.needs_human`, wsID, h.CreatorUUID, h.FanUUID, firstNonEmpty(h.Reason, "Bot handed off"))
	}
	if b.Len() == 0 {
		return
	}
	res := s.db.SendBatch(ctx, b)
	changed := int64(0)
	var fresh []handoffAlert
	for i := 0; i < b.Len(); i++ {
		if tag, err := res.Exec(); err == nil {
			changed += tag.RowsAffected()
			if a, ok := alerts[i]; ok && tag.RowsAffected() > 0 {
				fresh = append(fresh, a)
			}
		}
	}
	res.Close()
	for _, a := range fresh {
		s.discordHandoff(ctx, wsID, a)
		s.notifyHandoff(ctx, wsID, a)
	}
	if !newest.IsZero() {
		botSince.Store(wsID, newest)
	}
	if changed > 0 {
		s.hub.publish(wsID, event{Type: "conversation"})
	}
}

// mirrorAllBotState runs mirrorBotState for every workspace linked to the Chatbot.
func (s *Server) mirrorAllBotState(ctx context.Context) {
	if s.cfg.ChatbotURL == "" || s.cfg.ChatbotToken == "" {
		return
	}
	rows, err := s.db.Query(ctx, `SELECT DISTINCT workspace_id FROM crm_service_connections WHERE provider='omniofm_chatbot' AND status<>'disabled'`)
	if err != nil {
		return
	}
	ids, _ := pgx.CollectRows(rows, pgx.RowTo[string])
	for _, id := range ids {
		c, cancel := context.WithTimeout(ctx, 15*time.Second)
		s.mirrorBotState(c, id)
		cancel()
	}
}
