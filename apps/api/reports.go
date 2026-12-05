package main

// Fanvue-backed reports (earnings summary, tracking links) and the split inbox. Management and above.

import (
	"context"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
)

type reportCreator struct {
	ID, Name, ConnID, ExtID string
}

func (s *Server) reportCreators(ctx context.Context, wsID string) []reportCreator {
	rows, err := s.db.Query(ctx, `SELECT id::text, display_name, connection_id::text, external_id FROM crm_creators WHERE workspace_id=$1 AND active AND platform='fanvue' ORDER BY display_name`, wsID)
	if err != nil {
		return nil
	}
	list, _ := pgx.CollectRows(rows, func(row pgx.CollectableRow) (reportCreator, error) {
		var c reportCreator
		return c, row.Scan(&c.ID, &c.Name, &c.ConnID, &c.ExtID)
	})
	return list
}

// fanvuePath adds the creator prefix agency connections need.
func fanvuePath(mode, extID, p string) string {
	if mode == "agency" {
		return "/creators/" + url.PathEscape(extID) + p
	}
	return p
}

// forEachCreator runs fn for every creator in parallel with a ready token and path prefix.
func (s *Server) forEachCreator(ctx context.Context, wsID string, fn func(c reportCreator, token, mode string) error) (failed []string) {
	var mu sync.Mutex
	var wg sync.WaitGroup
	for _, c := range s.reportCreators(ctx, wsID) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			token, mode, _, err := s.fanvueAccess(ctx, c.ConnID)
			if err == nil {
				err = fn(c, token, mode)
			}
			if err != nil {
				mu.Lock()
				failed = append(failed, c.Name+": "+truncate(err.Error(), 120))
				mu.Unlock()
			}
		}()
	}
	wg.Wait()
	return failed
}

type earningsSplit struct {
	Subscriptions int64 `json:"subscriptions"` // first subscription payments + renewals
	Messages      int64 `json:"messages"`
	Posts         int64 `json:"posts"`
	Tips          int64 `json:"tips"`
	Referrals     int64 `json:"referrals"`
	Other         int64 `json:"other"`
	Total         int64 `json:"total"`
}

// GET /w/{ws}/earnings-summary?days=7|30|90 — management+. Gross earnings by source from Fanvue, this period and the one before.
func (s *Server) earningsSummary(w http.ResponseWriter, r *http.Request) {
	m := currentMember(r)
	days := 30
	if d, _ := strconv.Atoi(r.URL.Query().Get("days")); d == 7 || d == 90 {
		days = d
	}
	now := time.Now().UTC()
	var cur, prev earningsSplit
	var mu sync.Mutex
	failed := s.forEachCreator(r.Context(), m.WorkspaceID, func(c reportCreator, token, mode string) error {
		for i, dst := range []*earningsSplit{&cur, &prev} {
			from, to := now.AddDate(0, 0, -days*(i+1)), now.AddDate(0, 0, -days*i)
			res, err := fanvueDo(r.Context(), token, "GET", fanvuePath(mode, c.ExtID, "/insights/earnings/summary"),
				url.Values{"startDate": {from.Format(time.RFC3339)}, "endDate": {to.Format(time.RFC3339)}}, nil)
			if err != nil {
				return err
			}
			b := sub(res, "breakdownBySource")
			g := func(k string) int64 { return int64(num(sub(b, k), "gross")) }
			mu.Lock()
			dst.Subscriptions += g("subs") + g("renewals")
			dst.Messages += g("messages")
			dst.Posts += g("posts")
			dst.Tips += g("tips")
			dst.Referrals += g("referrals")
			dst.Other += g("other")
			mu.Unlock()
		}
		return nil
	})
	for _, e := range []*earningsSplit{&cur, &prev} {
		e.Total = e.Subscriptions + e.Messages + e.Posts + e.Tips + e.Referrals + e.Other
	}
	writeJSON(w, 200, map[string]any{"current": cur, "previous": prev, "failed": failed})
}

