package main

import (
	"errors"
	"net/http"
	"net/mail"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

const inviteTTL = 7 * 24 * time.Hour

var timezones = map[string]bool{"UTC": true, "America/New_York": true, "America/Chicago": true, "America/Denver": true,
	"America/Los_Angeles": true, "Europe/London": true, "Europe/Berlin": true, "Asia/Karachi": true, "Asia/Dubai": true, "Australia/Sydney": true}

type TeamMember struct {
	UserID   string    `json:"userId"`
	Email    string    `json:"email"`
	Name     string    `json:"name"`
	PhotoURL string    `json:"photoUrl"`
	Role     string    `json:"role"`
	JoinedAt time.Time `json:"joinedAt"`
}

type Invite struct {
	ID        string    `json:"id"`
	Email     string    `json:"email"`
	Role      string    `json:"role"`
	InvitedBy string    `json:"invitedBy"`
	ExpiresAt time.Time `json:"expiresAt"`
	CreatedAt time.Time `json:"createdAt"`
}

func (s *Server) inviteLink(token string) string { return s.cfg.WebOrigin + "/invites/" + token }

// canAssign: actor may only give roles strictly below their own (owner can give admin).
func canAssign(actor, role string) bool {
	return role != "owner" && roleRank[role] > 0 && roleRank[actor] > roleRank[role]
}

// GET /w/{ws}/members — members for everyone; pending invites only for admin+.
func (s *Server) listMembers(w http.ResponseWriter, r *http.Request) {
	m := currentMember(r)
	rows, _ := s.db.Query(r.Context(), `
		SELECT u.id,u.email,u.name,u.photo_url,m.role,m.joined_at FROM crm_workspace_members m
		JOIN crm_users u ON u.id=m.user_id WHERE m.workspace_id=$1
		ORDER BY array_position(ARRAY['owner','admin','management','member'], m.role), m.joined_at`, m.WorkspaceID)
	members, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (TeamMember, error) {
		var x TeamMember
		return x, row.Scan(&x.UserID, &x.Email, &x.Name, &x.PhotoURL, &x.Role, &x.JoinedAt)
	})
	if err != nil {
		serverError(w, r, err)
		return
	}
	invites := []Invite{}
	if roleRank[m.Role] >= roleRank["admin"] {
		rows, _ := s.db.Query(r.Context(), `
			SELECT i.id,i.email,i.role,coalesce(nullif(u.name,''),u.email,''),i.expires_at,i.created_at
			FROM crm_workspace_invites i LEFT JOIN crm_users u ON u.id=i.invited_by
			WHERE i.workspace_id=$1 AND i.status='pending' ORDER BY i.created_at DESC`, m.WorkspaceID)
		invites, err = pgx.CollectRows(rows, func(row pgx.CollectableRow) (Invite, error) {
			var x Invite
			return x, row.Scan(&x.ID, &x.Email, &x.Role, &x.InvitedBy, &x.ExpiresAt, &x.CreatedAt)
		})
		if err != nil {
			serverError(w, r, err)
			return
		}
	}
	writeJSON(w, 200, map[string]any{"members": members, "invites": invites})
}

