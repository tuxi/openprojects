package admin

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/tuxi/openprojects/objc-server/internal/platform/db"
)

var (
	ErrUploadNotFound = errors.New("upload not found")
	ErrUploadUsed     = errors.New("upload already completed")
	ErrHashMismatch   = errors.New("hash mismatch")
	ErrTooLarge       = errors.New("file too large")
)

const maxArtifactBytes int64 = 2 << 30 // 2GB，与 settings.upload.max_artifact_bytes 一致

type ObjectStore interface {
	PresignPut(ctx context.Context, key string, ttl time.Duration) (string, error)
	Stat(ctx context.Context, key string) (size int64, etag string, versionID string, err error)
	HashObject(ctx context.Context, key string) (sha256Hex string, size int64, err error)
	Copy(ctx context.Context, srcKey, srcETag, dstKey string) (versionID string, err error)
	Delete(ctx context.Context, key string) error
	DeleteVersion(ctx context.Context, key, versionID string) error
}

type PresignInput struct {
	Purpose     string `json:"purpose"`
	ProjectID   string `json:"project_id"`
	Filename    string `json:"filename"`
	Size        int64  `json:"size"`
	Sha256      string `json:"sha256"`
	ContentType string `json:"content_type"`
}

type PresignResult struct {
	UploadID   string `json:"upload_id"`
	UploadURL  string `json:"upload_url"`
	ExpiresIn  int    `json:"expires_in"`
	StagingKey string `json:"staging_key"`
}

func Presign(ctx context.Context, pool *pgxpool.Pool, store ObjectStore, adminID string, in PresignInput) (*PresignResult, error) {
	if in.Purpose != "artifact" && in.Purpose != "media" {
		return nil, ErrInvalidInput
	}
	if in.Size <= 0 || in.Size > maxArtifactBytes {
		return nil, ErrTooLarge
	}
	if len(in.Sha256) != 64 || strings.ToLower(in.Sha256) != in.Sha256 {
		return nil, ErrInvalidInput
	}
	if in.Filename == "" || in.ProjectID == "" {
		return nil, ErrInvalidInput
	}
	var exists bool
	if err := pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM projects WHERE id=$1)`, in.ProjectID).Scan(&exists); err != nil {
		return nil, err
	}
	if !exists {
		return nil, ErrNotFound
	}

	var id string
	if err := pool.QueryRow(ctx, `SELECT gen_random_uuid()::text`).Scan(&id); err != nil {
		return nil, err
	}
	key := "_staging/" + id
	ct := in.ContentType
	if ct == "" {
		ct = "application/octet-stream"
	}
	if _, err := pool.Exec(ctx, `
		INSERT INTO upload_sessions (id, purpose, staging_key, filename, size, sha256, content_type, project_id, created_by)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
		id, in.Purpose, key, in.Filename, in.Size, in.Sha256, ct, in.ProjectID, adminID); err != nil {
		return nil, fmt.Errorf("create upload session: %w", err)
	}

	url, err := store.PresignPut(ctx, key, time.Hour)
	if err != nil {
		return nil, err
	}
	return &PresignResult{UploadID: id, UploadURL: url, ExpiresIn: 3600, StagingKey: key}, nil
}

type CompleteInput struct {
	UploadID     string  `json:"upload_id"`
	ReleaseID    *string `json:"release_id"`
	ArtifactKind string  `json:"kind"`
	MediaKind    string  `json:"media_kind"`
	MediaPurpose string  `json:"media_purpose"`
	Width        *int    `json:"width"`
	Height       *int    `json:"height"`
	Caption      *string `json:"caption"`
	IsPrimary    bool    `json:"is_primary"`
}

type CompleteResult struct {
	Type       string `json:"type"`
	ID         string `json:"id"`
	Filename   string `json:"filename"`
	Bytes      int64  `json:"bytes"`
	Sha256     string `json:"sha256"`
	VersionID  string `json:"storage_version_id,omitempty"`
	StorageKey string `json:"storage_key"`
}

