-- 0005_settings_defaults.sql
-- settings 存的是「可被运营修改的默认值」，不是业务数据。
-- 某些运维操作（如 truncate ... CASCADE，因 updated_by 外键）会带走这些行，
-- 因此单独提供一次幂等重灌，保证服务启动后关键配置存在。
INSERT INTO settings (key, value) VALUES
  ('verification.stale_days', '180'::jsonb),
  ('download.signed_url_ttl', '300'::jsonb),
  ('upload.max_artifact_bytes', '2147483648'::jsonb)
ON CONFLICT (key) DO NOTHING;
