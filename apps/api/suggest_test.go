package main

import "testing"

func TestParseSuggestions(t *testing.T) {
	for _, in := range []string{
		"```json\n[\"a\", \"b\", \"c\"]\n```",
		`[["a", "b", "c"]]`,
		`[{"text":"a"},{"text":"b"},{"text":"c"}]`,
	} {
		if got := parseSuggestions(in); len(got) != 3 || got[0] != "a" {
			t.Fatalf("%q -> %v", in, got)
		}
	}
	if parseSuggestions("sorry, I can't") != nil {
		t.Fatal("expected nil for no JSON")
	}
}
