package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/service/s3"
)

// Selling (Ryan's chatter workflow, 2026-11-28): send vault media / PPV to Fanvue, warn before resending
// something the fan already has, and suggest the next price on the ladder.

// fanvueTarget resolves the Fanvue token and paths for a conversation.
func (s *Server) fanvueTarget(ctx context.Context, convID string) (token, base, creatorID, fanExt string, err error) {
	var connID, creatorExt, mode string
	if err = s.db.QueryRow(ctx, `SELECT c.connection_id,c.id,c.external_id,v.fan_external_id FROM crm_conversations v
		JOIN crm_creators c ON c.id=v.creator_id WHERE v.id=$1`, convID).Scan(&connID, &creatorID, &creatorExt, &fanExt); err != nil {
		return
	}
	token, mode, _, err = s.fanvueAccess(ctx, connID)
	if mode == "agency" {
		base = "/creators/" + url.PathEscape(creatorExt)
	}
	return
}

const vaultFolder = "OmniOFM"

// creatorTarget resolves the Fanvue token and API base path for one creator.
func (s *Server) creatorTarget(ctx context.Context, creatorID string) (token, base string, err error) {
	var connID, creatorExt, mode string
	if err = s.db.QueryRow(ctx, `SELECT connection_id,external_id FROM crm_creators WHERE id=$1`, creatorID).Scan(&connID, &creatorExt); err != nil {
		return
	}
	token, mode, _, err = s.fanvueAccess(ctx, connID)
	if mode == "agency" {
		base = "/creators/" + url.PathEscape(creatorExt)
	}
	return
}

// pushVaultAsset uploads an asset to its creator's Fanvue vault in the background.
func (s *Server) pushVaultAsset(creatorID, assetID string) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
		defer cancel()
		token, base, err := s.creatorTarget(ctx, creatorID)
		if err == nil {
			_, err = s.fanvueMediaFor(ctx, token, base, creatorID, assetID)
		}
		if err != nil {
			log.Printf("vault push %s: %v", assetID, err)
		}
	}()
}

// syncVaultMeta updates (or, with del, removes) the Fanvue copies of an asset.
func (s *Server) syncVaultMeta(assetID, title string, priceCents int64, del bool) {
	func() {
		ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
		defer cancel()
		rows, _ := s.db.Query(ctx, `SELECT creator_id::text, media_uuid FROM crm_vault_fanvue WHERE asset_id=$1`, assetID)
		type cp struct{ creator, media string }
		var copies []cp
		for rows.Next() {
			var c cp
			if rows.Scan(&c.creator, &c.media) == nil {
				copies = append(copies, c)
			}
		}
		rows.Close()
		for _, c := range copies {
			token, base, err := s.creatorTarget(ctx, c.creator)
			if err != nil {
				continue
			}
			path := base + "/media/" + url.PathEscape(c.media)
			if del {
				_, err = fanvueDo(ctx, token, "DELETE", path, nil, nil)
			} else {
				_, err = fanvueDo(ctx, token, "PATCH", path, nil, map[string]any{"name": title, "recommendedPrice": min(priceCents, 50000)})
			}
			if err != nil {
				log.Printf("vault sync %s: %v", assetID, err)
			}
		}
	}()
}

