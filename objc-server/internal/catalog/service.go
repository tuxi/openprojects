// Package catalog 提供公开的发现与详情读取。
package catalog

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/tuxi/openprojects/objc-server/internal/draft"
)

var ErrNotFound = errors.New("project not found")

type Category struct {
	ID     string  `json:"id"`
	Slug   string  `json:"slug"`
	Name   string  `json:"name"`
	Parent *string `json:"parent_id"`
}

type Tag struct {
	ID   string `json:"id"`
	Slug string `json:"slug"`
	Kind string `json:"kind"`
	Name string `json:"name"`
}

type ReleaseBrief struct {
	ID           string     `json:"id"`
	Version      string     `json:"version"`
	ReleasedAt   *time.Time `json:"released_at"`
	DisplayLevel string     `json:"display_level"`
}

// Querier 让详情读取可以跑在连接池或预览事务中。
type Querier interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

type ProjectSummary struct {
	ID                string        `json:"id"`
	Slug              string        `json:"slug"`
	Title             string        `json:"title"`
	Tagline           string        `json:"tagline"`
	CoverURL          *string       `json:"cover_url"`
	CoverPurpose      *string       `json:"cover_purpose"`
	Category          *Category     `json:"category"`
	Forms             []string      `json:"forms"`
	Tags              []Tag         `json:"tags"`
	Maturity          string        `json:"maturity"`
	MaintenanceStatus string        `json:"maintenance_status"`
	HasFreeSource     bool          `json:"has_free_source"`
	HasPaidSource     bool          `json:"has_paid_source"`
	HasDemo           bool          `json:"has_demo"`
	HasRepoLink       bool          `json:"has_repo_link"`
	LatestRelease     *ReleaseBrief `json:"latest_release"`
	PublishedAt       *time.Time    `json:"published_at"`
}

type Media struct {
	ID        string  `json:"id"`
	Kind      string  `json:"kind"`
	Purpose   string  `json:"purpose"`
	URL       string  `json:"url"`
	Width     *int    `json:"width"`
	Height    *int    `json:"height"`
	Caption   *string `json:"caption"`
	ReleaseID *string `json:"release_id"`
	IsPrimary bool    `json:"is_primary"`
}

type OfferPrice struct {
	Currency       string `json:"currency"`
	AmountMinor    int64  `json:"amount_minor"`
	CompareAtMinor *int64 `json:"compare_at_minor"`
}

type LicenseVersion struct {
	ID                    string `json:"id"`
	Code                  string `json:"code"`
	Version               string `json:"version"`
	Name                  string `json:"name"`
	Seats                 *int   `json:"seats"`
	ResaleAllowed         bool   `json:"resale_allowed"`
	RedistributionAllowed bool   `json:"redistribution_allowed"`
	TermsHash             string `json:"terms_hash"`
	SummaryMD             string `json:"summary_md"`
}

type Offer struct {
	ID            string          `json:"id"`
	Code          string          `json:"code"`
	DeliveryType  string          `json:"delivery_type"`
	AccessPolicy  string          `json:"access_policy"`
	GrantScope    string          `json:"grant_scope"`
	ExternalURL   *string         `json:"external_url"`
	Prices        []OfferPrice    `json:"prices"`
	License       *LicenseVersion `json:"license"`
	ArtifactCount int             `json:"artifact_count"`
}

type ArtifactBrief struct {
	ID       string `json:"id"`
	Kind     string `json:"kind"`
	Filename string `json:"filename"`
	// 纯第三方分发时大小/哈希可能未知
	Bytes  *int64  `json:"bytes"`
	Sha256 *string `json:"sha256"`
	// 渠道类型（platform + 第三方服务商），仅用于展示，不含链接与提取码
	Providers []string `json:"providers"`
}

type VerificationView struct {
	DisplayLevel   string            `json:"display_level"`
	LatestBuild    *BuildObservation `json:"latest_build"`
	LatestRun      *RunObservation   `json:"latest_run"`
	HistoricalEnvs []map[string]any  `json:"historical_build_pass_envs"`
	FirstPassAt    *time.Time        `json:"first_build_pass_at"`
	IsStale        bool              `json:"is_stale"`
}

type BuildObservation struct {
	Result      string         `json:"result"`
	At          time.Time      `json:"at"`
	Environment map[string]any `json:"environment"`
}

