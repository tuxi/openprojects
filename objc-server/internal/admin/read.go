package admin

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type ProjectDetail struct {
	ID                string            `json:"id"`
	Slug              string            `json:"slug"`
	Title             string            `json:"title"`
	Status            string            `json:"status"`
	SalesStatus       string            `json:"sales_status"`
	DefaultLocale     string            `json:"default_locale"`
	PrimaryCategoryID *string           `json:"primary_category_id"`
	Maturity          string            `json:"maturity"`
	MaintenanceStatus string            `json:"maintenance_status"`
	DevelopmentMethod string            `json:"development_method"`
	SourceOrigin      string            `json:"source_origin"`
	SourceOriginNote  *string           `json:"source_origin_note"`
	LicenseNote       *string           `json:"license_note"`
	OriginalAuthor    *string           `json:"original_author"`
	UpstreamRepoURL   *string           `json:"upstream_repo_url"`
	UpstreamSPDX      *string           `json:"upstream_spdx"`
	DownloadBlocked   bool              `json:"download_blocked"`
	BlockedReason     *string           `json:"download_blocked_reason"`
	IsFeatured        bool              `json:"is_featured"`
	Forms             []string          `json:"forms"`
	Tags              []string          `json:"tag_slugs"`
	Translations      []TranslationView `json:"translations"`
	HasDraft          bool              `json:"has_draft"`
	DraftUpdatedAt    *time.Time        `json:"draft_updated_at"`
	UpdatedAt         time.Time         `json:"updated_at"`
}

type TranslationView struct {
	Locale            string  `json:"locale"`
	Title             string  `json:"title"`
	Tagline           *string `json:"tagline"`
	DescriptionMD     *string `json:"description_md"`
	RequirementsMD    *string `json:"requirements_md"`
	WhatWorksMD       *string `json:"what_works_md"`
	NotImplementedMD  *string `json:"not_implemented_md"`
	KnownIssuesMD     *string `json:"known_issues_md"`
	CompletionNoteMD  *string `json:"completion_note_md"`
	CurationNote      *string `json:"curation_note"`
	MachineTranslated bool    `json:"is_machine_translated"`
}

