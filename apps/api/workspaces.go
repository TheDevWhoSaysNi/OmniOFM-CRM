package main

import (
	"context"
	"errors"
	"net/http"
	"regexp"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

var slugRe = regexp.MustCompile(`^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$`)

var reservedSlugs = map[string]bool{"new": true, "demo": true, "api": true, "admin": true, "login": true, "signup": true}

var roleRank = map[string]int{"member": 1, "management": 2, "admin": 3, "owner": 4}

type Workspace struct {
	ID           string `json:"id"`
	Slug         string `json:"slug"`
	Name         string `json:"name"`
	Kind         string `json:"kind"`
	Timezone     string `json:"timezone"`
	Role         string `json:"role"`
	OnShift      bool   `json:"onShift"`
	CreatorCount int    `json:"creatorCount"`
	MemberCount  int    `json:"memberCount"`
}

type Member struct {
	WorkspaceID string
	Role        string
}

// GET /api/crm/me — user + their workspaces.
func (s *Server) getMe(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	rows, err := s.db.Query(r.Context(), `
		SELECT w.id,w.slug,w.name,w.kind,w.timezone,m.role,
		  CASE WHEN m.role IN ('owner','admin','management')
		    THEN (SELECT count(*) FROM crm_creators c WHERE c.workspace_id=w.id)
		    ELSE (SELECT count(*) FROM crm_creator_assignments ca WHERE ca.workspace_id=w.id AND ca.user_id=$1)
		  END,
		  (SELECT count(*) FROM crm_workspace_members wm WHERE wm.workspace_id=w.id)
		FROM crm_workspace_members m
		JOIN crm_workspaces w ON w.id=m.workspace_id WHERE m.user_id=$1 ORDER BY w.created_at`, u.ID)
	if err != nil {
		serverError(w, r, err)
		return
	}
	list, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (Workspace, error) {
		var x Workspace
		return x, row.Scan(&x.ID, &x.Slug, &x.Name, &x.Kind, &x.Timezone, &x.Role, &x.CreatorCount, &x.MemberCount)
	})
	if err != nil {
		serverError(w, r, err)
		return
	}
	var twoFA bool
	s.db.QueryRow(r.Context(), `SELECT totp_enabled FROM crm_users WHERE id=$1`, u.ID).Scan(&twoFA)
	writeJSON(w, 200, map[string]any{"user": u, "workspaces": list, "twoFactor": twoFA, "superAdmin": isSuperAdmin(u.Email)})
}

// slugProblem returns a user-facing reason the slug can't be used, or "".
func slugProblem(slug string) string {
	switch {
	case len(slug) < 3 || len(slug) > 40:
		return "URL must be 3-40 characters"
	case !slugRe.MatchString(slug):
		return "Use lowercase letters, numbers and dashes; no dash at the start or end"
	case reservedSlugs[slug]:
		return "That URL is reserved"
	}
	return ""
}

