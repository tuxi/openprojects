-- 0001_init.sql — P0 初始 schema
-- 对齐 docs/DATA_MODEL.md v0.3。只建 P0 表，交易/社区/构建机不在本迁移内。

CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ---------- 语言 ----------
CREATE TABLE locales (
  code        text PRIMARY KEY,
  name_native text NOT NULL,
  name_en     text NOT NULL,
  is_active   boolean NOT NULL DEFAULT true,
  sort        int NOT NULL DEFAULT 100
);

INSERT INTO locales (code, name_native, name_en, sort) VALUES
  ('zh-Hans', '简体中文', 'Simplified Chinese', 10),
  ('en', 'English', 'English', 20)
ON CONFLICT (code) DO NOTHING;

-- ---------- 身份 ----------
CREATE TABLE users (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email             citext UNIQUE NOT NULL,
  password_hash     text NOT NULL,
  display_name      text NOT NULL,
  locale            text NOT NULL DEFAULT 'zh-Hans' REFERENCES locales(code),
  status            text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','deleted')),
  email_verified_at timestamptz,
  last_login_at     timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  deleted_at        timestamptz
);

CREATE TABLE admin_users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         citext UNIQUE NOT NULL,
  password_hash text NOT NULL,
  display_name  text NOT NULL,
  role          text NOT NULL DEFAULT 'super' CHECK (role IN ('super','ops','reviewer','finance')),
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- 会话：前台与后台分开存，避免越权
CREATE TABLE sessions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_type text NOT NULL CHECK (actor_type IN ('user','admin')),
  actor_id   uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_sessions_actor ON sessions (actor_type, actor_id);

-- ---------- 分类与标签 ----------
CREATE TABLE categories (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug      text UNIQUE NOT NULL,
  parent_id uuid REFERENCES categories(id),
  sort      int NOT NULL DEFAULT 100,
  is_active boolean NOT NULL DEFAULT true
);

CREATE TABLE category_translations (
  category_id uuid NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  locale      text NOT NULL REFERENCES locales(code),
  name        text NOT NULL,
  description text,
  PRIMARY KEY (category_id, locale)
);

CREATE TABLE tags (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug      text UNIQUE NOT NULL,
  kind      text NOT NULL CHECK (kind IN ('platform','language','framework','topic','environment')),
  is_active boolean NOT NULL DEFAULT true,
  sort      int NOT NULL DEFAULT 100
);

CREATE TABLE tag_translations (
  tag_id uuid NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  locale text NOT NULL REFERENCES locales(code),
  name   text NOT NULL,
  PRIMARY KEY (tag_id, locale)
);

CREATE TABLE tag_aliases (
  tag_id uuid NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  alias  text NOT NULL,
  locale text REFERENCES locales(code),
  PRIMARY KEY (tag_id, alias)
);

-- ---------- 项目 ----------
CREATE TABLE projects (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug                text UNIQUE NOT NULL,
  status              text NOT NULL DEFAULT 'draft'
                        CHECK (status IN ('draft','in_review','rejected','published','delisted','archived')),
  sales_status        text NOT NULL DEFAULT 'not_for_sale'
                        CHECK (sales_status IN ('not_for_sale','on_sale','suspended')),
  primary_release_id  uuid,
  primary_category_id uuid REFERENCES categories(id),
  default_locale      text NOT NULL DEFAULT 'zh-Hans' REFERENCES locales(code),

  maturity            text NOT NULL DEFAULT 'prototype'
                        CHECK (maturity IN ('concept','prototype','in_progress','usable','complete')),
  maintenance_status  text NOT NULL DEFAULT 'unknown'
                        CHECK (maintenance_status IN ('unknown','active','low_activity','unmaintained','archived')),
  development_method  text NOT NULL DEFAULT 'unknown'
                        CHECK (development_method IN ('handwritten','ai_assisted','ai_generated','mixed','unknown')),
  source_origin       text NOT NULL DEFAULT 'self_authored'
                        CHECK (source_origin IN ('self_authored','work_for_hire','licensed','open_source_derivative','third_party_resale')),
  source_origin_note  text,
  license_note        text,

  owner_type          text NOT NULL DEFAULT 'platform' CHECK (owner_type IN ('platform','seller')),
  owner_id            uuid,

  is_featured         boolean NOT NULL DEFAULT false,
  featured_rank       int,
  published_at        timestamptz,
  delisted_at         timestamptz,
  archived_at         timestamptz,

  download_blocked        boolean NOT NULL DEFAULT false,
  download_blocked_reason text,
  download_blocked_at     timestamptz,

  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  deleted_at          timestamptz,

  has_free_source     boolean NOT NULL DEFAULT false,
  has_paid_source     boolean NOT NULL DEFAULT false,
  has_binary          boolean NOT NULL DEFAULT false,
  has_demo            boolean NOT NULL DEFAULT false,
  has_repo_link       boolean NOT NULL DEFAULT false
);

