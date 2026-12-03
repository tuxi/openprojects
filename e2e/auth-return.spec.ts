import { expect, test } from "@playwright/test";
import { authDestination, loginHref } from "../objc-web/lib/auth-return";

test("登录回跳只使用经规范化的站内 Web 页面", () => {
  const fallback = "/zh-Hans/library";
  for (const path of [null, "", "relative", "/unlisted/path", "/zh-Hans/unlisted", "/en/projects", "/en/projects/one/more", "/en/login", "https://example.invalid/", "/en/../api/v1/me"]) {
    expect(authDestination(path, "zh-Hans")).toBe(fallback);
  }
  expect(authDestination("/en/projects/game-demo/#project-access", "zh-Hans")).toBe("/zh-Hans/projects/game-demo#project-access");
  expect(authDestination("/zh-Hans/projects/%E6%B8%B8%E6%88%8F?ignored=1#something", "en")).toBe("/en/projects/%E6%B8%B8%E6%88%8F");
  expect(authDestination("/en?q=game&platform=macos&platform=ios&sort=featured&ignored=1", "zh-Hans")).toBe("/zh-Hans?q=game&platform=macos&platform=ios&sort=featured");
  const login = new URL(loginHref("en", "/en/projects/game-demo#project-access", { register: true }), "https://objc.invalid");
  expect(login.pathname).toBe("/en/login");
  expect(login.searchParams.get("mode")).toBe("register");
  expect(login.searchParams.get("next")).toBe("/en/projects/game-demo#project-access");
});
