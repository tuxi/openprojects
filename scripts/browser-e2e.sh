#!/usr/bin/env bash
# 真实浏览器核心链路。使用独立 objc_test 实例，结束后清理测试数据与进程。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

SERVER_PORT="${SERVER_PORT:-18081}"
WEB_PORT="${WEB_PORT:-13000}"
ADMIN_PORT="${ADMIN_PORT:-15173}"
SERVER_LOG="${TMPDIR:-/tmp}/objc-browser-server.log"
WEB_LOG="${TMPDIR:-/tmp}/objc-browser-web.log"
ADMIN_LOG="${TMPDIR:-/tmp}/objc-browser-admin.log"

SERVER_PID=""
WEB_PID=""
ADMIN_PID=""

kill_port() {
  local pids
  pids="$(lsof -ti tcp:"$1" 2>/dev/null || true)"
  if [ -n "$pids" ]; then kill -9 $pids 2>/dev/null || true; fi
}

cleanup() {
  set +e
  [ -n "$WEB_PID" ] && kill "$WEB_PID" 2>/dev/null
  [ -n "$ADMIN_PID" ] && kill "$ADMIN_PID" 2>/dev/null
  [ -n "$SERVER_PID" ] && kill "$SERVER_PID" 2>/dev/null
  pkill -f "vite --host 127.0.0.1 --port ${ADMIN_PORT}" 2>/dev/null
  pkill -f "next dev -p ${WEB_PORT}" 2>/dev/null
  kill_port "$SERVER_PORT"
  kill_port "$WEB_PORT"
  kill_port "$ADMIN_PORT"
  wait 2>/dev/null
  rm -f objc-admin/.env.local
  make test-infra-down >/dev/null 2>&1
}
trap cleanup EXIT INT TERM

if [ ! -d node_modules/@playwright/test ]; then
  npm ci --no-audit --no-fund
fi

make test-infra-up

(
  cd objc-server
  OBJC_ADDR=":${SERVER_PORT}" \
  OBJC_DATABASE_URL="postgres://objc:objc@127.0.0.1:55432/objc_test?sslmode=disable" \
  OBJC_S3_ENDPOINT="127.0.0.1:59000" \
  OBJC_S3_ACCESS_KEY="minioadmin" \
  OBJC_S3_SECRET_KEY="minioadmin" \
  OBJC_S3_BUCKET="objc-test" \
  OBJC_ADMIN_EMAIL="browser-admin@objc.local" \
  OBJC_ADMIN_PASSWORD="browser-password" \
  OBJC_ADMIN_NAME="Browser Admin" \
  go run ./cmd/server >"$SERVER_LOG" 2>&1
) &
SERVER_PID=$!

curl --retry 30 --retry-delay 1 --retry-connrefused -fsS "http://127.0.0.1:${SERVER_PORT}/healthz" >/dev/null

(
  cd objc-web
  if [ "${SKIP_WEB_BUILD:-0}" != "1" ]; then
    NODE_OPTIONS="" npm run build >"${WEB_LOG}.build" 2>&1
  fi
  OBJC_API_BASE="http://127.0.0.1:${SERVER_PORT}" ./node_modules/.bin/next start -p "$WEB_PORT" >"$WEB_LOG" 2>&1
) &
WEB_PID=$!

printf 'OBJC_API_BASE=http://127.0.0.1:%s\nVITE_WEB_BASE=http://127.0.0.1:%s\n' "$SERVER_PORT" "$WEB_PORT" > objc-admin/.env.local
(
  cd objc-admin
  ./node_modules/.bin/vite --host 127.0.0.1 --port "$ADMIN_PORT" --strictPort >"$ADMIN_LOG" 2>&1
) &
ADMIN_PID=$!

curl --retry 60 --retry-delay 1 --retry-connrefused -fsS "http://127.0.0.1:${WEB_PORT}/zh-Hans" >/dev/null
curl --retry 30 --retry-delay 1 --retry-connrefused -fsS "http://127.0.0.1:${ADMIN_PORT}" >/dev/null

ADMIN_URL="http://127.0.0.1:${ADMIN_PORT}" \
WEB_URL="http://127.0.0.1:${WEB_PORT}" \
ADMIN_EMAIL="browser-admin@objc.local" \
ADMIN_PASSWORD="browser-password" \
RUN_ID="$(date +%s)" \
PW_CHANNEL="${PW_CHANNEL:-}" \
npx playwright test ${PW_OUTPUT_DIR:+--output "$PW_OUTPUT_DIR"}
