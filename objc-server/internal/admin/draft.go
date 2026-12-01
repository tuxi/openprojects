package admin

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// updateDraft 把已发布/已下架项目的编辑写入待发布草稿，公开表保持不变。
// 调用方必须已经开启事务并锁定项目。
func updateDraft(ctx context.Context, tx pgx.Tx, adminID, projectID string, in ProjectPatch) error {
	if _, err := tx.Exec(ctx, `
		INSERT INTO project_drafts (project_id, updated_by) VALUES ($1, $2)
		ON CONFLICT (project_id) DO UPDATE
		SET updated_at = now(), updated_by = EXCLUDED.updated_by`, projectID, adminID); err != nil {
		return err
	}

	if _, err := tx.Exec(ctx, `
		UPDATE project_drafts SET
		  primary_category_id = COALESCE($2::uuid, primary_category_id),
		  maturity            = COALESCE($3, maturity),
		  maintenance_status  = COALESCE($4, maintenance_status),
		  development_method  = COALESCE($5, development_method),
		  source_origin       = COALESCE($6, source_origin),
		  source_origin_note  = CASE WHEN $7::text IS NULL THEN source_origin_note ELSE $7 END,
		  license_note        = CASE WHEN $8::text IS NULL THEN license_note ELSE $8 END,
		  is_featured         = COALESCE($9, is_featured),
		  original_author     = CASE WHEN $12::text IS NULL THEN original_author ELSE $12 END,
		  upstream_repo_url   = CASE WHEN $13::text IS NULL THEN upstream_repo_url ELSE $13 END,
		  upstream_spdx       = CASE WHEN $14::text IS NULL THEN upstream_spdx ELSE $14 END,
		  forms_touched       = forms_touched OR $10,
		  tags_touched        = tags_touched OR $11
		WHERE project_id = $1`,
		projectID, in.PrimaryCategoryID, in.Maturity, in.MaintenanceStatus, in.DevelopmentMethod,
		in.SourceOrigin, in.SourceOriginNote, in.LicenseNote, in.IsFeatured,
		in.Forms != nil, in.TagSlugs != nil,
		in.OriginalAuthor, in.UpstreamRepoURL, in.UpstreamSPDX); err != nil {
		return err
	}

	if in.Forms != nil {
		if _, err := tx.Exec(ctx, `DELETE FROM project_draft_forms WHERE project_id=$1`, projectID); err != nil {
			return err
		}
		for _, f := range *in.Forms {
			if _, err := tx.Exec(ctx,
				`INSERT INTO project_draft_forms (project_id, form) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
				projectID, f); err != nil {
				return err
			}
		}
	}

	if in.TagSlugs != nil {
		if _, err := tx.Exec(ctx, `DELETE FROM project_draft_tags WHERE project_id=$1`, projectID); err != nil {
			return err
		}
		for _, slug := range *in.TagSlugs {
			if _, err := tx.Exec(ctx, `
				INSERT INTO project_draft_tags (project_id, tag_id)
				SELECT $1, id FROM tags WHERE slug=$2
				ON CONFLICT DO NOTHING`, projectID, slug); err != nil {
				return err
			}
		}
	}

	for _, tr := range in.Translations {
		if tr.Locale == "" {
			return ErrInvalidInput
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO project_draft_translations
			  (project_id, locale, title, tagline, description_md, requirements_md,
			   what_works_md, not_implemented_md, known_issues_md, completion_note_md,
			   curation_note, is_machine_translated)
			VALUES ($1,$2,NULLIF($3,''),$4,$5,$6,$7,$8,$9,$10,$11,$12)
			ON CONFLICT (project_id, locale) DO UPDATE SET
			  title = COALESCE(EXCLUDED.title, project_draft_translations.title),
			  tagline = COALESCE(EXCLUDED.tagline, project_draft_translations.tagline),
			  description_md = COALESCE(EXCLUDED.description_md, project_draft_translations.description_md),
			  requirements_md = COALESCE(EXCLUDED.requirements_md, project_draft_translations.requirements_md),
			  what_works_md = COALESCE(EXCLUDED.what_works_md, project_draft_translations.what_works_md),
			  not_implemented_md = COALESCE(EXCLUDED.not_implemented_md, project_draft_translations.not_implemented_md),
			  known_issues_md = COALESCE(EXCLUDED.known_issues_md, project_draft_translations.known_issues_md),
			  completion_note_md = COALESCE(EXCLUDED.completion_note_md, project_draft_translations.completion_note_md),
			  curation_note = COALESCE(EXCLUDED.curation_note, project_draft_translations.curation_note),
			  is_machine_translated = COALESCE(EXCLUDED.is_machine_translated, project_draft_translations.is_machine_translated)`,
			projectID, tr.Locale, tr.Title, tr.Tagline, tr.DescriptionMD, tr.RequirementsMD,
			tr.WhatWorksMD, tr.NotImplementedMD, tr.KnownIssuesMD, tr.CompletionNoteMD,
			tr.CurationNote, tr.IsMachineTranslated); err != nil {
			return err
		}
	}
	return nil
}

// overlayDraft 仅用于 Admin 读取：公开读取不会调用它。
func overlayDraft(ctx context.Context, pool *pgxpool.Pool, d *ProjectDetail) error {
	var updatedAt time.Time
	err := pool.QueryRow(ctx,
		`SELECT updated_at FROM project_drafts WHERE project_id=$1`, d.ID).Scan(&updatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	d.HasDraft = true
	d.DraftUpdatedAt = &updatedAt

	var cat, maturity, maintenance, dev, origin, sourceNote, licenseNote *string
	var origAuthor, upstreamURL, upstreamSPDX *string
	var featured *bool
	if err := pool.QueryRow(ctx, `
		SELECT primary_category_id::text, maturity, maintenance_status, development_method,
		       source_origin, source_origin_note, license_note, is_featured,
		       original_author, upstream_repo_url, upstream_spdx
		FROM project_drafts WHERE project_id=$1`, d.ID,
	).Scan(&cat, &maturity, &maintenance, &dev, &origin, &sourceNote, &licenseNote, &featured,
		&origAuthor, &upstreamURL, &upstreamSPDX); err != nil {
		return err
	}
	if cat != nil {
		d.PrimaryCategoryID = cat
	}
	if maturity != nil {
		d.Maturity = *maturity
	}
	if maintenance != nil {
		d.MaintenanceStatus = *maintenance
	}
	if dev != nil {
		d.DevelopmentMethod = *dev
	}
	if origin != nil {
		d.SourceOrigin = *origin
	}
	if sourceNote != nil {
		d.SourceOriginNote = sourceNote
	}
	if licenseNote != nil {
		d.LicenseNote = licenseNote
	}
	if featured != nil {
		d.IsFeatured = *featured
	}
	if origAuthor != nil {
		d.OriginalAuthor = origAuthor
	}
	if upstreamURL != nil {
		d.UpstreamRepoURL = upstreamURL
	}
	if upstreamSPDX != nil {
		d.UpstreamSPDX = upstreamSPDX
	}

	if d.Forms, err = stringList(ctx, pool,
		`SELECT form FROM project_draft_forms WHERE project_id=$1 ORDER BY form`, d.ID); err != nil {
		return err
	}
	if d.Tags, err = stringList(ctx, pool, `
		SELECT t.slug FROM project_draft_tags dt JOIN tags t ON t.id=dt.tag_id
		WHERE dt.project_id=$1 ORDER BY t.slug`, d.ID); err != nil {
		return err
	}

	rows, err := pool.Query(ctx, `
		SELECT locale, title, tagline, description_md, requirements_md, what_works_md,
		       not_implemented_md, known_issues_md, completion_note_md, curation_note,
		       is_machine_translated
		FROM project_draft_translations WHERE project_id=$1`, d.ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var locale string
		var title, tagline, desc, req, works, notImpl, issues, completion, curation *string
		var mt *bool
		if err := rows.Scan(&locale, &title, &tagline, &desc, &req, &works, &notImpl, &issues, &completion, &curation, &mt); err != nil {
			return err
		}
		idx := -1
		for i := range d.Translations {
			if d.Translations[i].Locale == locale {
				idx = i
				break
			}
		}
		if idx < 0 {
			d.Translations = append(d.Translations, TranslationView{Locale: locale})
			idx = len(d.Translations) - 1
		}
		tr := &d.Translations[idx]
		if title != nil {
			tr.Title = *title
		}
		if tagline != nil {
			tr.Tagline = tagline
		}
		if desc != nil {
			tr.DescriptionMD = desc
		}
		if req != nil {
			tr.RequirementsMD = req
		}
		if works != nil {
			tr.WhatWorksMD = works
		}
		if notImpl != nil {
			tr.NotImplementedMD = notImpl
		}
		if issues != nil {
			tr.KnownIssuesMD = issues
		}
		if completion != nil {
			tr.CompletionNoteMD = completion
		}
		if curation != nil {
			tr.CurationNote = curation
		}
		if mt != nil {
			tr.MachineTranslated = *mt
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for _, t := range d.Translations {
		if t.Locale == d.DefaultLocale {
			d.Title = t.Title
		}
	}
	return nil
}
