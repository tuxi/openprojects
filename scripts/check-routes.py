#!/usr/bin/env python3
"""校验 Go 路由与 OpenAPI paths 一一对应，防止「代码有接口、契约没有」。"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ROUTES = ROOT / "objc-server/internal/httpapi/routes.go"
SPEC = ROOT / "contracts/openapi.yaml"

go_routes = set()
for line in ROUTES.read_text().splitlines():
    m = re.search(r'"(GET|POST|PUT|PATCH|DELETE) ([^"]+)"', line)
    if m:
        go_routes.add((m.group(1), m.group(2)))

spec_routes = set()
current = None
for line in SPEC.read_text().splitlines():
    m = re.match(r"^  (/[^:]+):", line)
    if m:
        current = m.group(1)
        continue
    m = re.match(r"^    (get|post|put|patch|delete):", line)
    if m and current:
        spec_routes.add((m.group(1).upper(), current))

missing = sorted(go_routes - spec_routes)
extra = sorted(spec_routes - go_routes)
if missing or extra:
    print("FAIL: Go 路由与 OpenAPI 不一致")
    for method, path in missing:
        print(f"  missing in OpenAPI: {method} {path}")
    for method, path in extra:
        print(f"  extra in OpenAPI:   {method} {path}")
    sys.exit(1)

print(f"OK: {len(go_routes)} 个路由与 OpenAPI 完全对应")
