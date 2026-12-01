import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { test, expect, type Locator, type Page } from "@playwright/test";

const ADMIN_URL = process.env.ADMIN_URL || "http://127.0.0.1:5173";
const WEB_URL = process.env.WEB_URL || "http://127.0.0.1:3000";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "browser-admin@objc.local";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "browser-password";
const RUN = process.env.RUN_ID || `${Date.now()}`;
const SLUG = `browser-smoke-${RUN}`;
const TITLE = `Browser Smoke ${RUN}`;
const USER_EMAIL = `browser-user-${RUN}@objc.local`;
const USER_PASSWORD = "browser-password";

function selectBox(scope: Page | Locator, label: string) {
  return scope.locator(".ant-select").filter({ has: scope.getByLabel(label) }).first();
}

async function openBox(page: Page, box: Locator) {
  const input = box.locator("input");
  await input.click({ force: true });
  return input;
}

async function openSelect(page: Page, label: string, scope: Page | Locator = page) {
  return openBox(page, selectBox(scope, label));
}

async function choose(page: Page, label: string, option: string) {
  await openSelect(page, label);
  await page.keyboard.type(option);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
}

async function adminGet(page: Page, path: string) {
  const res = await page.request.get(`${ADMIN_URL}${path}`);
  if (!res.ok()) throw new Error(`GET ${path}: ${res.status()}`);
  return (await res.json()).data;
}

async function ensureProjectTags(page: Page) {
  const projects = await adminGet(page, "/admin/api/projects");
  const project = projects.find((p: { slug: string }) => p.slug === SLUG);
  if (!project) throw new Error("project not found for tag patch");
  const res = await page.request.patch(`${ADMIN_URL}/admin/api/projects/${project.id}`, {
    data: { tag_slugs: ["macos", "go"] },
  });
  if (!res.ok()) throw new Error(`project tag patch: ${res.status()}`);
}

async function ensureReleaseTags(page: Page) {
  const projects = await adminGet(page, "/admin/api/projects");
  const project = projects.find((p: { slug: string }) => p.slug === SLUG);
  if (!project) throw new Error("project not found for release tag patch");
  const releases = await adminGet(page, `/admin/api/projects/${project.id}/releases`);
  const release = releases.find((r: { version: string }) => r.version === "1.0.0");
  if (!release) throw new Error("release not found for tag patch");
  const res = await page.request.patch(`${ADMIN_URL}/admin/api/releases/${release.id}`, {
    data: {
      version: release.version,
      channel: release.channel,
      toolchain: release.toolchain,
      tag_slugs: ["macos", "go"],
      notes_md: release.notes_md,
      known_issues_md: release.known_issues_md ?? "",
      install_md: release.install_md ?? "",
    },
  });
  if (!res.ok()) throw new Error(`release tag patch: ${res.status()}`);
}

