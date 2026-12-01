-- 0004_upload_sessions.sql
-- 两阶段上传的会话记录：暂存 key、声明哈希、目标绑定。
-- 只有 complete 成功才会写入 artifacts/media，暂存对象本身永远不进正式 key 空间。
CREATE TABLE upload_sessions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purpose      text NOT NULL CHECK (purpose IN ('artifact','media','evidence')),
  staging_key  text NOT NULL UNIQUE,
  filename     text NOT NULL,
  size         bigint NOT NULL CHECK (size > 0),
  sha256       char(64) NOT NULL,
  content_type text NOT NULL DEFAULT 'application/octet-stream',
  project_id   uuid REFERENCES projects(id) ON DELETE CASCADE,
  created_by   uuid REFERENCES admin_users(id),
  completed_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_upload_sessions_project ON upload_sessions (project_id, created_at DESC);
