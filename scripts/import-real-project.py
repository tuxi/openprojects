#!/usr/bin/env python3
"""
把 ClientToolProtocol（真实 Swift 包）灌入 objc.com，用于垂直切片验收。

真实资料：
  - 源码包：git archive HEAD 生成的 tar.gz（未修改）
  - 构建证据：swift build 的实际终端日志（渲染成图，caption 注明来源）
  - 验证记录：kind=build、result=pass，environment 记录真实工具链

用法：API=http://127.0.0.1:18080 python3 scripts/import-real-project.py
"""
import hashlib
import json
import re
import os
import subprocess
import sys
import urllib.request
import http.cookiejar

API = os.environ.get("API", "http://127.0.0.1:18080")
REPO = os.environ.get("REPO", "/Users/xiaoyuan/Documents/work/git/ClientToolProtocol")
SLUG = "client-tool-protocol"

cj = http.cookiejar.CookieJar()
op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))


def call(method, path, body=None, raw=None, ctype="application/json"):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    req = urllib.request.Request(API + path, data=data, method=method)
    if data is not None:
        req.add_header("content-type", ctype)
    with op.open(req) as r:
        return json.load(r)["data"] if r.length != 0 else None


def upload(project_id, path, purpose, extra):
    blob = open(path, "rb").read()
    sha = hashlib.sha256(blob).hexdigest()
    pre = call("POST", "/admin/api/uploads/presign", {
        "purpose": purpose, "project_id": project_id,
        "filename": os.path.basename(path), "size": len(blob), "sha256": sha,
        "content_type": "image/png" if path.endswith(".png") else "application/gzip",
    })
    put = urllib.request.Request(pre["upload_url"], data=blob, method="PUT")
    put.add_header("content-type", "image/png" if path.endswith(".png") else "application/gzip")
    op.open(put).read()
    return call("POST", "/admin/api/uploads/complete", {"upload_id": pre["upload_id"], **extra})


def main():
    call("POST", "/admin/api/auth/login", {"email": "admin@objc.local", "password": "admin12345"})

    cats = {c["slug"]: c["id"] for c in call("GET", "/admin/api/taxonomy?locale=zh-Hans")["categories"]}
    # offers.license_id 指向 licenses.id，不是 license_versions.id
    licenses = {l["code"]: l["license_id"] for l in call("GET", "/admin/api/licenses")}

    existing = {p["slug"]: p["id"] for p in call("GET", "/admin/api/projects")}
    if SLUG in existing:
        pid = existing[SLUG]
        print("resume", SLUG)
    else:
        pid = call("POST", "/admin/api/projects", {
            "slug": SLUG, "title": "ClientToolProtocol", "default_locale": "zh-Hans",
            "forms": ["library"], "primary_category_id": cats["libraries"],
        })["id"]
        print("created", pid)

    call("PATCH", f"/admin/api/projects/{pid}", {
        "maturity": "usable",
        "maintenance_status": "active",
        "development_method": "handwritten",
        "source_origin": "self_authored",
        "primary_category_id": cats["libraries"],
        "forms": ["library"],
        "tag_slugs": ["macos", "swift", "swiftui"],
        "translations": [{
            "locale": "zh-Hans",
            "title": "ClientToolProtocol",
            "tagline": "客户端工具协议：把工具调用抽象成可测试的 Swift 协议层",
            "description_md": (
                "ClientToolProtocol 是一个 Swift Package，定义客户端工具的调用协议与消息模型。\n"
                "它把「工具声明、调用参数、执行结果」抽象为协议，便于在 iOS / macOS 客户端里"
                "接入本地或远端工具，而不必把工具实现绑死在某个 UI 层。"
            ),
            "what_works_md": (
                "- 协议与消息类型可独立编译为 Swift Package\n"
                "- 支持 iOS 18 / macOS 15 及以上\n"
                "- 在 macOS 27.2 + Swift 6.4.2 实机 swift build 通过（见构建记录）"
            ),
            "known_issues_md": (
                "- 作为纯协议层，仓库内没有可运行 Demo，也没有 UI 截图\n"
                "- 未在 iOS 真机验证；本次构建证据只覆盖 macOS arm64 的 swift build"
            ),
            "requirements_md": "Swift 6.1+ / Xcode 16+；本次验证环境为 Xcode 27.2 + Swift 6.4.2",
            "completion_note_md": "协议层与构建可用；缺示例工程与测试覆盖统计。",
        }],
    })

    # 媒体：真实构建日志
    media = call("GET", f"/admin/api/projects/{pid}/media")
    if not media:
        upload(pid, "/tmp/ctp-build.png", "media", {
            "media_kind": "image", "media_purpose": "technical", "width": 1600, "height": 900,
            "caption": "swift build --disable-sandbox 终端输出（2026-12-01 实机执行，日志未编辑）",
        })
        print("media uploaded")

    releases = call("GET", f"/admin/api/projects/{pid}/releases")
    if not releases:
        rel = call("POST", f"/admin/api/projects/{pid}/releases", {
            "version": "1.0.0",
            "channel": "stable",
            "toolchain": {"swift": "6.4.2", "xcode": "27.2", "os": "macOS 27.2"},
            "min_os_version": "macOS 15 / iOS 18",
            "build_status": "passing",
            "runtime_status": "unknown",
            "tag_slugs": ["macos", "swift", "swiftui"],
            "notes_md": "首个公开版本。纯协议层，无可执行 Demo。",
            "known_issues_md": "未做 iOS 真机验证；未提供示例工程。",
        })["id"]
        print("release", rel)

        art = upload(pid, "/tmp/ctp-source.tar.gz", "artifact", {
            "release_id": rel, "kind": "source",
        })["id"]
        print("artifact", art)

        entry = subprocess.run(
            ["git", "-C", REPO, "log", "-1", "--format=%H %ad", "--date=iso"],
            capture_output=True, text=True).stdout.strip()
        build_log = open("/tmp/ctp-build.log", "rb").read()
        duration_match = re.search(rb"Build complete! \(([^)]+)\)", build_log)
        duration = duration_match.group(1).decode() if duration_match else "见日志"
        call("POST", f"/admin/api/releases/{rel}/verifications", {
            "kind": "build",
            "result": "pass",
            "artifact_id": art,
            "environment": {"os": "macOS 27.2.1", "arch": "arm64", "swift": "6.4.2", "xcode": "27.2"},
            "scope": {"target": "ClientToolProtocol", "command": "swift build --disable-sandbox"},
            "evidence": {
                "command": "swift build --disable-sandbox",
                "duration": duration,
                "log_sha256": hashlib.sha256(build_log).hexdigest(),
                "git_commit": entry,
            },
        })
        print("verification recorded")

        offer = call("POST", f"/admin/api/projects/{pid}/offers", {
            "code": "free", "delivery_type": "source", "access_policy": "login",
            "grant_scope": "include_future", "license_id": licenses["oss-mit"], "prices": [],
        })["id"]
        call("PUT", f"/admin/api/offers/{offer}/artifacts", {"artifact_ids": [art]})
        print("offer", offer)

        call("POST", f"/admin/api/releases/{rel}/publish")
        print("release published")

    check = call("POST", f"/admin/api/projects/{pid}/publish-check")
    print("blocks", check["block_count"], "warns", check["warn_count"])
    for v in check["violations"]:
        print("  ", v["code"], v["severity"], v["message"])

    if check["block_count"] == 0:
        call("POST", f"/admin/api/projects/{pid}/publish")
        print("project published")
    else:
        print("NOT published: fix blocks first")
        sys.exit(1)


if __name__ == "__main__":
    main()
