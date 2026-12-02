#!/usr/bin/env bash
# 每日备份：PostgreSQL 全量（自定义格式）+ MinIO 对象镜像到本机目录。
# 在服务器上执行：cd <repo>/deploy && cp .env.prod ../scripts/.env.prod 或 export 环境变量。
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
mkdir -p "$DEST/objects"

COMPOSE=(docker compose -f docker-compose.prod.yml)

echo "[backup] start $TS"

# 1) PostgreSQL 全量
"${COMPOSE[@]}" exec -T postgres pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB" > "$DEST/db.dump"
echo "[backup] db.dump $(du -h "$DEST/db.dump" | cut -f1)"

# 2) MinIO 对象镜像（通过内网容器执行 mc）
docker run --rm --entrypoint /bin/sh --network openprojects-prod_internal -v "$DEST:/backup" \
  minio/mc:latest -c "
  mc alias set src http://minio:9000 '$MINIO_ROOT_USER' '$MINIO_ROOT_PASSWORD' >/dev/null &&
  mc mirror --overwrite 'src/$OBJC_S3_BUCKET' /backup/objects" \
  > "$DEST/mirror.log" 2>&1
echo "[backup] objects $(find "$DEST/objects" -type f | wc -l) files"

# 3) 记录清单 + 校验和，供恢复演练核对
( cd "$DEST" && { find objects -type f -exec sha256sum {} + || true; } > objects.sha256 && sha256sum db.dump > manifest.sha256 )
echo "[backup] manifest written"

# 4) 清理过期备份
find "$BACKUP_DIR" -maxdepth 1 -type d -name '2*' -mtime +"$RETENTION_DAYS" -exec rm -rf {} +
echo "[backup] done, kept $(find "$BACKUP_DIR" -maxdepth 1 -type d -name '2*' | wc -l) sets"
