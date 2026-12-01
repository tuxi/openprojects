// Package admin 管理端写操作：建项目、发布。
package admin

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/tuxi/openprojects/objc-server/internal/draft"
	"github.com/tuxi/openprojects/objc-server/internal/platform/db"
	"github.com/tuxi/openprojects/objc-server/internal/publishcheck"
)

var (
	ErrSlugTaken = errors.New("slug taken")
	ErrNotFound  = errors.New("not found")
	ErrBlocked   = errors.New("publish blocked")
	ErrState     = errors.New("state not allowed")
)

type Project struct {
	ID           string    `json:"id"`
	Slug         string    `json:"slug"`
	Title        string    `json:"title"`
	Status       string    `json:"status"`
	SalesStatus  string    `json:"sales_status"`
	BlockCount   int       `json:"block_count"`
	WarnCount    int       `json:"warn_count"`
	UpdatedAt    time.Time `json:"updated_at"`
	Forms        []string  `json:"forms,omitempty"`
	Maturity     string    `json:"maturity,omitempty"`
	Maintenance  string    `json:"maintenance_status,omitempty"`
	Development  string    `json:"development_method,omitempty"`
	SourceOrigin string    `json:"source_origin,omitempty"`
}

type CreateInput struct {
	Slug          string
	DefaultLocale string
	Title         string
	CategoryID    *string
	Forms         []string
}

