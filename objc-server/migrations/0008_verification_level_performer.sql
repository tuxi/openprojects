-- 0008: 修正验证等级派生 —— 作者自证只能到 L1，L2/L3 必须来自平台侧
--
-- 原视图只看 kind/result，不看 performer_type：作者自己跑一次 swift build 并声明 pass，
-- 就会被算成「L2 构建已验证」，与本项目「作者申报 ≠ 平台验证」的原则冲突。
-- 规则：
--   L3 = 平台侧 run pass
--   L2 = 平台侧 build pass
--   L1 = 存在作者记录（构建/运行/扫描任一，或作者声明的 build）
--   L0 = 无记录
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
    WHEN EXISTS (SELECT 1 FROM verifications v
                  WHERE v.release_id = r.id AND v.kind = 'run' AND v.result = 'pass'
                    AND v.performer_type IN ('platform','admin','system')) THEN 'L3'
    WHEN EXISTS (SELECT 1 FROM verifications v
                  WHERE v.release_id = r.id AND v.kind = 'build' AND v.result = 'pass'
                    AND v.performer_type IN ('platform','admin','system')) THEN 'L2'
    WHEN EXISTS (SELECT 1 FROM verifications v
                  WHERE v.release_id = r.id AND v.performer_type = 'author')          THEN 'L1'
    ELSE 'L0'
  END                                                           AS display_level,
  COALESCE(
    (now() - (SELECT max(v.created_at) FROM verifications v WHERE v.release_id = r.id))
      > make_interval(days => 180),
    false)                                                      AS is_stale
FROM releases r;