CREATE INDEX idx_projects_discover ON projects (status, is_featured DESC, published_at DESC)
  WHERE deleted_at IS NULL;
CREATE INDEX idx_projects_category ON projects (primary_category_id, status);
CREATE INDEX idx_projects_free ON projects (published_at DESC)
  WHERE has_free_source AND status = 'published';

CREATE TABLE project_translations (
  project_id            uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  locale                text NOT NULL REFERENCES locales(code),
  title                 text NOT NULL,
  tagline               text,
  description_md        text,
  requirements_md       text,
  what_works_md         text,
  not_implemented_md    text,
  known_issues_md       text,
  completion_note_md    text,
  seo_title             text,
  seo_description       text,
  is_machine_translated boolean NOT NULL DEFAULT false,
  updated_at            timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, locale)
);

CREATE TABLE project_forms (
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  form       text NOT NULL CHECK (form IN ('gui_app','game','cli','server','library','template','historical','unfinished')),
  PRIMARY KEY (project_id, form)
);

CREATE TABLE project_tags (
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  tag_id     uuid NOT NULL REFERENCES tags(id),
  source     text NOT NULL DEFAULT 'derived' CHECK (source IN ('declared','derived')),
  PRIMARY KEY (project_id, tag_id)
);
CREATE INDEX idx_project_tags_tag ON project_tags (tag_id);

CREATE TABLE project_stats (
  project_id     uuid PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  view_count     bigint NOT NULL DEFAULT 0,
  download_count bigint NOT NULL DEFAULT 0,
  purchase_count bigint NOT NULL DEFAULT 0,
  rating_avg     numeric(3,2) NOT NULL DEFAULT 0,
  rating_count   int NOT NULL DEFAULT 0,
  updated_at     timestamptz NOT NULL DEFAULT now()
);

-- ---------- 媒体 ----------
CREATE TABLE media (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id  uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  release_id  uuid,
  kind        text NOT NULL CHECK (kind IN ('image','gif','video')),
  purpose     text NOT NULL CHECK (purpose IN ('live','historical','concept','technical','artwork')),
  storage_key text NOT NULL,
  mime        text NOT NULL,
  bytes       bigint NOT NULL,
  width       int,
  height      int,
  duration_ms int,
  sha256      char(64) NOT NULL,
  is_primary  boolean NOT NULL DEFAULT false,
  sort        int NOT NULL DEFAULT 100,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_media_project ON media (project_id, purpose, sort);

CREATE TABLE media_captions (
  media_id uuid NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  locale   text NOT NULL REFERENCES locales(code),
  caption  text NOT NULL,
  PRIMARY KEY (media_id, locale)
);

-- ---------- 版本 ----------
CREATE TABLE releases (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id         uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  version            text NOT NULL,
  build_number       text,
  channel            text NOT NULL DEFAULT 'stable' CHECK (channel IN ('stable','beta')),
  status             text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','unlisted')),
  download_status    text NOT NULL DEFAULT 'enabled' CHECK (download_status IN ('enabled','disabled')),

  build_status       text NOT NULL DEFAULT 'unknown'
                       CHECK (build_status IN ('unknown','passing','failing','partial')),
  runtime_status     text NOT NULL DEFAULT 'unknown'
                       CHECK (runtime_status IN ('unknown','running','not_running','partial')),
  declared_at        timestamptz,

  min_os_version     text,
  toolchain          jsonb NOT NULL DEFAULT '{}'::jsonb,

  bytes_total        bigint NOT NULL DEFAULT 0,
  artifact_count     int NOT NULL DEFAULT 0,
  sealed             boolean NOT NULL DEFAULT false,
  sealed_at          timestamptz,
  released_at        timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, version, channel)
);
CREATE INDEX idx_releases_project ON releases (project_id, released_at DESC);

