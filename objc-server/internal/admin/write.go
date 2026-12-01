package admin

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/tuxi/openprojects/objc-server/internal/platform/db"
)

var ErrInvalidInput = errors.New("invalid input")

type TranslationPatch struct {
	Locale              string  `json:"locale"`
	Title               string  `json:"title"`
	Tagline             *string `json:"tagline"`
	DescriptionMD       *string `json:"description_md"`
	RequirementsMD      *string `json:"requirements_md"`
	WhatWorksMD         *string `json:"what_works_md"`
	NotImplementedMD    *string `json:"not_implemented_md"`
	KnownIssuesMD       *string `json:"known_issues_md"`
	CompletionNoteMD    *string `json:"completion_note_md"`
	CurationNote        *string `json:"curation_note"`
	IsMachineTranslated *bool   `json:"is_machine_translated"`
}

type ProjectPatch struct {
	PrimaryCategoryID *string            `json:"primary_category_id"`
	Forms             *[]string          `json:"forms"`
	TagSlugs          *[]string          `json:"tag_slugs"`
	Maturity          *string            `json:"maturity"`
	MaintenanceStatus *string            `json:"maintenance_status"`
	DevelopmentMethod *string            `json:"development_method"`
	SourceOrigin      *string            `json:"source_origin"`
	SourceOriginNote  *string            `json:"source_origin_note"`
	LicenseNote       *string            `json:"license_note"`
	OriginalAuthor    *string            `json:"original_author"`
	UpstreamRepoURL   *string            `json:"upstream_repo_url"`
	UpstreamSPDX      *string            `json:"upstream_spdx"`
	IsFeatured        *bool              `json:"is_featured"`
	Translations      []TranslationPatch `json:"translations"`
}

