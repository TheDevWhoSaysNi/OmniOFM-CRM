package main

// Tip credit overrides (CRM issue #3). The data and the rules live in fanvue-agency-qc; the CRM is the screen.
// Admin+ only. Each call goes to the QC bridge with the service token, scoped to this workspace's Fanvue agency.
//   QC_BRIDGE_URL            base URL of fanvue-agency-qc
//   CRM_BRIDGE_SERVICE_TOKEN sent as x-crm-service-token

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
)

// qcAgency returns the Fanvue agency uuid connected to this workspace ("" if none).
func (s *Server) qcAgency(ctx context.Context, wsID string) string {
	var id string
	s.db.QueryRow(ctx, `SELECT external_id FROM crm_service_connections
		WHERE workspace_id=$1 AND provider='fanvue' AND mode='agency' ORDER BY created_at LIMIT 1`, wsID).Scan(&id)
	return id
}

// qcProxy forwards one call to the QC bridge and writes the answer back unchanged.
func (s *Server) qcProxy(w http.ResponseWriter, r *http.Request, method, path string, q url.Values, body map[string]any) {
	m := currentMember(r)
	base, token := strings.TrimRight(os.Getenv("QC_BRIDGE_URL"), "/"), os.Getenv("CRM_BRIDGE_SERVICE_TOKEN")
	if base == "" || token == "" {
		writeJSON(w, 200, map[string]any{"configured": false})
		return
	}
	agency := s.qcAgency(r.Context(), m.WorkspaceID)
	if agency == "" {
		writeJSON(w, 200, map[string]any{"configured": true, "connected": false})
		return
	}
	if q == nil {
		q = url.Values{}
	}
	q.Set("agency", agency)
	var rd io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rd = bytes.NewReader(b)
	}
	req, _ := http.NewRequestWithContext(r.Context(), method, base+"/api/crm/tip-credit-overrides"+path+"?"+q.Encode(), rd)
	req.Header.Set("x-crm-service-token", token)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := httpClient.Do(req)
	if err != nil {
		fail(w, 502, "The QC service is unreachable right now.")
		return
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(res.Body, 4<<20))
	var out map[string]any
	if json.Unmarshal(raw, &out) != nil {
		fail(w, 502, "The QC service sent an unexpected answer.")
		return
	}
	if res.StatusCode < 300 {
		out["configured"], out["connected"] = true, true
	}
	writeJSON(w, res.StatusCode, out)
}

// GET /w/{ws}/tip-overrides?month=YYYY-MM&creator=&voided=1
func (s *Server) listTipOverrides(w http.ResponseWriter, r *http.Request) {
	q := url.Values{}
	for _, k := range []string{"month", "creator", "voided"} {
		if v := r.URL.Query().Get(k); v != "" {
			q.Set(k, v)
		}
	}
	s.qcProxy(w, r, "GET", "", q, nil)
}

// GET /w/{ws}/tip-overrides/tip/{invoiceId} — the tip, its automatic credit and the chatters it can go to.
func (s *Server) tipOverrideDetails(w http.ResponseWriter, r *http.Request) {
	s.qcProxy(w, r, "GET", "/tip/"+url.PathEscape(chiParam(r, "invoiceId")), nil, nil)
}

// POST /w/{ws}/tip-overrides {invoiceId, lines:[{teamUserUuid, sharePct}], reason, replace}
func (s *Server) createTipOverride(w http.ResponseWriter, r *http.Request) {
	var in struct {
		InvoiceID string           `json:"invoiceId"`
		Lines     []map[string]any `json:"lines"`
		Reason    string           `json:"reason"`
		Replace   bool             `json:"replace"`
	}
	if readJSON(r, &in) != nil {
		fail(w, 400, "bad request")
		return
	}
	u, m := currentUser(r), currentMember(r)
	s.audit(r, &m.WorkspaceID, &u.ID, "tip_override.create", map[string]any{"invoice": in.InvoiceID})
	s.qcProxy(w, r, "POST", "", nil, map[string]any{"invoiceId": in.InvoiceID, "lines": in.Lines, "reason": in.Reason,
		"replace": in.Replace, "createdBy": firstNonEmpty(u.Name, u.Email)})
}

// POST /w/{ws}/tip-overrides/{id}/void {reason}
func (s *Server) voidTipOverride(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Reason string `json:"reason"`
	}
	if readJSON(r, &in) != nil {
		fail(w, 400, "bad request")
		return
	}
	u, m := currentUser(r), currentMember(r)
	s.audit(r, &m.WorkspaceID, &u.ID, "tip_override.void", map[string]any{"id": chiParam(r, "id")})
	s.qcProxy(w, r, "POST", "/"+url.PathEscape(chiParam(r, "id"))+"/void", nil, map[string]any{"reason": in.Reason, "voidedBy": firstNonEmpty(u.Name, u.Email)})
}
