package main

import (
	"context"
	"fmt"
	"log"
	"time"
)

// QC monitoring in the background (Camille's request): keep new subscribers' read status fresh and post an alert to Discord
// when a chatter misses a follow-up. Alerts go out once each. Set DISCORD_QC_WEBHOOK_URL to turn the Discord posts on;
// the dashboard panels work without it.

const (
	ppvFollowUpMinutes = 2  // a PPV needs a follow-up within this many minutes
	newSubAlertMinutes = 10 // a new subscriber with no human message after this long is flagged
)

func (s *Server) qcLoop(ctx context.Context) {
	t := time.NewTicker(time.Minute)
	defer t.Stop()
	n := 0
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			n++
			if n%2 == 0 {
				s.refreshNewSubs(ctx)
			}
			s.qcAlerts(ctx, "")
		}
	}
}

// refreshNewSubs re-reads the messages of recent subscribers who have not been seen to read our welcome message yet,
// so Fanvue's per-message read flag reaches the dashboard even when no webhook arrives. A handful of chats at most.
func (s *Server) refreshNewSubs(ctx context.Context) {
	rows, err := s.db.Query(ctx, `SELECT v.id::text FROM crm_conversations v
		WHERE (v.fan_insights->'subscription'->>'createdAt')::timestamptz > now() - interval '48 hours'
		  AND NOT EXISTS (SELECT 1 FROM crm_messages o WHERE o.conversation_id=v.id AND o.sender<>'fan' AND o.fan_read)
		  AND NOT EXISTS (SELECT 1 FROM crm_messages f WHERE f.conversation_id=v.id AND f.sender='fan'
		      AND f.created_at >= (v.fan_insights->'subscription'->>'createdAt')::timestamptz)
		LIMIT 20`)
	if err != nil {
		return
	}
	var ids []string
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()
	for _, id := range ids {
		if err := s.fetchMessages(ctx, id); err != nil {
			log.Printf("qc refresh %s: %v", id, err)
		}
		time.Sleep(300 * time.Millisecond)
	}
}

type qcItem struct{ kind, ref, text string }

// qcAlerts posts newly missed PPV follow-ups and unattended new subscribers. Only items from the last hour are considered,
// so turning the webhook on later does not flood the channel with old ones.
// onlyWS limits it to one workspace (tests); empty means all of them.
func (s *Server) qcAlerts(ctx context.Context, onlyWS string) {
	if s.cfg.QCWebhook == "" {
		return
	}
	var items []qcItem

	rows, err := s.db.Query(ctx, `
		SELECT x.id::text, w.slug, v.id::text, coalesce(nullif(u.name,''),u.email,'A chatter'), c.display_name,
		  coalesce(nullif(v.fan_name,''),v.fan_handle), x.price_cents, x.created_at
		FROM crm_messages x
		JOIN crm_conversations v ON v.id=x.conversation_id
		JOIN crm_creators c ON c.id=v.creator_id
		JOIN crm_workspaces w ON w.id=x.workspace_id
		LEFT JOIN crm_users u ON u.id=x.sent_by
		WHERE x.sender='chatter' AND x.price_cents>0 AND ($2='' OR x.workspace_id::text=$2)
		  AND x.created_at < now() - make_interval(mins => $1) AND x.created_at > now() - interval '1 hour'
		  AND NOT EXISTS (SELECT 1 FROM crm_messages f WHERE f.conversation_id=x.conversation_id
		    AND f.sender IN ('chatter','creator') AND f.created_at > x.created_at
		    AND f.created_at <= x.created_at + make_interval(mins => $1))
		  AND NOT EXISTS (SELECT 1 FROM crm_qc_alerts a WHERE a.kind='ppv' AND a.ref=x.id::text)
		LIMIT 20`, ppvFollowUpMinutes, onlyWS)
	if err == nil {
		for rows.Next() {
			var id, slug, conv, chatter, creator, fan string
			var price int64
			var at time.Time
			if rows.Scan(&id, &slug, &conv, &chatter, &creator, &fan, &price, &at) == nil {
				items = append(items, qcItem{"ppv", id, fmt.Sprintf("⏱️ **Missed PPV follow-up** — %s sent a $%.2f PPV to %s (%s) %d min ago and nobody followed up.%s",
					chatter, float64(price)/100, fan, creator, int(time.Since(at).Minutes()), s.qcLink(slug, conv))})
			}
		}
		rows.Close()
	}

	rows, err = s.db.Query(ctx, `
		SELECT v.id::text, w.slug, c.display_name, coalesce(nullif(v.fan_name,''),v.fan_handle), j.at,
		  EXISTS(SELECT 1 FROM crm_messages o WHERE o.conversation_id=v.id AND o.sender<>'fan' AND o.created_at >= j.at AND o.fan_read)
		FROM crm_conversations v
		JOIN crm_creators c ON c.id=v.creator_id
		JOIN crm_workspaces w ON w.id=v.workspace_id
		CROSS JOIN LATERAL (SELECT (v.fan_insights->'subscription'->>'createdAt')::timestamptz AS at) j
		WHERE j.at < now() - make_interval(mins => $1) AND j.at > now() - interval '1 hour' AND ($2='' OR v.workspace_id::text=$2)
		  AND NOT EXISTS (SELECT 1 FROM crm_messages f WHERE f.conversation_id=v.id AND f.sender IN ('chatter','creator') AND f.created_at >= j.at)
		  AND NOT EXISTS (SELECT 1 FROM crm_qc_alerts a WHERE a.kind='newsub' AND a.ref=v.id::text)
		LIMIT 20`, newSubAlertMinutes, onlyWS)
	if err == nil {
		for rows.Next() {
			var conv, slug, creator, fan string
			var at time.Time
			var seen bool
			if rows.Scan(&conv, &slug, &creator, &fan, &at, &seen) == nil {
				state := "has not viewed the welcome message yet"
				if seen {
					state = "viewed the welcome message but nobody has followed up"
				}
				items = append(items, qcItem{"newsub", conv, fmt.Sprintf("👋 **New subscriber, no follow-up** — %s joined %s %d min ago and %s.%s",
					fan, creator, int(time.Since(at).Minutes()), state, s.qcLink(slug, conv))})
			}
		}
		rows.Close()
	}

	for _, it := range items {
		// Claim the alert first, so two API instances or a retry never post it twice.
		tag, err := s.db.Exec(ctx, `INSERT INTO crm_qc_alerts(kind, ref) VALUES ($1,$2) ON CONFLICT DO NOTHING`, it.kind, it.ref)
		if err != nil || tag.RowsAffected() == 0 {
			continue
		}
		if err := postDiscord(ctx, s.cfg.QCWebhook, it.text); err != nil {
			log.Printf("discord qc: %v", err)
		}
	}
}

func (s *Server) qcLink(slug, convID string) string {
	if s.cfg.WebOrigin == "" {
		return ""
	}
	return "\n" + s.cfg.WebOrigin + "/crm/" + slug + "/inbox?c=" + convID
}
