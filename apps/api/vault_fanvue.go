package main

// Fanvue library: browse and manage the media a creator already has in their Fanvue vault
// (same filters as fanvue.com/vault). Manager+ only. Live from Fanvue, nothing is copied.

import (
	"errors"
	"log"
	"net/http"
	"net/url"
	"strconv"
	"strings"
)

var fanvueTypes = map[string]bool{"image": true, "video": true, "audio": true, "document": true}
var fanvueUsage = map[string]bool{"subscribers": true, "followers": true, "ppv": true, "mass_messages": true}

type FanvueMedia struct {
	ID         string `json:"id"`
	MediaType  string `json:"mediaType"`
	Name       string `json:"name"`
	Caption    string `json:"caption"`
	PriceCents int64  `json:"priceCents"`
	Status     string `json:"status"`
	Thumb      string `json:"thumb"`
	Main       string `json:"main"`
	CreatedAt  string `json:"createdAt"`
}

// creatorFor checks the creator belongs to this workspace and returns its Fanvue token + API base.
func (s *Server) creatorFor(r *http.Request) (token, base string, err error) {
	m := currentMember(r)
	id := r.URL.Query().Get("creatorId")
	var exists bool
	s.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM crm_creators WHERE id::text=$1 AND workspace_id=$2)`, id, m.WorkspaceID).Scan(&exists)
	if !exists {
		return "", "", errors.New("unknown creator")
	}
	token, base, err = s.creatorTarget(r.Context(), id)
	if err != nil {
		log.Printf("fanvue library target: %v", err)
		return "", "", errors.New("Fanvue connection needs attention (reconnect it on the Connections page)")
	}
	return token, base, nil
}

// GET /w/{ws}/vault/fanvue?creatorId&mediaType&usage&folder&name&page
func (s *Server) listFanvueLibrary(w http.ResponseWriter, r *http.Request) {
	token, base, cerr := s.creatorFor(r)
	if cerr != nil {
		fail(w, 400, cerr.Error())
		return
	}
	in := r.URL.Query()
	q := url.Values{"variants": {"thumbnail,main"}, "size": {"24"}}
	if p, _ := strconv.Atoi(in.Get("page")); p > 1 {
		q.Set("page", strconv.Itoa(p))
	} else {
		q.Set("page", "1")
	}
	if t := in.Get("mediaType"); fanvueTypes[t] {
		q.Set("mediaType", t)
	}
	if u := in.Get("usage"); fanvueUsage[u] {
		q.Set("usage", u)
	}
	if f := in.Get("folder"); f != "" {
		q.Set("folderName", f)
	}
	if n := strings.TrimSpace(in.Get("name")); n != "" {
		q.Set("name", n)
	}
	res, err := fanvueDo(r.Context(), token, "GET", base+"/media", q, nil)
	if err != nil {
		fail(w, 502, "Fanvue: "+err.Error())
		return
	}
	items := []FanvueMedia{}
	for _, m := range list(res) {
		it := FanvueMedia{ID: str(m, "uuid"), MediaType: str(m, "mediaType"), Name: str(m, "name"), Caption: str(m, "caption"),
			PriceCents: int64(num(m, "recommendedPrice")), Status: str(m, "status"), CreatedAt: str(m, "createdAt")}
		vars, _ := m["variants"].([]any)
		for _, v := range vars {
			vm, _ := v.(map[string]any)
			switch str(vm, "variantType") {
			case "thumbnail":
				it.Thumb = str(vm, "url")
			case "main":
				it.Main = str(vm, "url")
			}
		}
		items = append(items, it)
	}
	writeJSON(w, 200, map[string]any{"items": items, "hasMore": hasMore(res)})
}

// GET /w/{ws}/vault/fanvue/folders?creatorId
func (s *Server) listFanvueFolders(w http.ResponseWriter, r *http.Request) {
	token, base, cerr := s.creatorFor(r)
	if cerr != nil {
		fail(w, 400, cerr.Error())
		return
	}
	res, err := fanvueDo(r.Context(), token, "GET", base+"/vault/folders", url.Values{"size": {"50"}}, nil)
	if err != nil {
		fail(w, 502, "Fanvue: "+err.Error())
		return
	}
	names := []string{}
	for _, f := range list(res) {
		if n := str(f, "name"); n != "" {
			names = append(names, n)
		}
	}
	writeJSON(w, 200, map[string]any{"folders": names})
}

// PATCH /w/{ws}/vault/fanvue/{mediaId}?creatorId {name, priceCents}
func (s *Server) updateFanvueMedia(w http.ResponseWriter, r *http.Request) {
	token, base, cerr := s.creatorFor(r)
	var in struct {
		Name       string `json:"name"`
		PriceCents int64  `json:"priceCents"`
	}
	if cerr != nil || readJSON(r, &in) != nil || strings.TrimSpace(in.Name) == "" || len(in.Name) > 255 || in.PriceCents < 0 || in.PriceCents > 50000 || !uuidRe.MatchString(chiParam(r, "mediaId")) {
		fail(w, 400, "invalid request")
		return
	}
	if _, err := fanvueDo(r.Context(), token, "PATCH", base+"/media/"+chiParam(r, "mediaId"), nil,
		map[string]any{"name": strings.TrimSpace(in.Name), "recommendedPrice": in.PriceCents}); err != nil {
		fail(w, 502, "Fanvue: "+err.Error())
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}

// DELETE /w/{ws}/vault/fanvue/{mediaId}?creatorId
func (s *Server) deleteFanvueMedia(w http.ResponseWriter, r *http.Request) {
	token, base, cerr := s.creatorFor(r)
	if cerr != nil || !uuidRe.MatchString(chiParam(r, "mediaId")) {
		fail(w, 400, "invalid request")
		return
	}
	if _, err := fanvueDo(r.Context(), token, "DELETE", base+"/media/"+chiParam(r, "mediaId"), nil, nil); err != nil {
		fail(w, 502, "Fanvue: "+err.Error())
		return
	}
	m, u := currentMember(r), currentUser(r)
	s.audit(r, &m.WorkspaceID, &u.ID, "vault.fanvue_delete", map[string]any{"media": chiParam(r, "mediaId")})
	writeJSON(w, 200, map[string]any{"ok": true})
}
