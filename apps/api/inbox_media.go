package main

import (
	"io"
	"log"
	"net/http"
	"net/url"
	"strconv"
	"strings"
)

const maxChatUpload = 100 << 20 // 100 MB, same cap as the Chatbot's device attach

// GET /w/{ws}/conversations/{id}/fanvue-media?page=&name= — the chat's creator's own Fanvue vault, so chatters can pick from it.
func (s *Server) convFanvueMedia(w http.ResponseWriter, r *http.Request) {
	c, err := s.loadConv(r)
	if err != nil {
		fail(w, 404, "not found")
		return
	}
	token, base, _, _, err := s.fanvueTarget(r.Context(), c.ID)
	if err != nil {
		fail(w, 400, "Fanvue connection needs attention (reconnect it on the Connections page)")
		return
	}
	q := url.Values{"variants": {"thumbnail,main"}, "size": {"24"}, "page": {"1"}}
	if p, _ := strconv.Atoi(r.URL.Query().Get("page")); p > 1 {
		q.Set("page", strconv.Itoa(p))
	}
	if n := strings.TrimSpace(r.URL.Query().Get("name")); n != "" {
		q.Set("name", n)
	}
	res, err := fanvueDo(r.Context(), token, "GET", base+"/media", q, nil)
	if err != nil {
		log.Printf("conv fanvue media %s: %v", c.ID, err)
		fail(w, 502, "Could not load the Fanvue vault")
		return
	}
	items := []FanvueMedia{}
	for _, m := range list(res) {
		it := FanvueMedia{ID: str(m, "uuid"), MediaType: str(m, "mediaType"), Name: str(m, "name"), PriceCents: int64(num(m, "recommendedPrice")), Status: str(m, "status")}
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

// POST /w/{ws}/conversations/{id}/upload (multipart: file) — uploads a device file straight to Fanvue and returns its media id.
// The browser then sends it with POST .../messages {fanvueMediaIds, mediaType, priceCents, text}.
func (s *Server) uploadChatMedia(w http.ResponseWriter, r *http.Request) {
	c, err := s.loadConv(r)
	if err != nil {
		fail(w, 404, "not found")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxChatUpload+1<<20)
	file, hdr, err := r.FormFile("file")
	if err != nil {
		fail(w, 400, "choose a file (JPG, PNG, WebP, GIF, MP4 or MOV, up to 100 MB)")
		return
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxChatUpload+1))
	if err != nil || len(data) == 0 || len(data) > maxChatUpload {
		fail(w, 400, "file must be under 100 MB")
		return
	}
	var mediaType string
	sniffed := http.DetectContentType(data[:min(len(data), 512)])
	declared := strings.ToLower(strings.Split(hdr.Header.Get("Content-Type"), ";")[0])
	switch sniffed {
	case "image/jpeg", "image/png", "image/webp", "image/gif":
		mediaType = "image"
	case "video/mp4", "video/quicktime":
		mediaType = "video"
	case "audio/mpeg", "audio/mp4", "audio/wav", "audio/wave", "audio/ogg":
		mediaType = "audio"
	default:
		// MOV/MP4/M4A/WEBM are sometimes sniffed as octet-stream or application/ogg: fall back to the declared type.
		switch {
		case declared == "video/mp4" || declared == "video/quicktime":
			mediaType = "video"
		case strings.HasPrefix(declared, "audio/"):
			mediaType = "audio"
		default:
			fail(w, 400, "only JPG, PNG, WebP, GIF, MP4, MOV or audio (MP3, M4A, WAV, OGG, WEBM) files")
			return
		}
	}
	token, base, _, _, err := s.fanvueTarget(r.Context(), c.ID)
	if err != nil {
		fail(w, 400, "Fanvue connection needs attention (reconnect it on the Connections page)")
		return
	}
	name := strings.Map(func(r rune) rune {
		if r == '/' || r == '\\' || r < 32 {
			return '_'
		}
		return r
	}, hdr.Filename)
	id, err := uploadFanvueMediaBytes(r.Context(), token, base, name, mediaType, data)
	if err != nil {
		log.Printf("chat upload %s: %v", c.ID, err)
		fail(w, 502, "Fanvue did not accept the file")
		return
	}
	writeJSON(w, 200, map[string]any{"id": id, "mediaType": mediaType, "name": name})
}

// GET /w/{ws}/conversations/{id}/fanvue-notes — the creator's note about this fan, kept on Fanvue.
func (s *Server) fanvueNotes(w http.ResponseWriter, r *http.Request) {
	c, err := s.loadConv(r)
	if err != nil {
		fail(w, 404, "not found")
		return
	}
	token, base, _, fanExt, err := s.fanvueTarget(r.Context(), c.ID)
	if err != nil {
		fail(w, 400, "Fanvue connection needs attention (reconnect it on the Connections page)")
		return
	}
	res, err := fanvueDo(r.Context(), token, "GET", base+"/chats/"+url.PathEscape(fanExt)+"/notes", nil, nil)
	if err != nil {
		log.Printf("fanvue notes %s: %v", c.ID, err)
		fail(w, 502, "Could not load the Fanvue note")
		return
	}
	writeJSON(w, 200, map[string]any{"notes": str(res, "notes")})
}

// PUT /w/{ws}/conversations/{id}/fanvue-notes {notes} — saves the note back to Fanvue.
func (s *Server) saveFanvueNotes(w http.ResponseWriter, r *http.Request) {
	c, err := s.loadConv(r)
	if err != nil {
		fail(w, 404, "not found")
		return
	}
	var in struct {
		Notes string `json:"notes"`
	}
	if readJSON(r, &in) != nil || len(in.Notes) > 5000 {
		fail(w, 400, "notes must be 5000 characters or less")
		return
	}
	token, base, _, fanExt, err := s.fanvueTarget(r.Context(), c.ID)
	if err != nil {
		fail(w, 400, "Fanvue connection needs attention (reconnect it on the Connections page)")
		return
	}
	if _, err := fanvueDo(r.Context(), token, "PUT", base+"/chats/"+url.PathEscape(fanExt)+"/notes", nil, map[string]any{"notes": in.Notes}); err != nil {
		log.Printf("fanvue notes save %s: %v", c.ID, err)
		fail(w, 502, "Fanvue did not accept the note")
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}
