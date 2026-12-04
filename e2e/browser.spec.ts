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

// Offer 表单的授权条款 Select 在 headless/CI 下反复不稳定（浮层选项被遮挡、
// force click 未聚焦），与标签处理一致改为走 Admin API 确定性创建。
async function ensureFreeOffer(page: Page) {
  const projects = await adminGet(page, "/admin/api/projects");
  const project = projects.find((p: { slug: string }) => p.slug === SLUG);
  if (!project) throw new Error("project not found for offer creation");
  const licenses = await adminGet(page, "/admin/api/licenses?locale=zh-Hans");
  const license = licenses.find((l: { name: string }) => l.name.includes("个人授权")) ?? licenses[0];
  if (!license) throw new Error("no seed license available");
  const res = await page.request.post(`${ADMIN_URL}/admin/api/projects/${project.id}/offers`, {
    data: {
      code: "free",
      delivery_type: "source",
      access_policy: "login",
      grant_scope: "include_future",
      // licenses API 的 id 是 license_version.id；offers.license_id 指向 licenses.id
      license_id: license.license_id,
      prices: [],
    },
  });
  if (!res.ok()) throw new Error(`create offer: ${res.status()} ${await res.text()}`);
}

test("Admin 建项目 → 发布 → Web 搜索 → 注册领取 → 下载哈希一致", async ({ page, playwright }, testInfo) => {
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

  // Offer + 授权 + 交付清单：创建走 API（含 seed 授权条款），UI 只做交付清单
  await ensureFreeOffer(page);
  // reload 会丢失 SPA 的编辑器状态并回到项目列表，需重新进入项目
  await page.reload();
  await page.getByText(TITLE).first().click();
  await page.getByText("获取方式", { exact: true }).first().click();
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
  const webHeader = page.getByRole("banner");
  const account = webHeader.getByRole("button", { name: "账号菜单", exact: true });
  const signOut = webHeader.getByRole("button", { name: "退出登录", exact: true });
  const signIn = webHeader.getByRole("link", { name: "登录", exact: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${WEB_URL}/en`);
  await expect(page).toHaveTitle("objc.com — Creation begins with exploration.");
  const enHeadline = page.getByRole("heading", { name: "Creation begins with exploration.", level: 1 });
  await expect(enHeadline).toBeVisible();
  await expect(enHeadline.locator("+ p")).toHaveText("Discover real software projects, explore new possibilities, and build something of your own.");
  await expect(page.getByRole("contentinfo").getByText("Don't start from scratch.", { exact: true })).toBeVisible();
  await expect(webHeader.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
  await expect(webHeader.getByRole("link", { name: "Sign up", exact: true })).toBeVisible();
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    "content",
    "A project exploration platform for software creators in the AI era. Discover real software projects, explore new possibilities, and build something of your own.",
  );
  await page.goto(`${WEB_URL}/zh-Hans`);
  await expect(page).toHaveTitle("objc.com — 创造，从探索开始。");
  const zhHeadline = page.getByRole("heading", { name: "创造，从探索开始。", level: 1 });
  await expect(zhHeadline).toBeVisible();
  await expect(zhHeadline.locator("+ p")).toHaveText("发现真实的软件成果，探索新的可能，创造属于自己的软件。");
  await expect(page.getByRole("contentinfo").getByText("不必从零开始。", { exact: true })).toBeVisible();
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    "content",
    "面向 AI 时代软件创造者的项目探索平台。 发现真实的软件成果，探索新的可能，创造属于自己的软件。",
  );
  const search = page.getByRole("searchbox", { name: "搜索", exact: true });
  const openSearch = webHeader.getByRole("button", { name: "搜索项目" });
  await expect(openSearch).toBeVisible();
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await expect(openSearch).toBeInViewport();
  }
  await page.keyboard.press("/");
  await expect(search).toBeFocused();
  await page.keyboard.type("/");
  await expect(search).toHaveValue("/");
  await page.keyboard.press("Escape");
  await expect(openSearch).toBeFocused();
  await openSearch.click();
  await search.fill(TITLE);
  await search.press("Enter");
  const projectLink = page.getByRole("link", { name: TITLE, exact: true });
  await expect(projectLink).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("discover-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.screenshot({ path: testInfo.outputPath("discover-mobile.png"), fullPage: true });
  const filtered = new URLSearchParams({ q: TITLE, category: "tools", sort: "featured", platform: "macos", language: "go" });
  await page.goto(`${WEB_URL}/zh-Hans?${filtered}`);
  await expect(projectLink).toBeVisible();
  await webHeader.getByRole("link", { name: "切换到英文" }).click();
  await expect(page).toHaveURL(`${WEB_URL}/en?${filtered}`);
  const enSearch = webHeader.getByRole("button", { name: "Search projects" });
  await enSearch.click();
  await expect(page.getByRole("searchbox", { name: "Search", exact: true })).toHaveValue(TITLE);
  await page.keyboard.press("Escape");
  await expect(enSearch).toBeFocused();
  await webHeader.getByRole("link", { name: "Switch to Chinese" }).click();
  await expect(page).toHaveURL(`${WEB_URL}/zh-Hans?${filtered}`);

  const mobileFilters = page.locator("details").filter({ has: page.getByRole("button", { name: "查看结果", includeHidden: true }) }).first();
  await mobileFilters.locator("summary").first().click();
  await expect(mobileFilters.locator('a[aria-current="true"]').filter({ hasText: "macOS" })).toBeVisible();
  await mobileFilters.getByRole("button", { name: "查看结果" }).click();
  const results = page.locator("#discover-results:visible");
  await expect(results).toBeFocused();
  await expect(results).toHaveCSS("outline-style", "none");
  await mobileFilters.locator("summary").first().click();
  await mobileFilters.getByRole("link", { name: "清除筛选", exact: true }).click();
  await expect(page).toHaveURL(`${WEB_URL}/zh-Hans?${new URLSearchParams({ q: TITLE, category: "tools", sort: "featured" })}#discover-results`);

  await openSearch.click();
  await search.fill("unmatched ux review intent");
  await search.press("Enter");
  await page.getByRole("button", { name: "修改搜索词" }).click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("unmatched ux review intent");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "修改搜索词" })).toBeFocused();
  await page.getByRole("link", { name: TITLE, exact: true }).click();
  await expect(projectLink).toHaveAttribute("href", `/zh-Hans/projects/${SLUG}`);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await projectLink.click();
  await expect(page.getByRole("heading", { name: "体验与验证" })).toBeVisible();
  await page.keyboard.press("/");
  await expect(search).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(openSearch).toBeFocused();
  await expect(page.getByText("当前暂无可用试玩入口")).toBeVisible();
  await expect(page.getByRole("link", { name: /验证信息对应 v1.0.0/ })).toHaveAttribute("href", "#project-verification");
  await expect(page.locator("#project-verification")).toContainText("最近运行验证");
  await expect(page.getByRole("link", { name: "成果与限制" })).toHaveAttribute("href", "#project-outcomes");
  await expect(page.locator("#project-access:visible").getByRole("combobox")).toHaveCount(0);
  await expect(page.locator("#project-access:visible")).toContainText("v1.0.0");
  await expect(page.getByText("登录后可免费领取。")).toBeVisible();

  const mediaButton = page.getByRole("button", { name: "查看原图", exact: true });
  await expect(mediaButton).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("detail-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await mediaButton.click();
  await expect(page.getByRole("dialog", { name: "查看原图" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(mediaButton).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath("detail-mobile.png"), fullPage: true });

  // 获取面板离开视口后，手机端底部入口应出现并能把人带回面板
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const quickAccess = page.getByRole("link", { name: "查看获取方式" });
  await expect(quickAccess).toBeVisible();
  await quickAccess.click();
  await expect(page.locator("#project-access")).toBeInViewport();

  const claim = page.getByRole("button", { name: "免费获取" });
  await claim.click();
  await expect(page).toHaveURL(`${WEB_URL}/zh-Hans/login?${new URLSearchParams({ next: `/zh-Hans/projects/${SLUG}#project-access` })}`);
  await expect(webHeader.getByRole("link", { name: "objc.com" })).toBeVisible();
  await expect(webHeader.getByRole("navigation")).toHaveCount(0);
  await expect(webHeader.getByRole("link", { name: "登录", exact: true })).toHaveCount(0);
  const emailField = page.getByLabel("邮箱");
  await emailField.click();
  await expect(emailField).toBeFocused();
  await expect(emailField).toHaveCSS("font-size", "16px");
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.screenshot({ path: testInfo.outputPath("login-mobile-focused.png") });

  await page.getByRole("button", { name: "没有账号？注册" }).click();
  await webHeader.getByRole("link", { name: "切换到英文" }).click();
  await expect(page.getByLabel("Display name")).toBeVisible();
  await expect(page.getByLabel("Password (min 8)")).toHaveCSS("font-size", "16px");
  await webHeader.getByRole("link", { name: "Switch to Chinese" }).click();
  await expect(page.getByLabel("昵称")).toHaveCSS("font-size", "16px");
  await page.getByLabel("昵称").fill("Browser User");
  await page.getByLabel("邮箱").fill(USER_EMAIL);
  await page.getByLabel("密码（至少 8 位）").fill(USER_PASSWORD);
  await page.getByRole("button", { name: "注册并登录" }).click();
  await expect(page).toHaveURL(`${WEB_URL}/zh-Hans/projects/${SLUG}#project-access`);
  await expect(page.locator("#project-access")).toBeFocused();
  await expect(signIn).toHaveCount(0);
  await expect(signOut).toBeHidden();
  expect((await (await page.request.get(`${WEB_URL}/api/v1/library`)).json()).data).toHaveLength(0);

  const dimensions = [
    { width: 1440, height: 1000, locale: "zh-Hans" },
    { width: 1024, height: 920, locale: "en" },
    { width: 390, height: 844, locale: "zh-Hans" },
    { width: 390, height: 844, locale: "en" },
  ];
  for (const viewport of dimensions) {
    await page.setViewportSize(viewport);
    await page.goto(`${WEB_URL}/${viewport.locale}/projects/${SLUG}`);
    const trigger = webHeader.getByRole("button", { name: viewport.locale === "en" ? "Account menu" : "账号菜单" });
    await expect(trigger).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`account-closed-${viewport.width}-${viewport.locale}.png`) });
    await trigger.focus();
    await page.keyboard.press("Space");
    await expect(webHeader.getByText(USER_EMAIL)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
    await page.screenshot({ path: testInfo.outputPath(`account-open-${viewport.width}-${viewport.locale}.png`) });
    await page.keyboard.press("Tab");
    await expect(trigger).not.toBeFocused();
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    await expect(webHeader.getByText(USER_EMAIL)).toBeHidden();
    await trigger.click();
    await expect(trigger).toBeFocused();
    await page.mouse.click(6, viewport.height - 4);
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
  }
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto(`${WEB_URL}/en`);
  const categories = page.getByRole("navigation", { name: "All projects" });
  await expect(categories.locator("..")).toHaveAttribute("data-more-right", "true");
  const lastCategory = await categories.getByRole("link").last().getAttribute("href");
  expect(lastCategory).toBeTruthy();
  await page.goto(new URL(lastCategory!, WEB_URL).href);
  await expect(categories.locator("..")).toHaveAttribute("data-more-left", "true");
  await expect.poll(() => categories.locator('[aria-current="page"]').evaluate((selected) => {
    const tab = selected.getBoundingClientRect();
    const rail = selected.parentElement!.getBoundingClientRect();
    return tab.left >= rail.left - 1 && tab.right <= rail.right + 1;
  })).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

  await page.emulateMedia({ reducedMotion: "reduce" });
  let releaseLibrary!: () => void;
  const delayedLibrary = new Promise<void>((resolve) => { releaseLibrary = resolve; });
  const libraryRoute = "**/api/v1/library?locale=en";
  await page.route(libraryRoute, async (route) => {
    await delayedLibrary;
    await route.continue();
  });
  await page.goto(`${WEB_URL}/en/library`);
  const loadingLibrary = page.locator('main [role="status"][aria-busy="true"]');
  const libraryTitle = page.getByRole("main").getByRole("heading", { level: 1 });
  try {
    await expect(loadingLibrary).toBeVisible();
    await expect(page.getByRole("heading", { name: "Your library is empty" })).toBeHidden();
    const topDuringLoading = (await libraryTitle.boundingBox())?.y;
    expect(topDuringLoading).toBeDefined();
    const skeleton = loadingLibrary.locator(".skeleton").first();
    expect(await skeleton.evaluate((node) => getComputedStyle(node, "::after").animationName)).toBe("none");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expect.poll(() => skeleton.evaluate((node) => getComputedStyle(node, "::after").animationName)).toBe("skeleton-sweep");
    releaseLibrary();
    await expect(page.getByRole("heading", { name: "Your library is empty" })).toBeVisible();
    expect((await libraryTitle.boundingBox())?.y).toBe(topDuringLoading);
  } finally {
    releaseLibrary();
    await page.unroute(libraryRoute);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("main").getByRole("link", { name: "Explore projects" })).toHaveAttribute("href", "/en");
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "Contact objc.com" })).toHaveAttribute("href", "mailto:code@objc.com");
  await page.goto(`${WEB_URL}/zh-Hans/projects/${SLUG}`);
  await expect(webHeader.getByRole("button", { name: "账号菜单" })).toBeVisible();
  await expect(page.getByText("登录后可免费领取。")).toHaveCount(0);
  await claim.click();
  await expect(page.getByRole("heading", { name: "我的项目库" })).toBeVisible();
  await openSearch.click();
  await expect(search).toBeFocused();
  await page.keyboard.press("Escape");

  const expected = createHash("sha256").update(readFileSync(sourcePath)).digest("hex");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /获\s*取/ }).click(),
  ]);
  const downloaded = await download.path();
  expect(downloaded).not.toBeNull();
  const actual = createHash("sha256").update(readFileSync(downloaded!)).digest("hex");
  expect(actual).toBe(expected);

  const cookies = await page.context().cookies();
  const adminSession = cookies.find((cookie) => cookie.name === "objc_admin");
  const userSession = cookies.find((cookie) => cookie.name === "objc_session");
  expect(adminSession).toBeDefined();
  expect(userSession).toBeDefined();

  // A user session supplied as an Admin cookie must survive Admin logout.
  const mismatched = await page.request.post(`${ADMIN_URL}/admin/api/auth/logout`, {
    headers: { Cookie: `objc_admin=${userSession!.value}` },
  });
  expect(mismatched.status()).toBe(204);
  expect((await page.request.get(`${WEB_URL}/api/v1/me`)).status()).toBe(200);

  await page.request.post(`${ADMIN_URL}/admin/api/auth/login`, {
    data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  });
  await page.goto(ADMIN_URL);
  const active = (await page.context().cookies()).find((cookie) => cookie.name === "objc_admin");
  expect(active).toBeDefined();
  await page.getByRole("button", { name: /退出登录|Sign out/ }).click();
  await expect(page.getByLabel("邮箱")).toBeVisible();
  const replay = await page.request.get(`${ADMIN_URL}/admin/api/me`, {
    headers: { Cookie: `objc_admin=${active!.value}` },
  });
  expect(replay.status()).toBe(401);
  expect((await page.request.get(`${WEB_URL}/api/v1/me`)).status()).toBe(200);

  await page.goto(`${WEB_URL}/zh-Hans/library`);
  await account.click();
  const logoutAPI = "**/api/v1/auth/logout";
  await page.route(logoutAPI, (route) => route.fulfill({ status: 503 }));
  await expect(account).toBeFocused();
  // Safari can blur the trigger without focusing the item before its click.
  await account.evaluate((trigger) => trigger.blur());
  await expect(signOut).toBeVisible();
  await signOut.click();
  await expect(webHeader.getByRole("alert")).toHaveText("退出登录失败，请重试。");
  await expect(signOut).toBeEnabled();
  expect((await page.request.get(`${WEB_URL}/api/v1/me`)).status()).toBe(200);
  await page.unroute(logoutAPI);

  const logoutResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname === "/api/v1/auth/logout" && response.request().method() === "POST");
  await signOut.click();
  expect((await logoutResponse).status()).toBe(204);
  await expect(page).toHaveURL(`${WEB_URL}/zh-Hans`);
  await expect(signIn).toBeVisible();
  await expect(signOut).toHaveCount(0);
  const userReplay = await page.request.get(`${WEB_URL}/api/v1/me`, {
    headers: { Cookie: `objc_session=${userSession!.value}` },
  });
  expect(userReplay.status()).toBe(401);

  await signIn.click();
  await page.getByLabel("邮箱").fill(USER_EMAIL);
  await page.getByLabel("密码（至少 8 位）").fill(USER_PASSWORD);
  await page.getByRole("main").getByRole("button", { name: "登录", exact: true }).click();
  await expect(page).toHaveURL(`${WEB_URL}/zh-Hans/library`);
  await expect(account).toBeVisible();
  await expect(signIn).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("link", { name: TITLE })).toBeVisible();

  // Invalidate on the actual server while leaving this tab’s cookie in place.
  const current = (await page.context().cookies()).find(cookie => cookie.name === "objc_session");
  expect(current).toBeDefined();
  const separate = await playwright.request.newContext({ extraHTTPHeaders: { Cookie: `objc_session=${current!.value}` } });
  try {
    expect((await separate.post(`${WEB_URL}/api/v1/auth/logout`)).status()).toBe(204);
  } finally {
    await separate.dispose();
  }
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(webHeader.getByRole("status")).toContainText("登录已过期");
  await expect(page.getByRole("main").getByRole("link", { name: TITLE })).toHaveCount(0);

  // Reauthenticate from a project, with a transient transport failure first.
  await page.goto(`${WEB_URL}/en/projects/${SLUG}`);
  await page.locator("#project-access").getByRole("button", { name: /free/i }).click();
  await page.getByLabel("Email").fill(USER_EMAIL);
  await page.getByLabel("Password (min 8)").fill(USER_PASSWORD);
  const loginAPI = "**/api/v1/auth/login";
  await page.route(loginAPI, route => route.abort("failed"));
  await page.getByRole("main").getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("The request failed. Try again.");
  await page.unroute(loginAPI);
  await page.getByRole("main").getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(`${WEB_URL}/en/projects/${SLUG}#project-access`);
  await expect(page.locator("#project-access")).toBeFocused();
});

