#!/usr/bin/env python3
"""为 UI 评审造 4 个形态不同的演示项目（真实上传到 MinIO，走完整发布链路）。

用法：python3 scripts/seed-demo.py
前置：服务端在 :8080 运行，MinIO 可用，管理员账号为 admin@objc.local / admin12345
"""
import hashlib
import io
import json
import os
import sys
import tarfile
import urllib.error
import urllib.request
import http.cookiejar

from PIL import Image, ImageDraw, ImageFont

API = os.environ.get("API", "http://127.0.0.1:8080")
EMAIL = os.environ.get("ADMIN_EMAIL", "admin@objc.local")
PASSWORD = os.environ.get("ADMIN_PASSWORD", "admin12345")

CAT = {
    "games": "00000000-0000-0000-0000-000000000301",
    "apps": "00000000-0000-0000-0000-000000000302",
    "tools": "00000000-0000-0000-0000-000000000303",
    "libraries": "00000000-0000-0000-0000-000000000304",
    "templates": "00000000-0000-0000-0000-000000000305",
}
LIC_STD = "00000000-0000-0000-0000-000000000101"

cj = http.cookiejar.CookieJar()
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))


def call(method, path, body=None, raw=False):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(API + path, data, {"content-type": "application/json"}, method=method)
    try:
        with opener.open(req) as r:
            if r.status == 204:
                return None
            payload = r.read()
            return payload if raw else json.loads(payload)["data"]
    except urllib.error.HTTPError as e:
        detail = e.read().decode()[:300]
        raise SystemExit(f"{method} {path} -> {e.code}: {detail}")


def font(size):
    for path in ("/System/Library/Fonts/PingFang.ttc", "/System/Library/Fonts/Hiragino Sans GB.ttc"):
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            continue
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def shot(style: str, title: str, path: str, variant: int = 0):
    W, H = 1200, 750
    if style == "terminal":
        im = Image.new("RGB", (W, H), "#f1efe8")
        d = ImageDraw.Draw(im)
        d.rectangle([70, 60, W - 70, H - 90], fill="#1b1a17")
        d.rectangle([70, 60, W - 70, 112], fill="#2e2c28")
        for i, c in enumerate(["#e24b4a", "#ef9f27", "#639922"]):
            d.ellipse([94 + i * 26, 78, 108 + i * 26, 92], fill=c)
        d.text((96, 84), "hello-cli — zsh", fill="#8b8579", font=font(16))
        lines = [
            ("$ hello-cli --name objc.com", "#9fe1cb"),
            ("hello, objc.com", "#f7f6f3"),
            ("", "#000"),
            ("$ hello-cli --help", "#9fe1cb"),
            ("  --name string   要问候的对象 (default \"world\")", "#8b8579"),
            ("  --repeat int    重复次数 (default 1)", "#8b8579"),
            ("", "#000"),
            ("$ go build -trimpath -o hello-cli ./cmd/hello", "#9fe1cb"),
            ("built in 0.42s", "#8b8579"),
        ]
        if variant:
            lines = lines[:4]
        y = 140
        for text, color in lines:
            if text:
                d.text((100, y), text, fill=color, font=font(20))
            y += 34
        d.text((100, H - 150), f"# {title}", fill="#5b564d", font=font(16))
    elif style == "game":
        im = Image.new("RGB", (W, H), "#141a2e")
        d = ImageDraw.Draw(im)
        for i in range(0, H, 40):
            d.line([(0, i), (W, i)], fill="#1b2540", width=1)
        for i in range(0, W, 40):
            d.line([(i, 0), (i, H)], fill="#1b2540", width=1)
        for x, y, w, h, c in [
            (120, 430, 160, 90, "#3f6fd8"), (330, 380, 120, 140, "#639922"),
            (500, 470, 200, 60, "#d98b3f"), (760, 330, 140, 170, "#8b5cf6"),
        ]:
            d.rectangle([x, y, x + w, y + h], fill=c)
            d.rectangle([x, y, x + w, y + 8], fill="#ffffff33")
        d.ellipse([600, 250, 660, 310], fill="#f2e5b6")
        d.rectangle([0, 0, W, 70], fill="#0d1220")
        d.text((28, 24), f"PIXEL DASH   LV.{7 + variant:02d}", fill="#f2e5b6", font=font(22))
        d.text((W - 250, 24), "SCORE 0012400", fill="#9fe1cb", font=font(20))
        d.text((28, H - 60), f"生命 ♥♥♥   关卡 {7 + variant}/12   用时 0{variant + 3}:41", fill="#c9d4f0", font=font(18))
    elif style == "app":
        im = Image.new("RGB", (W, H), "#eceae3")
        d = ImageDraw.Draw(im)
        d.rectangle([60, 50, W - 60, H - 60], fill="#ffffff", outline="#dcd8cf")
        d.rectangle([60, 50, 320, H - 60], fill="#f7f6f3")
        d.rectangle([60, 50, W - 60, 106], fill="#ffffff", outline="#e6e3dc")
        d.text((80, 68), "JSON Lens", fill="#1b1a17", font=font(22))
        d.text((1010, 68), "⌘K", fill="#8b8579", font=font(18))
        active = variant % 4
        for i, item in enumerate(["结构树", "字段统计", "类型推断", "导出 Schema"]):
            d.rectangle([80, 130 + i * 52, 300, 170 + i * 52], fill="#eaf3de" if i == active else "#f7f6f3")
            d.text((96, 142 + i * 52), item, fill="#3b6d11" if i == active else "#5b564d", font=font(18))
        d.text((350, 132), "data.json · 1,204 个节点", fill="#5b564d", font=font(18))
        rows = [("{", "开括号", 1), ('  "users": [', "数组", 2), ('    {"id": 1, "name": "A"}', "对象", 3),
                ('    {"id": 2, "name": "B"}', "对象", 3), ("  ],", "闭合", 2),
                ('  "total": 2', "数字", 2), ("}", "闭括号", 1)]
        y = 180
        for text, kind, depth in rows:
            d.text((350 + depth * 18, y), text, fill="#1b1a17", font=font(18))
            d.text((900, y), kind, fill="#8b8579", font=font(16))
            y += 34
    else:  # archive
        im = Image.new("RGB", (W, H), "#e8e2d4")
        d = ImageDraw.Draw(im)
        d.rectangle([90, 90, W - 90, H - 90], fill="#f5f1e6", outline="#cfc6b0")
        d.text((130, 120), "LEGACY NOTES  ·  2013", fill="#5b564d", font=font(24))
        d.line([(130, 160), (W - 130, 160)], fill="#cfc6b0")
        for i in range(9):
            d.line([(130, 200 + i * 44), (W - 200 - i % 3 * 90, 200 + i * 44)], fill="#b9ae95", width=6)
        d.rectangle([130, H - 210, W - 130, H - 150], fill="#efe8d6")
        d.text((150, H - 195), "原环境：iOS 7 / Xcode 5.0 · 已停止维护", fill="#8a7f66", font=font(18))
    im.save(path)


