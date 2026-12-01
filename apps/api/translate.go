package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"strings"
	"time"
	"unicode/utf8"
)

// Translator: a self-hosted LibreTranslate server (LIBRETRANSLATE_URL, optional LIBRETRANSLATE_API_KEY).
// Chats can be adult content, so we do not send them to Google/DeepL/etc. Messages stay on our own server.
func libreTranslate(ctx context.Context, text, to string) (string, string, error) {
	base := strings.TrimRight(strings.TrimSpace(os.Getenv("LIBRETRANSLATE_URL")), "/")
	if base == "" {
		return "", "", fmt.Errorf("LIBRETRANSLATE_URL is not set")
	}
	if to == "zh-CN" {
		to = "zh"
	}
	body, _ := json.Marshal(map[string]string{"q": text, "source": "auto", "target": to, "format": "text", "api_key": os.Getenv("LIBRETRANSLATE_API_KEY")})
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, "POST", base+"/translate", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return "", "", err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		b, _ := io.ReadAll(io.LimitReader(res.Body, 200))
		return "", "", fmt.Errorf("status %d %s", res.StatusCode, strings.Join(strings.Fields(string(b)), " "))
	}
	var j struct {
		Text     string `json:"translatedText"`
		Detected struct {
			Language string `json:"language"`
		} `json:"detectedLanguage"`
	}
	if err := json.NewDecoder(res.Body).Decode(&j); err != nil || j.Text == "" {
		return "", "", fmt.Errorf("bad response")
	}
	return j.Text, j.Detected.Language, nil
}

// POST /w/{ws}/translate {text, to} -> {text, from}
func (s *Server) translate(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Text string `json:"text"`
		To   string `json:"to"`
	}
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10)).Decode(&in) != nil {
		writeJSON(w, 400, map[string]string{"error": "bad request"})
		return
	}
	in.Text, in.To = strings.TrimSpace(in.Text), strings.TrimSpace(in.To)
	if in.Text == "" || utf8.RuneCountInString(in.Text) > 2000 || in.To == "" || len(in.To) > 8 {
		writeJSON(w, 400, map[string]string{"error": "text must be 1-2000 characters and a target language is required"})
		return
	}
	text, from, err := libreTranslate(r.Context(), in.Text, in.To)
	if err != nil {
		log.Printf("translate: %v", err)
		writeJSON(w, 502, map[string]string{"error": "translator is not available"})
		return
	}
	writeJSON(w, 200, map[string]string{"text": text, "from": from})
}
