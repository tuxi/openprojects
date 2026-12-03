#!/usr/bin/env bash
set -euo pipefail

case "${1:-}" in
    backup-failed) payload='{"text":"objc.com production encrypted backup failed. Check objc-beta-backup.service."}' ;;
    test) payload='{"text":"objc.com production backup alert test."}' ;;
    *) printf 'Usage: %s backup-failed|test\n' "$0" >&2; exit 2 ;;
esac

# The endpoint and optional authorization header live in a root-only curl
# config. Report delivery status without sending dump names or credentials.
config=${OBJC_ALERT_CURL_CONFIG:-/etc/objc/backup-alert.curl}
if [[ ! -r "$config" ]]; then
    printf '[alert] receiver is not configured\n'
    exit 0
fi
status=$(curl --disable --config "$config" --silent --fail --max-time 20     --proto '=https' --header 'Content-Type: application/json'     --data-binary "$payload" --output /dev/null --write-out '%{http_code}')
[[ "$status" = 2?? ]]
printf '[alert] delivery accepted (%s)\n' "$status"