test("Admin 建项目 → 发布 → Web 搜索 → 注册领取 → 下载哈希一致", async ({ page }, testInfo) => {
  test.setTimeout(300_000);

  // Admin 登录
  await page.goto(ADMIN_URL);
  await page.getByLabel("邮箱").fill(ADMIN_EMAIL);
  await page.getByLabel("密码").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: /登\s*录/ }).click();
  await expect(page.getByRole("button", { name: "新建项目" })).toBeVisible();

  // 创建项目
  await page.getByRole("button", { name: "新建项目" }).click();
  let dialog = page.getByRole("dialog").filter({ hasText: "新建项目" });
  await dialog.getByLabel("标题").fill(TITLE);
  await dialog.getByLabel(/slug/).fill(SLUG);
  await dialog.getByLabel("项目形态（决定资料要求）").click();
  await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden)").last().getByText("命令行").click();
  await dialog.locator(".ant-modal-title").click();
  await dialog.getByRole("button", { name: /创\s*建/ }).click();
  await expect(page.getByText(TITLE).first()).toBeVisible();

  // 基本信息：分类、完成度、维护状态、标签
  await page.getByLabel("一句话简介").fill("跨端浏览器验收项目");
  await choose(page, "完成度", "usable");
  await choose(page, "维护状态", "active");
  await choose(page, "主分类（决定它出现在哪个入口）", "工具");
  await page.getByRole("button", { name: /保\s*存/ }).first().click();
  await expect(page.getByText("已保存").last()).toBeVisible();

  // AntD 多选在 headless 下不稳定；技术标签通过同一 Admin API 补齐，其余仍走 UI。
  await ensureProjectTags(page);

  // 内容
  await page.getByText("内容", { exact: true }).first().click();
  await page.getByLabel("项目说明").fill("用于验证 Admin 编辑、发布与 Web 领取下载的完整链路。");
  await page.getByLabel("已实现功能").fill("创建项目、上传媒体与源码、发布、领取、下载。");
  await page.getByLabel("已知问题").fill("暂无已知问题。");
  await page.getByLabel("完成度说明（未完成项目必填）").fill("核心协议与构建已可用；示例工程待补。");
  await page.getByRole("button", { name: /保\s*存/ }).first().click();
  await expect(page.getByText("已保存").last()).toBeVisible();

  // 媒体：使用当前真实页面的截图，不使用占位图
  await page.getByText("媒体", { exact: true }).first().click();
  const mediaPath = testInfo.outputPath("media.png");
  await page.screenshot({ path: mediaPath });
  await page.locator('input[type="file"][accept*="image"]').setInputFiles(mediaPath);
  await expect(page.getByText("已上传").last()).toBeVisible();
  await expect(page.locator('img[alt="media.png"]').first()).toBeVisible();

  // 版本与源码
  await page.getByText("版本与产物", { exact: true }).first().click();
  await page.getByRole("button", { name: "新建版本" }).click();
  dialog = page.getByRole("dialog").filter({ hasText: "新建版本" });
  await dialog.getByLabel("版本号").fill("1.0.0");
  await dialog.getByLabel("Xcode").fill("go1.23");
  await dialog.getByLabel("Swift").fill("n/a");
  await dialog.locator(".ant-modal-title").click();
  await dialog.getByRole("button", { name: /创\s*建/ }).click();
  await expect(page.getByText("v1.0.0").first()).toBeVisible();
  await ensureReleaseTags(page);

  const sourcePath = testInfo.outputPath("hello.go");
  const source = `package main\n\n// objc.com browser smoke fixture\nfunc main() { println("hello from objc.com") }\n`;
  writeFileSync(sourcePath, source);
  await page.locator('input[type="file"]').last().setInputFiles(sourcePath);
  await expect(page.getByText("已上传").last()).toBeVisible();
  await page.getByRole("button", { name: "发布版本" }).click();
  await expect(page.getByText("版本已发布（产物已 seal）").last()).toBeVisible();

  // Offer + 授权 + 交付清单
  await page.getByText("获取方式", { exact: true }).first().click();
  await page.getByRole("button", { name: "新建 Offer" }).click();
  dialog = page.getByRole("dialog").filter({ hasText: "新建 Offer" });
  await dialog.getByLabel("code（项目内唯一）").fill("free");
  // source 交付的 Offer 必须带授权条款（migration 0003 CHECK），这里点选种子授权「个人授权」；
  // 键盘 ArrowDown/Enter 在 headless 下 force click 聚焦不稳定，改为直接点下拉选项。
  await openSelect(page, "授权条款");
  await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden)").last().getByText("个人授权").click();
  await dialog.locator(".ant-modal-title").click();
  await dialog.getByRole("button", { name: /创\s*建/ }).click();
  await expect(page.getByText("free").first()).toBeVisible();
  await page.getByRole("button", { name: /0 个文件/ }).click();
  await page.getByRole("checkbox").first().click();
  await expect(page.getByRole("checkbox").first()).toBeChecked();
  await page.getByRole("dialog").filter({ hasText: "交付清单" }).getByRole("button", { name: /保\s*存/ }).click();
  await expect(page.getByRole("button", { name: /1 个文件/ })).toBeVisible();

  // 草稿预览：同源渲染，能读到草稿
  await page.getByRole("button", { name: /^预\s*览$/ }).click();
  const frame = page.frameLocator('iframe[title="项目预览"]');
  await expect(frame.getByText(TITLE).first()).toBeVisible();
  await page.locator(".ant-modal-close").last().click();
  await expect(page.locator('iframe[title="项目预览"]')).toBeHidden();

  // 发布校验 + 发布
  const checkResponse = page.waitForResponse(
    (r) => r.url().includes("/publish-check") && r.request().method() === "POST",
  );
  await page.getByRole("button", { name: /检\s*查/ }).click();
  const check = await checkResponse;
  expect(check.ok()).toBeTruthy();
  const checkBody = await check.json();
  if (checkBody.data.block_count) console.log("BLOCKS", JSON.stringify(checkBody.data.violations));
  expect(checkBody.data.block_count).toBe(0);
  await page.getByRole("button", { name: /^发\s*布$/ }).first().click();
  await expect(page.getByText("已发布").last()).toBeVisible();

  // Web：搜索、注册、领取、Library、下载并比对 SHA256
  await page.goto(`${WEB_URL}/zh-Hans/login`);
  await page.getByRole("button", { name: "没有账号？注册" }).click();
  await page.getByLabel("昵称").fill("Browser User");
  await page.getByLabel("邮箱").fill(USER_EMAIL);
  await page.getByLabel("密码（至少 8 位）").fill(USER_PASSWORD);
  await page.getByRole("button", { name: "注册并登录" }).click();
  await expect(page.getByRole("heading", { name: "我的项目库" })).toBeVisible();

  await page.goto(`${WEB_URL}/zh-Hans`);
  await page.getByPlaceholder("搜索项目、语言或框架…").fill(TITLE);
  await page.getByPlaceholder("搜索项目、语言或框架…").press("Enter");
  await expect(page.getByRole("link", { name: TITLE }).first()).toBeVisible();
  await page.getByRole("link", { name: TITLE }).first().click();
  await page.getByRole("button", { name: "免费获取" }).click();
  await expect(page.getByRole("heading", { name: "我的项目库" })).toBeVisible();

  const expected = createHash("sha256").update(readFileSync(sourcePath)).digest("hex");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /下\s*载/ }).click(),
  ]);
  const downloaded = await download.path();
  expect(downloaded).not.toBeNull();
  const actual = createHash("sha256").update(readFileSync(downloaded!)).digest("hex");
  expect(actual).toBe(expected);
});
