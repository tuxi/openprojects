#!/usr/bin/env bash
set -euo pipefail
umask 077

# Environment file is shell syntax and must be stored outside the checkout.
source "${OBJC_BETA_BACKUP_ENV:?backup config required}"
: "${OBJC_BETA_ENV:?production Compose config required}"
: "${AGE_RECIPIENT_FILE:?public recipient file required}"
: "${BACKUP_DIR:?backup directory required}"
: "${BACKUP_OSS_CONFIG:?write-only OSS profile required}"
: "${BACKUP_OSS_BUCKET:?offsite bucket required}"
[[ "$BACKUP_DIR" = /* && "$BACKUP_DIR" != / ]]
retention=${BACKUP_RETENTION_DAYS:-14}
[[ "$retention" =~ ^[1-9][0-9]*$ ]]

repo=$(cd "$(dirname "$0")/.." && pwd)
compose=(docker compose -f "$repo/deploy/docker-compose.beta.yml" --env-file "$OBJC_BETA_ENV" --project-name objc-production)
mkdir -p -m 0700 "$BACKUP_DIR"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
tmp=$(mktemp -d "$BACKUP_DIR/.incomplete.XXXXXXXX")
trap 'rm -rf -- "$tmp"' EXIT

# Run under the PostgreSQL container user environment without exporting
# credentials. Pipe the complete dump straight into encryption.
"${compose[@]}" exec -T postgres sh -ec 'exec pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' |
    age -R "$AGE_RECIPIENT_FILE" -o "$tmp/db.dump.age"
(
    cd "$tmp"
    sha256sum db.dump.age > manifest.sha256
)
test ! -e "$BACKUP_DIR/$stamp"
mv -T -- "$tmp" "$BACKUP_DIR/$stamp"

ossutil cp "$BACKUP_DIR/$stamp/db.dump.age"     "oss://$BACKUP_OSS_BUCKET/production/$stamp/db.dump.age" --config-file "$BACKUP_OSS_CONFIG"
ossutil cp "$BACKUP_DIR/$stamp/manifest.sha256"     "oss://$BACKUP_OSS_BUCKET/production/$stamp/manifest.sha256" --config-file "$BACKUP_OSS_CONFIG"
find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -name '20??????T??????Z'     -mtime +"$retention" -exec rm -rf -- {} +
printf '[backup] encrypted database and checksum uploaded: %s\n' "$stamp"
