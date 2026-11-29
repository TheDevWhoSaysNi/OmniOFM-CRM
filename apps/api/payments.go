package main

// Credit purchases (simple): admin picks a pack -> we create an order and a SHKeeper invoice (wallet + amount)
// -> SHKeeper calls our webhook when paid -> we grant the credits in the entitlement service (once).
// Gateway: SHKeeper (crypto), its own instance for the CRM. Config:
//   SHKEEPER_URL, SHKEEPER_API_KEY, SHKEEPER_CRYPTO (default ETH-USDT), API_PUBLIC_URL (for the callback address)
//   CREDIT_PACKS  JSON, e.g. [{"id":"s","credits":10000,"priceCents":1000}]

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

type creditPack struct {
	ID         string `json:"id"`
	Credits    int64  `json:"credits"`
	PriceCents int64  `json:"priceCents"`
}

func creditPacks() []creditPack {
	var packs []creditPack
	if raw := os.Getenv("CREDIT_PACKS"); raw != "" && json.Unmarshal([]byte(raw), &packs) == nil && len(packs) > 0 {
		return packs
	}
	return []creditPack{{"small", 10000, 1000}, {"medium", 50000, 4500}, {"large", 200000, 16000}}
}

// GET /w/{ws}/billing/packs — admin+.
func (s *Server) billingPacks(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, map[string]any{"enabled": shkeeperReady(), "packs": creditPacks()})
}

// POST /w/{ws}/billing/checkout {packId} — admin+. Creates a SHKeeper invoice; returns the wallet + amount to pay.
func (s *Server) billingCheckout(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	if !shkeeperReady() {
		fail(w, 503, "Payments are not set up yet.")
		return
	}
	var in struct {
		PackID string `json:"packId"`
	}
	if readJSON(r, &in) != nil {
		fail(w, 400, "bad request")
		return
	}
	var pack *creditPack
	for _, p := range creditPacks() {
		if p.ID == in.PackID {
			p := p
			pack = &p
		}
	}
	if pack == nil {
		fail(w, 400, "unknown pack")
		return
	}
	var orderID string
	if err := s.db.QueryRow(r.Context(), `INSERT INTO crm_credit_orders(workspace_id,pack_id,credits,amount_cents,created_by)
		VALUES ($1,$2,$3,$4,$5) RETURNING id`, m.WorkspaceID, pack.ID, pack.Credits, pack.PriceCents, u.ID).Scan(&orderID); err != nil {
		serverError(w, r, err)
		return
	}
	coin := env("SHKEEPER_CRYPTO", "ETH-USDT")
	body, _ := json.Marshal(map[string]any{
		"external_id": orderID, "fiat": "USD", "amount": fmt.Sprintf("%.2f", float64(pack.PriceCents)/100),
		"callback_url": strings.TrimRight(os.Getenv("API_PUBLIC_URL"), "/") + "/webhooks/shkeeper",
	})
	req, _ := http.NewRequestWithContext(r.Context(), "POST",
		strings.TrimRight(os.Getenv("SHKEEPER_URL"), "/")+"/api/v1/"+url.PathEscape(coin)+"/payment_request", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Shkeeper-Api-Key", os.Getenv("SHKEEPER_API_KEY"))
	res, err := httpClient.Do(req)
	if err != nil {
		serverError(w, r, err)
		return
	}
	defer res.Body.Close()
	var out struct {
		Status      string `json:"status"`
		Wallet      string `json:"wallet"`
		Amount      any    `json:"amount"`
		DisplayName string `json:"display_name"`
	}
	if json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&out) != nil || res.StatusCode >= 300 || out.Status == "error" || out.Wallet == "" {
		serverError(w, r, fmt.Errorf("shkeeper invoice %d", res.StatusCode))
		return
	}
	s.audit(r, &m.WorkspaceID, &u.ID, "billing.checkout", map[string]any{"pack": pack.ID})
	writeJSON(w, 200, map[string]any{"orderId": orderID, "wallet": out.Wallet, "amount": out.Amount,
		"crypto": firstNonEmpty(out.DisplayName, coin), "usd": float64(pack.PriceCents) / 100})
}

// shkeeperVerify: X-Shkeeper-Signature = hex HMAC-SHA256(apiKey, "<timestamp>.<rawBody>"); stale timestamps rejected.
func shkeeperVerify(key, ts, sig string, raw []byte) bool {
	t, err := strconv.ParseInt(ts, 10, 64)
	if key == "" || sig == "" || err != nil || math.Abs(float64(time.Now().Unix()-t)) > 300 {
		return false
	}
	mac := hmac.New(sha256.New, []byte(key))
	mac.Write([]byte(ts + "."))
	mac.Write(raw)
	return hmac.Equal([]byte(hex.EncodeToString(mac.Sum(nil))), []byte(strings.TrimPrefix(sig, "sha256=")))
}

// POST /webhooks/shkeeper — SHKeeper calls this. Credits are granted once, when the invoice is PAID or OVERPAID.
func (s *Server) shkeeperWebhook(w http.ResponseWriter, r *http.Request) {
	raw, err := io.ReadAll(r.Body)
	if err != nil || !shkeeperVerify(os.Getenv("SHKEEPER_API_KEY"), r.Header.Get("X-Shkeeper-Timestamp"), r.Header.Get("X-Shkeeper-Signature"), raw) {
		fail(w, 401, "bad signature")
		return
	}
	var ev struct {
		ExternalID string `json:"external_id"`
		Status     string `json:"status"`
	}
	if json.Unmarshal(raw, &ev) != nil {
		fail(w, 400, "bad body")
		return
	}
	if st := strings.ToUpper(ev.Status); st != "PAID" && st != "OVERPAID" {
		w.WriteHeader(202) // partial / unpaid: SHKeeper calls again
		return
	}
	// Mark paid exactly once; only the request that flips pending -> paid grants credits.
	var wsID string
	var credits int64
	if s.db.QueryRow(r.Context(), `UPDATE crm_credit_orders SET status='paid', paid_at=now()
		WHERE id::text=$1 AND status='pending' RETURNING workspace_id, credits`, ev.ExternalID).Scan(&wsID, &credits) != nil {
		w.WriteHeader(202) // unknown or already paid
		return
	}
	if err := s.grantCredits(r, wsID, credits, "Purchase "+ev.ExternalID); err != nil {
		s.db.Exec(r.Context(), `UPDATE crm_credit_orders SET status='pending', paid_at=NULL WHERE id::text=$1`, ev.ExternalID)
		serverError(w, r, err) // 500 so SHKeeper retries
		return
	}
	w.WriteHeader(202)
}

func shkeeperReady() bool {
	return os.Getenv("SHKEEPER_URL") != "" && os.Getenv("SHKEEPER_API_KEY") != "" && os.Getenv("API_PUBLIC_URL") != ""
}

// grantCredits adds credits in the entitlement service: POST /v1/grant, which needs ENTITLEMENT_ADMIN_KEY.
func (s *Server) grantCredits(r *http.Request, wsID string, credits int64, reason string) error {
	body, _ := json.Marshal(map[string]any{"accountId": wsID, "amount": credits, "reason": reason})
	req, _ := http.NewRequestWithContext(r.Context(), "POST", strings.TrimRight(s.cfg.EntitlementURL, "/")+"/v1/grant", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+os.Getenv("ENTITLEMENT_ADMIN_KEY"))
	res, err := httpClient.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode >= 300 {
		return fmt.Errorf("entitlement grant %d", res.StatusCode)
	}
	return nil
}
