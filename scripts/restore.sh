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

START="$(date +%s)"
COMPOSE=(docker compose -f docker-compose.prod.yml)
RESTORE_DB="objc_restore_check"
RESTORE_BUCKET="objc-restore-check"
MC_NET="openprojects-prod_internal"
MC_IMAGE="${MC_IMAGE:-minio/mc:latest}"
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

# 2) 对象：MinIO 模式镜像回独立 bucket 并校验；OSS 模式对象已在云端，本机无 objects/，
#    首阶段仅演练数据库，完整对象恢复待真实对象入库后补齐 OSS 路径。
if [ -d "$BACKUP_SET/objects" ]; then
  docker run --rm --entrypoint /bin/sh --network "$MC_NET" -v "$BACKUP_SET:/backup" \
    "$MC_IMAGE" -c "
    $MC_ALIAS_SET
    mc mb --ignore-existing dst/$RESTORE_BUCKET >/dev/null &&
    mc mirror /backup/objects dst/$RESTORE_BUCKET" \
    > /dev/null

  # 3) 从 bucket 回读镜像到临时目录，按备份清单逐文件核对 SHA256
  # 空 bucket 时清单为空，sha256sum -c 会报「no properly formatted checksum lines」，跳过校验
  N_EXPECTED=$(grep -c '^[0-9a-f]' "$BACKUP_SET/objects.sha256" 2>/dev/null || true)
  N_EXPECTED=${N_EXPECTED:-0}
  if [ "$N_EXPECTED" -gt 0 ]; then
    VERIFY_CMD="cd /tmp/verify && sha256sum -c /backup/objects.sha256 --quiet"
  else
    VERIFY_CMD="true"
  fi
  docker run --rm --entrypoint /bin/sh --network "$MC_NET" -v "$BACKUP_SET:/backup" \
    "$MC_IMAGE" -c "
    $MC_ALIAS_SET
    mkdir -p /tmp/verify/objects &&
    mc mirror dst/$RESTORE_BUCKET /tmp/verify/objects >/dev/null &&
    $VERIFY_CMD" \
    > /dev/null
  echo "[drill] objects verified: $N_EXPECTED files, sha256 all match"
else
  # OSS 模式：对象不在备份集里，直接从云端按 versionId 回读并逐个核对 SHA256，
  # 证明「恢复后的 DB 记录」与「云端实际对象」一致。只读业务 bucket，不复制数据。
  echo "[drill] OSS mode: verify objects straight from bucket"
  LIST=$("${COMPOSE[@]}" exec -T postgres psql -U "$POSTGRES_USER" -d "$RESTORE_DB" -tA -F '|' -c \
    "SELECT storage_key, storage_version_id, sha256, bytes FROM artifacts
      WHERE storage_key IS NOT NULL AND storage_version_id IS NOT NULL AND sha256 IS NOT NULL
      ORDER BY storage_key")
  N_OBJECTS=$(printf '%s\n' "$LIST" | grep -c '|' || true)
  N_OBJECTS=${N_OBJECTS:-0}
  if [ "$N_OBJECTS" -eq 0 ]; then
    echo "[drill] no platform artifacts in backup set; object verify skipped"
  else
    LIST_FILE="$(mktemp)"
    trap 'rm -f "${LIST_FILE:-}"' EXIT
    printf '%s\n' "$LIST" > "$LIST_FILE"
    chmod 644 "$LIST_FILE"
    S3_SCHEME="https"
    [ "${OBJC_S3_USE_SSL:-true}" = "false" ] && S3_SCHEME="http"
    docker run --rm --entrypoint /bin/sh \
      -e S3_SCHEME="$S3_SCHEME" -e S3_EP="$OBJC_S3_ENDPOINT" -e S3_AK="$OBJC_S3_ACCESS_KEY" \
      -e S3_SK="$OBJC_S3_SECRET_KEY" -e S3_BUCKET="$OBJC_S3_BUCKET" \
      -v "$LIST_FILE:/list.txt:ro" "$MC_IMAGE" -c '
      set -u
      # 不走 mc alias set：它会用随机 bucket 做 location 探测，OSS 上该子域不存在直接 DNS 失败。
      # 预写配置 + virtual-host 风格（path off），只访问真实 bucket。
      mkdir -p /tmp/mc
      cat > /tmp/mc/config.json <<EOF
{"version":"10","aliases":{"src":{"url":"$S3_SCHEME://$S3_EP","accessKey":"$S3_AK","secretKey":"$S3_SK","api":"S3v4","path":"off"}}}
EOF
      export MC_CONFIG_DIR=/tmp/mc
      ok=0; bad=0
      while IFS="|" read -r key vid sha bytes; do
        [ -z "${key:-}" ] && continue
        if ! mc cat --version-id "$vid" "src/$S3_BUCKET/$key" > /tmp/obj 2>/tmp/mc.err; then
          echo "FAIL $key (version $vid): $(head -1 /tmp/mc.err)"
          bad=$((bad+1)); continue
        fi
        got=$(sha256sum /tmp/obj | cut -d" " -f1)
        size=$(wc -c < /tmp/obj | tr -d " ")
        if [ "$got" != "$sha" ]; then
          echo "FAIL $key: sha256 $got != $sha"
          bad=$((bad+1))
        elif [ -n "$bytes" ] && [ "$size" != "$bytes" ]; then
          echo "FAIL $key: size $size != $bytes"
          bad=$((bad+1))
        else
          echo "OK   $key ($size bytes)"
          ok=$((ok+1))
        fi
      done < /list.txt
      rm -f /tmp/obj /tmp/mc.err
      echo "OBJECTS ok=$ok bad=$bad"
      [ "$bad" -eq 0 ] || exit 1'
    rm -f "$LIST_FILE"
    echo "[drill] objects verified: $N_OBJECTS, sha256 all match"
  fi
fi

# 4) 内容级抽查：恢复库中 artifact 行数（首次录入前允许为 0）
ARTIFACTS=$("${COMPOSE[@]}" exec -T postgres psql -U "$POSTGRES_USER" -d "$RESTORE_DB" -tAc \
  "SELECT count(*) FROM artifacts")
echo "[drill] artifacts rows in restored db: $ARTIFACTS"

# 5) 清理演练资源（无本机对象时未建 restore bucket，跳过）
"${COMPOSE[@]}" exec -T postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -c "DROP DATABASE IF EXISTS $RESTORE_DB" >/dev/null
if [ -d "$BACKUP_SET/objects" ]; then
  docker run --rm --entrypoint /bin/sh --network "$MC_NET" \
    "$MC_IMAGE" -c "
    $MC_ALIAS_SET
    mc rb --force dst/$RESTORE_BUCKET" >/dev/null || true
fi

END="$(date +%s)"
echo "[drill] PASSED. RTO=$((END - START))s（备份集时间戳即 RPO）"
echo "[drill] 请在 PUBLIC_BETA_CHECKLIST 第 7 节记录：时间、备份集、RTO、失败项（如有）"