func Create(ctx context.Context, pool *pgxpool.Pool, adminID string, requestID string, in CreateInput) (*Project, error) {
	p := &Project{
		Slug:        in.Slug,
		Title:       in.Title,
		Status:      "draft",
		SalesStatus: "not_for_sale",
		Forms:       in.Forms,
	}
	err := db.WithTx(ctx, pool, func(tx pgx.Tx) error {
		var category *string
		if in.CategoryID != nil && *in.CategoryID != "" {
			category = in.CategoryID
		}
		err := tx.QueryRow(ctx, `
			INSERT INTO projects (slug, default_locale, primary_category_id)
			VALUES ($1, $2, $3)
			RETURNING id, created_at`,
			in.Slug, in.DefaultLocale, category,
		).Scan(&p.ID, &p.UpdatedAt)
		if err != nil {
			if isUnique(err) {
				return ErrSlugTaken
			}
			return fmt.Errorf("insert project: %w", err)
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO project_translations (project_id, locale, title)
			VALUES ($1, $2, $3)`, p.ID, in.DefaultLocale, in.Title); err != nil {
			return err
		}
		for _, f := range in.Forms {
			if _, err := tx.Exec(ctx, `
				INSERT INTO project_forms (project_id, form) VALUES ($1, $2)
				ON CONFLICT DO NOTHING`, p.ID, f); err != nil {
				return err
			}
		}
		return writeAudit(ctx, tx, adminID, "project.create", "project", p.ID, nil, map[string]any{
			"slug": p.Slug, "title": p.Title,
		}, requestID)
	})
	if err != nil {
		return nil, err
	}
	return p, nil
}

func List(ctx context.Context, pool *pgxpool.Pool, status string) ([]Project, error) {
	rows, err := pool.Query(ctx, `
		SELECT p.id, p.slug, COALESCE(t.title, p.slug), p.status, p.sales_status,
		       p.maturity, p.maintenance_status, p.development_method, p.source_origin, p.updated_at
		FROM projects p
		LEFT JOIN project_translations t ON t.project_id = p.id AND t.locale = p.default_locale
		WHERE ($1 = '' OR p.status = $1) AND p.deleted_at IS NULL
		ORDER BY p.updated_at DESC
		LIMIT 200`, status)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Project{}
	for rows.Next() {
		var p Project
		if err := rows.Scan(&p.ID, &p.Slug, &p.Title, &p.Status, &p.SalesStatus,
			&p.Maturity, &p.Maintenance, &p.Development, &p.SourceOrigin, &p.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func Get(ctx context.Context, pool *pgxpool.Pool, projectID string) (*Project, error) {
	var p Project
	err := pool.QueryRow(ctx, `
		SELECT p.id, p.slug, COALESCE(t.title, p.slug), p.status, p.sales_status,
		       p.maturity, p.maintenance_status, p.development_method, p.source_origin, p.updated_at
		FROM projects p
		LEFT JOIN project_translations t ON t.project_id = p.id AND t.locale = p.default_locale
		WHERE p.id = $1`, projectID,
	).Scan(&p.ID, &p.Slug, &p.Title, &p.Status, &p.SalesStatus,
		&p.Maturity, &p.Maintenance, &p.Development, &p.SourceOrigin, &p.UpdatedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	rows, err := pool.Query(ctx, `SELECT form FROM project_forms WHERE project_id = $1 ORDER BY form`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var f string
		if err := rows.Scan(&f); err != nil {
			return nil, err
		}
		p.Forms = append(p.Forms, f)
	}
	return &p, rows.Err()
}

// Publish 在事务内应用待发布草稿、跑校验、更新公开内容；失败整体回滚。
// 没有草稿时就是普通首次发布。无强制发布入口（PS-701）。
func Publish(ctx context.Context, pool *pgxpool.Pool, adminID, projectID, requestID string) (*Project, publishcheck.Result, error) {
	var check publishcheck.Result
	var appliedDraft bool
	err := db.WithTx(ctx, pool, func(tx pgx.Tx) error {
		var status string
		if err := tx.QueryRow(ctx, `SELECT status FROM projects WHERE id = $1 FOR UPDATE`, projectID).Scan(&status); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if status == "archived" {
			return ErrState
		}
		if status == "published" {
			var hasDraft bool
			if err := tx.QueryRow(ctx,
				`SELECT EXISTS(SELECT 1 FROM project_drafts WHERE project_id=$1)`, projectID).Scan(&hasDraft); err != nil {
				return err
			}
			if !hasDraft {
				return ErrState
			}
		}

		var err error
		appliedDraft, err = draft.Apply(ctx, tx, projectID)
		if err != nil {
			return err
		}

		// 校验必须在应用草稿之后、同一事务内：阻断时回滚，公开内容与草稿都保持原状。
		check, err = publishcheck.CheckTx(ctx, tx, projectID)
		if err != nil {
			return err
		}
		if check.Blocked() {
			return ErrBlocked
		}

		// 主推版本 = 最新已发布版本
		var primary *string
		if err := tx.QueryRow(ctx, `
			SELECT id::text FROM releases
			WHERE project_id = $1 AND status = 'published'
			ORDER BY released_at DESC NULLS LAST LIMIT 1`, projectID).Scan(&primary); err != nil &&
			!errors.Is(err, pgx.ErrNoRows) {
			return err
		}

		if _, err := tx.Exec(ctx, `
			UPDATE projects
			SET status = 'published', published_at = COALESCE(published_at, now()),
			    primary_release_id = COALESCE($2::uuid, primary_release_id), updated_at = now()
			WHERE id = $1`, projectID, primary); err != nil {
			return err
		}

		// 已发布版本 seal：产物不可再变（DB-01）
		if _, err := tx.Exec(ctx, `
			UPDATE releases SET sealed = true, sealed_at = COALESCE(sealed_at, now())
			WHERE project_id = $1 AND status = 'published' AND NOT sealed`, projectID); err != nil {
			return err
		}

		return writeAudit(ctx, tx, adminID, "project.publish", "project", projectID, nil,
			map[string]any{"primary_release_id": primary, "applied_draft": appliedDraft}, requestID)
	})
	if err != nil {
		return nil, check, err
	}
	p, err := Get(ctx, pool, projectID)
	if err != nil {
		return nil, check, err
	}
	p.BlockCount = check.BlockCount
	p.WarnCount = check.WarnCount
	return p, check, nil
}

func writeAudit(ctx context.Context, tx pgx.Tx, actorID, action, targetType, targetID string, before, after any, requestID string) error {
	_, err := tx.Exec(ctx, `
		INSERT INTO audit_logs (actor_type, actor_id, action, target_type, target_id, before, after, ip_hash, request_id)
		VALUES ('admin', $1, $2, $3, $4, $5, $6, '', $7)`,
		actorID, action, targetType, targetID, before, after, requestID)
	return err
}

func isUnique(err error) bool {
	type sqlStater interface{ SQLState() string }
	var se sqlStater
	if errors.As(err, &se) {
		return se.SQLState() == "23505"
	}
	return false
}
