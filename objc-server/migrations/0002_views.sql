-- 0002_views.sql — 验证事实的派生视图（不存储等级，只派生）
CREATE OR REPLACE VIEW v_release_verification AS
SELECT
  r.id AS release_id,
  (SELECT v.result FROM verifications v
    WHERE v.release_id = r.id AND v.kind = 'build'
    ORDER BY v.created_at DESC LIMIT 1)                         AS latest_build_result,
  (SELECT v.created_at FROM verifications v
    WHERE v.release_id = r.id AND v.kind = 'build'
    ORDER BY v.created_at DESC LIMIT 1)                         AS latest_build_at,
  (SELECT v.environment FROM verifications v
    WHERE v.release_id = r.id AND v.kind = 'build'
    ORDER BY v.created_at DESC LIMIT 1)                         AS latest_build_env,
  (SELECT v.result FROM verifications v
    WHERE v.release_id = r.id AND v.kind = 'run'
    ORDER BY v.created_at DESC LIMIT 1)                         AS latest_run_result,
  (SELECT v.created_at FROM verifications v
    WHERE v.release_id = r.id AND v.kind = 'run'
    ORDER BY v.created_at DESC LIMIT 1)                         AS latest_run_at,
  (SELECT jsonb_agg(DISTINCT v.environment) FROM verifications v
    WHERE v.release_id = r.id AND v.kind = 'build' AND v.result = 'pass') AS build_pass_envs,
  (SELECT min(v.created_at) FROM verifications v
    WHERE v.release_id = r.id AND v.kind = 'build' AND v.result = 'pass') AS first_build_pass_at,
  (SELECT v.result FROM verifications v
    WHERE v.release_id = r.id AND v.kind = 'security_scan'
    ORDER BY v.created_at DESC LIMIT 1)                         AS latest_security_result,
  CASE
    WHEN EXISTS (SELECT 1 FROM verifications v WHERE v.release_id = r.id AND v.kind = 'run'   AND v.result = 'pass') THEN 'L3'
    WHEN EXISTS (SELECT 1 FROM verifications v WHERE v.release_id = r.id AND v.kind = 'build' AND v.result = 'pass') THEN 'L2'
    WHEN EXISTS (SELECT 1 FROM verifications v WHERE v.release_id = r.id AND v.performer_type = 'author')            THEN 'L1'
    ELSE 'L0'
  END                                                           AS display_level,
  COALESCE(
    (now() - (SELECT max(v.created_at) FROM verifications v WHERE v.release_id = r.id))
      > make_interval(days => 180),
    false)                                                      AS is_stale
FROM releases r;
