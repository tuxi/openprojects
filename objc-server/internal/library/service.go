// Package library 实现领取、Library 与签名下载。
package library

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/tuxi/openprojects/objc-server/internal/platform/db"
)

var (
	ErrOfferUnavailable   = errors.New("offer unavailable")
	ErrProjectClosed      = errors.New("project closed")
	ErrNotFound           = errors.New("not found")
	ErrNotAllowed         = errors.New("download not allowed")
	ErrStorageUnavailable = errors.New("storage unavailable")
	// ErrNoChannel：有权下载，但该产物既无平台托管对象，也没有可用的外部渠道
	ErrNoChannel = errors.New("no available download channel")
)

const errNotAllowedCode = "DOWNLOAD_NOT_ALLOWED"

type Presigner interface {
	PresignGet(ctx context.Context, key, versionID, filename string, ttl time.Duration) (string, error)
}

type LicenseRef struct {
	ID                    string `json:"id"`
	Code                  string `json:"code"`
	Version               string `json:"version"`
	Name                  string `json:"name"`
	ResaleAllowed         bool   `json:"resale_allowed"`
	RedistributionAllowed bool   `json:"redistribution_allowed"`
	TermsHash             string `json:"terms_hash"`
	SummaryMD             string `json:"summary_md"`
}

type Entitlement struct {
	ID            string      `json:"id"`
	ProjectID     string      `json:"project_id"`
	OfferID       string      `json:"offer_id"`
	ReleaseID     *string     `json:"release_id"`
	Scope         string      `json:"scope"`
	Status        string      `json:"status"`
	Source        string      `json:"source"`
	GrantedAt     time.Time   `json:"granted_at"`
	ExpiresAt     *time.Time  `json:"expires_at"`
	License       *LicenseRef `json:"license"`
	ArtifactCount int         `json:"artifact_count"`
}

type ProjectBrief struct {
	ID                string `json:"id"`
	Slug              string `json:"slug"`
	Title             string `json:"title"`
	MaintenanceStatus string `json:"maintenance_status"`
	DownloadBlocked   bool   `json:"download_blocked"`
}

type LibraryItem struct {
	Entitlement   Entitlement  `json:"entitlement"`
	Project       ProjectBrief `json:"project"`
	DownloadState string       `json:"download_state"`
	Artifacts     []Artifact   `json:"artifacts"`
}

type Artifact struct {
	ID       string `json:"id"`
	Kind     string `json:"kind"`
	Filename string `json:"filename"`
	// 纯第三方分发的产物没有平台对象，大小/哈希可能未知（未核实不得冒充已验证）
	Bytes  *int64  `json:"bytes"`
	Sha256 *string `json:"sha256"`
	// 可用渠道：platform（平台托管）+ 第三方服务商（baidu/quark/...），仅供展示渠道类型
	Providers []string `json:"providers"`
}

// Signed 一次获取的结果。kind=platform 时为短时预签名 URL；
// kind=external 时为第三方分享链接（access_code 仅在鉴权通过后随响应返回）。
type Signed struct {
	Kind       string     `json:"kind"`
	Provider   string     `json:"provider"`
	URL        string     `json:"url"`
	AccessCode *string    `json:"access_code,omitempty"`
	ExpiresIn  int        `json:"expires_in,omitempty"`
	ExpiresAt  *time.Time `json:"expires_at,omitempty"`
	Filename   string     `json:"filename"`
	Sha256     *string    `json:"sha256,omitempty"`
	Note       *string    `json:"note,omitempty"`
}

// Location 第三方分发位置（仅鉴权后返回给前端，绝不进公开详情）。
type Location struct {
	ID            string     `json:"id"`
	Provider      string     `json:"provider"`
	URL           string     `json:"url"`
	AccessCode    *string    `json:"access_code,omitempty"`
	SizeBytes     *int64     `json:"size_bytes"`
	Sha256        *string    `json:"sha256"`
	ExpiresAt     *time.Time `json:"expires_at"`
	IsPreferred   bool       `json:"is_preferred"`
	Status        string     `json:"status"`
	LastCheckedAt *time.Time `json:"last_checked_at"`
	Note          *string    `json:"note"`
}

