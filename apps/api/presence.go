package main

// Who is replying (Ryan): everyone can open every chat, but chatters should see when a teammate is typing so they do not
// reply over each other. Held in memory for a few seconds; no claiming or blocking.

import (
	"context"
	"net/http"
	"sync"
	"time"
)

type replyState struct {
	userID, name string
	at           time.Time
}

var replyingNow sync.Map // conversation id -> replyState

const replyTTL = 12 * time.Second

// replyingBy is the name of a teammate (not me) who typed in this chat in the last few seconds.
func replyingBy(convID, me string) string {
	if v, ok := replyingNow.Load(convID); ok {
		if st := v.(replyState); st.userID != me && time.Since(st.at) < replyTTL {
			return st.name
		}
	}
	return ""
}

func (s *Server) clearReplying(wsID, convID string) {
	if _, ok := replyingNow.LoadAndDelete(convID); ok {
		s.hub.publish(wsID, event{Type: "presence", ID: convID})
	}
}

// POST /w/{ws}/conversations/{id}/typing — any member who can see the chat. Called every few seconds while typing.
func (s *Server) typing(w http.ResponseWriter, r *http.Request) {
	c, err := s.loadConv(r)
	if err != nil {
		fail(w, 404, "not found")
		return
	}
	m, u := currentMember(r), currentUser(r)
	replyingNow.Store(c.ID, replyState{userID: u.ID, name: u.Name, at: time.Now()})
	s.hub.publish(m.WorkspaceID, event{Type: "presence", ID: c.ID, By: u.ID, Data: u.Name})
	// Tell everyone it stopped if no further ping arrives.
	time.AfterFunc(replyTTL+time.Second, func() {
		if v, ok := replyingNow.Load(c.ID); ok && time.Since(v.(replyState).at) >= replyTTL {
			replyingNow.Delete(c.ID)
			s.hub.publish(m.WorkspaceID, event{Type: "presence", ID: c.ID})
		}
	})
	w.WriteHeader(http.StatusNoContent)
}

// priorAssets: vault items already sent to this fan ("sent") or bought by them ("bought"), shown in the Vault picker.
func (s *Server) priorAssets(ctx context.Context, convID string) map[string]string {
	out := map[string]string{}
	rows, err := s.db.Query(ctx, `SELECT a.id::text, bool_or(m.unlocked) FROM crm_messages m
		JOIN crm_vault_assets a ON a.id=m.vault_asset_id OR a.id = ANY(m.bundle_asset_ids)
		WHERE m.conversation_id=$1 AND m.sender<>'fan' GROUP BY a.id`, convID)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		var bought bool
		if rows.Scan(&id, &bought) == nil {
			out[id] = "sent"
			if bought {
				out[id] = "bought"
			}
		}
	}
	return out
}