// GET /w/{ws}/tracking-links — management+. Fanvue tracking links per creator: clicks, subscribers and earnings by traffic source.
func (s *Server) trackingLinks(w http.ResponseWriter, r *http.Request) {
	m := currentMember(r)
	type Link struct {
		Creator       string `json:"creator"`
		Name          string `json:"name"`
		Platform      string `json:"platform"`
		URL           string `json:"url"`
		Clicks        int64  `json:"clicks"`
		Subscribers   int64  `json:"subscribers"`
		Followers     int64  `json:"followers"`
		EarningsCents int64  `json:"earningsCents"`
		CreatedAt     string `json:"createdAt"`
	}
	var links []Link
	var mu sync.Mutex
	failed := s.forEachCreator(r.Context(), m.WorkspaceID, func(c reportCreator, token, mode string) error {
		var cursor string
		for page := 0; page < 5; page++ { // up to 250 links per creator
			q := url.Values{"limit": {"50"}}
			if cursor != "" {
				q.Set("cursor", cursor)
			}
			res, err := fanvueDo(r.Context(), token, "GET", fanvuePath(mode, c.ExtID, "/tracking-links"), q, nil)
			if err != nil {
				if strings.Contains(err.Error(), " 403") {
					return errMissingTrackingScope
				}
				return err
			}
			mu.Lock()
			for _, l := range list(res) {
				eng := sub(l, "engagement")
				links = append(links, Link{
					Creator: c.Name, Name: str(l, "name"), Platform: str(l, "externalSocialPlatform"), URL: str(l, "linkUrl"),
					Clicks: int64(num(l, "clicks")), Subscribers: int64(num(eng, "acquiredSubscribers")), Followers: int64(num(eng, "acquiredFollowers")),
					EarningsCents: int64(num(sub(l, "earnings"), "totalGross")), CreatedAt: str(l, "createdAt"),
				})
			}
			mu.Unlock()
			cursor = str(res, "nextCursor")
			if cursor == "" {
				break
			}
		}
		return nil
	})
	writeJSON(w, 200, map[string]any{"links": links, "failed": failed})
}

var errMissingTrackingScope = &scopeError{"Tracking links need the read:tracking_links permission. Reconnect Fanvue after it is enabled for the app."}

type scopeError struct{ msg string }

func (e *scopeError) Error() string { return e.msg }

// POST /w/{ws}/creators/{id}/split {userIds} — management+. Splits a creator's fans between up to 9 chatters, best spenders
// dealt out first so everyone gets a fair mix. Empty userIds clears the split.
func (s *Server) splitInbox(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	var in struct {
		UserIDs []string `json:"userIds"`
	}
	if err := readJSON(r, &in); err != nil || len(in.UserIDs) > 9 {
		fail(w, 400, "choose up to 9 chatters")
		return
	}
	var ok bool
	s.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM crm_creators WHERE id::text=$1 AND workspace_id=$2)`, chiParam(r, "id"), m.WorkspaceID).Scan(&ok)
	if !ok {
		fail(w, 404, "not found")
		return
	}
	var ids []string // only real members of this workspace
	if len(in.UserIDs) > 0 {
		rows, err := s.db.Query(r.Context(), `SELECT user_id::text FROM crm_workspace_members WHERE workspace_id=$1 AND user_id::text = ANY($2) ORDER BY user_id`, m.WorkspaceID, in.UserIDs)
		if err == nil {
			ids, _ = pgx.CollectRows(rows, pgx.RowTo[string])
		}
		if len(ids) == 0 {
			fail(w, 400, "unknown chatters")
			return
		}
	}
	var tag struct{ n int64 }
	var err error
	if len(ids) == 0 {
		ct, e := s.db.Exec(r.Context(), `UPDATE crm_conversations SET assigned_to=NULL WHERE workspace_id=$1 AND creator_id::text=$2`, m.WorkspaceID, chiParam(r, "id"))
		tag.n, err = ct.RowsAffected(), e
	} else {
		ct, e := s.db.Exec(r.Context(), `WITH ranked AS (
				SELECT id, row_number() OVER (ORDER BY total_spend_cents DESC, last_message_at DESC NULLS LAST) rn
				FROM crm_conversations WHERE workspace_id=$1 AND creator_id::text=$2)
			UPDATE crm_conversations v SET assigned_to = ($3::text[])[((r.rn-1) % $4)+1]::uuid FROM ranked r WHERE v.id=r.id`,
			m.WorkspaceID, chiParam(r, "id"), ids, len(ids))
		tag.n, err = ct.RowsAffected(), e
	}
	if err != nil {
		serverError(w, r, err)
		return
	}
	go s.notifySplit(m.WorkspaceID, u.ID, chiParam(r, "id"))
	s.audit(r, &m.WorkspaceID, &u.ID, "inbox.split", map[string]any{"creatorId": chiParam(r, "id"), "chatters": len(ids), "fans": tag.n})
	writeJSON(w, 200, map[string]any{"ok": true, "fans": tag.n})
}
