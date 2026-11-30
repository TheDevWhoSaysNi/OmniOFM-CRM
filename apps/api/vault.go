package main

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/jackc/pgx/v5"
)

const maxUpload = 1536 << 20 // 1.5 GiB, same as Fanvue's limit (Ryan, 2026-11-30)

var allowedMedia = map[string]string{
	"image/jpeg": "image", "image/png": "image", "image/webp": "image", "image/gif": "image",
	"video/mp4": "video", "video/quicktime": "video", "video/webm": "video",
	"application/pdf": "document", "audio/mpeg": "audio", "audio/mp4": "audio", "audio/x-m4a": "audio", "audio/wav": "audio", "audio/wave": "audio", "audio/x-wav": "audio", "audio/ogg": "audio", "audio/webm": "audio",
}

type R2 struct {
	client  *s3.Client
	presign *s3.PresignClient
	bucket  string
}

func newR2(cfg Config) *R2 {
	if cfg.R2Account == "" || cfg.R2Key == "" || cfg.R2Secret == "" || cfg.R2Bucket == "" {
		return nil
	}
	c := s3.New(s3.Options{
		Region:       "auto",
		BaseEndpoint: aws.String(fmt.Sprintf("https://%s.r2.cloudflarestorage.com", cfg.R2Account)),
		Credentials:  credentials.NewStaticCredentialsProvider(cfg.R2Key, cfg.R2Secret, ""),
	})
	return &R2{client: c, presign: s3.NewPresignClient(c), bucket: cfg.R2Bucket}
}

func (r *R2) viewURL(ctx context.Context, key string) string {
	req, err := r.presign.PresignGetObject(ctx, &s3.GetObjectInput{Bucket: &r.bucket, Key: &key,
		ResponseContentDisposition: aws.String("inline")}, s3.WithPresignExpires(5*time.Minute))
	if err != nil {
		return ""
	}
	return req.URL
}

type Asset struct {
	ID          string    `json:"id"`
	CreatorID   *string   `json:"creatorId"`
	CreatorName string    `json:"creatorName"`
	Title       string    `json:"title"`
	MediaType   string    `json:"mediaType"`
	SizeBytes   int64     `json:"sizeBytes"`
	PriceCents  int64     `json:"priceCents"`
	Tags        []string  `json:"tags"`
	URL         string    `json:"url"`
	CreatedAt   time.Time `json:"createdAt"`
	OnFanvue    bool      `json:"onFanvue"`
	FanvueIDs   []string  `json:"fanvueIds"`
	// Stats from chat messages: sends (single or bundle), unlocks, and revenue from single-item PPV.
	Sends          int   `json:"sends"`
	Unlocks        int   `json:"unlocks"`
	RevenueCents   int64 `json:"revenueCents"`
	SuggestedCents int64 `json:"suggestedCents"` // 0 = no suggestion yet
}