ALTER TABLE media ADD CONSTRAINT media_release_fk FOREIGN KEY (release_id) REFERENCES releases(id) ON DELETE SET NULL;

CREATE TABLE release_translations (
  release_id      uuid NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
  locale          text NOT NULL REFERENCES locales(code),
  notes_md        text,
  known_issues_md text,
  install_md      text,
  is_machine_translated boolean NOT NULL DEFAULT false,
  PRIMARY KEY (release_id, locale)
);

CREATE TABLE release_tags (
  release_id uuid NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
  tag_id     uuid NOT NULL REFERENCES tags(id),
  PRIMARY KEY (release_id, tag_id)
);

CREATE TABLE artifacts (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  release_id         uuid NOT NULL REFERENCES releases(id) ON DELETE RESTRICT,
  kind               text NOT NULL CHECK (kind IN ('source','binary','resource','docs')),
  filename           text NOT NULL,
  mime               text NOT NULL DEFAULT 'application/octet-stream',
  bytes              bigint NOT NULL CHECK (bytes > 0),
  sha256             char(64) NOT NULL,
  storage_key        text NOT NULL,
  storage_version_id text,
  is_primary         boolean NOT NULL DEFAULT false,
  created_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (release_id, sha256)
);
CREATE INDEX idx_artifacts_release ON artifacts (release_id);