// GET /api/crm/workspaces/check?slug= — live availability check for the setup form.
func (s *Server) checkSlug(w http.ResponseWriter, r *http.Request) {
	slug := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("slug")))
	if p := slugProblem(slug); p != "" {
		writeJSON(w, 200, map[string]any{"available": false, "error": p})
		return
	}
	var taken bool
	s.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM crm_workspaces WHERE slug=$1)`, slug).Scan(&taken)
	if taken {
		writeJSON(w, 200, map[string]any{"available": false, "error": "That URL is taken"})
		return
	}
	writeJSON(w, 200, map[string]any{"available": true})
}

// POST /api/crm/workspaces {name, slug, kind} — self-serve create; caller becomes owner.
func (s *Server) createWorkspace(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var in struct {
		Name string `json:"name"`
		Slug string `json:"slug"`
		Kind string `json:"kind"`
	}
	if err := readJSON(r, &in); err != nil {
		fail(w, 400, "invalid request")
		return
	}
	in.Name = strings.TrimSpace(in.Name)
	in.Slug = strings.ToLower(strings.TrimSpace(in.Slug))
	switch {
	case len(in.Name) < 2 || len(in.Name) > 80:
		fail(w, 400, "name must be 2-80 characters")
		return
	case slugProblem(in.Slug) != "":
		fail(w, 400, slugProblem(in.Slug))
		return
	case in.Kind != "agency" && in.Kind != "creator":
		fail(w, 400, "invalid workspace type")
		return
	}
	var count int
	s.db.QueryRow(r.Context(), `SELECT count(*) FROM crm_workspaces WHERE owner_user_id=$1`, u.ID).Scan(&count)
	if count >= 10 {
		fail(w, 400, "workspace limit reached")
		return
	}

	var ws Workspace
	err := pgx.BeginFunc(r.Context(), s.db, func(tx pgx.Tx) error {
		if err := tx.QueryRow(r.Context(), `
			INSERT INTO crm_workspaces(slug,name,kind,owner_user_id) VALUES ($1,$2,$3,$4)
			RETURNING id,slug,name,kind,timezone`, in.Slug, in.Name, in.Kind, u.ID).
			Scan(&ws.ID, &ws.Slug, &ws.Name, &ws.Kind, &ws.Timezone); err != nil {
			return err
		}
		_, err := tx.Exec(r.Context(), `INSERT INTO crm_workspace_members(workspace_id,user_id,role) VALUES ($1,$2,'owner')`, ws.ID, u.ID)
		return err
	})
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		fail(w, 409, "that URL is taken")
		return
	}
	if err != nil {
		serverError(w, r, err)
		return
	}
	ws.Role = "owner"
	s.audit(r, &ws.ID, &u.ID, "workspace.create", map[string]any{"kind": ws.Kind})
	writeJSON(w, 201, ws)
}

// requireMember loads the caller's membership for {ws} (slug). Non-members get 404.
func (s *Server) requireMember(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u := currentUser(r)
		key := u.ID + "|" + chi.URLParam(r, "ws")
		if m, ok := s.members.get(key); ok {
			if s.adminOnlyBlocked(w, &m) {
				return
			}
			next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), memberKey, &m)))
			return
		}
		var m Member
		err := s.db.QueryRow(r.Context(), `
			SELECT w.id,m.role FROM crm_workspaces w JOIN crm_workspace_members m ON m.workspace_id=w.id
			WHERE w.slug=$1 AND m.user_id=$2`, chi.URLParam(r, "ws"), u.ID).Scan(&m.WorkspaceID, &m.Role)
		if errors.Is(err, pgx.ErrNoRows) {
			fail(w, 404, "not found")
			return
		}
		if err != nil {
			serverError(w, r, err)
			return
		}
		s.members.set(key, m)
		if s.adminOnlyBlocked(w, &m) {
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), memberKey, &m)))
	})
}

// adminOnlyBlocked enforces CRM_ADMIN_ONLY: during the first test only owners and admins can use the CRM.
func (s *Server) adminOnlyBlocked(w http.ResponseWriter, m *Member) bool {
	if s.cfg.AdminOnly && roleRank[m.Role] < roleRank["admin"] {
		fail(w, 403, "Only admins can open the CRM during the first test.")
		return true
	}
	return false
}

func currentMember(r *http.Request) *Member { return r.Context().Value(memberKey).(*Member) }

// requireRole allows the route only for members at or above min role.
func requireRole(min string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if roleRank[currentMember(r).Role] < roleRank[min] {
				fail(w, 403, "forbidden")
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// GET /api/crm/w/{ws}
func (s *Server) getWorkspace(w http.ResponseWriter, r *http.Request) {
	m := currentMember(r)
	ws := Workspace{Role: m.Role}
	err := s.db.QueryRow(r.Context(), `SELECT id,slug,name,kind,timezone,
		EXISTS(SELECT 1 FROM crm_chatter_shifts WHERE workspace_id=$1 AND user_id=$2 AND ended_at IS NULL),
		CASE WHEN $3
		  THEN (SELECT count(*) FROM crm_creators c WHERE c.workspace_id=$1)
		  ELSE (SELECT count(*) FROM crm_creator_assignments ca WHERE ca.workspace_id=$1 AND ca.user_id=$2)
		END,
		(SELECT count(*) FROM crm_workspace_members wm WHERE wm.workspace_id=$1)
		FROM crm_workspaces WHERE id=$1`, m.WorkspaceID, currentUser(r).ID, roleRank[m.Role] >= roleRank["management"]).
		Scan(&ws.ID, &ws.Slug, &ws.Name, &ws.Kind, &ws.Timezone, &ws.OnShift, &ws.CreatorCount, &ws.MemberCount)
	if err != nil {
		serverError(w, r, err)
		return
	}
	writeJSON(w, 200, ws)
}
