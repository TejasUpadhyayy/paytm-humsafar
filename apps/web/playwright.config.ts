import { defineConfig } from "@playwright/test";

const CI = Boolean(process.env.CI);

/** One shop, one server: the tests share state, so they run one after another and reset it first. */
export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 12_000 },
  retries: CI ? 1 : 0,
  reporter: [["list"]],
  use: {
    baseURL: process.env.BASE_URL ?? "http://localhost:3100",
    locale: "en-IN",
    timezoneId: "Asia/Kolkata",
    trace: "retain-on-failure",
  },
  // With BASE_URL set (a deployed site), nothing local is started.
  webServer: process.env.BASE_URL ? undefined : [
    {
      command: "uv run uvicorn humsafar.main:app --port 8100",
      cwd: "../api",
      url: "http://127.0.0.1:8100/api/health",
      // The built-in engine gives the same answer every run. The live model has its own evaluation.
      env: { HUMSAFAR_PERSIST: "false", HUMSAFAR_AI_PROVIDER: "none" },
      reuseExistingServer: !CI,
      timeout: 60_000,
    },
    {
      command: "npm run start",
      url: "http://localhost:3100",
      reuseExistingServer: !CI,
      timeout: 60_000,
    },
  ],
});