// fanvueMediaFor uploads a vault asset to the creator's Fanvue media library once and returns its media uuid.
func (s *Server) fanvueMediaFor(ctx context.Context, token, base, creatorID, assetID string) (string, error) {
	var cached string
	if s.db.QueryRow(ctx, `SELECT media_uuid FROM crm_vault_fanvue WHERE asset_id=$1 AND creator_id=$2`, assetID, creatorID).Scan(&cached) == nil {
		return cached, nil
	}
	if s.r2 == nil {
		return "", errors.New("media storage is not configured")
	}
	var key, title, mediaType string
	if err := s.db.QueryRow(ctx, `SELECT r2_key,title,media_type FROM crm_vault_assets WHERE id=$1`, assetID).Scan(&key, &title, &mediaType); err != nil {
		return "", err
	}
	obj, err := s.r2.client.GetObject(ctx, &s3.GetObjectInput{Bucket: &s.r2.bucket, Key: &key})
	if err != nil {
		return "", err
	}
	body, err := io.ReadAll(io.LimitReader(obj.Body, maxUpload+1))
	obj.Body.Close()
	if err != nil {
		return "", err
	}
	name := strings.Map(func(r rune) rune {
		if r == '/' || r == '\\' || r < 32 {
			return '_'
		}
		return r
	}, title)
	mediaUUID, err := uploadFanvueMediaBytes(ctx, token, base, name, mediaType, body)
	if err != nil {
		return "", err
	}
	s.db.Exec(context.Background(), `INSERT INTO crm_vault_fanvue(asset_id,creator_id,media_uuid) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, assetID, creatorID, mediaUUID)
	// Show it in the creator's Fanvue vault too (best effort: the folder may already exist).
	fanvueDo(ctx, token, "POST", base+"/vault/folders", nil, map[string]any{"name": vaultFolder})
	if _, err := fanvueDo(ctx, token, "POST", base+"/vault/folders/"+url.PathEscape(vaultFolder)+"/media", nil, map[string]any{"mediaUuids": []string{mediaUUID}}); err != nil {
		log.Printf("vault folder add: %v", err)
	}
	return mediaUUID, nil
}

// uploadFanvueMediaBytes uploads raw media bytes through Fanvue's multipart pipeline and waits until ready.
func uploadFanvueMediaBytes(ctx context.Context, token, base, name, mediaType string, body []byte) (string, error) {
	sess, err := fanvueDo(ctx, token, "POST", base+"/media/uploads", nil,
		map[string]any{"name": name, "filename": name, "mediaType": mediaType, "sizeBytes": len(body)})
	if err != nil {
		return "", err
	}
	uploadID, mediaUUID := str(sess, "uploadId"), str(sess, "mediaUuid")
	partSize := int(num(sess, "partSize"))
	if uploadID == "" || mediaUUID == "" || partSize <= 0 {
		return "", errors.New("fanvue upload session missing fields")
	}
	total := (len(body) + partSize - 1) / partSize
	signed, err := fanvueDo(ctx, token, "GET", base+"/media/uploads/"+url.PathEscape(uploadID)+"/parts/urls",
		url.Values{"from": {"1"}, "to": {fmt.Sprint(total)}}, nil)
	if err != nil {
		return "", err
	}
	parts := []map[string]any{}
	rawParts, _ := signed["parts"].([]any)
	for _, p := range rawParts {
		pm, _ := p.(map[string]any)
		n, u := int(num(pm, "partNumber")), str(pm, "url")
		if n < 1 || n > total || u == "" {
			return "", errors.New("fanvue returned a bad upload part")
		}
		chunk := body[(n-1)*partSize : min(n*partSize, len(body))]
		req, _ := http.NewRequestWithContext(ctx, "PUT", u, bytes.NewReader(chunk))
		res, err := httpClient.Do(req)
		if err != nil {
			return "", err
		}
		res.Body.Close()
		if res.StatusCode >= 300 {
			return "", fmt.Errorf("upload part %d failed (%d)", n, res.StatusCode)
		}
		parts = append(parts, map[string]any{"PartNumber": n, "ETag": res.Header.Get("ETag")})
	}
	if _, err := fanvueDo(ctx, token, "PATCH", base+"/media/uploads/"+url.PathEscape(uploadID), nil, map[string]any{"parts": parts}); err != nil {
		return "", err
	}
	// Fanvue checks and transcodes first; sending before "ready" gives the fan something they can't open.
	for i := 0; i < 60; i++ {
		m, err := fanvueDo(ctx, token, "GET", base+"/media/"+url.PathEscape(mediaUUID), nil, nil)
		if err != nil {
			return "", err
		}
		switch str(m, "status") {
		case "ready":
			return mediaUUID, nil
		case "error":
			return "", errors.New("Fanvue rejected the media")
		}
		select {
		case <-time.After(1500 * time.Millisecond):
		case <-ctx.Done():
			return "", ctx.Err()
		}
	}
	return "", errors.New("Fanvue is still processing the media, try again in a minute")
}

// priorSend reports whether this asset was already sent in the conversation, and whether the fan bought it.
func (s *Server) priorSend(ctx context.Context, convID, assetID string) (sent, bought bool) {
	s.db.QueryRow(ctx, `SELECT count(*) > 0, coalesce(bool_or(unlocked), false) FROM crm_messages WHERE conversation_id=$1 AND (vault_asset_id=$2 OR $2 = ANY(bundle_asset_ids))`,
		convID, assetID).Scan(&sent, &bought)
	return
}

// Ladder is the price-ladder hint: the highest PPV the fan bought, and the next vault price above it.
type Ladder struct {
	LastBoughtCents int64 `json:"lastBoughtCents"`
	NextCents       int64 `json:"nextCents"`
	BoughtCount     int   `json:"boughtCount"`
}

func (s *Server) ladder(ctx context.Context, wsID, convID string) Ladder {
	var l Ladder
	s.db.QueryRow(ctx, `SELECT coalesce(max(price_cents),0), count(*) FROM crm_messages
		WHERE conversation_id=$1 AND sender<>'fan' AND price_cents > 0 AND unlocked`, convID).Scan(&l.LastBoughtCents, &l.BoughtCount)
	s.db.QueryRow(ctx, `SELECT coalesce(min(a.price_cents),0) FROM crm_vault_assets a, crm_conversations v
		WHERE v.id=$2 AND a.workspace_id=$1 AND (a.creator_id IS NULL OR a.creator_id=v.creator_id) AND a.price_cents > $3`,
		wsID, convID, l.LastBoughtCents).Scan(&l.NextCents)
	return l
}
