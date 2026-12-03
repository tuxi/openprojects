-- name: SearchProjectPage :one
WITH ranked AS (
    SELECT p.id, p.published_at, p.is_featured,
           CASE
               WHEN sqlc.arg(phrase)::text = '' THEN 1
               WHEN content.title = lower(sqlc.arg(phrase)::text) THEN 4
               WHEN matches.all_in_title THEN 3
               WHEN matches.all_in_discovery THEN 2
               WHEN matches.all_in_content THEN 1
               ELSE 0
           END AS relevance
    FROM projects p
    LEFT JOIN project_translations t
      ON t.project_id = p.id AND t.locale = sqlc.arg(locale)::text
    LEFT JOIN project_translations dt
      ON dt.project_id = p.id AND dt.locale = p.default_locale
    LEFT JOIN categories c ON c.id = p.primary_category_id
    LEFT JOIN category_translations ct
      ON ct.category_id = c.id AND ct.locale = sqlc.arg(locale)::text
    LEFT JOIN category_translations cdt
      ON cdt.category_id = c.id AND cdt.locale = p.default_locale
    LEFT JOIN LATERAL (
        SELECT string_agg(concat_ws(' ', tg.slug, COALESCE(tt.name, tdt.name), aliases.names), ' ') AS names
        FROM (
            SELECT pt.tag_id
            FROM project_tags pt
            WHERE pt.project_id = p.id
            UNION
            SELECT rt.tag_id
            FROM releases r
            JOIN release_tags rt ON rt.release_id = r.id
            WHERE r.project_id = p.id AND r.status = 'published'
        ) attached
        JOIN tags tg ON tg.id = attached.tag_id
        LEFT JOIN tag_translations tt
          ON tt.tag_id = tg.id AND tt.locale = sqlc.arg(locale)::text
        LEFT JOIN tag_translations tdt
          ON tdt.tag_id = tg.id AND tdt.locale = p.default_locale
        LEFT JOIN LATERAL (
            SELECT string_agg(ta.alias, ' ') AS names
            FROM tag_aliases ta
            WHERE ta.tag_id = tg.id
              AND (ta.locale IS NULL OR ta.locale IN (sqlc.arg(locale)::text, p.default_locale))
        ) aliases ON true
        WHERE sqlc.arg(phrase)::text <> ''
    ) vocabulary ON true
    CROSS JOIN LATERAL (
        SELECT lower(COALESCE(t.title, dt.title, '')) AS title,
               lower(concat_ws(' ', COALESCE(t.title, dt.title), COALESCE(t.tagline, dt.tagline),
                              c.slug, COALESCE(ct.name, cdt.name), vocabulary.names)) AS discovery,
               lower(concat_ws(' ', COALESCE(t.description_md, dt.description_md),
                              COALESCE(t.what_works_md, dt.what_works_md))) AS body
    ) content
    LEFT JOIN LATERAL (
        SELECT bool_and(strpos(content.title, lower(term.word)) > 0) AS all_in_title,
               bool_and(strpos(content.discovery, lower(term.word)) > 0) AS all_in_discovery,
               bool_and(strpos(content.discovery, lower(term.word)) > 0
                    OR strpos(content.body, lower(term.word)) > 0) AS all_in_content
        FROM unnest(sqlc.arg(terms)::text[]) AS term(word)
        WHERE sqlc.arg(phrase)::text <> ''
    ) matches ON true
    WHERE p.status = 'published' AND p.deleted_at IS NULL
      AND (sqlc.arg(category)::text = '' OR c.slug = sqlc.arg(category)::text)
      AND (cardinality(sqlc.arg(forms)::text[]) = 0 OR EXISTS (
           SELECT 1 FROM project_forms pf WHERE pf.project_id = p.id AND pf.form = ANY(sqlc.arg(forms)::text[])))
      AND (cardinality(sqlc.arg(tag_slugs)::text[]) = 0 OR (
           SELECT count(DISTINCT tg.slug)
           FROM project_tags pt JOIN tags tg ON tg.id = pt.tag_id
           WHERE pt.project_id = p.id AND tg.slug = ANY(sqlc.arg(tag_slugs)::text[])
      ) = cardinality(sqlc.arg(tag_slugs)::text[]))
      AND (cardinality(sqlc.arg(availability)::text[]) = 0
           OR ('free' = ANY(sqlc.arg(availability)::text[]) AND p.has_free_source)
           OR ('paid' = ANY(sqlc.arg(availability)::text[]) AND p.has_paid_source)
           OR ('open_source' = ANY(sqlc.arg(availability)::text[]) AND p.has_repo_link)
           OR ('demo' = ANY(sqlc.arg(availability)::text[]) AND p.has_demo))
      AND (cardinality(sqlc.arg(maintenance)::text[]) = 0 OR p.maintenance_status = ANY(sqlc.arg(maintenance)::text[]))
      AND (cardinality(sqlc.arg(maturity)::text[]) = 0 OR p.maturity = ANY(sqlc.arg(maturity)::text[]))
      AND (cardinality(sqlc.arg(build_status)::text[]) = 0 OR EXISTS (
           SELECT 1 FROM releases br
           WHERE br.project_id = p.id AND br.status = 'published' AND br.build_status = ANY(sqlc.arg(build_status)::text[])))
      AND (sqlc.arg(updated_days)::int = 0 OR COALESCE(
           (SELECT max(ur.released_at) FROM releases ur WHERE ur.project_id = p.id AND ur.status = 'published'),
           p.published_at) >= now() - make_interval(days => sqlc.arg(updated_days)::int))
), eligible AS (
    SELECT id, relevance, is_featured, published_at FROM ranked WHERE relevance > 0
)
SELECT ARRAY(
    SELECT e.id::text
    FROM eligible e
    ORDER BY e.relevance DESC,
             CASE WHEN sqlc.arg(sort_by)::text = 'featured' THEN e.is_featured END DESC NULLS LAST,
             e.published_at DESC NULLS LAST, e.id
    LIMIT sqlc.arg(page_size)::int OFFSET sqlc.arg(page_offset)::bigint
)::text[] AS project_ids, (SELECT count(*) FROM eligible)::bigint AS total;