-- ---------- 验证 ----------
CREATE TABLE verifications (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  release_id       uuid NOT NULL REFERENCES releases(id) ON DELETE RESTRICT,
  artifact_id      uuid REFERENCES artifacts(id),
  artifact_sha256  char(64),
  kind             text NOT NULL CHECK (kind IN ('static_scan','security_scan','dependency_scan','build','run')),
  result           text NOT NULL CHECK (result IN ('pass','fail','unknown','skipped')),
  environment      jsonb NOT NULL DEFAULT '{}'::jsonb,
  scope            jsonb NOT NULL DEFAULT '{}'::jsonb,
  evidence         jsonb NOT NULL DEFAULT '{}'::jsonb,
  failure_summary  text,
  performer_type   text NOT NULL CHECK (performer_type IN ('author','admin','system','platform')),
  performer_id     uuid,
  started_at       timestamptz,
  finished_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_verifications_release ON verifications (release_id, kind, created_at DESC);

-- ---------- 授权 ----------
CREATE TABLE licenses (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code       text UNIQUE NOT NULL,
  kind       text NOT NULL CHECK (kind IN ('personal','commercial','team','extended','open_source')),
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE license_versions (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  license_id             uuid NOT NULL REFERENCES licenses(id) ON DELETE RESTRICT,
  version                text NOT NULL,
  seats                  int,
  resale_allowed         boolean NOT NULL DEFAULT false,
  redistribution_allowed boolean NOT NULL DEFAULT false,
  terms_hash             char(64) NOT NULL,
  published_at           timestamptz NOT NULL DEFAULT now(),
  is_current             boolean NOT NULL DEFAULT true,
  UNIQUE (license_id, version)
);
CREATE UNIQUE INDEX uq_license_current ON license_versions (license_id) WHERE is_current;

CREATE TABLE license_version_translations (
  license_version_id uuid NOT NULL REFERENCES license_versions(id) ON DELETE CASCADE,
  locale             text NOT NULL REFERENCES locales(code),
  name               text NOT NULL,
  summary_md         text NOT NULL DEFAULT '',
  terms_md           text NOT NULL DEFAULT '',
  PRIMARY KEY (license_version_id, locale)
);

-- ---------- 提供物 ----------
CREATE TABLE offers (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id        uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  code              text NOT NULL,
  delivery_type     text NOT NULL
                      CHECK (delivery_type IN ('source','binary','demo','repository','license')),
  access_policy     text NOT NULL CHECK (access_policy IN ('public','login','purchase')),
  license_id        uuid REFERENCES licenses(id),
  external_url      text,
  grant_scope       text NOT NULL DEFAULT 'include_future'
                      CHECK (grant_scope IN ('single_release','all_releases','include_future')),
  is_active         boolean NOT NULL DEFAULT true,
  sort              int NOT NULL DEFAULT 100,
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, code),
  CONSTRAINT offer_purchase_needs_license
    CHECK (access_policy <> 'purchase' OR license_id IS NOT NULL),
  CONSTRAINT offer_external_needs_url
    CHECK (delivery_type NOT IN ('demo','repository') OR external_url IS NOT NULL)
);
CREATE INDEX idx_offers_project ON offers (project_id, is_active);

CREATE TABLE offer_prices (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_id         uuid NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
  currency         char(3) NOT NULL CHECK (currency = upper(currency)),
  amount_minor     bigint NOT NULL CHECK (amount_minor >= 0),
  compare_at_minor bigint CHECK (compare_at_minor IS NULL OR compare_at_minor > amount_minor),
  is_active        boolean NOT NULL DEFAULT true,
  UNIQUE (offer_id, currency)
);

CREATE TABLE offer_artifacts (
  offer_id    uuid NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
  artifact_id uuid NOT NULL REFERENCES artifacts(id) ON DELETE RESTRICT,
  is_primary  boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (offer_id, artifact_id)
);
CREATE INDEX idx_offer_artifacts_artifact ON offer_artifacts (artifact_id);

-- ---------- 权益 ----------
CREATE TABLE entitlements (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            uuid NOT NULL REFERENCES users(id),
  project_id         uuid NOT NULL REFERENCES projects(id),
  offer_id           uuid NOT NULL REFERENCES offers(id),
  license_version_id uuid NOT NULL REFERENCES license_versions(id),
  order_item_id      uuid,
  release_id         uuid REFERENCES releases(id),
  scope              text NOT NULL CHECK (scope IN ('single_release','all_releases','include_future')),
  status             text NOT NULL DEFAULT 'active' CHECK (status IN ('active','expired','revoked')),
  source             text NOT NULL CHECK (source IN ('free','purchase','grant','import')),
  granted_at         timestamptz NOT NULL DEFAULT now(),
  expires_at         timestamptz,
  revoked_at         timestamptz,
  revoke_reason      text,
  superseded_by      uuid REFERENCES entitlements(id),
  CONSTRAINT ent_scope_release CHECK (scope <> 'single_release' OR release_id IS NOT NULL)
);

CREATE UNIQUE INDEX uq_entitlement_active
  ON entitlements (user_id, offer_id,
                   COALESCE(release_id, '00000000-0000-0000-0000-000000000000'::uuid))
  WHERE status = 'active';
CREATE INDEX idx_entitlements_user ON entitlements (user_id, status);
CREATE INDEX idx_entitlements_project ON entitlements (project_id);

CREATE TABLE entitlement_artifacts (
  entitlement_id uuid NOT NULL REFERENCES entitlements(id) ON DELETE CASCADE,
  artifact_id    uuid NOT NULL REFERENCES artifacts(id) ON DELETE RESTRICT,
  release_id     uuid NOT NULL REFERENCES releases(id),
  granted_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (entitlement_id, artifact_id)
);
CREATE INDEX idx_entitlement_artifacts_artifact ON entitlement_artifacts (artifact_id);

CREATE TABLE download_requests (
  id             bigserial PRIMARY KEY,
  entitlement_id uuid NOT NULL REFERENCES entitlements(id),
  project_id     uuid NOT NULL,
  release_id     uuid NOT NULL,
  artifact_id    uuid NOT NULL REFERENCES artifacts(id),
  user_id        uuid NOT NULL,
  requested_at   timestamptz NOT NULL DEFAULT now(),
  ip_hash        text NOT NULL,
  ua_hash        text,
  signed_url_ttl int
);
CREATE INDEX idx_download_requests_user ON download_requests (user_id, requested_at DESC);
CREATE INDEX idx_download_requests_artifact ON download_requests (artifact_id, requested_at DESC);

-- ---------- 运营 ----------
CREATE TABLE moderation_cases (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_type   text NOT NULL CHECK (target_type IN ('project','release','media','offer')),
  target_id     uuid NOT NULL,
  trigger       text NOT NULL,
  reason        text NOT NULL DEFAULT '',
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open','approved','rejected','escalated')),
  assigned_to   uuid REFERENCES admin_users(id),
  decision_note text,
  decided_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_logs (
  id          bigserial PRIMARY KEY,
  actor_type  text NOT NULL CHECK (actor_type IN ('admin','user','system')),
  actor_id    uuid,
  action      text NOT NULL,
  target_type text NOT NULL,
  target_id   uuid,
  before      jsonb,
  after       jsonb,
  ip_hash     text,
  request_id  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_target ON audit_logs (target_type, target_id, created_at DESC);

CREATE TABLE settings (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES admin_users(id)
);

INSERT INTO settings (key, value) VALUES
  ('verification.stale_days', '180'::jsonb),
  ('download.signed_url_ttl', '300'::jsonb),
  ('upload.max_artifact_bytes', '2147483648'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- =========================================================
-- 不可变约束（DB-01 / DB-02 / DB-03 / DB-05 / DB-16 / DB-21）
-- =========================================================

-- DB-01：已 seal 的版本，产物不可增删改
CREATE OR REPLACE FUNCTION fn_artifacts_guard() RETURNS trigger AS $$
DECLARE
  v_sealed boolean;
BEGIN
  SELECT sealed INTO v_sealed FROM releases WHERE id = COALESCE(NEW.release_id, OLD.release_id);
  IF COALESCE(v_sealed, false) THEN
    RAISE EXCEPTION 'release is sealed: artifacts are immutable (DB-01)'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$ LANGUAGE plpgsql;

CREATE TRIGGER trg_artifacts_guard
  BEFORE INSERT OR UPDATE OR DELETE ON artifacts
  FOR EACH ROW EXECUTE FUNCTION fn_artifacts_guard();

-- DB-02：验证记录只增
CREATE OR REPLACE FUNCTION fn_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'verifications are append-only (DB-02)' USING ERRCODE = 'check_violation';
END $$ LANGUAGE plpgsql;

CREATE TRIGGER trg_verifications_append_only
  BEFORE UPDATE OR DELETE ON verifications
  FOR EACH ROW EXECUTE FUNCTION fn_append_only();

-- DB-05：审计日志只增
CREATE TRIGGER trg_audit_append_only
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION fn_append_only();

-- DB-16：条款版本除 is_current 外整行不可变
CREATE OR REPLACE FUNCTION fn_license_versions_immutable() RETURNS trigger AS $$
BEGIN
  IF (to_jsonb(OLD) - 'is_current') <> (to_jsonb(NEW) - 'is_current') THEN
    RAISE EXCEPTION 'license_versions are immutable (DB-16)' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER trg_license_versions_immutable
  BEFORE UPDATE ON license_versions
  FOR EACH ROW EXECUTE FUNCTION fn_license_versions_immutable();

-- DB-21：交付清单里的产物必须属于同一项目
CREATE OR REPLACE FUNCTION fn_offer_artifacts_project() RETURNS trigger AS $$
DECLARE
  v_offer_project uuid;
  v_artifact_project uuid;
BEGIN
  SELECT project_id INTO v_offer_project FROM offers WHERE id = NEW.offer_id;
  SELECT r.project_id INTO v_artifact_project
    FROM artifacts a JOIN releases r ON r.id = a.release_id
   WHERE a.id = NEW.artifact_id;
  IF v_offer_project IS DISTINCT FROM v_artifact_project THEN
    RAISE EXCEPTION 'artifact does not belong to the offer project (DB-21)'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER trg_offer_artifacts_project
  BEFORE INSERT OR UPDATE ON offer_artifacts
  FOR EACH ROW EXECUTE FUNCTION fn_offer_artifacts_project();

-- DB-18：projects.has_* 缓存由 offers 变化驱动
CREATE OR REPLACE FUNCTION fn_refresh_project_flags(p_project uuid) RETURNS void AS $$
BEGIN
  UPDATE projects p SET
    has_free_source = EXISTS (
      SELECT 1 FROM offers o WHERE o.project_id = p_project AND o.is_active
        AND o.delivery_type = 'source' AND o.access_policy IN ('public','login')),
    has_paid_source = EXISTS (
      SELECT 1 FROM offers o WHERE o.project_id = p_project AND o.is_active
        AND o.delivery_type = 'source' AND o.access_policy = 'purchase'),
    has_binary = EXISTS (
      SELECT 1 FROM offers o WHERE o.project_id = p_project AND o.is_active
        AND o.delivery_type = 'binary'),
    has_demo = EXISTS (
      SELECT 1 FROM offers o WHERE o.project_id = p_project AND o.is_active
        AND o.delivery_type = 'demo'),
    has_repo_link = EXISTS (
      SELECT 1 FROM offers o WHERE o.project_id = p_project AND o.is_active
        AND o.delivery_type = 'repository')
  WHERE p.id = p_project;
END $$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION fn_offers_flags() RETURNS trigger AS $$
BEGIN
  PERFORM fn_refresh_project_flags(COALESCE(NEW.project_id, OLD.project_id));
  RETURN NULL;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER trg_offers_flags
  AFTER INSERT OR UPDATE OR DELETE ON offers
  FOR EACH ROW EXECUTE FUNCTION fn_offers_flags();

-- 种子：默认授权 + 基础分类与标签（P0 只有自营，够用）
INSERT INTO licenses (id, code, kind) VALUES
  ('00000000-0000-0000-0000-000000000101', 'std', 'personal'),
  ('00000000-0000-0000-0000-000000000102', 'oss-mit', 'open_source')
ON CONFLICT (code) DO NOTHING;

INSERT INTO license_versions (id, license_id, version, seats, resale_allowed, redistribution_allowed, terms_hash)
VALUES
  ('00000000-0000-0000-0000-000000000201', '00000000-0000-0000-0000-000000000101',
   '1.0', NULL, false, false, repeat('0', 64)),
  ('00000000-0000-0000-0000-000000000202', '00000000-0000-0000-0000-000000000102',
   '1.0', NULL, true, true, repeat('1', 64))
ON CONFLICT (license_id, version) DO NOTHING;

INSERT INTO license_version_translations (license_version_id, locale, name, summary_md, terms_md) VALUES
  ('00000000-0000-0000-0000-000000000201', 'zh-Hans', '个人授权', '个人学习与项目使用，不可转售。', '（条款正文由 Admin 维护）'),
  ('00000000-0000-0000-0000-000000000201', 'en', 'Personal license', 'For personal use. No resale.', '(terms maintained in admin)'),
  ('00000000-0000-0000-0000-000000000202', 'zh-Hans', 'MIT 开源授权', '遵循上游开源协议。', '（条款正文由 Admin 维护）'),
  ('00000000-0000-0000-0000-000000000202', 'en', 'MIT', 'Follows the upstream license.', '(terms maintained in admin)')
ON CONFLICT DO NOTHING;

INSERT INTO categories (id, slug, sort) VALUES
  ('00000000-0000-0000-0000-000000000301', 'games', 10),
  ('00000000-0000-0000-0000-000000000302', 'apps', 20),
  ('00000000-0000-0000-0000-000000000303', 'tools', 30),
  ('00000000-0000-0000-0000-000000000304', 'libraries', 40),
  ('00000000-0000-0000-0000-000000000305', 'templates', 50)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO category_translations (category_id, locale, name) VALUES
  ('00000000-0000-0000-0000-000000000301','zh-Hans','游戏'), ('00000000-0000-0000-0000-000000000301','en','Games'),
  ('00000000-0000-0000-0000-000000000302','zh-Hans','应用'), ('00000000-0000-0000-0000-000000000302','en','Apps'),
  ('00000000-0000-0000-0000-000000000303','zh-Hans','工具'), ('00000000-0000-0000-0000-000000000303','en','Tools'),
  ('00000000-0000-0000-0000-000000000304','zh-Hans','组件'), ('00000000-0000-0000-0000-000000000304','en','Libraries'),
  ('00000000-0000-0000-0000-000000000305','zh-Hans','模板'), ('00000000-0000-0000-0000-000000000305','en','Templates')
ON CONFLICT DO NOTHING;

INSERT INTO tags (slug, kind, sort) VALUES
  ('ios','platform',10), ('macos','platform',20), ('web','platform',30), ('windows','platform',40), ('linux','platform',50),
  ('swift','language',10), ('objective-c','language',20), ('typescript','language',30), ('go','language',40), ('python','language',50), ('cpp','language',60),
  ('swiftui','framework',10), ('uikit','framework',20), ('react','framework',30), ('nextjs','framework',40), ('unity','framework',50),
  ('game','topic',10), ('tool','topic',20), ('library','topic',30), ('template','topic',40), ('sample','topic',50),
  ('xcode26','environment',10), ('xcode27','environment',20)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO tag_translations (tag_id, locale, name)
SELECT t.id, 'zh-Hans',
  CASE t.slug
    WHEN 'ios' THEN 'iOS' WHEN 'macos' THEN 'macOS' WHEN 'web' THEN 'Web'
    WHEN 'windows' THEN 'Windows' WHEN 'linux' THEN 'Linux'
    WHEN 'swift' THEN 'Swift' WHEN 'objective-c' THEN 'Objective-C'
    WHEN 'typescript' THEN 'TypeScript' WHEN 'go' THEN 'Go' WHEN 'python' THEN 'Python' WHEN 'cpp' THEN 'C++'
    WHEN 'swiftui' THEN 'SwiftUI' WHEN 'uikit' THEN 'UIKit' WHEN 'react' THEN 'React'
    WHEN 'nextjs' THEN 'Next.js' WHEN 'unity' THEN 'Unity'
    WHEN 'game' THEN '游戏' WHEN 'tool' THEN '工具' WHEN 'library' THEN '组件'
    WHEN 'template' THEN '模板' WHEN 'sample' THEN '示例'
    WHEN 'xcode26' THEN 'Xcode 26' WHEN 'xcode27' THEN 'Xcode 27'
    ELSE t.slug END
FROM tags t
ON CONFLICT DO NOTHING;
