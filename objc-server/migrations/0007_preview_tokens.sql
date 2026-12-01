-- 预览令牌：Admin 预览草稿时用短时 token 换取只读访问，避免把未发布项目公开
CREATE TABLE IF NOT EXISTS preview_tokens (
  token       text PRIMARY KEY,
  project_id  uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  admin_id    uuid NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_preview_tokens_project ON preview_tokens (project_id);
CREATE INDEX IF NOT EXISTS idx_preview_tokens_expires ON preview_tokens (expires_at);
