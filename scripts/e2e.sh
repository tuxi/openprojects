#!/usr/bin/env bash
# 垂直切片端到端脚本：Admin 建项目 → 传图 → 建版本 → 传源码 → 配 Offer → 发布 → Web 发现 → 领取 → 真实下载
# 依赖：curl、python3、sha256sum（macOS 用 shasum -a 256）
set -euo pipefail

API="${API:-http://127.0.0.1:8080}"
ADMIN_EMAIL="${ADMIN_EMAIL:-admin@objc.local}"
ADMIN_PASSWORD="${ADMIN_PASSWORD:-admin12345}"
SLUG="${SLUG:-hello-cli}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

jget() { python3 -c "import sys,json;d=json.load(sys.stdin);print(eval('d'+sys.argv[1]))" "$1"; }
sha() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }
step() { printf '\n\033[1m== %s ==\033[0m\n' "$1"; }

step "0. 健康检查"
curl -fsS "$API/healthz" | jget "['data']['status']"

step "1. Admin 登录"
ADMIN_JAR="$WORK/admin.jar"
curl -fsS -c "$ADMIN_JAR" -X POST "$API/admin/api/auth/login" \
  -H 'content-type: application/json' \
  -d "{\"email\":\"$ADMIN_EMAIL\",\"password\":\"$ADMIN_PASSWORD\"}" | jget "['data']['role']"

step "2. 创建草稿项目"
PID=$(curl -fsS -b "$ADMIN_JAR" -X POST "$API/admin/api/projects" \
  -H 'content-type: application/json' \
  -d "{\"slug\":\"$SLUG\",\"title\":\"Hello CLI\",\"default_locale\":\"zh-Hans\",\"forms\":[\"cli\"]}" | jget "['data']['id']")
echo "project=$PID"

step "3. 填写内容与结构化属性（PATCH）"
curl -fsS -b "$ADMIN_JAR" -X PATCH "$API/admin/api/projects/$PID" \
  -H 'content-type: application/json' -d '{
    "maturity":"usable",
    "maintenance_status":"active",
    "development_method":"handwritten",
    "source_origin":"self_authored",
    "license_note":"无第三方依赖",
    "tag_slugs":["linux","go","tool"],
    "translations":[{"locale":"zh-Hans","title":"Hello CLI","tagline":"一个真实可运行的命令行小工具",
      "description_md":"这是垂直切片用的真实项目，源码可编译运行。",
      "what_works_md":"- 支持 --name 参数\n- 输出问候语",
      "known_issues_md":"暂无已知问题",
      "requirements_md":"Go 1.22+"}]
  }' | jget "['data']['status']"

step "4. 上传一张真实截图（两阶段）"
python3 - "$WORK/shot.png" <<'PY'
import base64,sys
png=base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==")
open(sys.argv[1],'wb').write(png)
PY
MSIZE=$(wc -c < "$WORK/shot.png" | tr -d ' ')
MSHA=$(sha "$WORK/shot.png")
MEDIA_PRE=$(curl -fsS -b "$ADMIN_JAR" -X POST "$API/admin/api/uploads/presign" -H 'content-type: application/json' \
  -d "{\"purpose\":\"media\",\"project_id\":\"$PID\",\"filename\":\"shot.png\",\"size\":$MSIZE,\"sha256\":\"$MSHA\",\"content_type\":\"image/png\"}")
MURL=$(echo "$MEDIA_PRE" | jget "['data']['upload_url']")
MUID=$(echo "$MEDIA_PRE" | jget "['data']['upload_id']")
curl -fsS -X PUT "$MURL" -H 'content-type: image/png' --data-binary "@$WORK/shot.png" -o /dev/null
curl -fsS -b "$ADMIN_JAR" -X POST "$API/admin/api/uploads/complete" -H 'content-type: application/json' \
  -d "{\"upload_id\":\"$MUID\",\"media_kind\":\"image\",\"media_purpose\":\"technical\",\"width\":1,\"height\":1,\"caption\":\"终端输出\"}" \
  | jget "['data']['type']"

step "5. 创建 Release（版本级技术规格）"
REL=$(curl -fsS -b "$ADMIN_JAR" -X POST "$API/admin/api/projects/$PID/releases" -H 'content-type: application/json' \
  -d '{"version":"1.0.0","channel":"stable","toolchain":{"go":"1.22.5","os":"linux/amd64"},
       "min_os_version":"linux","build_status":"passing","runtime_status":"running",
       "tag_slugs":["linux","go"],"notes_md":"首个版本：支持 --name"}' | jget "['data']['id']")
echo "release=$REL"