// Grant 签发免费权益并快照交付清单。返回 created=false 表示幂等命中。
func Grant(ctx context.Context, pool *pgxpool.Pool, userID, offerID string, releaseID *string) (*Entitlement, bool, error) {
	var (
		ent     Entitlement
		created bool
	)
	err := db.WithTx(ctx, pool, func(tx pgx.Tx) error {
		var (
			projectID    string
			policy       string
			scope        string
			active       bool
			deliveryType string
			projectState string
			licenseID    *string
		)
		err := tx.QueryRow(ctx, `
			SELECT o.project_id, o.access_policy, o.grant_scope, o.is_active, o.delivery_type,
			       p.status, o.license_id::text
			FROM offers o JOIN projects p ON p.id = o.project_id
			WHERE o.id = $1`, offerID,
		).Scan(&projectID, &policy, &scope, &active, &deliveryType, &projectState, &licenseID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if !active || deliveryType == "demo" || deliveryType == "repository" {
			return ErrOfferUnavailable
		}
		if policy != "login" && policy != "public" {
			// P0 不开放付费领取
			return ErrOfferUnavailable
		}
		if projectState != "published" {
			return ErrProjectClosed
		}
		if scope == "single_release" && releaseID == nil {
			return ErrOfferUnavailable
		}
		if licenseID == nil {
			// PS-402：可分发 Offer 必须有授权条款（由 0003 约束与发布校验保证）
			return ErrOfferUnavailable
		}

		// 幂等：命中已有 active 权益直接返回
		err = tx.QueryRow(ctx, `
			SELECT id, release_id::text, status, source, granted_at, expires_at
			FROM entitlements
			WHERE user_id = $1 AND offer_id = $2 AND status = 'active'
			  AND COALESCE(release_id, '00000000-0000-0000-0000-000000000000'::uuid)
			      = COALESCE($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid)`,
			userID, offerID, releaseID,
		).Scan(&ent.ID, &ent.ReleaseID, &ent.Status, &ent.Source, &ent.GrantedAt, &ent.ExpiresAt)
		if err == nil {
			ent.ProjectID, ent.OfferID, ent.Scope = projectID, offerID, scope
			created = false
			return nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}

		var licenseVersionID string
		if err := tx.QueryRow(ctx, `
			SELECT id FROM license_versions WHERE license_id = $1 AND is_current`, licenseID,
		).Scan(&licenseVersionID); err != nil {
			return fmt.Errorf("license version: %w", err)
		}

		err = tx.QueryRow(ctx, `
			INSERT INTO entitlements (user_id, project_id, offer_id, license_version_id, release_id, scope, source)
			VALUES ($1, $2, $3, $4, $5, $6, 'free')
			RETURNING id, status, granted_at`,
			userID, projectID, offerID, licenseVersionID, releaseID, scope,
		).Scan(&ent.ID, &ent.Status, &ent.GrantedAt)
		if err != nil {
			// 并发领取：唯一索引拦下第二次插入，转为幂等返回既有权益
			if isUniqueViolation(err) {
				if e := tx.QueryRow(ctx, `
					SELECT id, release_id::text, status, source, granted_at, expires_at
					FROM entitlements
					WHERE user_id=$1 AND offer_id=$2 AND status='active'
					  AND COALESCE(release_id, '00000000-0000-0000-0000-000000000000'::uuid)
					      = COALESCE($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid)`,
					userID, offerID, releaseID,
				).Scan(&ent.ID, &ent.ReleaseID, &ent.Status, &ent.Source, &ent.GrantedAt, &ent.ExpiresAt); e == nil {
					ent.ProjectID, ent.OfferID, ent.Scope = projectID, offerID, scope
					created = false
					return nil
				}
			}
			return err
		}
		ent.ProjectID, ent.OfferID, ent.Scope, ent.Source = projectID, offerID, scope, "free"
		ent.ReleaseID = releaseID

		// 交付清单快照：这一刻有权的文件，之后不再变
		tag, err := tx.Exec(ctx, `
			INSERT INTO entitlement_artifacts (entitlement_id, artifact_id, release_id)
			SELECT $1, a.id, a.release_id
			FROM offer_artifacts oa
			JOIN artifacts a ON a.id = oa.artifact_id
			JOIN releases r ON r.id = a.release_id
			WHERE oa.offer_id = $2
			  AND r.status = 'published'
			  AND ($3::uuid IS NULL OR a.release_id = $3::uuid)
			ON CONFLICT DO NOTHING`, ent.ID, offerID, releaseID)
		if err != nil {
			return err
		}
		ent.ArtifactCount = int(tag.RowsAffected())
		created = true
		return nil
	})
	if err != nil {
		return nil, false, err
	}
	return &ent, created, nil
}

func List(ctx context.Context, pool *pgxpool.Pool, userID, locale string) ([]LibraryItem, error) {
	rows, err := pool.Query(ctx, `
		SELECT e.id, e.project_id, e.offer_id, e.release_id::text, e.scope, e.status, e.source,
		       e.granted_at, e.expires_at,
		       p.id, p.slug, COALESCE(t.title, dt.title, p.slug), p.maintenance_status, p.download_blocked,
		       (SELECT count(*) FROM entitlement_artifacts ea WHERE ea.entitlement_id = e.id)
		FROM entitlements e
		JOIN projects p ON p.id = e.project_id
		LEFT JOIN project_translations t  ON t.project_id = p.id AND t.locale = $2
		LEFT JOIN project_translations dt ON dt.project_id = p.id AND dt.locale = p.default_locale
		WHERE e.user_id = $1 AND e.status IN ('active','expired')
		ORDER BY e.granted_at DESC`, userID, locale)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []LibraryItem{}
	for rows.Next() {
		var it LibraryItem
		if err := rows.Scan(&it.Entitlement.ID, &it.Entitlement.ProjectID, &it.Entitlement.OfferID,
			&it.Entitlement.ReleaseID, &it.Entitlement.Scope, &it.Entitlement.Status, &it.Entitlement.Source,
			&it.Entitlement.GrantedAt, &it.Entitlement.ExpiresAt,
			&it.Project.ID, &it.Project.Slug, &it.Project.Title, &it.Project.MaintenanceStatus, &it.Project.DownloadBlocked,
			&it.Entitlement.ArtifactCount); err != nil {
			return nil, err
		}
		it.DownloadState = "available"
		if it.Project.DownloadBlocked {
			it.DownloadState = "blocked"
		} else if it.Entitlement.Status != "active" {
			it.DownloadState = "release_disabled"
		}
		it.Artifacts = []Artifact{}
		out = append(out, it)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	for i := range out {
		artRows, err := pool.Query(ctx, `
			SELECT a.id, a.kind, a.filename, a.bytes, a.sha256, a.storage_key,
			       COALESCE((
			         SELECT array_agg(DISTINCT al.provider) FROM artifact_locations al
			         WHERE al.artifact_id = a.id AND al.status = 'active'
			           AND (al.expires_at IS NULL OR al.expires_at > now())
			       ), '{}')
			FROM entitlement_artifacts ea JOIN artifacts a ON a.id = ea.artifact_id
			WHERE ea.entitlement_id = $1 ORDER BY a.kind, a.filename`, out[i].Entitlement.ID)
		if err != nil {
			return nil, err
		}
		for artRows.Next() {
			var (
				a          Artifact
				storageKey *string
				providers  []string
			)
			if err := artRows.Scan(&a.ID, &a.Kind, &a.Filename, &a.Bytes, &a.Sha256, &storageKey, &providers); err != nil {
				artRows.Close()
				return nil, err
			}
			if storageKey != nil && *storageKey != "" {
				providers = append([]string{"platform"}, providers...)
			}
			if providers == nil {
				providers = []string{}
			}
			a.Providers = providers
			out[i].Artifacts = append(out[i].Artifacts, a)
		}
		artRows.Close()
	}
	return out, nil
}

type target struct {
	entID, projectID, releaseID, artifactID, userID string
	expiresAt                                       *time.Time
	blocked                                         bool
	downloadStatus                                  string
	filename                                        string
	storageKey, sha, versionID                      *string
}

// loadTarget 只做鉴权查询，不碰存储。存储不可用时也必须先判定「有没有权」。
func loadTarget(ctx context.Context, pool *pgxpool.Pool, userID, artifactID string) (*target, error) {
	t := &target{userID: userID}
	err := pool.QueryRow(ctx, `
		SELECT e.id, e.expires_at,
		       p.id, p.download_blocked,
		       r.id, r.download_status,
		       a.id, a.filename, a.storage_key, a.sha256, a.storage_version_id
		FROM entitlement_artifacts ea
		JOIN entitlements e ON e.id = ea.entitlement_id
		JOIN artifacts a ON a.id = ea.artifact_id
		JOIN releases r ON r.id = a.release_id
		JOIN projects p ON p.id = r.project_id
		WHERE ea.artifact_id = $1 AND e.user_id = $2 AND e.status = 'active'
		ORDER BY e.granted_at DESC
		LIMIT 1`, artifactID, userID,
	).Scan(&t.entID, &t.expiresAt, &t.projectID, &t.blocked, &t.releaseID, &t.downloadStatus,
		&t.artifactID, &t.filename, &t.storageKey, &t.sha, &t.versionID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotAllowed
		}
		return nil, err
	}
	if t.blocked || t.downloadStatus != "enabled" {
		return nil, ErrNotAllowed
	}
	if t.expiresAt != nil && t.expiresAt.Before(time.Now()) {
		return nil, ErrNotAllowed
	}
	// 不再强制要求 versionID：纯第三方分发的产物没有平台对象版本。
	// 平台渠道在取用时单独校验 versionID 非空（DB-23 fail closed），外部渠道不涉及版本。
	return t, nil
}

// CheckAccess 供「存储未配置」等场景复用：鉴权结论与 Sign 完全一致。
func CheckAccess(ctx context.Context, pool *pgxpool.Pool, userID, artifactID string) error {
	_, err := loadTarget(ctx, pool, userID, artifactID)
	return err
}

// Sign 先鉴权、再签发渠道。平台托管返回短时预签名 URL；第三方渠道返回分享链接，
// 提取码仅在此处（鉴权通过后）返回，绝不进公开详情。
func Sign(ctx context.Context, pool *pgxpool.Pool, ps Presigner, userID, artifactID string, locationID *string, ttl time.Duration) (*Signed, error) {
	t, err := loadTarget(ctx, pool, userID, artifactID)
	if err != nil {
		return nil, err
	}

	// 1) 指定渠道：校验它确实属于该 artifact，且仍可用
	if locationID != nil && *locationID != "" {
		loc, err := loadLocation(ctx, pool, *locationID, artifactID)
		if err != nil {
			return nil, err
		}
		if !locationUsable(loc) {
			return nil, ErrNoChannel
		}
		recordDownload(ctx, pool, t, loc.ID, ttl)
		return externalSigned(t, loc), nil
	}

	// 2) 平台托管优先（有内容寻址对象且固定了版本）
	if t.storageKey != nil && *t.storageKey != "" && t.versionID != nil && *t.versionID != "" {
		if ps == nil {
			return nil, ErrStorageUnavailable
		}
		url, err := ps.PresignGet(ctx, *t.storageKey, *t.versionID, t.filename, ttl)
		if err != nil {
			return nil, err
		}
		recordDownload(ctx, pool, t, "", ttl)
		return &Signed{
			Kind: "platform", Provider: "platform", URL: url,
			ExpiresIn: int(ttl.Seconds()), Filename: t.filename, Sha256: t.sha,
		}, nil
	}

	// 3) 无平台对象：取首选的外部可用渠道
	loc, err := preferredLocation(ctx, pool, artifactID)
	if err != nil {
		return nil, err
	}
	if loc == nil {
		return nil, ErrNoChannel
	}
	recordDownload(ctx, pool, t, loc.ID, ttl)
	return externalSigned(t, loc), nil
}

func loadLocation(ctx context.Context, pool *pgxpool.Pool, locationID, artifactID string) (*Location, error) {
	loc := &Location{}
	err := pool.QueryRow(ctx, `
		SELECT id, provider, url, access_code, size_bytes, sha256, expires_at,
		       is_preferred, status, last_checked_at, note
		FROM artifact_locations WHERE id = $1 AND artifact_id = $2`, locationID, artifactID,
	).Scan(&loc.ID, &loc.Provider, &loc.URL, &loc.AccessCode, &loc.SizeBytes, &loc.Sha256,
		&loc.ExpiresAt, &loc.IsPreferred, &loc.Status, &loc.LastCheckedAt, &loc.Note)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNoChannel
		}
		return nil, err
	}
	return loc, nil
}