// POST /w/{ws}/invites {email, role} — admin+. Returns the one-time link.
func (s *Server) createInvite(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	var in struct {
		Email string `json:"email"`
		Role  string `json:"role"`
	}
	if err := readJSON(r, &in); err != nil {
		fail(w, 400, "invalid request")
		return
	}
	in.Email = strings.ToLower(strings.TrimSpace(in.Email))
	if a, err := mail.ParseAddress(in.Email); err != nil || a.Address != in.Email || len(in.Email) > 254 {
		fail(w, 400, "enter a valid email")
		return
	}
	if !canAssign(m.Role, in.Role) {
		fail(w, 403, "you can't invite that role")
		return
	}
	var exists bool
	s.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM crm_workspace_members m JOIN crm_users u ON u.id=m.user_id
		WHERE m.workspace_id=$1 AND u.email=$2)`, m.WorkspaceID, in.Email).Scan(&exists)
	if exists {
		fail(w, 409, "already a member")
		return
	}
	var pending int
	s.db.QueryRow(r.Context(), `SELECT count(*) FROM crm_workspace_invites WHERE workspace_id=$1 AND status='pending'`, m.WorkspaceID).Scan(&pending)
	if pending >= 100 {
		fail(w, 400, "too many pending invites")
		return
	}
	token := newToken()
	inv := Invite{Email: in.Email, Role: in.Role, InvitedBy: u.Name}
	err := s.db.QueryRow(r.Context(), `
		INSERT INTO crm_workspace_invites(workspace_id,email,role,token_hash,invited_by,expires_at)
		VALUES ($1,$2,$3,$4,$5,$6) RETURNING id,expires_at,created_at`,
		m.WorkspaceID, in.Email, in.Role, hashToken(token), u.ID, time.Now().Add(inviteTTL)).Scan(&inv.ID, &inv.ExpiresAt, &inv.CreatedAt)
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		fail(w, 409, "already invited — use resend")
		return
	}
	if err != nil {
		serverError(w, r, err)
		return
	}
	s.audit(r, &m.WorkspaceID, &u.ID, "invite.create", map[string]any{"email": in.Email, "role": in.Role})
	var wsName string
	if err := s.db.QueryRow(r.Context(), `SELECT name FROM crm_workspaces WHERE id=$1`, m.WorkspaceID).Scan(&wsName); err == nil {
		s.inviteMail(in.Email, wsName, displayName(u.Name, u.Email), in.Role, token)
	}
	writeJSON(w, 201, map[string]any{"invite": inv, "link": s.inviteLink(token)})
}

// POST /w/{ws}/invites/{id}/resend — rotates the token (old link stops working) and extends expiry.
func (s *Server) resendInvite(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	token := newToken()
	tag, err := s.db.Exec(r.Context(), `UPDATE crm_workspace_invites SET token_hash=$1, expires_at=$2
		WHERE id=$3 AND workspace_id=$4 AND status='pending'`, hashToken(token), time.Now().Add(inviteTTL), chi.URLParam(r, "id"), m.WorkspaceID)
	if err != nil || tag.RowsAffected() == 0 {
		fail(w, 404, "not found")
		return
	}
	s.audit(r, &m.WorkspaceID, &u.ID, "invite.resend", map[string]any{"id": chi.URLParam(r, "id")})
	var email, wsName, role string
	if err := s.db.QueryRow(r.Context(), `SELECT i.email, w.name, i.role FROM crm_workspace_invites i
		JOIN crm_workspaces w ON w.id=i.workspace_id WHERE i.id=$1 AND i.workspace_id=$2`,
		chi.URLParam(r, "id"), m.WorkspaceID).Scan(&email, &wsName, &role); err == nil {
		s.inviteMail(email, wsName, displayName(u.Name, u.Email), role, token)
	}
	writeJSON(w, 200, map[string]any{"link": s.inviteLink(token)})
}

// DELETE /w/{ws}/invites/{id}
func (s *Server) revokeInvite(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	tag, err := s.db.Exec(r.Context(), `UPDATE crm_workspace_invites SET status='revoked'
		WHERE id=$1 AND workspace_id=$2 AND status='pending'`, chi.URLParam(r, "id"), m.WorkspaceID)
	if err != nil || tag.RowsAffected() == 0 {
		fail(w, 404, "not found")
		return
	}
	s.audit(r, &m.WorkspaceID, &u.ID, "invite.revoke", map[string]any{"id": chi.URLParam(r, "id")})
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (s *Server) memberRole(r *http.Request, wsID, userID string) (string, error) {
	var role string
	err := s.db.QueryRow(r.Context(), `SELECT role FROM crm_workspace_members WHERE workspace_id=$1 AND user_id=$2`, wsID, userID).Scan(&role)
	return role, err
}

// PATCH /w/{ws}/members/{userId} {role} — actor must outrank both the current and the new role.
func (s *Server) updateMember(w http.ResponseWriter, r *http.Request) {
	defer s.members.clear()
	m, u := currentMember(r), currentUser(r)
	target := chi.URLParam(r, "userId")
	var in struct {
		Role string `json:"role"`
	}
	if err := readJSON(r, &in); err != nil {
		fail(w, 400, "invalid request")
		return
	}
	cur, err := s.memberRole(r, m.WorkspaceID, target)
	if err != nil {
		fail(w, 404, "not found")
		return
	}
	if target == u.ID || roleRank[m.Role] <= roleRank[cur] || !canAssign(m.Role, in.Role) {
		fail(w, 403, "you can't change this member's role")
		return
	}
	if _, err := s.db.Exec(r.Context(), `UPDATE crm_workspace_members SET role=$1 WHERE workspace_id=$2 AND user_id=$3`, in.Role, m.WorkspaceID, target); err != nil {
		serverError(w, r, err)
		return
	}
	s.audit(r, &m.WorkspaceID, &u.ID, "member.role", map[string]any{"userId": target, "from": cur, "to": in.Role})
	if in.Role != cur {
		var email, name, wsName, slug string
		if err := s.db.QueryRow(r.Context(), `SELECT u.email, coalesce(nullif(u.name,''),u.email), w.name, w.slug
			FROM crm_users u, crm_workspaces w WHERE u.id=$1 AND w.id=$2`, target, m.WorkspaceID).
			Scan(&email, &name, &wsName, &slug); err == nil {
			s.roleMail(name, email, wsName, slug, cur, in.Role, displayName(u.Name, u.Email))
		}
		s.notifyInApp(m.WorkspaceID, target, "role", "Your role changed to "+in.Role, "Changed by "+displayName(u.Name, u.Email), "/team")
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}

// DELETE /w/{ws}/members/{userId} — remove someone you outrank, or leave (non-owner).
func (s *Server) removeMember(w http.ResponseWriter, r *http.Request) {
	defer s.members.clear()
	m, u := currentMember(r), currentUser(r)
	target := chi.URLParam(r, "userId")
	cur, err := s.memberRole(r, m.WorkspaceID, target)
	if err != nil {
		fail(w, 404, "not found")
		return
	}
	self := target == u.ID
	if cur == "owner" || (!self && roleRank[m.Role] <= roleRank[cur]) || (!self && roleRank[m.Role] < roleRank["admin"]) {
		fail(w, 403, "you can't remove this member")
		return
	}
	if _, err := s.db.Exec(r.Context(), `DELETE FROM crm_workspace_members WHERE workspace_id=$1 AND user_id=$2`, m.WorkspaceID, target); err != nil {
		serverError(w, r, err)
		return
	}
	s.audit(r, &m.WorkspaceID, &u.ID, "member.remove", map[string]any{"userId": target, "self": self})
	go s.notifyMemberGone(m.WorkspaceID, u.ID, target, displayName(u.Name, u.Email), self)
	if !self {
		var email, name, wsName string
		if err := s.db.QueryRow(r.Context(), `SELECT u.email, coalesce(nullif(u.name,''),u.email), w.name
			FROM crm_users u, crm_workspaces w WHERE u.id=$1 AND w.id=$2`, target, m.WorkspaceID).
			Scan(&email, &name, &wsName); err == nil {
			s.notifyMail(email, "You were removed from "+wsName, "Hi "+displayName(name, email)+",\r\n\r\n"+
				displayName(u.Name, u.Email)+" removed you from \""+wsName+"\" on OmniOFM CRM.\r\n\r\n"+
				"If you think this was a mistake, contact a workspace admin.")
		}
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}

// ---- Settings ----

// PATCH /w/{ws} {name, kind, timezone} — admin+.
func (s *Server) updateWorkspace(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	var in struct {
		Name     string `json:"name"`
		Kind     string `json:"kind"`
		Timezone string `json:"timezone"`
	}
	if err := readJSON(r, &in); err != nil {
		fail(w, 400, "invalid request")
		return
	}
	in.Name = strings.TrimSpace(in.Name)
	if len(in.Name) < 2 || len(in.Name) > 80 || (in.Kind != "agency" && in.Kind != "creator") || !timezones[in.Timezone] {
		fail(w, 400, "invalid settings")
		return
	}
	if _, err := s.db.Exec(r.Context(), `UPDATE crm_workspaces SET name=$1,kind=$2,timezone=$3 WHERE id=$4`, in.Name, in.Kind, in.Timezone, m.WorkspaceID); err != nil {
		serverError(w, r, err)
		return
	}
	s.audit(r, &m.WorkspaceID, &u.ID, "workspace.update", map[string]any{"kind": in.Kind, "timezone": in.Timezone})
	writeJSON(w, 200, map[string]any{"ok": true})
}

// POST /w/{ws}/transfer {userId} — owner only; target must already be admin. Old owner becomes admin.
func (s *Server) transferOwnership(w http.ResponseWriter, r *http.Request) {
	defer s.members.clear()
	m, u := currentMember(r), currentUser(r)
	var in struct {
		UserID string `json:"userId"`
	}
	if err := readJSON(r, &in); err != nil {
		fail(w, 400, "invalid request")
		return
	}
	if role, err := s.memberRole(r, m.WorkspaceID, in.UserID); err != nil || role != "admin" {
		fail(w, 400, "new owner must be an admin of this workspace")
		return
	}
	err := pgx.BeginFunc(r.Context(), s.db, func(tx pgx.Tx) error {
		if _, err := tx.Exec(r.Context(), `UPDATE crm_workspace_members SET role='admin' WHERE workspace_id=$1 AND user_id=$2`, m.WorkspaceID, u.ID); err != nil {
			return err
		}
		if _, err := tx.Exec(r.Context(), `UPDATE crm_workspace_members SET role='owner' WHERE workspace_id=$1 AND user_id=$2`, m.WorkspaceID, in.UserID); err != nil {
			return err
		}
		_, err := tx.Exec(r.Context(), `UPDATE crm_workspaces SET owner_user_id=$1 WHERE id=$2`, in.UserID, m.WorkspaceID)
		return err
	})
	if err != nil {
		serverError(w, r, err)
		return
	}
	s.audit(r, &m.WorkspaceID, &u.ID, "workspace.transfer", map[string]any{"to": in.UserID})
	var email, name, wsName, slug string
	if err := s.db.QueryRow(r.Context(), `SELECT u.email, coalesce(nullif(u.name,''),u.email), w.name, w.slug
		FROM crm_users u, crm_workspaces w WHERE u.id=$1 AND w.id=$2`, in.UserID, m.WorkspaceID).
		Scan(&email, &name, &wsName, &slug); err == nil {
		s.roleMail(name, email, wsName, slug, "admin", "owner", displayName(u.Name, u.Email))
	}
	s.notifyInApp(m.WorkspaceID, in.UserID, "ownership", "You are now the owner", "Ownership was transferred to you by "+displayName(u.Name, u.Email), "/settings")
	writeJSON(w, 200, map[string]any{"ok": true})
}

// DELETE /w/{ws} {confirm: slug} — owner only.
func (s *Server) deleteWorkspace(w http.ResponseWriter, r *http.Request) {
	defer s.members.clear()
	m, u := currentMember(r), currentUser(r)
	var in struct {
		Confirm string `json:"confirm"`
	}
	if err := readJSON(r, &in); err != nil || in.Confirm != chi.URLParam(r, "ws") {
		fail(w, 400, "type the workspace URL to confirm")
		return
	}
	if _, err := s.db.Exec(r.Context(), `DELETE FROM crm_workspaces WHERE id=$1`, m.WorkspaceID); err != nil {
		serverError(w, r, err)
		return
	}
	s.audit(r, nil, &u.ID, "workspace.delete", map[string]any{"slug": in.Confirm})
	writeJSON(w, 200, map[string]any{"ok": true})
}

// ---- Public invite flow ----

type invitePreview struct {
	ID            string
	WorkspaceID   string
	WorkspaceName string
	WorkspaceSlug string
	Email         string
	Role          string
	InvitedBy     string
	Status        string
	ExpiresAt     time.Time
}

func (s *Server) loadInvite(r *http.Request) (*invitePreview, error) {
	var p invitePreview
	err := s.db.QueryRow(r.Context(), `
		SELECT i.id,w.id,w.name,w.slug,i.email,i.role,coalesce(nullif(u.name,''),u.email,''),i.status,i.expires_at
		FROM crm_workspace_invites i JOIN crm_workspaces w ON w.id=i.workspace_id
		LEFT JOIN crm_users u ON u.id=i.invited_by WHERE i.token_hash=$1`, hashToken(chi.URLParam(r, "token"))).
		Scan(&p.ID, &p.WorkspaceID, &p.WorkspaceName, &p.WorkspaceSlug, &p.Email, &p.Role, &p.InvitedBy, &p.Status, &p.ExpiresAt)
	if err != nil {
		return nil, err
	}
	if p.Status == "pending" && time.Now().After(p.ExpiresAt) {
		p.Status = "expired"
	}
	return &p, nil
}

// GET /invites/{token} — public preview for the invite page.
func (s *Server) getInvite(w http.ResponseWriter, r *http.Request) {
	p, err := s.loadInvite(r)
	if err != nil {
		fail(w, 404, "invite not found")
		return
	}
	writeJSON(w, 200, map[string]any{"workspaceName": p.WorkspaceName, "email": p.Email, "role": p.Role,
		"invitedBy": p.InvitedBy, "status": p.Status, "expiresAt": p.ExpiresAt})
}

// POST /invites/{token}/accept — signed-in user whose verified email matches.
func (s *Server) acceptInvite(w http.ResponseWriter, r *http.Request) {
	defer s.members.clear()
	u := currentUser(r)
	p, err := s.loadInvite(r)
	if err != nil || p.Status != "pending" {
		fail(w, 410, "this invite is no longer valid")
		return
	}
	if !strings.EqualFold(u.Email, p.Email) {
		fail(w, 403, "this invite is for a different email")
		return
	}
	if !u.Verified {
		fail(w, 403, "verify your email first")
		return
	}
	err = pgx.BeginFunc(r.Context(), s.db, func(tx pgx.Tx) error {
		tag, err := tx.Exec(r.Context(), `UPDATE crm_workspace_invites SET status='accepted', accepted_at=now() WHERE id=$1 AND status='pending'`, p.ID)
		if err != nil || tag.RowsAffected() == 0 {
			return errors.New("invite already used")
		}
		_, err = tx.Exec(r.Context(), `INSERT INTO crm_workspace_members(workspace_id,user_id,role) VALUES ($1,$2,$3)
			ON CONFLICT (workspace_id,user_id) DO NOTHING`, p.WorkspaceID, u.ID, p.Role)
		return err
	})
	if err != nil {
		fail(w, 410, "this invite is no longer valid")
		return
	}
	s.notifyInviteAccepted(p.ID, p.WorkspaceID, displayName(u.Name, u.Email))
	s.audit(r, &p.WorkspaceID, &u.ID, "invite.accept", map[string]any{"role": p.Role})
	writeJSON(w, 200, map[string]any{"slug": p.WorkspaceSlug})
}

// POST /invites/{token}/decline — the link holder can decline.
func (s *Server) declineInvite(w http.ResponseWriter, r *http.Request) {
	p, err := s.loadInvite(r)
	if err != nil || p.Status != "pending" {
		fail(w, 410, "this invite is no longer valid")
		return
	}
	s.db.Exec(r.Context(), `UPDATE crm_workspace_invites SET status='declined' WHERE id=$1 AND status='pending'`, p.ID)
	s.audit(r, &p.WorkspaceID, nil, "invite.decline", nil)
	writeJSON(w, 200, map[string]any{"ok": true})
}
