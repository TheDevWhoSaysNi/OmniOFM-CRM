package main

import (
	"testing"
	"time"
)

// RFC 6238 test vector: secret "12345678901234567890", T=59s gives 94287082 (8 digits), so the 6-digit code is 287082.
func TestTOTP(t *testing.T) {
	secret := []byte("12345678901234567890")
	if got := totpCode(secret, time.Unix(59, 0)); got != "287082" {
		t.Fatalf("got %s want 287082", got)
	}
	if !totpValid(secret, totpCode(secret, time.Now())) {
		t.Fatal("current code rejected")
	}
	if totpValid(secret, "abcdef") {
		t.Fatal("garbage accepted")
	}
}