func Detail(ctx context.Context, pool *pgxpool.Pool, projectID string) (*ProjectDetail, error) {
	var d ProjectDetail
	err := pool.QueryRow(ctx, `
		SELECT id, slug, status, sales_status, default_locale, primary_category_id::text,
		       maturity, maintenance_status, development_method, source_origin,
		       source_origin_note, license_note, original_author, upstream_repo_url,
		       upstream_spdx, download_blocked, download_blocked_reason,
		       is_featured, updated_at
		FROM projects WHERE id=$1 AND deleted_at IS NULL`, projectID,
	).Scan(&d.ID, &d.Slug, &d.Status, &d.SalesStatus, &d.DefaultLocale, &d.PrimaryCategoryID,
		&d.Maturity, &d.MaintenanceStatus, &d.DevelopmentMethod, &d.SourceOrigin,
		&d.SourceOriginNote, &d.LicenseNote, &d.OriginalAuthor, &d.UpstreamRepoURL,
		&d.UpstreamSPDX, &d.DownloadBlocked, &d.BlockedReason,
		&d.IsFeatured, &d.UpdatedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}

	if d.Forms, err = stringList(ctx, pool, `SELECT form FROM project_forms WHERE project_id=$1 ORDER BY form`, projectID); err != nil {
		return nil, err
	}
	if d.Tags, err = stringList(ctx, pool, `
		SELECT t.slug FROM project_tags pt JOIN tags t ON t.id=pt.tag_id
		WHERE pt.project_id=$1 ORDER BY t.slug`, projectID); err != nil {
		return nil, err
	}

	rows, err := pool.Query(ctx, `
		SELECT locale, title, tagline, description_md, requirements_md, what_works_md,
		       not_implemented_md, known_issues_md, completion_note_md, curation_note,
		       is_machine_translated
		FROM project_translations WHERE project_id=$1 ORDER BY locale`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var t TranslationView
		if err := rows.Scan(&t.Locale, &t.Title, &t.Tagline, &t.DescriptionMD, &t.RequirementsMD,
			&t.WhatWorksMD, &t.NotImplementedMD, &t.KnownIssuesMD, &t.CompletionNoteMD,
			&t.CurationNote, &t.MachineTranslated); err != nil {
			return nil, err
		}
		d.Translations = append(d.Translations, t)
	}
	if d.Translations == nil {
		d.Translations = []TranslationView{}
	}
	for _, t := range d.Translations {
		if t.Locale == d.DefaultLocale {
			d.Title = t.Title
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if err := overlayDraft(ctx, pool, &d); err != nil {
		return nil, err
	}
	return &d, nil
}

type ArtifactView struct {
	ID               string                `json:"id"`
	ReleaseID        string                `json:"release_id"`
	ReleaseVersion   string                `json:"release_version"`
	Kind             string                `json:"kind"`
	Filename         string                `json:"filename"`
	Bytes            *int64                `json:"bytes"`
	Sha256           *string               `json:"sha256"`
	StorageKey       *string               `json:"storage_key"`
	StorageVersionID *string               `json:"storage_version_id"`
	Locations        []AdminArtifactLocation `json:"locations"`
}

// AdminArtifactLocation 后台可见完整渠道信息（含提取码），仅在管理端返回。
type AdminArtifactLocation struct {
	ID            string     `json:"id"`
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

type ReleaseView struct {
	ID                   string            `json:"id"`
	Version              string            `json:"version"`
	BuildNumber          *string           `json:"build_number"`
	Channel              string            `json:"channel"`
	Status               string            `json:"status"`
	DownloadStatus       string            `json:"download_status"`
	BuildStatus          string            `json:"build_status"`
	RuntimeStatus        string            `json:"runtime_status"`
	Toolchain            map[string]string `json:"toolchain"`
	MinOSVersion         *string           `json:"min_os_version"`
	Sealed               bool              `json:"sealed"`
	ArtifactCount        int               `json:"artifact_count"`
	BytesTotal           int64             `json:"bytes_total"`
	NotesMD              string            `json:"notes_md"`
	KnownIssuesMD        *string           `json:"known_issues_md"`
	InstallMD            *string           `json:"install_md"`
	UpstreamVersion      *string           `json:"upstream_version"`
	UpstreamCommitSha    *string           `json:"upstream_commit_sha"`
	UpstreamSPDX         *string           `json:"upstream_spdx"`
	RedistributionStatus string            `json:"redistribution_status"`
	RedistributionBasis  *string           `json:"redistribution_basis"`
	ThirdPartyNote       *string           `json:"third_party_note"`
	ModificationNote     *string           `json:"modification_note"`
	TagSlugs             []string          `json:"tag_slugs"`
	Artifacts            []ArtifactView    `json:"artifacts"`
	ReleasedAt           *string           `json:"released_at"`
}

func Releases(ctx context.Context, pool *pgxpool.Pool, projectID string) ([]ReleaseView, error) {
	rows, err := pool.Query(ctx, `
		SELECT r.id, r.version, r.build_number, r.channel, r.status, r.download_status,
		       r.build_status, r.runtime_status, r.toolchain, r.min_os_version, r.sealed,
		       r.artifact_count, r.bytes_total,
		       COALESCE(rt.notes_md,''), rt.known_issues_md, rt.install_md,
		       r.upstream_version, r.upstream_commit_sha, r.upstream_spdx,
		       r.redistribution_status, r.redistribution_basis, r.third_party_note,
		       rt.modification_note,
		       to_char(r.released_at, 'YYYY-MM-DD"T"HH24:MI:SSOF')
		FROM releases r
		LEFT JOIN release_translations rt
		       ON rt.release_id=r.id AND rt.locale=(SELECT default_locale FROM projects WHERE id=$1)
		WHERE r.project_id=$1
		ORDER BY r.created_at DESC`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []ReleaseView{}
	for rows.Next() {
		var r ReleaseView
		if err := rows.Scan(&r.ID, &r.Version, &r.BuildNumber, &r.Channel, &r.Status, &r.DownloadStatus,
			&r.BuildStatus, &r.RuntimeStatus, &r.Toolchain, &r.MinOSVersion, &r.Sealed,
			&r.ArtifactCount, &r.BytesTotal, &r.NotesMD, &r.KnownIssuesMD, &r.InstallMD,
			&r.UpstreamVersion, &r.UpstreamCommitSha, &r.UpstreamSPDX,
			&r.RedistributionStatus, &r.RedistributionBasis, &r.ThirdPartyNote,
			&r.ModificationNote, &r.ReleasedAt); err != nil {
			return nil, err
		}
		r.TagSlugs = []string{}
		r.Artifacts = []ArtifactView{}
		out = append(out, r)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	for i := range out {
		if out[i].TagSlugs, err = stringList(ctx, pool, `
			SELECT t.slug FROM release_tags rt JOIN tags t ON t.id=rt.tag_id
			WHERE rt.release_id=$1 ORDER BY t.slug`, out[i].ID); err != nil {
			return nil, err
		}
		artRows, err := pool.Query(ctx, `
			SELECT id, release_id, kind, filename, bytes, sha256, storage_key, storage_version_id
			FROM artifacts WHERE release_id=$1 ORDER BY kind, filename`, out[i].ID)
		if err != nil {
			return nil, err
		}
		for artRows.Next() {
			var a ArtifactView
			if err := artRows.Scan(&a.ID, &a.ReleaseID, &a.Kind, &a.Filename, &a.Bytes,
				&a.Sha256, &a.StorageKey, &a.StorageVersionID); err != nil {
				artRows.Close()
				return nil, err
			}
			a.ReleaseVersion = out[i].Version
			a.Locations = []AdminArtifactLocation{}
			locRows, err := pool.Query(ctx, `
				SELECT id, provider, url, access_code, size_bytes, sha256, expires_at,
				       is_preferred, status, last_checked_at, note
				FROM artifact_locations WHERE artifact_id = $1
				ORDER BY is_preferred DESC, created_at ASC`, a.ID)
			if err != nil {
				artRows.Close()
				return nil, err
			}
			for locRows.Next() {
				var l AdminArtifactLocation
				if err := locRows.Scan(&l.ID, &l.Provider, &l.URL, &l.AccessCode, &l.SizeBytes, &l.Sha256,
					&l.ExpiresAt, &l.IsPreferred, &l.Status, &l.LastCheckedAt, &l.Note); err != nil {
					locRows.Close()
					artRows.Close()
					return nil, err
				}
				a.Locations = append(a.Locations, l)
			}
			locRows.Close()
			out[i].Artifacts = append(out[i].Artifacts, a)
		}
		artRows.Close()
	}
	return out, nil
}

type MediaView struct {
	ID         string  `json:"id"`
	Kind       string  `json:"kind"`
	Purpose    string  `json:"purpose"`
	StorageKey string  `json:"storage_key"`
	Mime       string  `json:"mime"`
	Bytes      int64   `json:"bytes"`
	Width      *int    `json:"width"`
	Height     *int    `json:"height"`
	Caption    *string `json:"caption"`
	IsPrimary  bool    `json:"is_primary"`
	URL        string  `json:"url,omitempty"`
}

func Media(ctx context.Context, pool *pgxpool.Pool, projectID string) ([]MediaView, error) {
	rows, err := pool.Query(ctx, `
		SELECT m.id, m.kind, m.purpose, m.storage_key, m.mime, m.bytes, m.width, m.height,
		       mc.caption, m.is_primary
		FROM media m
		LEFT JOIN media_captions mc ON mc.media_id=m.id
		     AND mc.locale=(SELECT default_locale FROM projects WHERE id=$1)
		WHERE m.project_id=$1
		ORDER BY CASE m.purpose WHEN 'artwork' THEN 0 WHEN 'live' THEN 1 ELSE 2 END, m.sort, m.created_at`,
		projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []MediaView{}
	for rows.Next() {
		var m MediaView
		if err := rows.Scan(&m.ID, &m.Kind, &m.Purpose, &m.StorageKey, &m.Mime, &m.Bytes,
			&m.Width, &m.Height, &m.Caption, &m.IsPrimary); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

type OfferView struct {
	ID           string       `json:"id"`
	Code         string       `json:"code"`
	DeliveryType string       `json:"delivery_type"`
	AccessPolicy string       `json:"access_policy"`
	GrantScope   string       `json:"grant_scope"`
	LicenseID    *string      `json:"license_id"`
	LicenseName  *string      `json:"license_name"`
	ExternalURL  *string      `json:"external_url"`
	IsActive     bool         `json:"is_active"`
	Prices       []PriceInput `json:"prices"`
	ArtifactIDs  []string     `json:"artifact_ids"`
}

func Offers(ctx context.Context, pool *pgxpool.Pool, projectID, locale string) ([]OfferView, error) {
	rows, err := pool.Query(ctx, `
		SELECT o.id, o.code, o.delivery_type, o.access_policy, o.grant_scope,
		       o.license_id::text, lvt.name, o.external_url, o.is_active
		FROM offers o
		LEFT JOIN licenses l ON l.id=o.license_id
		LEFT JOIN license_versions lv ON lv.license_id=l.id AND lv.is_current
		LEFT JOIN license_version_translations lvt ON lvt.license_version_id=lv.id AND lvt.locale=$2
		WHERE o.project_id=$1 ORDER BY o.sort, o.created_at`, projectID, locale)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []OfferView{}
	for rows.Next() {
		var o OfferView
		if err := rows.Scan(&o.ID, &o.Code, &o.DeliveryType, &o.AccessPolicy, &o.GrantScope,
			&o.LicenseID, &o.LicenseName, &o.ExternalURL, &o.IsActive); err != nil {
			return nil, err
		}
		o.Prices = []PriceInput{}
		o.ArtifactIDs = []string{}
		out = append(out, o)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for i := range out {
		priceRows, err := pool.Query(ctx,
			`SELECT currency, amount_minor, compare_at_minor FROM offer_prices WHERE offer_id=$1 ORDER BY currency`,
			out[i].ID)
		if err != nil {
			return nil, err
		}
		for priceRows.Next() {
			var p PriceInput
			if err := priceRows.Scan(&p.Currency, &p.AmountMinor, &p.CompareAtMinor); err != nil {
				priceRows.Close()
				return nil, err
			}
			out[i].Prices = append(out[i].Prices, p)
		}
		priceRows.Close()
		if out[i].ArtifactIDs, err = stringList(ctx, pool,
			`SELECT artifact_id::text FROM offer_artifacts WHERE offer_id=$1`, out[i].ID); err != nil {
			return nil, err
		}
	}
	return out, nil
}

func Artifacts(ctx context.Context, pool *pgxpool.Pool, projectID string) ([]ArtifactView, error) {
	rows, err := pool.Query(ctx, `
		SELECT a.id, a.release_id, r.version, a.kind, a.filename, a.bytes, a.sha256,
		       a.storage_key, a.storage_version_id
		FROM artifacts a JOIN releases r ON r.id=a.release_id
		WHERE r.project_id=$1 ORDER BY r.version DESC, a.kind, a.filename`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ArtifactView{}
	for rows.Next() {
		var a ArtifactView
		if err := rows.Scan(&a.ID, &a.ReleaseID, &a.ReleaseVersion, &a.Kind, &a.Filename,
			&a.Bytes, &a.Sha256, &a.StorageKey, &a.StorageVersionID); err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

type LicenseView struct {
	ID                    string `json:"id"`
	LicenseID             string `json:"license_id"`
	Code                  string `json:"code"`
	Version               string `json:"version"`
	Name                  string `json:"name"`
	Kind                  string `json:"kind"`
	Seats                 *int   `json:"seats"`
	ResaleAllowed         bool   `json:"resale_allowed"`
	RedistributionAllowed bool   `json:"redistribution_allowed"`
	TermsHash             string `json:"terms_hash"`
	SummaryMD             string `json:"summary_md"`
	TermsMD               string `json:"terms_md"`
}

func Licenses(ctx context.Context, pool *pgxpool.Pool, locale string) ([]LicenseView, error) {
	rows, err := pool.Query(ctx, `
		SELECT lv.id, l.id, l.code, lv.version, COALESCE(lvt.name, l.code), l.kind,
		       lv.seats, lv.resale_allowed, lv.redistribution_allowed,
		       lv.terms_hash, COALESCE(lvt.summary_md, ''), COALESCE(lvt.terms_md, '')
		FROM license_versions lv
		JOIN licenses l ON l.id=lv.license_id
		LEFT JOIN license_version_translations lvt ON lvt.license_version_id=lv.id AND lvt.locale=$1
		WHERE lv.is_current AND l.is_active ORDER BY l.code`, locale)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []LicenseView{}
	for rows.Next() {
		var v LicenseView
		if err := rows.Scan(&v.ID, &v.LicenseID, &v.Code, &v.Version, &v.Name, &v.Kind,
			&v.Seats, &v.ResaleAllowed, &v.RedistributionAllowed,
			&v.TermsHash, &v.SummaryMD, &v.TermsMD); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

type TaxonomyView struct {
	Categories []TaxItem `json:"categories"`
	Tags       []TaxItem `json:"tags"`
}

type TaxItem struct {
	ID   string `json:"id"`
	Slug string `json:"slug"`
	Name string `json:"name"`
	Kind string `json:"kind,omitempty"`
}

func Taxonomy(ctx context.Context, pool *pgxpool.Pool, locale string) (*TaxonomyView, error) {
	out := &TaxonomyView{Categories: []TaxItem{}, Tags: []TaxItem{}}
	rows, err := pool.Query(ctx, `
		SELECT c.id, c.slug, COALESCE(ct.name, c.slug) FROM categories c
		LEFT JOIN category_translations ct ON ct.category_id=c.id AND ct.locale=$1
		WHERE c.is_active ORDER BY c.sort`, locale)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var it TaxItem
		if err := rows.Scan(&it.ID, &it.Slug, &it.Name); err != nil {
			rows.Close()
			return nil, err
		}
		out.Categories = append(out.Categories, it)
	}
	rows.Close()

	tagRows, err := pool.Query(ctx, `
		SELECT t.id, t.slug, COALESCE(tt.name, t.slug), t.kind FROM tags t
		LEFT JOIN tag_translations tt ON tt.tag_id=t.id AND tt.locale=$1
		WHERE t.is_active ORDER BY t.kind, t.sort`, locale)
	if err != nil {
		return nil, err
	}
	defer tagRows.Close()
	for tagRows.Next() {
		var it TaxItem
		if err := tagRows.Scan(&it.ID, &it.Slug, &it.Name, &it.Kind); err != nil {
			return nil, err
		}
		out.Tags = append(out.Tags, it)
	}
	return out, tagRows.Err()
}

func stringList(ctx context.Context, pool *pgxpool.Pool, sql string, args ...any) ([]string, error) {
	rows, err := pool.Query(ctx, sql, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []string{}
	for rows.Next() {
		var s string
		if err := rows.Scan(&s); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}
