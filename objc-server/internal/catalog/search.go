package catalog

import (
	"context"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/tuxi/openprojects/objc-server/internal/db/catalogdb"
)

func List(ctx context.Context, pool *pgxpool.Pool, filters Filters) ([]ProjectSummary, int, error) {
	if filters.Page < 1 {
		filters.Page = 1
	}
	if filters.PageSize < 1 || filters.PageSize > 60 {
		filters.PageSize = 24
	}

	terms := strings.Fields(filters.Query)
	// An offset past the end still needs to return the filtered total.
	offset := int64(math.MaxInt64)
	if int64(filters.Page-1) <= math.MaxInt64/int64(filters.PageSize) {
		offset = int64(filters.Page-1) * int64(filters.PageSize)
	}
	args := catalogdb.SearchProjectPageParams{
		Phrase: strings.Join(terms, " "), Terms: searchArray(terms), Locale: filters.Locale,
		Category: filters.Category, Forms: searchArray(filters.Forms), TagSlugs: searchArray(filters.TagSlugs),
		Availability: searchArray(filters.Availability), Maintenance: searchArray(filters.Maintenance),
		Maturity: searchArray(filters.Maturity), BuildStatus: searchArray(filters.BuildStatus),
		UpdatedDays: int32(filters.UpdatedDays), SortBy: filters.Sort,
		PageSize: int32(filters.PageSize), PageOffset: offset,
	}

	items := make([]ProjectSummary, 0, filters.PageSize)
	var total int
	// Ranking, total and hydration describe the same snapshot even during a publish.
	err := pgx.BeginTxFunc(ctx, pool, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, func(tx pgx.Tx) error {
		queries := catalogdb.New(tx)
		page, err := queries.SearchProjectPage(ctx, args)
		if err != nil {
			return fmt.Errorf("rank public projects: %w", err)
		}
		total = int(page.Total)
		if len(page.ProjectIds) == 0 {
			return nil
		}
		rows, err := queries.ListProjectPageSummaries(ctx, catalogdb.ListProjectPageSummariesParams{
			ProjectIds: page.ProjectIds, Locale: filters.Locale,
		})
		if err != nil {
			return fmt.Errorf("read ranked project summaries: %w", err)
		}
		for _, row := range rows {
			items = append(items, searchSummary(row))
		}
		if err := fillListExtras(ctx, tx, items, filters.Locale); err != nil {
			return fmt.Errorf("read ranked project tags: %w", err)
		}
		return nil
	})
	if err != nil {
		return nil, 0, fmt.Errorf("list public projects: %w", err)
	}
	return items, total, nil
}

func searchArray(values []string) []string {
	// A nil slice is SQL NULL, rather than the empty array the filters expect.
	if values == nil {
		return []string{}
	}
	return values
}

func searchSummary(row catalogdb.ListProjectPageSummariesRow) ProjectSummary {
	summary := ProjectSummary{
		ID: row.ProjectID, Slug: row.Slug, Title: row.Title, Tagline: row.Tagline,
		Maturity: row.Maturity, MaintenanceStatus: row.MaintenanceStatus,
		HasFreeSource: row.HasFreeSource, HasPaidSource: row.HasPaidSource,
		HasDemo: row.HasDemo, HasRepoLink: row.HasRepoLink,
		PublishedAt: searchTime(row.PublishedAt), Tags: []Tag{}, Forms: []string{},
	}
	if row.CoverID != "" {
		url := "/api/v1/media/" + row.CoverID
		summary.CoverURL = &url
	}
	if row.CoverPurpose != "" {
		summary.CoverPurpose = &row.CoverPurpose
	}
	if row.ReleaseID != "" {
		summary.LatestRelease = &ReleaseBrief{
			ID: row.ReleaseID, Version: row.ReleaseVersion, ReleasedAt: searchTime(row.ReleasedAt), DisplayLevel: row.DisplayLevel,
		}
	}
	if row.CategoryID != "" {
		summary.Category = &Category{ID: row.CategoryID, Slug: row.CategorySlug, Name: row.CategoryName}
	}
	return summary
}

func searchTime(value pgtype.Timestamptz) *time.Time {
	if !value.Valid {
		return nil
	}
	return &value.Time
}