func Update(ctx context.Context, pool *pgxpool.Pool, adminID, projectID, requestID string, in ProjectPatch) error {
	return db.WithTx(ctx, pool, func(tx pgx.Tx) error {
		var status string
		if err := tx.QueryRow(ctx, `SELECT status FROM projects WHERE id = $1 FOR UPDATE`, projectID).Scan(&status); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}

		// 已发布/已下架项目：编辑写草稿，公开内容保持不变，发布时再原子应用。
		if status == "published" || status == "delisted" {
			if err := updateDraft(ctx, tx, adminID, projectID, in); err != nil {
				return err
			}
			return writeAudit(ctx, tx, adminID, "project.draft.update", "project", projectID, nil, in, requestID)
		}

		if _, err := tx.Exec(ctx, `
			UPDATE projects SET
			  maturity            = COALESCE($2, maturity),
			  maintenance_status  = COALESCE($3, maintenance_status),
			  development_method  = COALESCE($4, development_method),
			  source_origin       = COALESCE($5, source_origin),
			  source_origin_note  = CASE WHEN $6::text IS NULL THEN source_origin_note ELSE NULLIF($6,'') END,
			  license_note        = CASE WHEN $7::text IS NULL THEN license_note ELSE NULLIF($7,'') END,
			  primary_category_id = COALESCE($8::uuid, primary_category_id),
			  is_featured         = COALESCE($9, is_featured),
			  original_author     = CASE WHEN $10::text IS NULL THEN original_author ELSE NULLIF($10,'') END,
			  upstream_repo_url   = CASE WHEN $11::text IS NULL THEN upstream_repo_url ELSE NULLIF($11,'') END,
			  upstream_spdx       = CASE WHEN $12::text IS NULL THEN upstream_spdx ELSE NULLIF($12,'') END,
			  updated_at          = now()
			WHERE id = $1`,
			projectID, in.Maturity, in.MaintenanceStatus, in.DevelopmentMethod, in.SourceOrigin,
			in.SourceOriginNote, in.LicenseNote, in.PrimaryCategoryID, in.IsFeatured,
			in.OriginalAuthor, in.UpstreamRepoURL, in.UpstreamSPDX); err != nil {
			return fmt.Errorf("update project: %w", err)
		}

		if in.Forms != nil {
			if _, err := tx.Exec(ctx, `DELETE FROM project_forms WHERE project_id = $1`, projectID); err != nil {
				return err
			}
			for _, f := range *in.Forms {
				if _, err := tx.Exec(ctx,
					`INSERT INTO project_forms (project_id, form) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
					projectID, f); err != nil {
					return err
				}
			}
		}

		if in.TagSlugs != nil {
			if _, err := tx.Exec(ctx, `DELETE FROM project_tags WHERE project_id = $1`, projectID); err != nil {
				return err
			}
			for _, slug := range *in.TagSlugs {
				if _, err := tx.Exec(ctx, `
					INSERT INTO project_tags (project_id, tag_id, source)
					SELECT $1, id, 'declared' FROM tags WHERE slug = $2
					ON CONFLICT DO NOTHING`, projectID, slug); err != nil {
					return err
				}
			}
		}

		for _, tr := range in.Translations {
			if tr.Locale == "" {
				return ErrInvalidInput
			}
			mt := false
			if tr.IsMachineTranslated != nil {
				mt = *tr.IsMachineTranslated
			}
			if _, err := tx.Exec(ctx, `
				INSERT INTO project_translations
				  (project_id, locale, title, tagline, description_md, requirements_md,
				   what_works_md, not_implemented_md, known_issues_md, completion_note_md,
				   curation_note, is_machine_translated)
				VALUES ($1,$2,COALESCE(NULLIF($3,''),'untitled'),$4,$5,$6,$7,$8,$9,$10,$11,$12)
				ON CONFLICT (project_id, locale) DO UPDATE SET
				  title = COALESCE(NULLIF(EXCLUDED.title,''), project_translations.title),
				  tagline = COALESCE(EXCLUDED.tagline, project_translations.tagline),
				  description_md = COALESCE(EXCLUDED.description_md, project_translations.description_md),
				  requirements_md = COALESCE(EXCLUDED.requirements_md, project_translations.requirements_md),
				  what_works_md = COALESCE(EXCLUDED.what_works_md, project_translations.what_works_md),
				  not_implemented_md = COALESCE(EXCLUDED.not_implemented_md, project_translations.not_implemented_md),
				  known_issues_md = COALESCE(EXCLUDED.known_issues_md, project_translations.known_issues_md),
				  completion_note_md = COALESCE(EXCLUDED.completion_note_md, project_translations.completion_note_md),
				  curation_note = COALESCE(EXCLUDED.curation_note, project_translations.curation_note),
				  is_machine_translated = EXCLUDED.is_machine_translated,
				  updated_at = now()`,
				projectID, tr.Locale, tr.Title, tr.Tagline, tr.DescriptionMD, tr.RequirementsMD,
				tr.WhatWorksMD, tr.NotImplementedMD, tr.KnownIssuesMD, tr.CompletionNoteMD,
				tr.CurationNote, mt); err != nil {
				return fmt.Errorf("upsert translation: %w", err)
			}
		}

		return writeAudit(ctx, tx, adminID, "project.update", "project", projectID, nil, in, requestID)
	})
}

type ReleaseInput struct {
	Version       string            `json:"version"`
	BuildNumber   string            `json:"build_number"`
	Channel       string            `json:"channel"`
	Toolchain     map[string]string `json:"toolchain"`
	MinOSVersion  string            `json:"min_os_version"`
	BuildStatus   string            `json:"build_status"`
	RuntimeStatus string            `json:"runtime_status"`
	TagSlugs      []string          `json:"tag_slugs"`
	NotesMD       string            `json:"notes_md"`
	KnownIssuesMD string            `json:"known_issues_md"`
	InstallMD     string            `json:"install_md"`
	// 上游基线与再分发（第三方整理项目用；原创项目全部留空即可）
	UpstreamVersion     string `json:"upstream_version"`
	UpstreamCommitSha   string `json:"upstream_commit_sha"`
	UpstreamSPDX        string `json:"upstream_spdx"`
	RedistributionStatus string `json:"redistribution_status"`
	RedistributionBasis string `json:"redistribution_basis"`
	ThirdPartyNote      string `json:"third_party_note"`
	ModificationNote    string `json:"modification_note"`
}

func (in ReleaseInput) normalized(defaultLocale string) ReleaseInput {
	if in.Channel == "" {
		in.Channel = "stable"
	}
	if in.BuildStatus == "" {
		in.BuildStatus = "unknown"
	}
	if in.RuntimeStatus == "" {
		in.RuntimeStatus = "unknown"
	}
	if in.Toolchain == nil {
		in.Toolchain = map[string]string{}
	}
	switch in.RedistributionStatus {
	case "allowed", "restricted", "prohibited", "unknown":
	default:
		in.RedistributionStatus = "unknown"
	}
	return in
}

func CreateRelease(ctx context.Context, pool *pgxpool.Pool, adminID, projectID, requestID string, in ReleaseInput) (string, error) {
	in = in.normalized("")
	if strings.TrimSpace(in.Version) == "" {
		return "", ErrInvalidInput
	}
	var id string
	err := db.WithTx(ctx, pool, func(tx pgx.Tx) error {
		var defaultLocale string
		if err := tx.QueryRow(ctx, `SELECT default_locale FROM projects WHERE id=$1`, projectID).Scan(&defaultLocale); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		err := tx.QueryRow(ctx, `
			INSERT INTO releases (project_id, version, build_number, channel, toolchain,
			                      min_os_version, build_status, runtime_status, declared_at,
			                      upstream_version, upstream_commit_sha, upstream_spdx,
			                      redistribution_status, redistribution_basis, third_party_note)
			VALUES ($1,$2,NULLIF($3,''),$4,$5,NULLIF($6,''),$7,$8,now(),
			        NULLIF($9,''),NULLIF($10,''),NULLIF($11,''),$12,NULLIF($13,''),NULLIF($14,''))
			RETURNING id`,
			projectID, in.Version, in.BuildNumber, in.Channel, in.Toolchain,
			in.MinOSVersion, in.BuildStatus, in.RuntimeStatus,
			in.UpstreamVersion, in.UpstreamCommitSha, in.UpstreamSPDX,
			in.RedistributionStatus, in.RedistributionBasis, in.ThirdPartyNote).Scan(&id)
		if err != nil {
			if isUnique(err) {
				return ErrState
			}
			return fmt.Errorf("insert release: %w", err)
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO release_translations (release_id, locale, notes_md, known_issues_md, install_md, modification_note)
			VALUES ($1,$2,$3,NULLIF($4,''),NULLIF($5,''),NULLIF($6,''))`,
			id, defaultLocale, in.NotesMD, in.KnownIssuesMD, in.InstallMD, in.ModificationNote); err != nil {
			return err
		}
		for _, slug := range in.TagSlugs {
			if _, err := tx.Exec(ctx, `
				INSERT INTO release_tags (release_id, tag_id)
				SELECT $1, id FROM tags WHERE slug=$2 ON CONFLICT DO NOTHING`, id, slug); err != nil {
				return err
			}
		}
		return writeAudit(ctx, tx, adminID, "release.create", "release", id, nil,
			map[string]any{"version": in.Version}, requestID)
	})
	return id, err
}

func UpdateRelease(ctx context.Context, pool *pgxpool.Pool, adminID, releaseID, requestID string, in ReleaseInput) error {
	in = in.normalized("")
	return db.WithTx(ctx, pool, func(tx pgx.Tx) error {
		var sealed bool
		var status, defaultLocale string
		if err := tx.QueryRow(ctx, `
			SELECT r.sealed, r.status, p.default_locale
			FROM releases r JOIN projects p ON p.id = r.project_id
			WHERE r.id = $1 FOR UPDATE`, releaseID).Scan(&sealed, &status, &defaultLocale); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if sealed {
			return ErrState // 已 seal 的版本只能发新版本（PS-202）
		}
		if _, err := tx.Exec(ctx, `
			UPDATE releases SET
			  version = COALESCE(NULLIF($2,''), version),
			  build_number = COALESCE(NULLIF($3,''), build_number),
			  channel = COALESCE(NULLIF($4,''), channel),
			  toolchain = COALESCE($5, toolchain),
			  min_os_version = COALESCE(NULLIF($6,''), min_os_version),
			  build_status = COALESCE(NULLIF($7,''), build_status),
			  runtime_status = COALESCE(NULLIF($8,''), runtime_status),
			  upstream_version = COALESCE(NULLIF($9,''), upstream_version),
			  upstream_commit_sha = COALESCE(NULLIF($10,''), upstream_commit_sha),
			  upstream_spdx = COALESCE(NULLIF($11,''), upstream_spdx),
			  redistribution_status = COALESCE(NULLIF($12,''), redistribution_status),
			  redistribution_basis = COALESCE(NULLIF($13,''), redistribution_basis),
			  third_party_note = COALESCE(NULLIF($14,''), third_party_note),
			  declared_at = now()
			WHERE id = $1`,
			releaseID, in.Version, in.BuildNumber, in.Channel, in.Toolchain,
			in.MinOSVersion, in.BuildStatus, in.RuntimeStatus,
			in.UpstreamVersion, in.UpstreamCommitSha, in.UpstreamSPDX,
			in.RedistributionStatus, in.RedistributionBasis, in.ThirdPartyNote); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO release_translations (release_id, locale, notes_md, known_issues_md, install_md, modification_note)
			VALUES ($1,$2,$3,NULLIF($4,''),NULLIF($5,''),NULLIF($6,''))
			ON CONFLICT (release_id, locale) DO UPDATE SET
			  notes_md = EXCLUDED.notes_md,
			  known_issues_md = COALESCE(EXCLUDED.known_issues_md, release_translations.known_issues_md),
			  install_md = COALESCE(EXCLUDED.install_md, release_translations.install_md),
			  modification_note = COALESCE(EXCLUDED.modification_note, release_translations.modification_note)`,
			releaseID, defaultLocale, in.NotesMD, in.KnownIssuesMD, in.InstallMD, in.ModificationNote); err != nil {
			return err
		}
		if in.TagSlugs != nil {
			if _, err := tx.Exec(ctx, `DELETE FROM release_tags WHERE release_id=$1`, releaseID); err != nil {
				return err
			}
			for _, slug := range in.TagSlugs {
				if _, err := tx.Exec(ctx, `
					INSERT INTO release_tags (release_id, tag_id)
					SELECT $1, id FROM tags WHERE slug=$2 ON CONFLICT DO NOTHING`, releaseID, slug); err != nil {
					return err
				}
			}
		}
		return writeAudit(ctx, tx, adminID, "release.update", "release", releaseID, nil, in, requestID)
	})
}

// PublishRelease 发布单个版本：seal + 扇出 include_future 权益。
func PublishRelease(ctx context.Context, pool *pgxpool.Pool, adminID, releaseID, requestID string) error {
	return db.WithTx(ctx, pool, func(tx pgx.Tx) error {
		var status string
		var artifactCount int
		var projectID string
		if err := tx.QueryRow(ctx, `
			SELECT r.status, (SELECT count(*) FROM artifacts a WHERE a.release_id=r.id), r.project_id
			FROM releases r WHERE r.id=$1 FOR UPDATE`, releaseID,
		).Scan(&status, &artifactCount, &projectID); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if status == "published" {
			return ErrState
		}
		if artifactCount == 0 {
			return ErrInvalidInput
		}
		if _, err := tx.Exec(ctx, `
			UPDATE releases SET status='published', released_at=COALESCE(released_at, now()),
			       sealed=true, sealed_at=COALESCE(sealed_at, now())
			WHERE id=$1`, releaseID); err != nil {
			return err
		}

		// include_future 的扇出：只追加，幂等（DB-22 的另一半：快照可以增长，但只按规则增长）
		tag, err := tx.Exec(ctx, `
			INSERT INTO entitlement_artifacts (entitlement_id, artifact_id, release_id)
			SELECT e.id, a.id, a.release_id
			FROM artifacts a
			JOIN offer_artifacts oa ON oa.artifact_id = a.id
			JOIN offers o ON o.id = oa.offer_id
			JOIN entitlements e ON e.offer_id = o.id
			     AND e.status='active' AND e.scope='include_future'
			WHERE a.release_id = $1
			ON CONFLICT DO NOTHING`, releaseID)
		if err != nil {
			return fmt.Errorf("fanout entitlements: %w", err)
		}
		return writeAudit(ctx, tx, adminID, "release.publish", "release", releaseID, nil,
			map[string]any{"fanout_rows": tag.RowsAffected()}, requestID)
	})
}

type PriceInput struct {
	Currency       string `json:"currency"`
	AmountMinor    int64  `json:"amount_minor"`
	CompareAtMinor *int64 `json:"compare_at_minor"`
}

type OfferInput struct {
	Code         string       `json:"code"`
	DeliveryType string       `json:"delivery_type"`
	AccessPolicy string       `json:"access_policy"`
	GrantScope   string       `json:"grant_scope"`
	LicenseID    *string      `json:"license_id"`
	ExternalURL  *string      `json:"external_url"`
	Prices       []PriceInput `json:"prices"`
}

func CreateOffer(ctx context.Context, pool *pgxpool.Pool, adminID, projectID, requestID string, in OfferInput) (string, error) {
	if in.Code == "" || in.DeliveryType == "" || in.AccessPolicy == "" {
		return "", ErrInvalidInput
	}
	if in.GrantScope == "" {
		in.GrantScope = "include_future"
	}
	var id string
	err := db.WithTx(ctx, pool, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
			INSERT INTO offers (project_id, code, delivery_type, access_policy, grant_scope, license_id, external_url)
			VALUES ($1,$2,$3,$4,$5,$6::uuid,NULLIF($7,''))
			RETURNING id`,
			projectID, in.Code, in.DeliveryType, in.AccessPolicy, in.GrantScope,
			in.LicenseID, in.ExternalURL).Scan(&id)
		if err != nil {
			if isUnique(err) {
				return ErrState
			}
			return fmt.Errorf("insert offer: %w", err)
		}
		for _, p := range in.Prices {
			if _, err := tx.Exec(ctx, `
				INSERT INTO offer_prices (offer_id, currency, amount_minor, compare_at_minor)
				VALUES ($1,$2,$3,$4)`, id, p.Currency, p.AmountMinor, p.CompareAtMinor); err != nil {
				return err
			}
		}
		return writeAudit(ctx, tx, adminID, "offer.create", "offer", id, nil, in, requestID)
	})
	return id, err
}

