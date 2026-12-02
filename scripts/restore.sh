#!/usr/bin/env bash
# 备份恢复演练（PUBLIC_BETA_CHECKLIST 第 7 节阻断项）。
# 恢复到独立的 objc_restore_check 库与 objc-restore-check bucket，不影响线上数据；
# 对象逐文件按备份清单核对 SHA256 后汇报 RTO。退出码 0 = 演练通过。
# 用法：cd <repo>/deploy && BACKUP_SET=/var/backups/openprojects/<ts> ../scripts/restore.sh
set -euo pipefail

cd "$(dirname "$0")/../deploy"
# shellcheck disable=SC1091
set -a
source .env.prod
set +a

BACKUP_SET="${BACKUP_SET:?BACKUP_SET=<备份目录绝对路径> required}"
[ -f "$BACKUP_SET/db.dump" ] || { echo "missing $BACKUP_SET/db.dump"; exit 1; }
[ -d "$BACKUP_SET/objects" ] || { echo "missing $BACKUP_SET/objects/"; exit 1; }

START="$(date +%s)"
COMPOSE=(docker compose -f docker-compose.prod.yml)
RESTORE_DB="objc_restore_check"
RESTORE_BUCKET="objc-restore-check"
MC_NET="openprojects-prod_internal"
MC_ALIAS_SET="mc alias set dst http://minio:9000 '$MINIO_ROOT_USER' '$MINIO_ROOT_PASSWORD' >/dev/null &&"

echo "[drill] restore from $BACKUP_SET"

# 1) 数据库：恢复到独立库
"${COMPOSE[@]}" exec -T postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -c "DROP DATABASE IF EXISTS $RESTORE_DB" -c "CREATE DATABASE $RESTORE_DB"
"${COMPOSE[@]}" exec -T postgres pg_restore -U "$POSTGRES_USER" -d "$RESTORE_DB" --no-owner < "$BACKUP_SET/db.dump"
TABLES=$("${COMPOSE[@]}" exec -T postgres psql -U "$POSTGRES_USER" -d "$RESTORE_DB" -tAc \
  "SELECT count(*) FROM pg_tables WHERE schemaname='public'")
echo "[drill] db restored: $TABLES public tables"
[ "$TABLES" -gt 0 ] || { echo "restore produced no tables"; exit 1; }

# 2) 对象：镜像回独立 bucket
docker run --rm --entrypoint /bin/sh --network "$MC_NET" -v "$BACKUP_SET:/backup" \
  minio/mc:latest -c "
  $MC_ALIAS_SET
  mc mb --ignore-existing dst/$RESTORE_BUCKET >/dev/null &&
  mc mirror /backup/objects dst/$RESTORE_BUCKET" \
  > /dev/null

# 3) 从 bucket 回读镜像到临时目录，按备份清单逐文件核对 SHA256
# 空 bucket 时清单为空，sha256sum -c 会报「no properly formatted checksum lines」，跳过校验
N_EXPECTED=$(grep -c '^[0-9a-f]' "$BACKUP_SET/objects.sha256" || true)
if [ "$N_EXPECTED" -gt 0 ]; then
  VERIFY_CMD="cd /tmp/verify && sha256sum -c /backup/objects.sha256 --quiet"
else
  VERIFY_CMD="true"
fi
docker run --rm --entrypoint /bin/sh --network "$MC_NET" -v "$BACKUP_SET:/backup" \
  minio/mc:latest -c "
  $MC_ALIAS_SET
  mkdir -p /tmp/verify/objects &&
  mc mirror dst/$RESTORE_BUCKET /tmp/verify/objects >/dev/null &&
  $VERIFY_CMD" \
  > /dev/null
echo "[drill] objects verified: $N_EXPECTED files, sha256 all match"

# 4) 内容级抽查：恢复库中 artifact 行数（首次录入前允许为 0）
ARTIFACTS=$("${COMPOSE[@]}" exec -T postgres psql -U "$POSTGRES_USER" -d "$RESTORE_DB" -tAc \
  "SELECT count(*) FROM artifacts")
echo "[drill] artifacts rows in restored db: $ARTIFACTS"

# 5) 清理演练资源
"${COMPOSE[@]}" exec -T postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -c "DROP DATABASE IF EXISTS $RESTORE_DB" >/dev/null
docker run --rm --entrypoint /bin/sh --network "$MC_NET" \
  minio/mc:latest -c "
  $MC_ALIAS_SET
  mc rb --force dst/$RESTORE_BUCKET" >/dev/null

END="$(date +%s)"
echo "[drill] PASSED. RTO=$((END - START))s（备份集时间戳即 RPO）"
echo "[drill] 请在 PUBLIC_BETA_CHECKLIST 第 7 节记录：时间、备份集、RTO、失败项（如有）"
