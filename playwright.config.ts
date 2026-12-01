import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 180_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: process.env.WEB_URL || "http://127.0.0.1:3000",
    channel: (process.env.PW_CHANNEL as "chrome" | undefined) || undefined,
    trace: "retain-on-failure",
  },
});
