package admin

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/tuxi/openprojects/objc-server/internal/platform/db"
)

var (
	ErrLocationInvalid = errors.New("invalid location")
	// ErrLastLocation：纯第三方产物删光渠道后无法下载，禁止删最后一个
	ErrLastLocation = errors.New("artifact must keep at least one location")
)

var locationProviders = map[string]bool{
	"baidu": true, "quark": true, "aliyun_drive": true, "google_drive": true,
	"github": true, "gitlab": true, "gitee": true, "official": true, "other": true,
}

// LocationInput 第三方分发位置。access_code 只存库、只经鉴权接口返回。
type LocationInput struct {
	Provider      string     `json:"provider"`
	URL           string     `json:"url"`
	AccessCode    *string    `json:"access_code"`
	SizeBytes     *int64     `json:"size_bytes"`
	Sha256        *string    `json:"sha256"`
	ExpiresAt     *time.Time `json:"expires_at"`
	IsPreferred   bool       `json:"is_preferred"`
	Status        string     `json:"status"`
	LastCheckedAt *time.Time `json:"last_checked_at"`
	Note          *string    `json:"note"`
}

func (in *LocationInput) normalize() error {
	in.Provider = strings.TrimSpace(in.Provider)
	if !locationProviders[in.Provider] {
		return ErrLocationInvalid
	}
	in.URL = strings.TrimSpace(in.URL)
	u, err := url.Parse(in.URL)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return ErrLocationInvalid
	}
	if in.SizeBytes != nil && *in.SizeBytes <= 0 {
		return ErrLocationInvalid
	}
	if in.Sha256 != nil {
		s := strings.ToLower(strings.TrimSpace(*in.Sha256))
		if s == "" {
			in.Sha256 = nil
		} else if len(s) != 64 {
			return ErrLocationInvalid
		} else {
			in.Sha256 = &s
		}
	}
	if in.Status == "" {
		in.Status = "active"
	}
	if in.Status != "active" && in.Status != "unavailable" && in.Status != "unknown" {
		return ErrLocationInvalid
	}
	in.AccessCode = trimPtr(in.AccessCode)
	in.Note = trimPtr(in.Note)
	return nil
}

func trimPtr(s *string) *string {
	if s == nil {
		return nil
	}
	v := strings.TrimSpace(*s)
	if v == "" {
		return nil
	}
	return &v
}

// ExternalArtifactInput 一次登记「外部产物 + 首个分发渠道」。
type ExternalArtifactInput struct {
	ReleaseID string        `json:"release_id"`
	Kind      string        `json:"kind"`
	Filename  string        `json:"filename"`
	Mime      string        `json:"mime"`
	Location  LocationInput `json:"location"`
}

// CreateExternalArtifact 登记不经过平台存储的产物。artifact 是不可变的文件身份，
// 分发位置落在 artifact_locations，后续可增删改而不产生新 Release。
func CreateExternalArtifact(ctx context.Context, pool *pgxpool.Pool, adminID string, in ExternalArtifactInput) (string, string, error) {
	switch in.Kind {
	case "source", "binary", "resource", "docs":
	default:
		return "", "", ErrInvalidInput
	}
	in.Filename = strings.TrimSpace(in.Filename)
	if in.Filename == "" || in.ReleaseID == "" {
		return "", "", ErrInvalidInput
	}
	if err := in.Location.normalize(); err != nil {
		return "", "", err
	}
	mime := strings.TrimSpace(in.Mime)
	if mime == "" {
		mime = "application/octet-stream"
	}

	var artifactID, locationID string
	err := db.WithTx(ctx, pool, func(tx pgx.Tx) error {
		var sealed bool
		if err := tx.QueryRow(ctx,
			`SELECT sealed FROM releases WHERE id=$1 FOR UPDATE`, in.ReleaseID,
		).Scan(&sealed); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if sealed {
			return ErrState // 已发布版本不可再挂产物（PS-202 / DB-01）
		}

		// 同版本同哈希复用既有产物身份：一个文件身份可挂多个渠道
		if in.Location.Sha256 != nil && *in.Location.Sha256 != "" {
			_ = tx.QueryRow(ctx,
				`SELECT id FROM artifacts WHERE release_id=$1 AND sha256=$2`,
				in.ReleaseID, in.Location.Sha256).Scan(&artifactID)
		}
		if artifactID == "" {
			if err := tx.QueryRow(ctx, `
				INSERT INTO artifacts (release_id, kind, filename, mime, bytes, sha256, storage_key, storage_version_id)
				VALUES ($1,$2,$3,$4,$5,$6,NULL,NULL) RETURNING id`,
				in.ReleaseID, in.Kind, in.Filename, mime, in.Location.SizeBytes, in.Location.Sha256,
			).Scan(&artifactID); err != nil {
				return fmt.Errorf("insert external artifact: %w", err)
			}
		}

		var err error
		if locationID, err = insertLocation(ctx, tx, artifactID, in.Location); err != nil {
			return err
		}
		if err := touchReleaseTotals(ctx, tx, in.ReleaseID); err != nil {
			return err
		}
		return writeAudit(ctx, tx, adminID, "artifact.external.create", "artifact", artifactID, nil,
			map[string]any{"release_id": in.ReleaseID, "provider": in.Location.Provider, "url": in.Location.URL}, "")
	})
	return artifactID, locationID, err
}

