package main

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"errors"
)

// AES-256-GCM over JSON. Key = SHA-256(TOKEN_ENCRYPTION_KEY) so any key format works.
type Sealer struct{ aead cipher.AEAD }

func newSealer(secret string) (*Sealer, error) {
	if len(secret) < 16 {
		return nil, errors.New("TOKEN_ENCRYPTION_KEY must be set (16+ chars)")
	}
	k := sha256.Sum256([]byte(secret))
	block, err := aes.NewCipher(k[:])
	if err != nil {
		return nil, err
	}
	g, err := cipher.NewGCM(block)
	return &Sealer{aead: g}, err
}

func (s *Sealer) Seal(v any) ([]byte, error) {
	plain, err := json.Marshal(v)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, s.aead.NonceSize())
	rand.Read(nonce)
	return s.aead.Seal(nonce, nonce, plain, nil), nil
}

func (s *Sealer) Open(data []byte, v any) error {
	n := s.aead.NonceSize()
	if len(data) < n {
		return errors.New("ciphertext too short")
	}
	plain, err := s.aead.Open(nil, data[:n], data[n:], nil)
	if err != nil {
		return err
	}
	return json.Unmarshal(plain, v)
}

func constantEqual(a, b string) bool {
	return len(a) > 0 && subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1
}

func hmacSHA256(key, msg []byte) []byte {
	m := hmac.New(sha256.New, key)
	m.Write(msg)
	return m.Sum(nil)
}
