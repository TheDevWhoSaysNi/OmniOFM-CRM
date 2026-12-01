package main

import (
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

// Weekly shift schedule: who works which creator on which weekday and hours (workspace timezone).

type ScheduleSlot struct {
	ID        string  `json:"id"`
	UserID    string  `json:"userId"`
	UserName  string  `json:"userName"`
	CreatorID *string `json:"creatorId"`
	Weekday   int     `json:"weekday"`
	StartMin  int     `json:"startMin"`
	EndMin    int     `json:"endMin"`
}

// GET /w/{ws}/schedule — any member can see the roster.
func (s *Server) listSchedule(w http.ResponseWriter, r *http.Request) {
	m := currentMember(r)
	rows, err := s.db.Query(r.Context(), `SELECT sc.id, sc.user_id, coalesce(NULLIF(u.name,''), u.email), sc.creator_id, sc.weekday, sc.start_min, sc.end_min
		FROM crm_shift_slots sc JOIN crm_users u ON u.id = sc.user_id
		WHERE sc.workspace_id=$1 ORDER BY sc.weekday, sc.start_min`, m.WorkspaceID)
	if err != nil {
		serverError(w, r, err)
		return
	}
	slots, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (ScheduleSlot, error) {
		var x ScheduleSlot
		return x, row.Scan(&x.ID, &x.UserID, &x.UserName, &x.CreatorID, &x.Weekday, &x.StartMin, &x.EndMin)
	})
	if err != nil {
		serverError(w, r, err)
		return
	}
	writeJSON(w, 200, map[string]any{"slots": slots})
}

// POST /w/{ws}/schedule {userId, creatorId?, weekday, startMin, endMin} — management.
func (s *Server) addScheduleSlot(w http.ResponseWriter, r *http.Request) {
	m := currentMember(r)
	var in struct {
		UserID    string  `json:"userId"`
		CreatorID *string `json:"creatorId"`
		Weekday   int     `json:"weekday"`
		StartMin  int     `json:"startMin"`
		EndMin    int     `json:"endMin"`
	}
	if readJSON(r, &in) != nil || in.UserID == "" || in.Weekday < 0 || in.Weekday > 6 ||
		in.StartMin < 0 || in.StartMin > 1439 || in.EndMin <= in.StartMin || in.EndMin > 1440 {
		fail(w, 400, "Pick a person, a day, and an end time after the start time.")
		return
	}
	if in.CreatorID != nil && *in.CreatorID == "" {
		in.CreatorID = nil
	}
	// The person must belong to this workspace, and so must the creator.
	var ok bool
	s.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM crm_workspace_members WHERE workspace_id=$1 AND user_id=$2)`, m.WorkspaceID, in.UserID).Scan(&ok)
	if !ok {
		fail(w, 400, "That person is not on this team.")
		return
	}
	if in.CreatorID != nil {
		s.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM crm_creators WHERE workspace_id=$1 AND id=$2)`, m.WorkspaceID, *in.CreatorID).Scan(&ok)
		if !ok {
			fail(w, 400, "Unknown creator.")
			return
		}
	}
	// Same person can't have overlapping hours on one day.
	var clash bool
	s.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM crm_shift_slots WHERE workspace_id=$1 AND user_id=$2 AND weekday=$3 AND start_min < $5 AND end_min > $4)`,
		m.WorkspaceID, in.UserID, in.Weekday, in.StartMin, in.EndMin).Scan(&clash)
	if clash {
		fail(w, 409, "That person already has a shift at those hours.")
		return
	}
	if _, err := s.db.Exec(r.Context(), `INSERT INTO crm_shift_slots(workspace_id,user_id,creator_id,weekday,start_min,end_min) VALUES ($1,$2,$3,$4,$5,$6)`,
		m.WorkspaceID, in.UserID, in.CreatorID, in.Weekday, in.StartMin, in.EndMin); err != nil {
		serverError(w, r, err)
		return
	}
	writeJSON(w, 201, map[string]any{"ok": true})
}

// DELETE /w/{ws}/schedule/{id} — management.
func (s *Server) deleteScheduleSlot(w http.ResponseWriter, r *http.Request) {
	m := currentMember(r)
	s.db.Exec(r.Context(), `DELETE FROM crm_shift_slots WHERE id=$1 AND workspace_id=$2`, chi.URLParam(r, "id"), m.WorkspaceID)
	writeJSON(w, 200, map[string]any{"ok": true})
}
