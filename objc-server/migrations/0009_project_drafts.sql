-- 已发布项目的待发布草稿：公开读取继续使用 projects/project_translations，
-- Admin 编辑写入这里；发布时在同一事务内应用并清理。
CREATE TABLE project_drafts (
  project_id         uuid PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  primary_category_id uuid REFERENCES categories(id),
  maturity           text,
  maintenance_status text,
  development_method text,
  source_origin      text,
  source_origin_note text,
  license_note       text,
  is_featured        boolean,
  updated_at         timestamptz NOT NULL DEFAULT now(),
  updated_by         uuid REFERENCES admin_users(id)
);

CREATE TABLE project_draft_translations (
  project_id            uuid NOT NULL REFERENCES project_drafts(project_id) ON DELETE CASCADE,
  locale                text NOT NULL REFERENCES locales(code),
  title                 text,
  tagline               text,
  description_md        text,
  requirements_md       text,
  what_works_md         text,
  not_implemented_md    text,
  known_issues_md       text,
  completion_note_md    text,
  is_machine_translated boolean,
  PRIMARY KEY (project_id, locale)
);

CREATE TABLE project_draft_forms (
  project_id uuid NOT NULL REFERENCES project_drafts(project_id) ON DELETE CASCADE,
  form       text NOT NULL,
  PRIMARY KEY (project_id, form)
);

CREATE TABLE project_draft_tags (
  project_id uuid NOT NULL REFERENCES project_drafts(project_id) ON DELETE CASCADE,
  tag_id     uuid NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (project_id, tag_id)
);