type RunObservation struct {
	Result string    `json:"result"`
	At     time.Time `json:"at"`
}

type Release struct {
	ReleaseBrief
	BuildNumber          *string           `json:"build_number"`
	Channel              string            `json:"channel"`
	Status               string            `json:"status"`
	DownloadStatus       string            `json:"download_status"`
	BuildStatus          string            `json:"build_status"`
	RuntimeStatus        string            `json:"runtime_status"`
	Toolchain            map[string]any    `json:"toolchain"`
	MinOSVersion         *string           `json:"min_os_version"`
	NotesMD              string            `json:"notes_md"`
	KnownIssuesMD        *string           `json:"known_issues_md"`
	UpstreamVersion      *string           `json:"upstream_version"`
	UpstreamCommitSha    *string           `json:"upstream_commit_sha"`
	UpstreamSPDX         *string           `json:"upstream_spdx"`
	ModificationNote     *string           `json:"modification_note"`
	RedistributionStatus string            `json:"redistribution_status"`
	ThirdPartyNote       *string           `json:"third_party_note"`
	Tags                 []Tag             `json:"tags"`
	Artifacts            []ArtifactBrief   `json:"artifacts"`
	Verification         *VerificationView `json:"verification"`
}

type ProjectDetail struct {
	ProjectSummary
	// IsFallback 表示请求语言没有译文、返回的是默认语言原文；不进 JSON，走 meta
	IsFallback        bool      `json:"-"`
	DescriptionMD     string    `json:"description_md"`
	RequirementsMD    *string   `json:"requirements_md"`
	WhatWorksMD       string    `json:"what_works_md"`
	NotImplementedMD  *string   `json:"not_implemented_md"`
	KnownIssuesMD     string    `json:"known_issues_md"`
	CompletionNoteMD  *string   `json:"completion_note_md"`
	DevelopmentMethod string    `json:"development_method"`
	SourceOrigin      string    `json:"source_origin"`
	SourceOriginNote  *string   `json:"source_origin_note"`
	LicenseNote       *string   `json:"license_note"`
	OriginalAuthor    *string   `json:"original_author"`
	UpstreamRepoURL   *string   `json:"upstream_repo_url"`
	UpstreamSPDX      *string   `json:"upstream_spdx"`
	CurationNote      *string   `json:"curation_note"`
	DownloadBlocked   bool      `json:"download_blocked"`
	BlockedReason     *string   `json:"download_blocked_reason"`
	Media             []Media   `json:"media"`
	Offers            []Offer   `json:"offers"`
	Releases          []Release `json:"releases"`
}

type Filters struct {
	Locale       string
	Query        string
	Category     string
	Forms        []string
	TagSlugs     []string
	Availability []string // free | paid | open_source | demo
	Maintenance  []string
	Maturity     []string
	BuildStatus  []string // passing | failing | unknown
	UpdatedDays  int
	Sort         string
	Page         int
	PageSize     int
}

