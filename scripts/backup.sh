#!/usr/bin/env bash
# 每日备份：PostgreSQL 全量（自定义格式）；MinIO 场景附带对象镜像到本机。
# 可选：把备份上传到独立权限的 OSS 备份 bucket（异地副本），避免服务器损坏时
# 业务数据与备份同时丢失。
# 在服务器上执行：cd <repo>/deploy 后 ./scripts/backup.sh（脚本会 source .env.prod）。
# 建议 crontab：0 3 * * * cd /opt/openprojects && ./scripts/backup.sh >> /var/log/openprojects-backup.log 2>&1
set -euo pipefail

cd "$(dirname "$0")/../deploy"
# shellcheck disable=SC1091
set -a
source .env.prod
set +a

BACKUP_DIR="${BACKUP_DIR:?BACKUP_DIR required}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
TS="$(date +%Y%m%d-%H%M%S)"
DEST="$BACKUP_DIR/$TS"
mkdir -p "$DEST"

COMPOSE=(docker compose -f docker-compose.prod.yml)
MC_IMAGE="${MC_IMAGE:-minio/mc:latest}"

echo "[backup] start $TS"

# 1) PostgreSQL 全量
"${COMPOSE[@]}" exec -T postgres pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB" > "$DEST/db.dump"
echo "[backup] db.dump $(du -h "$DEST/db.dump" | cut -f1)"

# 2) 对象：仅 MinIO 场景 mirror 到本机；OSS 场景对象已在云端持久化，无需本机镜像
MINIO_ID="$("${COMPOSE[@]}" ps -q minio 2>/dev/null || true)"
if [ -n "$MINIO_ID" ]; then
  mkdir -p "$DEST/objects"
  docker run --rm --entrypoint /bin/sh --network openprojects-prod_internal -v "$DEST:/backup" \
    "$MC_IMAGE" -c "
    mc alias set src http://minio:9000 '$MINIO_ROOT_USER' '$MINIO_ROOT_PASSWORD' >/dev/null &&
    mc mirror --overwrite 'src/$OBJC_S3_BUCKET' /backup/objects" \
    > "$DEST/mirror.log" 2>&1
  echo "[backup] objects $(find "$DEST/objects" -type f | wc -l) files"
else
  echo "[backup] no local minio (OSS mode); objects are cloud-persistent, skip local mirror"
fi

# 3) 清单 + 校验和，供恢复演练核对
(
  cd "$DEST"
  if [ -d objects ]; then find objects -type f -exec sha256sum {} + > objects.sha256; fi
  sha256sum db.dump > manifest.sha256
)
echo "[backup] manifest written"

# 4) 异地副本：上传到独立权限的备份 bucket（独立 RAM 用户，仅有该 bucket 写权限）
if [ -n "${BACKUP_S3_BUCKET:-}" ] && [ -n "${BACKUP_S3_ENDPOINT:-}" ]; then
  echo "[backup] uploading offsite copy to ${BACKUP_S3_ENDPOINT}/${BACKUP_S3_BUCKET}"
  docker run --rm -v "$DEST:/backup" --entrypoint /bin/sh "$MC_IMAGE" -c "
    mc alias set offsite 'https://${BACKUP_S3_ENDPOINT}' '${BACKUP_S3_ACCESS_KEY}' '${BACKUP_S3_SECRET_KEY}' >/dev/null &&
    mc cp /backup/db.dump 'offsite/${BACKUP_S3_BUCKET}/db/${TS}/db.dump' &&
    mc cp /backup/manifest.sha256 'offsite/${BACKUP_S3_BUCKET}/db/${TS}/manifest.sha256' &&
    { [ -f /backup/objects.sha256 ] && mc cp /backup/objects.sha256 'offsite/${BACKUP_S3_BUCKET}/db/${TS}/objects.sha256' || true; } &&
    { [ -d /backup/objects ] && mc cp --recursive /backup/objects 'offsite/${BACKUP_S3_BUCKET}/db/${TS}/objects' || true; }" \
    > "$DEST/offsite.log" 2>&1 || {
      echo "[backup] ERROR offsite upload failed (see $DEST/offsite.log)"
      exit 1
    }
  echo "[backup] offsite copy done"
else
  echo "[backup] WARN BACKUP_S3_* not configured; backup is local-only (single point of failure)"
fi

# 5) 清理过期备份
find "$BACKUP_DIR" -maxdepth 1 -type d -name '2*' -mtime +"$RETENTION_DAYS" -exec rm -rf {} +
echo "[backup] done, kept $(find "$BACKUP_DIR" -maxdepth 1 -type d -name '2*' | wc -l) sets"