func preferredLocation(ctx context.Context, pool *pgxpool.Pool, artifactID string) (*Location, error) {
	loc := &Location{}
	err := pool.QueryRow(ctx, `
		SELECT id, provider, url, access_code, size_bytes, sha256, expires_at,
		       is_preferred, status, last_checked_at, note
		FROM artifact_locations
		WHERE artifact_id = $1 AND status = 'active'
		  AND (expires_at IS NULL OR expires_at > now())
		ORDER BY is_preferred DESC, created_at ASC
		LIMIT 1`, artifactID,
	).Scan(&loc.ID, &loc.Provider, &loc.URL, &loc.AccessCode, &loc.SizeBytes, &loc.Sha256,
		&loc.ExpiresAt, &loc.IsPreferred, &loc.Status, &loc.LastCheckedAt, &loc.Note)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}
	return loc, nil
}

func locationUsable(l *Location) bool {
	return l.Status == "active" && (l.ExpiresAt == nil || l.ExpiresAt.After(time.Now()))
}

func externalSigned(t *target, loc *Location) *Signed {
	sha := t.sha
	if loc.Sha256 != nil && *loc.Sha256 != "" {
		sha = loc.Sha256
	}
	return &Signed{
		Kind: "external", Provider: loc.Provider, URL: loc.URL, AccessCode: loc.AccessCode,
		ExpiresAt: loc.ExpiresAt, Filename: t.filename, Sha256: sha, Note: loc.Note,
	}
}

func recordDownload(ctx context.Context, pool *pgxpool.Pool, t *target, locationID string, ttl time.Duration) {
	var loc *string
	if locationID != "" {
		loc = &locationID
	}
	_, _ = pool.Exec(ctx, `
		INSERT INTO download_requests (entitlement_id, project_id, release_id, artifact_id, user_id, ip_hash, ua_hash, signed_url_ttl, location_id)
		VALUES ($1, $2, $3, $4, $5, '', '', $6, $7)`,
		t.entID, t.projectID, t.releaseID, t.artifactID, t.userID, int(ttl.Seconds()), loc)
}

func isUniqueViolation(err error) bool {
	type sqlStater interface{ SQLState() string }
	var se sqlStater
	if errors.As(err, &se) {
		return se.SQLState() == "23505"
	}
	return false
}
