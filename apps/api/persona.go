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

// GET /w/{ws}/creators/{id}/persona
func (s *Server) getPersona(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, s.creatorPersona(r.Context(), currentMember(r).WorkspaceID, chi.URLParam(r, "id")))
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
