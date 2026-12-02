package main

import (
	"testing"
	"time"
)

func TestMergeFacts(t *testing.T) {
	old := map[string]string{"work": "bus driver", "family": "wife (chatter said)"}
	got := mergeFacts(old, map[string]any{
		"work":     "",                     // empty: keep old
		"family":   "wife, 2 kids",         // locked: ignored
		"likes":    []any{"beach", "crab"}, // list: joined
		"age":      "unknown",              // placeholder: ignored
		"hacker":   "x",                    // not a known field: ignored
		"location": "Hialeah",
	}, []string{"family"})
	want := map[string]string{"work": "bus driver", "family": "wife (chatter said)", "likes": "beach, crab", "location": "Hialeah"}
	if len(got) != len(want) {
		t.Fatalf("got %v", got)
	}
	for k, v := range want {
		if got[k] != v {
			t.Fatalf("%s = %q, want %q (all: %v)", k, got[k], v, got)
		}
	}
}

func TestMemoryLines(t *testing.T) {
	at := time.Date(2026, 4, 25, 0, 0, 0, 0, time.UTC)
	lines := memoryLines([]memMsg{
		{Sender: "fan", Text: "hi", At: at},
		{Sender: "fan", Text: "NI-TEST!", At: at},
		{Sender: "creator", Text: "how was your day", At: at},
		{Sender: "fan", Text: "my wife is vegan lol", At: at},
		{Sender: "creator", Text: "for u", Price: 2067, Unlocked: true, At: at},
		{Sender: "fan", Tip: 500, At: at},
	})
	want := []string{
		"[2026-04-25] fan: my wife is vegan lol",
		"[2026-04-25] creator sent pay-to-view $20.67, fan BOUGHT",
		"[2026-04-25] fan tipped $5.00 ",
	}
	if len(lines) != len(want) {
		t.Fatalf("got %q", lines)
	}
	for i := range want {
		if lines[i] != want[i] {
			t.Fatalf("line %d = %q, want %q", i, lines[i], want[i])
		}
	}
}
