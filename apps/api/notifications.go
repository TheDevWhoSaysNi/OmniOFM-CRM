package main

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"time"
)

// notify drops an in-app notification for one member and emails them when SMTP is set.
// It never fails the caller.
func (s *Server) notify(wsID, userID, kind, title, body, link string) {
	if userID == "" {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	var email, slug string
	err := s.db.QueryRow(ctx, `WITH n AS (
			INSERT INTO crm_notifications(workspace_id,user_id,kind,title,body,link) VALUES ($1,$2,$3,$4,$5,$6) RETURNING user_id)
		SELECT u.email, w.slug FROM n JOIN crm_users u ON u.id=n.user_id JOIN crm_workspaces w ON w.id=$1`,
		wsID, userID, kind, title, body, link).Scan(&email, &slug)
	if err != nil {
		log.Printf("notify: %v", err)
		return
	}
	text := "Hi,\r\n\r\n" + title
	if body != "" {
		text += "\r\n" + body
	}
	if link != "" {
		text += "\r\n\r\nOpen: " + s.cfg.WebOrigin + "/crm/" + slug + link
	}
	s.notifyMail(email, title, text)
}

// notifyHandoff tells the members assigned to a creator that the bot handed a chat to a human.
func (s *Server) notifyHandoff(ctx context.Context, wsID string, a handoffAlert) {
	rows, err := s.db.Query(ctx, `SELECT a.user_id::text, c.display_name, coalesce(nullif(v.fan_name,''), v.fan_handle), v.id::text
		FROM crm_conversations v JOIN crm_creators c ON c.id=v.creator_id
		JOIN crm_creator_assignments a ON a.creator_id=c.id
		WHERE v.workspace_id=$1 AND c.external_id=$2 AND v.fan_external_id=$3`, wsID, a.CreatorUUID, a.FanUUID)
	if err != nil {
		return
	}
	type row struct{ user, creator, fan, conv string }
	var got []row
	for rows.Next() {
		var r row
		if rows.Scan(&r.user, &r.creator, &r.fan, &r.conv) == nil {
			got = append(got, r)
		}
	}
	rows.Close()
	for _, r := range got {
		s.notify(wsID, r.user, "handoff", "Chat handed off: "+r.fan, r.creator+" — "+a.Reason, "/inbox?c="+r.conv)
	}
}

// GET /w/{ws}/notifications → latest 50 + unread count.
func (s *Server) listNotifications(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	rows, err := s.db.Query(r.Context(), `SELECT id::text,kind,title,body,link,read_at IS NOT NULL,created_at
		FROM crm_notifications WHERE workspace_id=$1 AND user_id=$2 ORDER BY created_at DESC LIMIT 50`, m.WorkspaceID, u.ID)
	if err != nil {
		serverError(w, r, err)
		return
	}
	defer rows.Close()
	type item struct {
		ID        string    `json:"id"`
		Kind      string    `json:"kind"`
		Title     string    `json:"title"`
		Body      string    `json:"body"`
		Link      string    `json:"link"`
		Read      bool      `json:"read"`
		CreatedAt time.Time `json:"createdAt"`
	}
	items, unread := []item{}, 0
	for rows.Next() {
		var i item
		if err := rows.Scan(&i.ID, &i.Kind, &i.Title, &i.Body, &i.Link, &i.Read, &i.CreatedAt); err != nil {
			serverError(w, r, err)
			return
		}
		if !i.Read {
			unread++
		}
		items = append(items, i)
	}
	writeJSON(w, 200, map[string]any{"items": items, "unread": unread})
}

// POST /w/{ws}/notifications/read {id?} — one item, or all when id is empty.
func (s *Server) readNotifications(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	var in struct {
		ID string `json:"id"`
	}
	readJSON(r, &in)
	var err error
	if in.ID != "" {
		_, err = s.db.Exec(r.Context(), `UPDATE crm_notifications SET read_at=now() WHERE id::text=$1 AND user_id=$2 AND workspace_id=$3 AND read_at IS NULL`, in.ID, u.ID, m.WorkspaceID)
	} else {
		_, err = s.db.Exec(r.Context(), `UPDATE crm_notifications SET read_at=now() WHERE user_id=$1 AND workspace_id=$2 AND read_at IS NULL`, u.ID, m.WorkspaceID)
	}
	if err != nil {
		serverError(w, r, err)
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}

// notifyInApp is notify without the email (used where an email is already sent).
func (s *Server) notifyInApp(wsID, userID, kind, title, body, link string) {
	s.db.Exec(context.Background(), `INSERT INTO crm_notifications(workspace_id,user_id,kind,title,body,link) VALUES ($1,$2,$3,$4,$5,$6)`,
		wsID, userID, kind, title, body, link)
}

// notifyAssignments tells members they were added to / removed from a creator's inbox.
func (s *Server) notifyAssignments(wsID, actorID, creator string, before, after []string) {
	in := func(list []string, id string) bool {
		for _, x := range list {
			if x == id {
				return true
			}
		}
		return false
	}
	for _, id := range after {
		if id != actorID && !in(before, id) {
			s.notify(wsID, id, "assigned", "You were assigned to "+creator, "You can now reply to this creator's chats.", "/inbox")
		}
	}
	for _, id := range before {
		if id != actorID && !in(after, id) {
			s.notify(wsID, id, "unassigned", "You were unassigned from "+creator, "", "/inbox")
		}
	}
}

// notifyInviteAccepted tells the inviter their invite was accepted.
func (s *Server) notifyInviteAccepted(inviteID, wsID, who string) {
	var inviter string
	if s.db.QueryRow(context.Background(), `SELECT coalesce(invited_by::text,'') FROM crm_workspace_invites WHERE id=$1`, inviteID).Scan(&inviter) == nil {
		s.notify(wsID, inviter, "invite", who+" accepted your invite", "", "/team")
	}
}

// notifySplit tells each chatter how many fans they received from a split of a creator's inbox.
func (s *Server) notifySplit(wsID, actorID, creatorID string) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	rows, err := s.db.Query(ctx, `SELECT v.assigned_to::text, count(*), max(c.display_name)
		FROM crm_conversations v JOIN crm_creators c ON c.id=v.creator_id
		WHERE v.workspace_id=$1 AND v.creator_id::text=$2 AND v.assigned_to IS NOT NULL GROUP BY v.assigned_to`, wsID, creatorID)
	if err != nil {
		return
	}
	type row struct {
		user, creator string
		n             int
	}
	var got []row
	for rows.Next() {
		var r row
		if rows.Scan(&r.user, &r.n, &r.creator) == nil {
			got = append(got, r)
		}
	}
	rows.Close()
	for _, r := range got {
		if r.user != actorID {
			s.notify(wsID, r.user, "split", fmt.Sprintf("You got %d chats from %s", r.n, r.creator), "The inbox was split between chatters. Your chats are in your inbox.", "/inbox")
		}
	}
}

// notifyChatPeople tells whoever owns a chat (its chatter, else the creator's assigned members), except the actor.
func (s *Server) notifyChatPeople(wsID, actorID string, c *Conversation, kind, title, body string) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	var ids []string
	if c.AssignedTo != nil && *c.AssignedTo != "" {
		ids = []string{*c.AssignedTo}
	} else if rows, err := s.db.Query(ctx, `SELECT user_id::text FROM crm_creator_assignments WHERE creator_id=$1`, c.CreatorID); err == nil {
		for rows.Next() {
			var id string
			if rows.Scan(&id) == nil {
				ids = append(ids, id)
			}
		}
		rows.Close()
	}
	for _, id := range ids {
		if id != actorID {
			s.notify(wsID, id, kind, title, body, "/inbox?c="+c.ID)
		}
	}
}
