package main

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
)

// Persona is who the creator is, written by the team, so AI reply ideas stay in character and the memory job
// does not mistake her details for the fan's.
type Persona struct {
	Age         string `json:"age"`
	Location    string `json:"location"`
	Timezone    string `json:"timezone"`
	Personality string `json:"personality"`
	Sells       string `json:"sells"`    // content she makes and sells
	Do          string `json:"do"`       // rules the AI must follow
	Dont        string `json:"dont"`     // things the AI must never say or offer
	PetNames    string `json:"petNames"` // pet names and emojis she uses
}

func (p Persona) trimmed() Persona {
	t := func(v string, n int) string {
		v = strings.TrimSpace(v)
		if utf8.RuneCountInString(v) > n {
			v = string([]rune(v)[:n])
		}
		return v
	}
	return Persona{t(p.Age, 20), t(p.Location, 80), t(p.Timezone, 60), t(p.Personality, 500), t(p.Sells, 500), t(p.Do, 800), t(p.Dont, 800), t(p.PetNames, 200)}
}

func (s *Server) creatorPersona(ctx context.Context, wsID, creatorID string) Persona {
	var raw []byte
	var p Persona
	if s.db.QueryRow(ctx, `SELECT persona FROM crm_creators WHERE id=$1 AND workspace_id=$2`, creatorID, wsID).Scan(&raw) == nil {
		json.Unmarshal(raw, &p)
	}
	return p
}

// personaPrompt is the persona as prompt lines; empty when nothing is filled in.
func (p Persona) prompt() string {
	var b strings.Builder
	add := func(label, v string) {
		if v != "" {
			b.WriteString("- " + label + ": " + v + "\n")
		}
	}
	add("Age", p.Age)
	add("Lives in", p.Location)
	add("Timezone", p.Timezone)
	add("Personality", p.Personality)
	add("Content she makes and sells", p.Sells)
	add("Pet names and emojis she uses", p.PetNames)
	add("ALWAYS", p.Do)
	add("NEVER", p.Dont)
	return b.String()
}

// GET /w/{ws}/creators/{id}/persona — chatters only for creators assigned to them (same rule as the creator list).
func (s *Server) getPersona(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	id := chi.URLParam(r, "id")
	var ok bool
	s.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM crm_creators c WHERE c.id=$1 AND c.workspace_id=$2
		AND ($3 OR EXISTS(SELECT 1 FROM crm_creator_assignments a WHERE a.creator_id=c.id AND a.user_id=$4)))`,
		id, m.WorkspaceID, roleRank[m.Role] >= roleRank["management"], u.ID).Scan(&ok)
	if !ok {
		fail(w, 404, "creator not found")
		return
	}
	writeJSON(w, 200, s.creatorPersona(r.Context(), m.WorkspaceID, id))
}

// PUT /w/{ws}/creators/{id}/persona — manager+.
func (s *Server) putPersona(w http.ResponseWriter, r *http.Request) {
	var in Persona
	if readJSON(r, &in) != nil {
		fail(w, 400, "invalid persona")
		return
	}
	in = in.trimmed()
	tag, err := s.db.Exec(r.Context(), `UPDATE crm_creators SET persona=$3 WHERE id=$1 AND workspace_id=$2`,
		chi.URLParam(r, "id"), currentMember(r).WorkspaceID, mustJSON(in))
	if err != nil {
		serverError(w, r, err)
		return
	}
	if tag.RowsAffected() == 0 {
		fail(w, 404, "creator not found")
		return
	}
	writeJSON(w, 200, in)
}

// GET /w/{ws}/creators/stats — per creator: fans, unread chats, earnings (tips + unlocked PPV) in the last 7 and 30 days.
// Chatters only get their assigned creators.
func (s *Server) creatorStats(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	rows, err := s.db.Query(r.Context(), `
		SELECT c.id::text,
		  (SELECT count(*) FROM crm_conversations v WHERE v.creator_id=c.id),
		  (SELECT count(*) FROM crm_conversations v WHERE v.creator_id=c.id AND v.unread > 0),
		  coalesce((SELECT sum(x.tip_cents + CASE WHEN x.unlocked AND x.sender<>'fan' THEN x.price_cents ELSE 0 END)
		    FROM crm_messages x JOIN crm_conversations v ON v.id=x.conversation_id
		    WHERE v.creator_id=c.id AND x.created_at > now() - interval '7 days'), 0),
		  coalesce((SELECT sum(x.tip_cents + CASE WHEN x.unlocked AND x.sender<>'fan' THEN x.price_cents ELSE 0 END)
		    FROM crm_messages x JOIN crm_conversations v ON v.id=x.conversation_id
		    WHERE v.creator_id=c.id AND x.created_at > now() - interval '30 days'), 0),
		  EXISTS (SELECT 1 FROM jsonb_each_text(c.persona) e WHERE e.value <> '') -- any persona field filled in
		FROM crm_creators c
		WHERE c.workspace_id=$1 AND ($2 OR EXISTS(SELECT 1 FROM crm_creator_assignments a WHERE a.creator_id=c.id AND a.user_id=$3))`,
		m.WorkspaceID, roleRank[m.Role] >= roleRank["management"], u.ID)
	if err != nil {
		serverError(w, r, err)
		return
	}
	type stat struct {
		Fans       int   `json:"fans"`
		Unread     int   `json:"unread"`
		Earn7      int64 `json:"earn7Cents"`
		Earn30     int64 `json:"earn30Cents"`
		HasPersona bool  `json:"hasPersona"`
	}
	out := map[string]stat{}
	for rows.Next() {
		var id string
		var st stat
		if rows.Scan(&id, &st.Fans, &st.Unread, &st.Earn7, &st.Earn30, &st.HasPersona) == nil {
			out[id] = st
		}
	}
	rows.Close()
	writeJSON(w, 200, map[string]any{"stats": out})
}
