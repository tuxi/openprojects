#!/usr/bin/env bash
# 契约一致性检查：重新生成 schema.d.ts 到临时文件，与仓库生成物逐字节比较。
# 任何差异都视为失败，防止「改了 OpenAPI 但忘了重新生成」。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

TMP="$(mktemp)"
trap 'rm -f "$TMP"' EXIT

npx --yes openapi-typescript@7.13.0 contracts/openapi.yaml -o "$TMP"

if ! cmp -s "$TMP" packages/api-client/src/schema.d.ts; then
  echo "FAIL: packages/api-client/src/schema.d.ts 与 contracts/openapi.yaml 不一致"
  echo "请运行 make api-types 并提交生成物。差异摘要："
  diff -u packages/api-client/src/schema.d.ts "$TMP" | sed -n '1,120p' || true
  exit 1
fi

echo "OK: API 生成物与 contracts/openapi.yaml 一致"
python3 scripts/check-routes.py