func SetOfferArtifacts(ctx context.Context, pool *pgxpool.Pool, adminID, offerID, requestID string, artifactIDs []string) error {
	return db.WithTx(ctx, pool, func(tx pgx.Tx) error {
		var projectID string
		if err := tx.QueryRow(ctx, `SELECT project_id FROM offers WHERE id=$1`, offerID).Scan(&projectID); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM offer_artifacts WHERE offer_id=$1`, offerID); err != nil {
			return err
		}
		for _, aid := range artifactIDs {
			if _, err := tx.Exec(ctx,
				`INSERT INTO offer_artifacts (offer_id, artifact_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
				offerID, aid); err != nil {
				return err // DB-21 会在这里拦跨项目
			}
		}
		return writeAudit(ctx, tx, adminID, "offer.set_artifacts", "offer", offerID, nil,
			map[string]any{"count": len(artifactIDs)}, requestID)
	})
}

func BlockDownloads(ctx context.Context, pool *pgxpool.Pool, adminID, projectID, requestID string, blocked bool, reason string) error {
	if blocked && strings.TrimSpace(reason) == "" {
		return ErrInvalidInput
	}
	return db.WithTx(ctx, pool, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `
			UPDATE projects SET download_blocked=$2,
			       download_blocked_reason = CASE WHEN $2 THEN $3 ELSE NULL END,
			       download_blocked_at = CASE WHEN $2 THEN now() ELSE NULL END
			WHERE id=$1`, projectID, blocked, reason)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		action := "project.unblock_downloads"
		if blocked {
			action = "project.block_downloads"
		}
		return writeAudit(ctx, tx, adminID, action, "project", projectID, nil,
			map[string]any{"reason": reason}, requestID)
	})
}