step "6. 上传真实源码包"
cat > "$WORK/main.go" <<'GO'
package main
import ("flag";"fmt")
func main(){ n:=flag.String("name","world","who"); flag.Parse(); fmt.Printf("hello, %s\n", *n) }
GO
tar -czf "$WORK/hello-cli.tar.gz" -C "$WORK" main.go
ASIZE=$(wc -c < "$WORK/hello-cli.tar.gz" | tr -d ' ')
ASHA=$(sha "$WORK/hello-cli.tar.gz")
UPRE=$(curl -fsS -b "$ADMIN_JAR" -X POST "$API/admin/api/uploads/presign" -H 'content-type: application/json' \
  -d "{\"purpose\":\"artifact\",\"project_id\":\"$PID\",\"filename\":\"hello-cli.tar.gz\",\"size\":$ASIZE,\"sha256\":\"$ASHA\",\"content_type\":\"application/gzip\"}")
AURL=$(echo "$UPRE" | jget "['data']['upload_url']")
AUID=$(echo "$UPRE" | jget "['data']['upload_id']")
curl -fsS -X PUT "$AURL" -H 'content-type: application/gzip' --data-binary "@$WORK/hello-cli.tar.gz" -o /dev/null
ART=$(curl -fsS -b "$ADMIN_JAR" -X POST "$API/admin/api/uploads/complete" -H 'content-type: application/json' \
  -d "{\"upload_id\":\"$AUID\",\"release_id\":\"$REL\",\"kind\":\"source\"}" | jget "['data']['id']")
echo "artifact=$ART"

step "7. 配置免费 Offer + 授权 + 交付清单"
OFFER=$(curl -fsS -b "$ADMIN_JAR" -X POST "$API/admin/api/projects/$PID/offers" -H 'content-type: application/json' \
  -d '{"code":"free","delivery_type":"source","access_policy":"login","grant_scope":"include_future",
       "license_id":"00000000-0000-0000-0000-000000000101","prices":[]}' | jget "['data']['id']")
curl -fsS -b "$ADMIN_JAR" -X PUT "$API/admin/api/offers/$OFFER/artifacts" -H 'content-type: application/json' \
  -d "{\"artifact_ids\":[\"$ART\"]}" | jget "['data'][0]"

step "8. 发布前校验（版本未发布时应被 PS-201 拦下）"
curl -fsS -b "$ADMIN_JAR" -X POST "$API/admin/api/projects/$PID/publish-check" | jget "['data']['block_count']"

step "9. 发布版本 → 再校验（应为 0）→ 发布项目"
curl -fsS -b "$ADMIN_JAR" -X POST "$API/admin/api/releases/$REL/publish" | jget "['data']['status']"
curl -fsS -b "$ADMIN_JAR" -X POST "$API/admin/api/projects/$PID/publish-check" | jget "['data']['block_count']"
curl -fsS -b "$ADMIN_JAR" -X POST "$API/admin/api/projects/$PID/publish" | jget "['data']['status']"

step "10. Web 端发现与详情"
curl -fsS "$API/api/v1/projects?locale=zh-Hans" | jget "['meta']['total']"
curl -fsS "$API/api/v1/projects/$SLUG?locale=zh-Hans" | jget "['data']['releases'][0]['version']"
curl -fsS "$API/api/v1/projects/$SLUG?locale=zh-Hans" | jget "['data']['media'][0]['purpose']"

step "11. 用户注册并领取"
USER_JAR="$WORK/user.jar"
curl -fsS -c "$USER_JAR" -X POST "$API/api/v1/auth/register" -H 'content-type: application/json' \
  -d "{\"email\":\"reader-$RANDOM@objc.local\",\"password\":\"password123\",\"display_name\":\"Reader\"}" >/dev/null
curl -fsS -b "$USER_JAR" -X POST "$API/api/v1/entitlements" -H 'content-type: application/json' \
  -d "{\"offer_id\":\"$OFFER\"}" | jget "['data']['artifact_count']"
curl -fsS -b "$USER_JAR" "$API/api/v1/library?locale=zh-Hans" | jget "['data'][0]['entitlement']['status']"

step "12. 真实下载并校验哈希"
DL=$(curl -fsS -b "$USER_JAR" -X POST "$API/api/v1/downloads" -H 'content-type: application/json' \
  -d "{\"artifact_id\":\"$ART\"}")
DURL=$(echo "$DL" | jget "['data']['url']")
curl -fsS "$DURL" -o "$WORK/downloaded.tar.gz"
LOCAL_SHA=$(sha "$WORK/downloaded.tar.gz")
echo "declared=$ASHA"
echo "downloaded=$LOCAL_SHA"
[ "$ASHA" = "$LOCAL_SHA" ] || { echo "HASH MISMATCH"; exit 1; }
tar -tzf "$WORK/downloaded.tar.gz"

step "完成：垂直切片通过"
