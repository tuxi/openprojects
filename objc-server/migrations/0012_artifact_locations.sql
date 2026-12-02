-- 第三方文件分发渠道：把「文件身份」与「分发位置」解耦。
--
-- 背景：完整游戏工程可能几 GB~几十 GB，全量上 OSS 的存储与公网流量成本过高。
-- 因此 artifacts 仍代表不可变的「文件身份」，但允许只登记第三方分发位置
-- （百度网盘/夸克/阿里云盘/Google Drive/GitHub/Gitee/官网等）。
--
-- 语义：
--   artifacts.storage_key 非空 = 平台托管（bytes/sha256 必须齐全）
--   artifacts.storage_key 为空 = 仅第三方分发（bytes/sha256 允许未知，未核实不得冒充已验证）
--   artifact_locations 记录外部位置，可增删改（换失效链接、加备用镜像），不产生新 Release。
--   平台托管渠道不写入本表，由 storage_key 派生，避免同一事实两处存储。

-- 1) 放宽 artifacts：纯外部分发产物没有平台对象，大小与哈希可能未核实
ALTER TABLE artifacts ALTER COLUMN bytes DROP NOT NULL;
ALTER TABLE artifacts ALTER COLUMN sha256 DROP NOT NULL;
ALTER TABLE artifacts ALTER COLUMN storage_key DROP NOT NULL;

-- 原 CHECK (bytes > 0) 改名重建，允许 NULL（未知大小）
ALTER TABLE artifacts DROP CONSTRAINT IF EXISTS artifacts_bytes_check;
ALTER TABLE artifacts ADD CONSTRAINT artifacts_bytes_positive
  CHECK (bytes IS NULL OR bytes > 0);

-- 平台托管必须完整；外部登记允许缺大小/哈希
ALTER TABLE artifacts ADD CONSTRAINT artifacts_platform_complete
  CHECK (storage_key IS NULL OR (bytes IS NOT NULL AND sha256 IS NOT NULL));

-- 2) 分发位置（仅外部渠道；平台托管由 storage_key 派生）
CREATE TABLE artifact_locations (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  artifact_id     uuid NOT NULL REFERENCES artifacts(id) ON DELETE CASCADE,
  provider        text NOT NULL CHECK (provider IN
                    ('baidu','quark','aliyun_drive','google_drive','github','gitlab','gitee','official','other')),
  url             text NOT NULL,
  access_code     text,                        -- 提取码：仅鉴权通过后返回，不得进公开 API
  size_bytes      bigint CHECK (size_bytes IS NULL OR size_bytes > 0),
  sha256          char(64),                    -- 能核实时才填；未核实不得冒充已验证
  expires_at      timestamptz,                 -- 链接有效期（网盘分享常有过期）
  is_preferred    boolean NOT NULL DEFAULT false,
  status          text NOT NULL DEFAULT 'active' CHECK (status IN ('active','unavailable','unknown')),
  last_checked_at timestamptz,                 -- 最后一次人工/自动核查时间
  note            text,                        -- 下载说明（分卷、解压密码、版本对应等）
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (artifact_id, provider, url)
);
CREATE INDEX idx_artifact_locations_artifact ON artifact_locations (artifact_id);
CREATE INDEX idx_artifact_locations_status ON artifact_locations (status, expires_at);

-- 每个 artifact 同一时刻最多一个首选位置（备用镜像不置 preferred）
CREATE UNIQUE INDEX uq_artifact_location_preferred
  ON artifact_locations (artifact_id) WHERE is_preferred;

-- 3) 下载记录可追溯到具体渠道（渠道被删除时置空，保留历史审计）
ALTER TABLE download_requests
  ADD COLUMN location_id uuid REFERENCES artifact_locations(id) ON DELETE SET NULL;
