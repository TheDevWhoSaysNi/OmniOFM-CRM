package main

import (
	"net/http"
	"strconv"
	"time"
)

// GET /admin/audit?ws=&user=&action=&before=id — newest first. Super admin only.
func (s *Server) auditList(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	before, _ := strconv.ParseInt(q.Get("before"), 10, 64)
	limit, _ := strconv.Atoi(q.Get("limit"))
	if limit <= 0 || limit > 200 {
		limit = 100
	}
	rows, err := s.db.Query(r.Context(), `
		SELECT a.id, a.created_at, coalesce(w.name,''), coalesce(u.email,''), a.action, a.ip, a.detail::text
		FROM crm_audit_log a
		LEFT JOIN crm_workspaces w ON w.id=a.workspace_id
		LEFT JOIN crm_users u ON u.id=a.user_id
		WHERE ($1='' OR a.workspace_id::text=$1)
		  AND ($2='' OR a.user_id::text=$2)
		  AND ($3='' OR a.action ILIKE $3 || '%')
		  AND ($4=0 OR a.id<$4)
		ORDER BY a.id DESC LIMIT $5`,
		q.Get("ws"), q.Get("user"), q.Get("action"), before, limit)
	if err != nil {
		serverError(w, r, err)
		return
	}
	defer rows.Close()
	out := []map[string]any{}
	for rows.Next() {
		var id int64
		var at time.Time
		var ws, user, action, ip, detail string
		if rows.Scan(&id, &at, &ws, &user, &action, &ip, &detail) == nil {
			out = append(out, map[string]any{"id": id, "at": at, "workspace": ws, "user": user, "action": action, "ip": ip, "detail": detail})
		}
	}
	writeJSON(w, 200, map[string]any{"entries": out})
}

// GET /admin/audit/filters — workspace, user and action choices for the filter bar.
func (s *Server) auditFilters(w http.ResponseWriter, r *http.Request) {
	pairs := func(q string) []map[string]string {
		out := []map[string]string{}
		rows, err := s.db.Query(r.Context(), q)
		if err != nil {
			return out
		}
		defer rows.Close()
		for rows.Next() {
			var a, b string
			if rows.Scan(&a, &b) == nil {
				out = append(out, map[string]string{"id": a, "name": b})
			}
		}
		return out
	}
	writeJSON(w, 200, map[string]any{
		"workspaces": pairs(`SELECT w.id::text, w.name FROM crm_workspaces w WHERE w.id IN (SELECT workspace_id FROM crm_audit_log) ORDER BY w.name`),
		"users":      pairs(`SELECT id::text, coalesce(nullif(name,''),email) FROM crm_users WHERE id IN (SELECT user_id FROM crm_audit_log) ORDER BY 2`),
		"actions":    pairs(`SELECT DISTINCT action, action FROM crm_audit_log ORDER BY 1`),
	})
}