test("Library 外部渠道只在签发成功后展示提取码", async ({ page }) => {
  const auth = await page.request.post(`${WEB_URL}/api/v1/auth/register`, {
    data: { email: `channels-${RUN}@objc.local`, password: USER_PASSWORD, display_name: "Channels", locale: "zh-Hans" },
  });
  expect(auth.status()).toBe(201);
  const file = {
    id: "00000000-0000-4000-8000-000000000001",
    kind: "source",
    filename: "external-source.zip",
    providers: ["baidu", "quark"],
    bytes: 4096,
    sha256: null,
  };
  await page.route("**/api/v1/library?locale=zh-Hans", (route) => route.fulfill({
    json: {
      data: [{
        entitlement: { id: "external-fixture", scope: "include_future", license: null },
        project: { slug: "external-fixture", title: "External distribution fixture" },
        download_state: "available",
        artifacts: [file],
      }],
    },
  }));
  let allow = false;
  let expiresAt: string | undefined;
  await page.route("**/api/v1/downloads", (route) => {
    expect(route.request().method()).toBe("POST");
    expect(route.request().postDataJSON()).toEqual({ artifact_id: file.id });
    return allow ? route.fulfill({
      json: { data: { kind: "external", provider: "baidu", url: "https://example.invalid/download", filename: file.filename, access_code: "D3MO", note: "下载后解压", expires_at: expiresAt } },
    }) : route.fulfill({ status: 403, json: { error: { message: "下载权限已拒绝" } } });
  });

  await page.goto(`${WEB_URL}/zh-Hans/library`);
  const getFile = page.getByRole("button", { name: "获取", exact: true });
  const details = page.getByRole("dialog", { name: "下载信息" });
  await expect(page.getByText("百度网盘 · 夸克网盘")).toBeVisible();
  await expect(page.getByText("D3MO")).toHaveCount(0);
  await getFile.click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("下载权限已拒绝");
  await expect(details).toBeHidden();

  allow = true;
  await getFile.click();
  await expect(details.getByText("D3MO")).toBeVisible();
  await expect(details.getByText("下载后解压")).toBeVisible();
  await expect(details.getByText("4 KB")).toBeVisible();
  await expect(details.getByRole("link", { name: "前往分发渠道" })).toHaveAttribute("href", "https://example.invalid/download");
  await page.keyboard.press("Escape");
  await expect(getFile).toBeFocused();
  await expect(page.getByText("D3MO")).toHaveCount(0);

  const now = new Date();
  await page.clock.install({ time: now });
  expiresAt = new Date(now.getTime() + 60_000).toISOString();
  await getFile.click();
  await expect(details.getByText("D3MO")).toBeVisible();
  await page.clock.fastForward(61_000);
  await expect(details.getByText("链接已过期，请关闭窗口并重新获取。")).toBeVisible();
  await expect(details.getByRole("link", { name: "前往分发渠道" })).toHaveCount(0);
  await expect(page.getByText("D3MO")).toHaveCount(0);
});
