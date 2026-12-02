package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

type GifItem struct {
	ID     string `json:"id"`
	Format string `json:"format"`
	Title  string `json:"title,omitempty"`
	URL    string `json:"url"`
	Width  int    `json:"width"`
	Height int    `json:"height"`
}

var curatedGifs = []GifItem{
	{ID: "l0MYt5jPR6QX5pnqM", Format: "GIF", Title: "Happy dance excited", URL: "https://media.giphy.com/media/l0MYt5jPR6QX5pnqM/giphy.gif", Width: 370, Height: 208},
	{ID: "3oriO0OEd9QIDdllqo", Format: "GIF", Title: "Cute cat love eyes", URL: "https://media.giphy.com/media/3oriO0OEd9QIDdllqo/giphy.gif", Width: 330, Height: 328},
	{ID: "l4pTdcifPZLpDjL1e", Format: "GIF", Title: "Heart love kiss", URL: "https://media.giphy.com/media/l4pTdcifPZLpDjL1e/giphy.gif", Width: 480, Height: 480},
	{ID: "MDJ9IbxxvDUQM", Format: "GIF", Title: "Cat kiss muah", URL: "https://media.giphy.com/media/MDJ9IbxxvDUQM/giphy.gif", Width: 400, Height: 225},
	{ID: "5GoVLqeAOo6PK", Format: "GIF", Title: "OMG excited", URL: "https://media.giphy.com/media/5GoVLqeAOo6PK/giphy.gif", Width: 480, Height: 270},
	{ID: "artj92V8o75VPL7AeQ", Format: "GIF", Title: "Celebrate cheers", URL: "https://media.giphy.com/media/artj92V8o75VPL7AeQ/giphy.gif", Width: 480, Height: 480},
	{ID: "10UeedrT5MIfPG", Format: "GIF", Title: "Happy smile hype", URL: "https://media.giphy.com/media/10UeedrT5MIfPG/giphy.gif", Width: 480, Height: 350},
	{ID: "blSTtZehjAZ8I", Format: "GIF", Title: "Party dance vibe", URL: "https://media.giphy.com/media/blSTtZehjAZ8I/giphy.gif", Width: 250, Height: 193},
	{ID: "26ufdipQqU2lhNA4g", Format: "GIF", Title: "Mind blown wow", URL: "https://media.giphy.com/media/26ufdipQqU2lhNA4g/giphy.gif", Width: 200, Height: 200},
	{ID: "3o7abKhOpu0NwenH3O", Format: "GIF", Title: "Yes thumbs up", URL: "https://media.giphy.com/media/v1.Y2lkPTc5MGI3NjExYzQ0Z2lwc3k/3o7abKhOpu0NwenH3O/giphy.gif", Width: 480, Height: 270},
	{ID: "ZBQhoZC0nqknSviPqT", Format: "GIF", Title: "Laughing funny lol", URL: "https://media.giphy.com/media/ZBQhoZC0nqknSviPqT/giphy.gif", Width: 306, Height: 320},
}