// GET /w/{ws}/vault — chatters only see assets of assigned creators (or unassigned workspace-wide assets).
func (s *Server) listVault(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	rows, _ := s.db.Query(r.Context(), `
		SELECT a.id,a.creator_id,coalesce(c.display_name,''),a.title,a.media_type,a.size_bytes,a.price_cents,a.tags,a.r2_key,a.created_at,
			coalesce((SELECT array_agg(f.media_uuid) FROM crm_vault_fanvue f WHERE f.asset_id=a.id), '{}'),
			st.sends, st.unlocks, st.rev, st.avg_price
		FROM crm_vault_assets a LEFT JOIN crm_creators c ON c.id=a.creator_id
		LEFT JOIN LATERAL (SELECT count(*)::int sends, (count(*) FILTER (WHERE m.unlocked))::int unlocks,
			coalesce(sum(m.price_cents) FILTER (WHERE m.unlocked AND m.vault_asset_id=a.id),0)::bigint rev,
			coalesce(avg(m.price_cents) FILTER (WHERE m.unlocked AND m.vault_asset_id=a.id AND m.price_cents>0),0)::bigint avg_price
			FROM crm_messages m WHERE m.workspace_id=a.workspace_id AND m.sender<>'fan' AND (m.vault_asset_id=a.id OR a.id = ANY(m.bundle_asset_ids))) st ON true
		WHERE a.workspace_id=$1 AND ($2 OR a.creator_id IS NULL OR EXISTS(SELECT 1 FROM crm_creator_assignments x WHERE x.creator_id=a.creator_id AND x.user_id=$3))
		ORDER BY a.created_at DESC LIMIT 500`, m.WorkspaceID, seeAll(m), u.ID)
	list, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (Asset, error) {
		var a Asset
		var key string
		err := row.Scan(&a.ID, &a.CreatorID, &a.CreatorName, &a.Title, &a.MediaType, &a.SizeBytes, &a.PriceCents, &a.Tags, &key, &a.CreatedAt, &a.FanvueIDs, &a.Sends, &a.Unlocks, &a.RevenueCents, &a.SuggestedCents)
		a.OnFanvue = len(a.FanvueIDs) > 0
		if s.r2 != nil {
			a.URL = s.r2.viewURL(r.Context(), key)
		}
		return a, err
	})
	if err != nil {
		serverError(w, r, err)
		return
	}
	// Suggested price: what this item has sold for, else what similar items (same media type) usually sell for. Rounded to $1.
	typeAvg := map[string]int64{}
	if rows, err := s.db.Query(r.Context(), `SELECT a.media_type, round(avg(m.price_cents))::bigint FROM crm_messages m JOIN crm_vault_assets a ON a.id=m.vault_asset_id
		WHERE m.workspace_id=$1 AND m.unlocked AND m.price_cents>0 GROUP BY 1`, m.WorkspaceID); err == nil {
		for rows.Next() {
			var t string
			var c int64
			if rows.Scan(&t, &c) == nil {
				typeAvg[t] = c
			}
		}
		rows.Close()
	}
	for i := range list {
		p := list[i].SuggestedCents
		if p == 0 {
			p = typeAvg[list[i].MediaType]
		}
		list[i].SuggestedCents = (p + 50) / 100 * 100
	}
	writeJSON(w, 200, map[string]any{"assets": list, "storageConfigured": s.r2 != nil})
}