func AddLocation(ctx context.Context, pool *pgxpool.Pool, adminID, artifactID string, in LocationInput) (string, error) {
	if err := in.normalize(); err != nil {
		return "", err
	}
	var id string
	err := db.WithTx(ctx, pool, func(tx pgx.Tx) error {
		var releaseID string
		var sealed bool
		if err := tx.QueryRow(ctx, `
			SELECT a.release_id, r.sealed FROM artifacts a
			JOIN releases r ON r.id = a.release_id
			WHERE a.id=$1 FOR UPDATE OF a, r`, artifactID,
		).Scan(&releaseID, &sealed); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if sealed {
			return ErrState
		}
		var err error
		if id, err = insertLocation(ctx, tx, artifactID, in); err != nil {
			return err
		}
		return writeAudit(ctx, tx, adminID, "artifact.location.add", "artifact", artifactID, nil,
			map[string]any{"provider": in.Provider, "url": in.URL}, "")
	})
	return id, err
}

func UpdateLocation(ctx context.Context, pool *pgxpool.Pool, adminID, locationID string, in LocationInput) error {
	if err := in.normalize(); err != nil {
		return err
	}
	return db.WithTx(ctx, pool, func(tx pgx.Tx) error {
		var artifactID string
		var sealed bool
		if err := tx.QueryRow(ctx, `
			SELECT l.artifact_id, r.sealed FROM artifact_locations l
			JOIN artifacts a ON a.id = l.artifact_id
			JOIN releases r ON r.id = a.release_id
			WHERE l.id=$1 FOR UPDATE OF l, a, r`, locationID,
		).Scan(&artifactID, &sealed); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if sealed {
			return ErrState
		}
		if in.IsPreferred {
			if _, err := tx.Exec(ctx,
				`UPDATE artifact_locations SET is_preferred=false, updated_at=now() WHERE artifact_id=$1 AND id<>$2`,
				artifactID, locationID); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, `
			UPDATE artifact_locations SET provider=$2, url=$3, access_code=$4, size_bytes=$5, sha256=$6,
			       expires_at=$7, is_preferred=$8, status=$9, last_checked_at=$10, note=$11, updated_at=now()
			WHERE id=$1`,
			locationID, in.Provider, in.URL, in.AccessCode, in.SizeBytes, in.Sha256,
			in.ExpiresAt, in.IsPreferred, in.Status, in.LastCheckedAt, in.Note); err != nil {
			return err
		}
		return writeAudit(ctx, tx, adminID, "artifact.location.update", "artifact", artifactID, nil,
			map[string]any{"location_id": locationID, "provider": in.Provider, "status": in.Status}, "")
	})
}

func DeleteLocation(ctx context.Context, pool *pgxpool.Pool, adminID, locationID string) error {
	return db.WithTx(ctx, pool, func(tx pgx.Tx) error {
		var artifactID string
		var storageKey *string
		var sealed bool
		if err := tx.QueryRow(ctx, `
			SELECT l.artifact_id, a.storage_key, r.sealed FROM artifact_locations l
			JOIN artifacts a ON a.id = l.artifact_id
			JOIN releases r ON r.id = a.release_id
			WHERE l.id=$1 FOR UPDATE OF l, a, r`, locationID,
		).Scan(&artifactID, &storageKey, &sealed); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if sealed {
			return ErrState
		}
		var count int
		if err := tx.QueryRow(ctx,
			`SELECT count(*) FROM artifact_locations WHERE artifact_id=$1`, artifactID).Scan(&count); err != nil {
			return err
		}
		hasPlatform := storageKey != nil && *storageKey != ""
		if count <= 1 && !hasPlatform {
			return ErrLastLocation
		}
		if _, err := tx.Exec(ctx, `DELETE FROM artifact_locations WHERE id=$1`, locationID); err != nil {
			return err
		}
		return writeAudit(ctx, tx, adminID, "artifact.location.delete", "artifact", artifactID, nil,
			map[string]any{"location_id": locationID}, "")
	})
}

func insertLocation(ctx context.Context, tx pgx.Tx, artifactID string, in LocationInput) (string, error) {
	if in.IsPreferred {
		if _, err := tx.Exec(ctx,
			`UPDATE artifact_locations SET is_preferred=false, updated_at=now() WHERE artifact_id=$1`,
			artifactID); err != nil {
			return "", err
		}
	}
	var id string
	err := tx.QueryRow(ctx, `
		INSERT INTO artifact_locations
		  (artifact_id, provider, url, access_code, size_bytes, sha256, expires_at, is_preferred, status, last_checked_at, note)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
		artifactID, in.Provider, in.URL, in.AccessCode, in.SizeBytes, in.Sha256,
		in.ExpiresAt, in.IsPreferred, in.Status, in.LastCheckedAt, in.Note).Scan(&id)
	if err != nil {
		if isUniqueViolation(err) {
			return "", ErrLocationInvalid // 同 artifact 同 provider+url 重复登记
		}
		return "", err
	}
	return id, nil
}

func touchReleaseTotals(ctx context.Context, tx pgx.Tx, releaseID string) error {
	_, err := tx.Exec(ctx, `
		UPDATE releases SET
		  artifact_count = (SELECT count(*) FROM artifacts WHERE release_id=$1),
		  bytes_total = (SELECT COALESCE(sum(bytes),0) FROM artifacts WHERE release_id=$1)
		WHERE id=$1`, releaseID)
	return err
}

func isUniqueViolation(err error) bool {
	type sqlStater interface{ SQLState() string }
	var se sqlStater
	if errors.As(err, &se) {
		return se.SQLState() == "23505"
	}
	return false
}