// 只暴露真实支持的筛选能力：没有对应数据的维度不做控件。
func List(ctx context.Context, pool *pgxpool.Pool, f Filters) ([]ProjectSummary, int, error) {
	if f.Page < 1 {
		f.Page = 1
	}
	if f.PageSize < 1 || f.PageSize > 60 {
		f.PageSize = 24
	}

	// nil 切片会被编码成 SQL NULL，cardinality(NULL)=0 不成立，会导致整张表被过滤掉
	if f.Forms == nil {
		f.Forms = []string{}
	}
	if f.TagSlugs == nil {
		f.TagSlugs = []string{}
	}
	if f.Availability == nil {
		f.Availability = []string{}
	}
	if f.Maintenance == nil {
		f.Maintenance = []string{}
	}
	if f.Maturity == nil {
		f.Maturity = []string{}
	}
	if f.BuildStatus == nil {
		f.BuildStatus = []string{}
	}

	where := `p.status = 'published' AND p.deleted_at IS NULL
	  AND ($1 = '' OR COALESCE(t.title, dt.title, '') ILIKE '%' || $1 || '%')
	  AND ($2 = '' OR c.slug = $2)
	  AND (cardinality($3::text[]) = 0 OR EXISTS (
	         SELECT 1 FROM project_forms pf WHERE pf.project_id = p.id AND pf.form = ANY($3)))
	  AND (cardinality($4::text[]) = 0 OR (
	         SELECT count(DISTINCT tg.slug)
	           FROM project_tags pt JOIN tags tg ON tg.id = pt.tag_id
	          WHERE pt.project_id = p.id AND tg.slug = ANY($4)) = cardinality($4::text[]))
	  AND (cardinality($5::text[]) = 0 OR
	       ('free' = ANY($5) AND p.has_free_source) OR
	       ('paid' = ANY($5) AND p.has_paid_source) OR
	       ('open_source' = ANY($5) AND p.has_repo_link) OR
	       ('demo' = ANY($5) AND p.has_demo))
	  AND (cardinality($6::text[]) = 0 OR p.maintenance_status = ANY($6))
	  AND (cardinality($7::text[]) = 0 OR p.maturity = ANY($7))
	  AND (cardinality($8::text[]) = 0 OR EXISTS (
	         SELECT 1 FROM releases br WHERE br.project_id = p.id AND br.status = 'published'
	           AND br.build_status = ANY($8)))
	  AND ($9 = 0 OR COALESCE(
	         (SELECT max(ur.released_at) FROM releases ur
	           WHERE ur.project_id = p.id AND ur.status = 'published'),
	         p.published_at) >= now() - make_interval(days => $9))`

	from := `FROM projects p
		LEFT JOIN project_translations t  ON t.project_id = p.id AND t.locale = $10
		LEFT JOIN project_translations dt ON dt.project_id = p.id AND dt.locale = p.default_locale
		LEFT JOIN categories c ON c.id = p.primary_category_id`

	args := []any{f.Query, f.Category, f.Forms, f.TagSlugs, f.Availability,
		f.Maintenance, f.Maturity, f.BuildStatus, f.UpdatedDays, f.Locale}

	order := `p.published_at DESC NULLS LAST`
	if f.Sort == "featured" {
		order = `p.is_featured DESC NULLS LAST, ` + order
	}

	rows, err := pool.Query(ctx, `
		SELECT p.id, p.slug,
		       COALESCE(t.title, dt.title, p.slug),
		       COALESCE(t.tagline, dt.tagline, ''),
		       p.maturity, p.maintenance_status,
		       p.has_free_source, p.has_paid_source, p.has_demo, p.has_repo_link,
		       COALESCE(r.id::text, ''), COALESCE(r.version, ''),
		       COALESCE(r.released_at, p.published_at),
		       COALESCE(vv.display_level, 'L0'),
		       c.id::text, c.slug, ct.name,
		       p.published_at,
		       cov.id::text, cov.purpose
		`+from+`
		LEFT JOIN category_translations ct ON ct.category_id = c.id AND ct.locale = $10
		LEFT JOIN LATERAL (
			SELECT r.id, r.version, r.released_at
			FROM releases r
			WHERE r.project_id = p.id AND r.status = 'published'
			ORDER BY r.released_at DESC NULLS LAST
			LIMIT 1
		) r ON true
		LEFT JOIN v_release_verification vv ON vv.release_id = r.id
		LEFT JOIN LATERAL (
			SELECT m.id, m.purpose FROM media m
			WHERE m.project_id = p.id AND m.purpose IN ('artwork','live','historical','concept','technical')
			ORDER BY (m.purpose='artwork') DESC, (m.purpose='live') DESC,
			         (m.purpose='historical') DESC, (m.purpose='concept') DESC, m.is_primary DESC, m.sort
			LIMIT 1
		) cov ON true
		WHERE `+where+`
		ORDER BY `+order+`
		LIMIT $11 OFFSET $12`,
		append(args, f.PageSize, (f.Page-1)*f.PageSize)...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	out := make([]ProjectSummary, 0, f.PageSize)
	for rows.Next() {
		var s ProjectSummary
		var catID, catSlug, catName *string
		var relID, relVersion, level string
		var releasedAt *time.Time
		var coverID, coverPurpose *string
		if err := rows.Scan(&s.ID, &s.Slug, &s.Title, &s.Tagline,
			&s.Maturity, &s.MaintenanceStatus,
			&s.HasFreeSource, &s.HasPaidSource, &s.HasDemo, &s.HasRepoLink,
			&relID, &relVersion, &releasedAt, &level,
			&catID, &catSlug, &catName, &s.PublishedAt, &coverID, &coverPurpose); err != nil {
			return nil, 0, err
		}
		if coverID != nil {
			u := "/api/v1/media/" + *coverID
			s.CoverURL = &u
		}
		if coverPurpose != nil {
			s.CoverPurpose = coverPurpose
		}
		if relID != "" {
			s.LatestRelease = &ReleaseBrief{ID: relID, Version: relVersion, ReleasedAt: releasedAt, DisplayLevel: level}
		}
		if catID != nil && catSlug != nil {
			s.Category = &Category{ID: *catID, Slug: *catSlug, Name: deref(catName)}
		}
		s.Tags = []Tag{}
		s.Forms = []string{}
		out = append(out, s)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	if err := fillListExtras(ctx, pool, out, f.Locale); err != nil {
		return nil, 0, err
	}

	var total int
	if err := pool.QueryRow(ctx, `SELECT count(*) `+from+` WHERE `+where, args...).Scan(&total); err != nil {
		return nil, 0, err
	}
	return out, total, nil
}

// Get 读取详情。allowDraft 仅供 Admin 预览使用：草稿也算可见，但必须由调用方先验过 token。
func Get(ctx context.Context, pool Querier, slug, locale string, allowDraft bool) (*ProjectDetail, error) {
	var d ProjectDetail
	var catID, catSlug, catName *string
	var relID, relVersion, level string
	var releasedAt *time.Time
	var coverID *string

	err := pool.QueryRow(ctx, `
		SELECT p.id, p.slug,
		       COALESCE(t.title, dt.title, p.slug),
		       COALESCE(t.tagline, dt.tagline, ''),
		       p.maturity, p.maintenance_status,
		       p.has_free_source, p.has_paid_source, p.has_demo, p.has_repo_link,
		       COALESCE(r.id::text, ''), COALESCE(r.version, ''),
		       COALESCE(r.released_at, p.published_at),
		       COALESCE(vv.display_level, 'L0'),
		       c.id::text, c.slug, ct.name,
		       p.published_at,
		       COALESCE(t.description_md, dt.description_md, ''),
		       COALESCE(t.requirements_md, dt.requirements_md),
		       COALESCE(t.what_works_md, dt.what_works_md, ''),
		       COALESCE(t.not_implemented_md, dt.not_implemented_md),
		       COALESCE(t.known_issues_md, dt.known_issues_md, ''),
		       COALESCE(t.completion_note_md, dt.completion_note_md),
		       p.development_method, p.source_origin, p.source_origin_note, p.license_note,
		       p.original_author, p.upstream_repo_url, p.upstream_spdx,
		       COALESCE(t.curation_note, dt.curation_note),
		       p.download_blocked, p.download_blocked_reason,
		       (SELECT m.id::text FROM media m
		         WHERE m.project_id = p.id AND m.purpose IN ('artwork','live','historical')
		         ORDER BY (m.purpose='artwork') DESC, (m.purpose='live') DESC, m.is_primary DESC, m.sort
		         LIMIT 1)
		FROM projects p
		LEFT JOIN project_translations t  ON t.project_id = p.id AND t.locale = $2
		LEFT JOIN project_translations dt ON dt.project_id = p.id AND dt.locale = p.default_locale
		LEFT JOIN categories c ON c.id = p.primary_category_id
		LEFT JOIN category_translations ct ON ct.category_id = c.id AND ct.locale = $2
		LEFT JOIN LATERAL (
			SELECT r.id, r.version, r.released_at
			FROM releases r
			WHERE r.project_id = p.id AND r.status = 'published'
			ORDER BY r.released_at DESC NULLS LAST
			LIMIT 1
		) r ON true
		LEFT JOIN v_release_verification vv ON vv.release_id = r.id
		WHERE p.slug = $1
		  AND ($3 OR p.status IN ('published','delisted','archived'))
		  AND p.deleted_at IS NULL`,
		slug, locale, allowDraft,
	).Scan(&d.ID, &d.Slug, &d.Title, &d.Tagline,
		&d.Maturity, &d.MaintenanceStatus,
		&d.HasFreeSource, &d.HasPaidSource, &d.HasDemo, &d.HasRepoLink,
		&relID, &relVersion, &releasedAt, &level,
		&catID, &catSlug, &catName, &d.PublishedAt,
		&d.DescriptionMD, &d.RequirementsMD, &d.WhatWorksMD, &d.NotImplementedMD,
		&d.KnownIssuesMD, &d.CompletionNoteMD,
		&d.DevelopmentMethod, &d.SourceOrigin, &d.SourceOriginNote, &d.LicenseNote,
		&d.OriginalAuthor, &d.UpstreamRepoURL, &d.UpstreamSPDX, &d.CurationNote,
		&d.DownloadBlocked, &d.BlockedReason, &coverID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	if relID != "" {
		d.LatestRelease = &ReleaseBrief{ID: relID, Version: relVersion, ReleasedAt: releasedAt, DisplayLevel: level}
	}
	if catID != nil && catSlug != nil {
		d.Category = &Category{ID: *catID, Slug: *catSlug, Name: deref(catName)}
	}
	if coverID != nil {
		u := "/api/v1/media/" + *coverID
		d.CoverURL = &u
	}

	d.Forms = []string{}
	if err := fillForms(ctx, pool, d.ID, &d.Forms); err != nil {
		return nil, err
	}
	if d.Media, err = loadMedia(ctx, pool, d.ID, locale); err != nil {
		return nil, err
	}
	if d.Offers, err = loadOffers(ctx, pool, d.ID, locale); err != nil {
		return nil, err
	}
	if d.Releases, err = loadReleases(ctx, pool, d.ID, locale); err != nil {
		return nil, err
	}
	if d.Tags, err = loadTags(ctx, pool, d.ID, locale); err != nil {
		return nil, err
	}
	// 语言回退必须如实上报：有译文行才算命中，否则前端要提示「以下是原文」
	if err := pool.QueryRow(ctx,
		`SELECT NOT EXISTS (SELECT 1 FROM project_translations WHERE project_id = $1 AND locale = $2)`,
		d.ID, locale,
	).Scan(&d.IsFallback); err != nil {
		return nil, err
	}
	return &d, nil
}

// PreviewByID 供 Admin 预览：在只读事务里把草稿应用到公开表，再用线上同一套详情查询，
// 最后回滚事务。这样预览能看到待发布修改，但不会污染公开内容。
func PreviewByID(ctx context.Context, pool *pgxpool.Pool, projectID, locale string) (*ProjectDetail, error) {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	if _, err := draft.Apply(ctx, tx, projectID); err != nil {
		return nil, err
	}
	var slug string
	if err := tx.QueryRow(ctx,
		`SELECT slug FROM projects WHERE id = $1 AND deleted_at IS NULL`, projectID).Scan(&slug); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return Get(ctx, tx, slug, locale, true)
}

// loadTags 详情页用；顺序固定为 平台 → 语言 → 框架 → 环境 → 其他。
func loadTags(ctx context.Context, pool Querier, projectID, locale string) ([]Tag, error) {
	rows, err := pool.Query(ctx, `
		SELECT t.id, t.slug, t.kind, COALESCE(tt.name, td.name, t.slug)
		FROM project_tags pt
		JOIN tags t ON t.id = pt.tag_id
		LEFT JOIN tag_translations tt ON tt.tag_id = t.id AND tt.locale = $2
		LEFT JOIN tag_translations td ON td.tag_id = t.id AND td.locale = 'zh-Hans'
		WHERE pt.project_id = $1
		ORDER BY CASE t.kind
		           WHEN 'platform' THEN 0 WHEN 'language' THEN 1
		           WHEN 'framework' THEN 2 WHEN 'environment' THEN 3 ELSE 4 END,
		         t.slug`, projectID, locale)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Tag{}
	for rows.Next() {
		var tg Tag
		if err := rows.Scan(&tg.ID, &tg.Slug, &tg.Kind, &tg.Name); err != nil {
			return nil, err
		}
		out = append(out, tg)
	}
	return out, rows.Err()
}

// fillListExtras 一次性补齐列表项的形态标签与技术标签，避免 N+1 与 JSON null。
func fillListExtras(ctx context.Context, pool *pgxpool.Pool, items []ProjectSummary, locale string) error {
	if len(items) == 0 {
		return nil
	}
	ids := make([]string, 0, len(items))
	index := make(map[string]int, len(items))
	for i, it := range items {
		ids = append(ids, it.ID)
		index[it.ID] = i
	}

	formRows, err := pool.Query(ctx, `
		SELECT project_id, form FROM project_forms WHERE project_id = ANY($1) ORDER BY form`, ids)
	if err != nil {
		return err
	}
	for formRows.Next() {
		var pid, f string
		if err := formRows.Scan(&pid, &f); err != nil {
			formRows.Close()
			return err
		}
		if i, ok := index[pid]; ok {
			items[i].Forms = append(items[i].Forms, f)
		}
	}
	formRows.Close()

	tagRows, err := pool.Query(ctx, `
		SELECT pt.project_id, t.id, t.slug, t.kind,
		       COALESCE(tt.name, td.name, t.slug)
		FROM project_tags pt
		JOIN tags t ON t.id = pt.tag_id
		LEFT JOIN tag_translations tt ON tt.tag_id = t.id AND tt.locale = $2
		LEFT JOIN tag_translations td ON td.tag_id = t.id AND td.locale = 'zh-Hans'
		WHERE pt.project_id = ANY($1)
		ORDER BY t.kind, t.slug`, ids, locale)
	if err != nil {
		return err
	}
	defer tagRows.Close()
	for tagRows.Next() {
		var pid string
		var t Tag
		if err := tagRows.Scan(&pid, &t.ID, &t.Slug, &t.Kind, &t.Name); err != nil {
			return err
		}
		if i, ok := index[pid]; ok {
			items[i].Tags = append(items[i].Tags, t)
		}
	}
	return tagRows.Err()
}

func fillForms(ctx context.Context, pool Querier, projectID string, dst *[]string) error {
	rows, err := pool.Query(ctx, `SELECT form FROM project_forms WHERE project_id = $1 ORDER BY form`, projectID)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var f string
		if err := rows.Scan(&f); err != nil {
			return err
		}
		*dst = append(*dst, f)
	}
	return rows.Err()
}

func loadMedia(ctx context.Context, pool Querier, projectID, locale string) ([]Media, error) {
	rows, err := pool.Query(ctx, `
		SELECT m.id, m.kind, m.purpose, m.storage_key, m.width, m.height,
		       mc.caption, m.release_id::text, m.is_primary
		FROM media m
		LEFT JOIN media_captions mc ON mc.media_id = m.id AND mc.locale = $2
		WHERE m.project_id = $1
		ORDER BY (m.purpose = 'live') DESC, m.sort, m.created_at`, projectID, locale)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Media{}
	for rows.Next() {
		var m Media
		var key string
		var rel *string
		if err := rows.Scan(&m.ID, &m.Kind, &m.Purpose, &key, &m.Width, &m.Height, &m.Caption, &rel, &m.IsPrimary); err != nil {
			return nil, err
		}
		m.URL = "/media/" + key
		m.ReleaseID = rel
		out = append(out, m)
	}
	return out, rows.Err()
}

func loadOffers(ctx context.Context, pool Querier, projectID, locale string) ([]Offer, error) {
	rows, err := pool.Query(ctx, `
		SELECT o.id, o.code, o.delivery_type, o.access_policy, o.grant_scope, o.external_url,
		       lv.id::text, l.code, lv.version, COALESCE(lvt.name, ''),
		       lv.seats, lv.resale_allowed, lv.redistribution_allowed, lv.terms_hash,
		       COALESCE(lvt.summary_md, ''),
		       (SELECT count(*) FROM offer_artifacts oa WHERE oa.offer_id = o.id)
		FROM offers o
		LEFT JOIN licenses l ON l.id = o.license_id
		LEFT JOIN license_versions lv ON lv.license_id = l.id AND lv.is_current
		LEFT JOIN license_version_translations lvt ON lvt.license_version_id = lv.id AND lvt.locale = $2
		WHERE o.project_id = $1 AND o.is_active
		ORDER BY o.sort, o.created_at`, projectID, locale)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []Offer{}
	for rows.Next() {
		var o Offer
		var lvID, licCode, licVer, licName, termsHash, summary *string
		var seats *int
		var resale, redistribution *bool
		if err := rows.Scan(&o.ID, &o.Code, &o.DeliveryType, &o.AccessPolicy, &o.GrantScope, &o.ExternalURL,
			&lvID, &licCode, &licVer, &licName, &seats, &resale, &redistribution, &termsHash, &summary,
			&o.ArtifactCount); err != nil {
			return nil, err
		}
		if lvID != nil {
			o.License = &LicenseVersion{
				ID: *lvID, Code: deref(licCode), Version: deref(licVer), Name: deref(licName),
				Seats: seats, ResaleAllowed: derefBool(resale), RedistributionAllowed: derefBool(redistribution),
				TermsHash: deref(termsHash), SummaryMD: deref(summary),
			}
		}
		o.Prices = []OfferPrice{}
		out = append(out, o)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	// 先关闭主结果集再查价格：同一事务内不能并发查询（pgx: conn busy）。
	rows.Close()
	for i := range out {
		priceRows, err := pool.Query(ctx, `
			SELECT currency, amount_minor, compare_at_minor FROM offer_prices
			WHERE offer_id = $1 AND is_active ORDER BY currency`, out[i].ID)
		if err != nil {
			return nil, err
		}
		for priceRows.Next() {
			var p OfferPrice
			if err := priceRows.Scan(&p.Currency, &p.AmountMinor, &p.CompareAtMinor); err != nil {
				priceRows.Close()
				return nil, err
			}
			out[i].Prices = append(out[i].Prices, p)
		}
		priceRows.Close()
	}
	return out, nil
}

func loadReleases(ctx context.Context, pool Querier, projectID, locale string) ([]Release, error) {
	rows, err := pool.Query(ctx, `
		SELECT r.id, r.version, r.build_number, r.channel, r.status, r.download_status,
		       r.build_status, r.runtime_status, r.toolchain, r.min_os_version,
		       COALESCE(rt.notes_md, ''), rt.known_issues_md,
		       r.upstream_version, r.upstream_commit_sha, r.upstream_spdx,
		       rt.modification_note, r.redistribution_status, r.third_party_note,
		       COALESCE(r.released_at, r.created_at)
		FROM releases r
		LEFT JOIN release_translations rt ON rt.release_id = r.id AND rt.locale = $2
		WHERE r.project_id = $1 AND r.status = 'published'
		ORDER BY r.released_at DESC NULLS LAST`, projectID, locale)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []Release{}
	for rows.Next() {
		var r Release
		var releasedAt time.Time
		var toolchainRaw []byte
		if err := rows.Scan(&r.ID, &r.Version, &r.BuildNumber, &r.Channel, &r.Status, &r.DownloadStatus,
			&r.BuildStatus, &r.RuntimeStatus, &toolchainRaw, &r.MinOSVersion,
			&r.NotesMD, &r.KnownIssuesMD,
			&r.UpstreamVersion, &r.UpstreamCommitSha, &r.UpstreamSPDX,
			&r.ModificationNote, &r.RedistributionStatus, &r.ThirdPartyNote,
			&releasedAt); err != nil {
			return nil, err
		}
		var toolchain map[string]any
		_ = decodeJSON(toolchainRaw, &toolchain)
		if toolchain == nil {
			toolchain = map[string]any{}
		}
		r.Toolchain = toolchain
		r.ReleasedAt = &releasedAt
		r.Tags = []Tag{}
		r.Artifacts = []ArtifactBrief{}
		out = append(out, r)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	for i := range out {
		if err := loadReleaseDetail(ctx, pool, &out[i], locale); err != nil {
			return nil, err
		}
	}
	return out, nil
}

func loadReleaseDetail(ctx context.Context, pool Querier, r *Release, locale string) error {
	tagRows, err := pool.Query(ctx, `
		SELECT t.id, t.slug, t.kind, COALESCE(tt.name, td.name, t.slug)
		FROM release_tags rt
		JOIN tags t ON t.id = rt.tag_id
		LEFT JOIN tag_translations tt ON tt.tag_id = t.id AND tt.locale = $2
		LEFT JOIN tag_translations td ON td.tag_id = t.id AND td.locale = 'zh-Hans'
		WHERE rt.release_id = $1 ORDER BY t.kind, t.slug`, r.ID, locale)
	if err != nil {
		return err
	}
	for tagRows.Next() {
		var t Tag
		if err := tagRows.Scan(&t.ID, &t.Slug, &t.Kind, &t.Name); err != nil {
			tagRows.Close()
			return err
		}
		r.Tags = append(r.Tags, t)
	}
	tagRows.Close()

	artRows, err := pool.Query(ctx, `
		SELECT id, kind, filename, bytes, sha256, storage_key,
		       COALESCE((
		         SELECT array_agg(DISTINCT al.provider) FROM artifact_locations al
		         WHERE al.artifact_id = artifacts.id AND al.status = 'active'
		           AND (al.expires_at IS NULL OR al.expires_at > now())
		       ), '{}')
		FROM artifacts
		WHERE release_id = $1 ORDER BY kind, filename`, r.ID)
	if err != nil {
		return err
	}
	for artRows.Next() {
		var (
			a          ArtifactBrief
			storageKey *string
			providers  []string
		)
		if err := artRows.Scan(&a.ID, &a.Kind, &a.Filename, &a.Bytes, &a.Sha256, &storageKey, &providers); err != nil {
			artRows.Close()
			return err
		}
		if storageKey != nil && *storageKey != "" {
			providers = append([]string{"platform"}, providers...)
		}
		if providers == nil {
			providers = []string{}
		}
		a.Providers = providers
		r.Artifacts = append(r.Artifacts, a)
	}
	artRows.Close()

	var v VerificationView
	var latestBuildResult *string
	var latestBuildAt *time.Time
	var latestBuildEnvRaw []byte
	var latestRunResult *string
	var latestRunAt *time.Time
	var firstPass *time.Time
	var histRaw []byte
	err = pool.QueryRow(ctx, `
		SELECT COALESCE(display_level, 'L0'), latest_build_result, latest_build_at, latest_build_env,
		       latest_run_result, latest_run_at, first_build_pass_at, build_pass_envs, is_stale
		FROM v_release_verification WHERE release_id = $1`, r.ID,
	).Scan(&v.DisplayLevel, &latestBuildResult, &latestBuildAt, &latestBuildEnvRaw,
		&latestRunResult, &latestRunAt, &firstPass, &histRaw, &v.IsStale)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	var buildEnv map[string]any
	_ = decodeJSON(latestBuildEnvRaw, &buildEnv)
	if latestBuildResult != nil && latestBuildAt != nil {
		v.LatestBuild = &BuildObservation{Result: *latestBuildResult, At: *latestBuildAt, Environment: buildEnv}
	}
	if latestRunResult != nil && latestRunAt != nil {
		v.LatestRun = &RunObservation{Result: *latestRunResult, At: *latestRunAt}
	}
	v.FirstPassAt = firstPass
	var envs []map[string]any
	_ = decodeJSON(histRaw, &envs)
	if envs == nil {
		envs = []map[string]any{}
	}
	v.HistoricalEnvs = envs
	r.Verification = &v
	// 概要与详情必须用同一个派生值，否则卡片有等级、详情页空白
	r.DisplayLevel = v.DisplayLevel
	return nil
}

func Categories(ctx context.Context, pool *pgxpool.Pool, locale string) ([]Category, error) {
	rows, err := pool.Query(ctx, `
		SELECT c.id, c.slug, COALESCE(ct.name, c.slug), c.parent_id::text
		FROM categories c
		LEFT JOIN category_translations ct ON ct.category_id = c.id AND ct.locale = $1
		WHERE c.is_active ORDER BY c.sort`, locale)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Category{}
	for rows.Next() {
		var c Category
		if err := rows.Scan(&c.ID, &c.Slug, &c.Name, &c.Parent); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

func Tags(ctx context.Context, pool *pgxpool.Pool, locale, kind string) ([]Tag, error) {
	rows, err := pool.Query(ctx, `
		SELECT t.id, t.slug, t.kind, COALESCE(tt.name, t.slug)
		FROM tags t
		LEFT JOIN tag_translations tt ON tt.tag_id = t.id AND tt.locale = $1
		WHERE t.is_active AND ($2 = '' OR t.kind = $2)
		ORDER BY t.kind, t.sort`, locale, kind)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Tag{}
	for rows.Next() {
		var t Tag
		if err := rows.Scan(&t.ID, &t.Slug, &t.Kind, &t.Name); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

func decodeJSON(b []byte, dst any) error {
	if len(b) == 0 {
		return nil
	}
	return json.Unmarshal(b, dst)
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func derefBool(b *bool) bool {
	return b != nil && *b
}