func Complete(ctx context.Context, pool *pgxpool.Pool, store ObjectStore, adminID string, in CompleteInput) (*CompleteResult, error) {
	var (
		purpose, stagingKey, filename, sha, contentType string
		size                                            int64
		projectID                                       string
		completedAt                                     *time.Time
	)
	err := pool.QueryRow(ctx, `
		SELECT purpose, staging_key, filename, sha256, size, content_type, project_id::text, completed_at
		FROM upload_sessions WHERE id=$1`, in.UploadID,
	).Scan(&purpose, &stagingKey, &filename, &sha, &size, &contentType, &projectID, &completedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrUploadNotFound
		}
		return nil, err
	}
	if completedAt != nil {
		return nil, ErrUploadUsed
	}

	// 1) 服务端重算哈希：客户端声明只用于提前拒绝
	actual, n, err := store.HashObject(ctx, stagingKey)
	if err != nil {
		return nil, fmt.Errorf("hash staging: %w", err)
	}
	if actual != sha || n != size {
		_ = store.Delete(ctx, stagingKey)
		return nil, ErrHashMismatch
	}

	// 2) 取 ETag，用于 Copy 时防「算完哈希被替换」
	_, etag, _, err := store.Stat(ctx, stagingKey)
	if err != nil {
		return nil, err
	}

	var (
		dstKey   string
		versionV string
		res      = &CompleteResult{Filename: filename, Bytes: size, Sha256: sha}
	)
	if purpose == "artifact" {
		dstKey = fmt.Sprintf("artifacts/%s/%s/%s", sha[:2], sha[2:4], sha)
	} else {
		dstKey = fmt.Sprintf("media/%s/%s%s", projectID, sha, strings.ToLower(filepath.Ext(filename)))
	}
	res.StorageKey = dstKey

	versionV, err = store.Copy(ctx, stagingKey, etag, dstKey)
	if err != nil {
		return nil, fmt.Errorf("copy to final: %w", err)
	}
	res.VersionID = versionV

	// 3) 目标对象核对：大小必须与声明一致
	dstSize, _, _, err := store.Stat(ctx, dstKey)
	if err != nil {
		return nil, fmt.Errorf("stat final: %w", err)
	}
	if dstSize != size {
		_ = store.Delete(ctx, dstKey)
		return nil, ErrHashMismatch
	}

	if purpose == "artifact" {
		err = attachArtifact(ctx, pool, adminID, in, res, projectID, dstKey, versionV, contentType)
	} else {
		err = attachMedia(ctx, pool, in, res, projectID, dstKey, contentType)
	}
	if err != nil {
		return nil, err
	}

	_ = store.Delete(ctx, stagingKey)
	return res, nil
}

func attachArtifact(ctx context.Context, pool *pgxpool.Pool, adminID string, in CompleteInput,
	res *CompleteResult, projectID, dstKey, versionID, contentType string) error {
	if in.ReleaseID == nil || *in.ReleaseID == "" {
		return ErrInvalidInput
	}
	kind := in.ArtifactKind
	if kind != "source" && kind != "binary" && kind != "resource" && kind != "docs" {
		return ErrInvalidInput
	}
	return db.WithTx(ctx, pool, func(tx pgx.Tx) error {
		var sealed bool
		var ownerProject string
		if err := tx.QueryRow(ctx,
			`SELECT sealed, project_id::text FROM releases WHERE id=$1 FOR UPDATE`, *in.ReleaseID,
		).Scan(&sealed, &ownerProject); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if sealed {
			return ErrState // 已发布版本不可再挂产物（PS-202 / DB-01）
		}
		if ownerProject != projectID {
			return ErrInvalidInput
		}
		err := tx.QueryRow(ctx, `
			INSERT INTO artifacts (release_id, kind, filename, mime, bytes, sha256, storage_key, storage_version_id)
			VALUES ($1,$2,$3,$4,$5,$6,$7,NULLIF($8,''))
			ON CONFLICT (release_id, sha256) DO UPDATE SET filename = artifacts.filename
			RETURNING id`,
			*in.ReleaseID, kind, res.Filename, contentType, res.Bytes, res.Sha256, dstKey, versionID).Scan(&res.ID)
		if err != nil {
			return fmt.Errorf("insert artifact: %w", err)
		}
		if _, err := tx.Exec(ctx, `
			UPDATE releases SET
			  artifact_count = (SELECT count(*) FROM artifacts WHERE release_id=$1),
			  bytes_total = (SELECT COALESCE(sum(bytes),0) FROM artifacts WHERE release_id=$1)
			WHERE id=$1`, *in.ReleaseID); err != nil {
			return err
		}
		res.Type = "artifact"
		return writeAudit(ctx, tx, adminID, "artifact.upload", "artifact", res.ID, nil,
			map[string]any{"release_id": *in.ReleaseID, "bytes": res.Bytes}, "")
	})
}

func attachMedia(ctx context.Context, pool *pgxpool.Pool, in CompleteInput,
	res *CompleteResult, projectID, dstKey, mime string) error {
	kind := in.MediaKind
	if kind != "image" && kind != "gif" && kind != "video" {
		return ErrInvalidInput
	}
	purpose := in.MediaPurpose
	switch purpose {
	case "live", "historical", "concept", "technical", "artwork":
	default:
		return ErrInvalidInput
	}
	return db.WithTx(ctx, pool, func(tx pgx.Tx) error {
		if in.IsPrimary {
			if _, err := tx.Exec(ctx,
				`UPDATE media SET is_primary=false WHERE project_id=$1 AND purpose='artwork'`, projectID); err != nil {
				return err
			}
		}
		if err := tx.QueryRow(ctx, `
			INSERT INTO media (project_id, kind, purpose, storage_key, mime, bytes, width, height, sha256, is_primary)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
			projectID, kind, purpose, dstKey, mime, res.Bytes, in.Width, in.Height, res.Sha256, in.IsPrimary,
		).Scan(&res.ID); err != nil {
			return fmt.Errorf("insert media: %w", err)
		}
		if in.Caption != nil && *in.Caption != "" {
			if _, err := tx.Exec(ctx, `
				INSERT INTO media_captions (media_id, locale, caption)
				SELECT $1, default_locale, $2 FROM projects WHERE id=$3
				ON CONFLICT (media_id, locale) DO UPDATE SET caption=EXCLUDED.caption`,
				res.ID, *in.Caption, projectID); err != nil {
				return err
			}
		}
		res.Type = "media"
		return nil
	})
}
