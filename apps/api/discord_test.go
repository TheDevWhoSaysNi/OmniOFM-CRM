package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestPostDiscord(t *testing.T) {
	var got map[string]string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		json.NewDecoder(r.Body).Decode(&got)
		w.WriteHeader(204)
	}))
	defer srv.Close()
	if err := postDiscord(context.Background(), srv.URL, "hello"); err != nil {
		t.Fatal(err)
	}
	if got["content"] != "hello" {
		t.Fatalf("content = %q", got["content"])
	}
}