def upload(pid: str, path: str, purpose: str, kind: str, extra: dict):
    data = open(path, "rb").read()
    sha = hashlib.sha256(data).hexdigest()
    pre = call("POST", "/admin/api/uploads/presign", {
        "purpose": purpose, "project_id": pid, "filename": os.path.basename(path),
        "size": len(data), "sha256": sha, "content_type": "image/png",
    })
    opener.open(urllib.request.Request(pre["upload_url"], data, {"content-type": "image/png"}, method="PUT")).read()
    body = {"upload_id": pre["upload_id"], **extra}
    if purpose == "media":
        body.update({"media_kind": kind, "media_purpose": extra.pop("media_purpose")})
    return call("POST", "/admin/api/uploads/complete", body)


def tarball(name: str) -> str:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tf:
        content = f"# {name}\n\nA real demo project used to evaluate the objc.com UI.\n".encode()
        info = tarfile.TarInfo("README.md")
        info.size = len(content)
        tf.addfile(info, io.BytesIO(content))
    path = f"/tmp/{name}.tar.gz"
    open(path, "wb").write(buf.getvalue())
    return path


PROJECTS = [
    {
        "slug": "hello-cli", "title": "Hello CLI", "form": "cli", "cat": "tools",
        "tagline": "一个 60 行的 Go 命令行工具，演示参数解析与构建",
        "desc": "用于验证发布链路的最小真实项目：单文件、无第三方依赖、可 go build。",
        "works": "- `--name` 自定义问候对象\n- `--repeat` 重复次数\n- `--help` 输出用法",
        "issues": "暂无已知问题",
        "tags": ["linux", "go", "tool"], "rtags": ["linux", "go"],
        "style": "terminal", "purpose": "technical", "maturity": "usable", "maint": "active",
        "caption": "终端输出示意（演示数据，非真实运行截图）",
        "shots": 1, "version": "1.0.0", "toolchain": {"go": "1.22.5", "os": "linux/amd64"},
        "build": "passing", "runtime": "running", "offer": True,
    },
    {
        "slug": "pixel-dash", "title": "Pixel Dash", "form": "game", "cat": "games",
        "tagline": "横版跑酷小游戏，12 关，支持键盘与手柄",
        "desc": "完整可玩的横版跑酷：包含关卡编辑、分数统计与本地存档。",
        "works": "- 12 个手工关卡\n- 键盘 / 手柄操作\n- 本地最高分记录",
        "issues": "第 11 关在 120Hz 屏幕上偶发掉帧",
        "tags": ["macos", "swift", "swiftui", "game"], "rtags": ["macos", "swift"],
        "style": "game", "purpose": "concept", "maturity": "prototype", "maint": "active",
        "caption": "关卡概念示意（演示数据，非真实运行截图）",
        "completion": "已有 7 个可玩关卡与基础操作，缺音效、结算界面与存档。",
        "shots": 3, "version": "0.9.3", "toolchain": {"xcode": "26.1", "swift": "6.2", "min_os": "14.0"},
        "build": "passing", "runtime": "running", "offer": True,
    },
    {
        "slug": "json-lens", "title": "JSON Lens", "form": "gui_app", "cat": "apps",
        "tagline": "macOS 上的 JSON 结构浏览与 Schema 导出工具",
        "desc": "把大体积 JSON 变成可折叠的结构树，支持字段统计、类型推断与 Schema 导出。",
        "works": "- 结构树浏览（百万节点）\n- 字段出现频率统计\n- 导出 JSON Schema",
        "issues": "超大文件（>200MB）首次解析需要 10 秒左右",
        "tags": ["macos", "swift", "swiftui", "tool"], "rtags": ["macos", "swift", "swiftui"],
        "style": "app", "purpose": "concept", "maturity": "prototype", "maint": "low_activity",
        "caption": "界面概念示意（演示数据，非真实运行截图）",
        "completion": "结构树与类型推断可用，字段统计与 Schema 导出仅完成原型。",
        "shots": 2, "version": "1.2.0", "toolchain": {"xcode": "26.1", "swift": "6.2", "min_os": "15.0"},
        "build": "passing", "runtime": "partial", "offer": True,
    },
    {
        "slug": "legacy-notes", "title": "Legacy Notes", "form": "historical", "cat": "apps",
        "tagline": "2013 年的 iOS 备忘录应用，源码完整但已无法在新环境编译",
        "desc": "用于验证历史项目展示：保留原始截图、原环境说明与已知不可用清单。",
        "works": "- 列表 / 编辑 / 搜索\n- iCloud 同步（旧 API）",
        "issues": "依赖已下架的第三方库；只能在 Xcode 5 / iOS 7 SDK 下编译",
        "tags": ["ios", "objective-c"], "rtags": ["ios", "objective-c"],
        "style": "archive", "purpose": "historical", "maturity": "usable", "maint": "unmaintained",
        "caption": "历史界面复原示意（非原始截图）",
        "shots": 1, "version": "1.0.0", "toolchain": {"xcode": "5.0", "sdk": "ios7.0"},
        "build": "failing", "runtime": "not_running", "offer": False,
    },
]