-- name: ListProjectPageSummaries :many
SELECT p.id::text AS project_id, p.slug,
       COALESCE(t.title, dt.title, p.slug) AS title,
       COALESCE(t.tagline, dt.tagline, '') AS tagline,
       p.maturity, p.maintenance_status,
       p.has_free_source, p.has_paid_source, p.has_demo, p.has_repo_link,
       COALESCE(r.id::text, '')::text AS release_id, COALESCE(r.version, '') AS release_version,
       COALESCE(r.released_at, p.published_at)::timestamptz AS released_at,
       COALESCE(vv.display_level, 'L0') AS display_level,
       COALESCE(c.id::text, '')::text AS category_id, COALESCE(c.slug, '') AS category_slug,
       COALESCE(ct.name, cdt.name, '') AS category_name,
       p.published_at,
       COALESCE(cov.id::text, '')::text AS cover_id, COALESCE(cov.purpose, '') AS cover_purpose
FROM unnest(sqlc.arg(project_ids)::text[]) WITH ORDINALITY AS page(project_id, position)
JOIN projects p ON p.id = page.project_id::uuid
LEFT JOIN project_translations t ON t.project_id = p.id AND t.locale = sqlc.arg(locale)::text
LEFT JOIN project_translations dt ON dt.project_id = p.id AND dt.locale = p.default_locale
LEFT JOIN categories c ON c.id = p.primary_category_id
LEFT JOIN category_translations ct ON ct.category_id = c.id AND ct.locale = sqlc.arg(locale)::text
LEFT JOIN category_translations cdt ON cdt.category_id = c.id AND cdt.locale = p.default_locale
LEFT JOIN LATERAL (
    SELECT rel.id, rel.version, rel.released_at
    FROM releases rel WHERE rel.project_id = p.id AND rel.status = 'published'
    ORDER BY rel.released_at DESC NULLS LAST LIMIT 1
) r ON true
LEFT JOIN v_release_verification vv ON vv.release_id = r.id
LEFT JOIN LATERAL (
    SELECT m.id, m.purpose FROM media m
    WHERE m.project_id = p.id AND m.purpose IN ('artwork','live','historical','concept','technical')
    ORDER BY (m.purpose='artwork') DESC, (m.purpose='live') DESC,
             (m.purpose='historical') DESC, (m.purpose='concept') DESC, m.is_primary DESC, m.sort
    LIMIT 1
) cov ON true
ORDER BY page.position;