func fetchJSON(ctx context.Context, rawURL string, out any) bool {
	cctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(cctx, "GET", rawURL, nil)
	if err != nil {
		return false
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil || res.StatusCode < 200 || res.StatusCode >= 300 {
		if res != nil {
			res.Body.Close()
		}
		return false
	}
	defer res.Body.Close()
	return json.NewDecoder(res.Body).Decode(out) == nil
}

// GET /w/{ws}/gifs?q=... — searches Klipy/Giphy/Tenor if configured, or returns curated GIFs.
func (s *Server) listGifs(w http.ResponseWriter, r *http.Request) {
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	if len(q) > 80 {
		q = q[:80]
	}

	if klipyKey := strings.TrimSpace(os.Getenv("KLIPY_API_KEY")); klipyKey != "" {
		endpoint := "trending"
		params := url.Values{"per_page": {"24"}}
		if q != "" {
			endpoint = "search"
			params.Set("q", q)
		}
		var j struct {
			Data struct {
				Data []struct {
					ID    any    `json:"id"`
					Slug  string `json:"slug"`
					Title string `json:"title"`
					File  struct {
						MD struct {
							Webp *struct {
								URL           string
								Width, Height int
							} `json:"webp"`
							Gif *struct {
								URL           string
								Width, Height int
							} `json:"gif"`
						} `json:"md"`
					} `json:"file"`
				} `json:"data"`
			} `json:"data"`
		}
		u := fmt.Sprintf("https://api.klipy.com/api/v1/%s/gifs/%s?%s", url.PathEscape(klipyKey), endpoint, params.Encode())
		if fetchJSON(r.Context(), u, &j) {
			items := make([]GifItem, 0, len(j.Data.Data))
			for _, g := range j.Data.Data {
				media, format := g.File.MD.Webp, "WEBP"
				if media == nil || media.URL == "" {
					media, format = g.File.MD.Gif, "GIF"
				}
				if media == nil || media.URL == "" {
					continue
				}
				id := firstNonEmpty(g.Slug, fmt.Sprint(g.ID))
				items = append(items, GifItem{
					ID: id, Format: format, Title: g.Title, URL: media.URL,
					Width: max(1, media.Width), Height: max(1, media.Height),
				})
			}
			writeJSON(w, 200, map[string]any{"gifs": items, "provider": "klipy"})
			return
		}
	}

	if giphyKey := strings.TrimSpace(os.Getenv("GIPHY_API_KEY")); giphyKey != "" {
		endpoint := "trending"
		params := url.Values{"api_key": {giphyKey}, "limit": {"24"}, "rating": {"r"}}
		if q != "" {
			endpoint = "search"
			params.Set("q", q)
		}
		var j struct {
			Data []struct {
				ID     string `json:"id"`
				Title  string `json:"title"`
				Images struct {
					FixedHeight *struct{ URL, Width, Height string } `json:"fixed_height"`
					Original    *struct{ URL, Width, Height string } `json:"original"`
				} `json:"images"`
			} `json:"data"`
		}
		if fetchJSON(r.Context(), "https://api.giphy.com/v1/gifs/"+endpoint+"?"+params.Encode(), &j) {
			items := make([]GifItem, 0, len(j.Data))
			for _, g := range j.Data {
				img := g.Images.FixedHeight
				if img == nil || img.URL == "" {
					img = g.Images.Original
				}
				if img == nil || img.URL == "" {
					continue
				}
				items = append(items, GifItem{
					ID: g.ID, Format: "GIF", Title: g.Title, URL: img.URL,
					Width: max(1, atoiDefault(img.Width, 320)), Height: max(1, atoiDefault(img.Height, 240)),
				})
			}
			writeJSON(w, 200, map[string]any{"gifs": items, "provider": "giphy"})
			return
		}
	}

	if tenorKey := strings.TrimSpace(os.Getenv("TENOR_API_KEY")); tenorKey != "" {
		endpoint := "featured"
		params := url.Values{"key": {tenorKey}, "limit": {"24"}, "media_filter": {"gif,webp"}}
		if q != "" {
			endpoint = "search"
			params.Set("q", q)
		}
		var j struct {
			Results []struct {
				ID          string `json:"id"`
				Description string `json:"content_description"`
				Media       struct {
					Gif *struct {
						URL  string
						Dims []int
					} `json:"gif"`
					TinyGif *struct {
						URL  string
						Dims []int
					} `json:"tinygif"`
					Webp *struct {
						URL  string
						Dims []int
					} `json:"webp"`
				} `json:"media_formats"`
			} `json:"results"`
		}
		if fetchJSON(r.Context(), "https://tenor.googleapis.com/v2/"+endpoint+"?"+params.Encode(), &j) {
			items := make([]GifItem, 0, len(j.Results))
			for _, g := range j.Results {
				m, format := g.Media.Gif, "GIF"
				if m == nil || m.URL == "" {
					m = g.Media.TinyGif
				}
				if m == nil || m.URL == "" {
					m, format = g.Media.Webp, "WEBP"
				}
				if m == nil || m.URL == "" {
					continue
				}
				w, h := 320, 240
				if len(m.Dims) >= 2 {
					w, h = max(1, m.Dims[0]), max(1, m.Dims[1])
				}
				items = append(items, GifItem{ID: g.ID, Format: format, Title: g.Description, URL: m.URL, Width: w, Height: h})
			}
			writeJSON(w, 200, map[string]any{"gifs": items, "provider": "tenor"})
			return
		}
	}

	// Curated fallback (works with no API keys)
	items := curatedGifs
	if q != "" {
		lq := strings.ToLower(q)
		filtered := make([]GifItem, 0, len(curatedGifs))
		for _, g := range curatedGifs {
			if strings.Contains(strings.ToLower(g.Title), lq) {
				filtered = append(filtered, g)
			}
		}
		items = filtered
	}
	writeJSON(w, 200, map[string]any{"gifs": items, "provider": "curated"})
}

func atoiDefault(s string, def int) int {
	n := 0
	for _, ch := range s {
		if ch < '0' || ch > '9' {
			return def
		}
		n = n*10 + int(ch-'0')
	}
	if n == 0 {
		return def
	}
	return n
}
