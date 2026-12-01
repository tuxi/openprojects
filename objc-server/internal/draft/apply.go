// Package draft 只负责把「已发布项目的待发布草稿」原子应用到公开表。
// 调用方必须提供事务；发布校验失败时由调用方回滚。
package draft

import (
	"context"

	"github.com/jackc/pgx/v5"
)

// Apply 返回是否真的存在草稿。应用后草稿行会被删除（仍在调用方事务内）。
func Apply(ctx context.Context, tx pgx.Tx, projectID string) (bool, error) {
	var exists bool
	if err := tx.QueryRow(ctx,
		`SELECT EXISTS(SELECT 1 FROM project_drafts WHERE project_id=$1)`, projectID).Scan(&exists); err != nil {
		return false, err
	}
	if !exists {
		return false, nil
	}

	if _, err := tx.Exec(ctx, `
		UPDATE projects p SET
		  primary_category_id = COALESCE(d.primary_category_id, p.primary_category_id),
		  maturity            = COALESCE(d.maturity, p.maturity),
		  maintenance_status  = COALESCE(d.maintenance_status, p.maintenance_status),
		  development_method  = COALESCE(d.development_method, p.development_method),
		  source_origin       = COALESCE(d.source_origin, p.source_origin),
		  source_origin_note  = CASE WHEN d.source_origin_note IS NULL THEN p.source_origin_note
		                             ELSE NULLIF(d.source_origin_note, '') END,
		  license_note        = CASE WHEN d.license_note IS NULL THEN p.license_note
		                             ELSE NULLIF(d.license_note, '') END,
		  is_featured         = COALESCE(d.is_featured, p.is_featured),
		  original_author     = CASE WHEN d.original_author IS NULL THEN p.original_author
		                             ELSE NULLIF(d.original_author, '') END,
		  upstream_repo_url   = CASE WHEN d.upstream_repo_url IS NULL THEN p.upstream_repo_url
		                             ELSE NULLIF(d.upstream_repo_url, '') END,
		  upstream_spdx       = CASE WHEN d.upstream_spdx IS NULL THEN p.upstream_spdx
		                             ELSE NULLIF(d.upstream_spdx, '') END,
		  updated_at          = now()
		FROM project_drafts d
		WHERE p.id = d.project_id AND p.id = $1`, projectID); err != nil {
		return false, err
	}

	// 只有本次草稿确实改过 forms/tags 才替换；否则保留公开表原值。
	if _, err := tx.Exec(ctx, `
		DELETE FROM project_forms
		WHERE project_id=$1 AND (SELECT forms_touched FROM project_drafts WHERE project_id=$1)`, projectID); err != nil {
		return false, err
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO project_forms (project_id, form)
		SELECT project_id, form FROM project_draft_forms
		WHERE project_id=$1 AND (SELECT forms_touched FROM project_drafts WHERE project_id=$1)`, projectID); err != nil {
		return false, err
	}

	if _, err := tx.Exec(ctx, `
		DELETE FROM project_tags
		WHERE project_id=$1 AND (SELECT tags_touched FROM project_drafts WHERE project_id=$1)`, projectID); err != nil {
		return false, err
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO project_tags (project_id, tag_id, source)
		SELECT project_id, tag_id, 'declared' FROM project_draft_tags
		WHERE project_id=$1 AND (SELECT tags_touched FROM project_drafts WHERE project_id=$1)`, projectID); err != nil {
		return false, err
	}

	if _, err := tx.Exec(ctx, `
		INSERT INTO project_translations
		  (project_id, locale, title, tagline, description_md, requirements_md,
		   what_works_md, not_implemented_md, known_issues_md, completion_note_md,
		   curation_note, is_machine_translated, updated_at)
		SELECT d.project_id, d.locale, COALESCE(d.title, p.slug), d.tagline, d.description_md,
		       d.requirements_md, d.what_works_md, d.not_implemented_md, d.known_issues_md,
		       d.completion_note_md, d.curation_note, COALESCE(d.is_machine_translated, false), now()
		FROM project_draft_translations d
		JOIN projects p ON p.id = d.project_id
		WHERE d.project_id = $1
		ON CONFLICT (project_id, locale) DO UPDATE SET
		  title = COALESCE(EXCLUDED.title, project_translations.title),
		  tagline = COALESCE(EXCLUDED.tagline, project_translations.tagline),
		  description_md = COALESCE(EXCLUDED.description_md, project_translations.description_md),
		  requirements_md = COALESCE(EXCLUDED.requirements_md, project_translations.requirements_md),
		  what_works_md = COALESCE(EXCLUDED.what_works_md, project_translations.what_works_md),
		  not_implemented_md = COALESCE(EXCLUDED.not_implemented_md, project_translations.not_implemented_md),
		  known_issues_md = COALESCE(EXCLUDED.known_issues_md, project_translations.known_issues_md),
		  completion_note_md = COALESCE(EXCLUDED.completion_note_md, project_translations.completion_note_md),
		  curation_note = COALESCE(EXCLUDED.curation_note, project_translations.curation_note),
		  is_machine_translated = COALESCE(EXCLUDED.is_machine_translated, project_translations.is_machine_translated),
		  updated_at = now()`, projectID); err != nil {
		return false, err
	}
	// 上面的 INSERT 为满足 NOT NULL 把空值落成 false；这里用草稿原值恢复
	// 「未修改则继承」的语义，避免把已有的机翻标记误清成 false。
	if _, err := tx.Exec(ctx, `
		UPDATE project_translations pt SET is_machine_translated = d.is_machine_translated
		FROM project_draft_translations d
		WHERE pt.project_id = d.project_id AND pt.locale = d.locale
		  AND d.project_id = $1 AND d.is_machine_translated IS NOT NULL`, projectID); err != nil {
		return false, err
	}

	if _, err := tx.Exec(ctx, `DELETE FROM project_drafts WHERE project_id=$1`, projectID); err != nil {
		return false, err
	}
	return true, nil
}