// POST /w/{ws}/vault (multipart: file, title, priceCents, creatorId?, tags) — manager+.
// The server streams the file to R2 and picks the key; the client never chooses where it lands.
func (s *Server) uploadVault(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	if s.r2 == nil {
		fail(w, 503, "media storage is not configured")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxUpload+1<<20)
	file, hdr, err := r.FormFile("file")
	if err != nil {
		fail(w, 400, "file is required (max 1.5 GB)")
		return
	}
	defer file.Close()
	ct := hdr.Header.Get("Content-Type")
	head := make([]byte, 512)
	n, _ := file.Read(head)
	sniffed := http.DetectContentType(head[:n])
	file.Seek(0, 0)
	if ct == "" || ct == "application/octet-stream" {
		ct = sniffed // some browsers send no type for audio
	}
	kind, ok := allowedMedia[ct]
	// Trust the declared type only if the bytes agree (videos often sniff as octet-stream).
	if !ok || (kind == "image" && allowedMedia[sniffed] != "image") || ((kind == "video" || kind == "audio" || kind == "document") && strings.HasPrefix(sniffed, "image/")) {
		fail(w, 400, "only JPG, PNG, WEBP, GIF, MP4, MOV, WEBM or audio (MP3, M4A, WAV, OGG) or PDF files")
		return
	}
	if kind == "document" && (sniffed != "application/pdf" || hdr.Size > 100<<20) {
		fail(w, 400, "PDFs only, up to 100 MB")
		return
	}
	title := strings.TrimSpace(r.FormValue("title"))
	if title == "" {
		title = strings.TrimSuffix(hdr.Filename, "."+lastExt(hdr.Filename))
	}
	price, _ := strconv.ParseInt(r.FormValue("priceCents"), 10, 64)
	if len(title) > 120 || price < 0 || price > 100_000_00 {
		fail(w, 400, "invalid title or price")
		return
	}
	var creatorID *string
	if r.FormValue("creatorId") == "" {
		fail(w, 400, "choose which creator this media is for")
		return
	}
	if c := r.FormValue("creatorId"); c != "" {
		var ok bool
		s.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM crm_creators WHERE id::text=$1 AND workspace_id=$2)`, c, m.WorkspaceID).Scan(&ok)
		if !ok {
			fail(w, 400, "unknown creator")
			return
		}
		creatorID = &c
	}
	tags := []string{}
	for _, t := range strings.Split(r.FormValue("tags"), ",") {
		if t = strings.TrimSpace(t); t != "" && len(t) <= 30 && len(tags) < 10 {
			tags = append(tags, t)
		}
	}
	key := fmt.Sprintf("crm/%s/%s/%s", m.WorkspaceID, firstNonEmpty(deref(creatorID), "shared"), newToken())
	var body io.Reader = file
	size := hdr.Size
	if kind == "video" && hdr.Size > compressAbove {
		if out, n, cleanup, ok := compressVideo(r.Context(), file); ok {
			defer cleanup()
			body, size, ct = out, n, "video/mp4"
		} else {
			file.Seek(0, 0) // keep the original
		}
	}
	if _, err := s.r2.client.PutObject(r.Context(), &s3.PutObjectInput{Bucket: &s.r2.bucket, Key: &key, Body: body,
		ContentType: &ct, ContentLength: aws.Int64(size)}); err != nil {
		serverError(w, r, err)
		return
	}
	var id string
	if err := s.db.QueryRow(r.Context(), `INSERT INTO crm_vault_assets(workspace_id,creator_id,r2_key,title,media_type,content_type,size_bytes,price_cents,tags,created_by)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`, m.WorkspaceID, creatorID, key, title, kind, ct, size, price, tags, u.ID).Scan(&id); err != nil {
		serverError(w, r, err)
		return
	}
	s.audit(r, &m.WorkspaceID, &u.ID, "vault.upload", map[string]any{"id": id, "size": size, "originalSize": hdr.Size})
	s.pushVaultAsset(*creatorID, id)
	writeJSON(w, 201, map[string]any{"id": id})
}

// PATCH /w/{ws}/vault/{id} {title, priceCents, tags} — manager+.
func (s *Server) updateVault(w http.ResponseWriter, r *http.Request) {
	m := currentMember(r)
	var in struct {
		Title      string   `json:"title"`
		PriceCents int64    `json:"priceCents"`
		Tags       []string `json:"tags"`
	}
	if err := readJSON(r, &in); err != nil || strings.TrimSpace(in.Title) == "" || len(in.Title) > 120 || in.PriceCents < 0 || len(in.Tags) > 10 {
		fail(w, 400, "invalid request")
		return
	}
	tag, _ := s.db.Exec(r.Context(), `UPDATE crm_vault_assets SET title=$3, price_cents=$4, tags=$5 WHERE id::text=$1 AND workspace_id=$2`,
		chiParam(r, "id"), m.WorkspaceID, strings.TrimSpace(in.Title), in.PriceCents, in.Tags)
	if tag.RowsAffected() == 0 {
		fail(w, 404, "not found")
		return
	}
	go s.syncVaultMeta(chiParam(r, "id"), strings.TrimSpace(in.Title), in.PriceCents, false)
	writeJSON(w, 200, map[string]any{"ok": true})
}

// DELETE /w/{ws}/vault/{id} — manager+.
func (s *Server) deleteVault(w http.ResponseWriter, r *http.Request) {
	m, u := currentMember(r), currentUser(r)
	var key string
	s.syncVaultMeta(chiParam(r, "id"), "", 0, true)
	if err := s.db.QueryRow(r.Context(), `DELETE FROM crm_vault_assets WHERE id::text=$1 AND workspace_id=$2 RETURNING r2_key`,
		chiParam(r, "id"), m.WorkspaceID).Scan(&key); err != nil {
		fail(w, 404, "not found")
		return
	}
	if s.r2 != nil {
		s.r2.client.DeleteObject(r.Context(), &s3.DeleteObjectInput{Bucket: &s.r2.bucket, Key: &key})
	}
	s.audit(r, &m.WorkspaceID, &u.ID, "vault.delete", map[string]any{"id": chiParam(r, "id")})
	writeJSON(w, 200, map[string]any{"ok": true})
}

func deref(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}

func lastExt(name string) string {
	if i := strings.LastIndex(name, "."); i >= 0 {
		return name[i+1:]
	}
	return ""
}