def main():
    call("POST", "/admin/api/auth/login", {"email": EMAIL, "password": PASSWORD})
    existing = {p["slug"] for p in call("GET", "/admin/api/projects")}

    ids = {p["slug"]: p["id"] for p in call("GET", "/admin/api/projects")}

    for spec in PROJECTS:
        slug = spec["slug"]
        if slug in ids:
            pid = ids[slug]
            print(f"resume {slug}")
        else:
            pid = call("POST", "/admin/api/projects", {
                "slug": slug, "title": spec["title"], "default_locale": "zh-Hans",
                "forms": [spec["form"]], "primary_category_id": CAT[spec["cat"]],
            })["id"]

        call("PATCH", f"/admin/api/projects/{pid}", {
            "maturity": spec["maturity"],
            "maintenance_status": spec["maint"],
            "development_method": "handwritten",
            "source_origin": "self_authored",
            "tag_slugs": spec["tags"],
            "translations": [{
                "locale": "zh-Hans", "title": spec["title"], "tagline": spec["tagline"],
                "description_md": spec["desc"], "what_works_md": spec["works"],
                "known_issues_md": spec["issues"], "requirements_md": "见版本技术规格",
                "completion_note_md": spec.get("completion", ""),
            }],
        })

        media = call("GET", f"/admin/api/projects/{pid}/media")
        for i in range(len(media), spec["shots"]):
            png = f"/tmp/{slug}-{i}.png"
            shot(spec["style"], spec["title"], png, variant=i)
            upload(pid, png, "media", "image", {
                "media_purpose": spec["purpose"], "width": 1200, "height": 750,
                "caption": spec["caption"] if i == 0 else f"{spec['caption']}（{i + 1}）",
            })

        releases = call("GET", f"/admin/api/projects/{pid}/releases")
        if spec["offer"] and not releases:
            rel = call("POST", f"/admin/api/projects/{pid}/releases", {
                "version": spec["version"], "channel": "stable", "toolchain": spec["toolchain"],
                "build_status": spec["build"], "runtime_status": spec["runtime"],
                "tag_slugs": spec["rtags"], "notes_md": f"首个公开版本 {spec['version']}",
            })["id"]

            art = upload(pid, tarball(slug), "artifact", "source", {"release_id": rel, "kind": "source"})["id"]
            offer = call("POST", f"/admin/api/projects/{pid}/offers", {
                "code": "free", "delivery_type": "source", "access_policy": "login",
                "grant_scope": "include_future", "license_id": LIC_STD, "prices": [],
            })["id"]
            call("PUT", f"/admin/api/offers/{offer}/artifacts", {"artifact_ids": [art]})
            call("POST", f"/admin/api/releases/{rel}/publish")

        try:
            call("POST", f"/admin/api/projects/{pid}/publish")
            print(f"published {slug}")
        except SystemExit as e:
            print(f"blocked {slug}: {str(e)[:160]}")


if __name__ == "__main__":
    sys.exit(main())
