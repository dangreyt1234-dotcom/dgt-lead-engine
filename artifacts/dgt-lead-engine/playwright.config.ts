import { defineConfig } from "@playwright/test";

const executablePath = process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 15_000 },
  reporter: "list",
  use: {
    baseURL: process.env.DGT_E2E_BASE_URL ?? "http://localhost:80",
    browserName: "chromium",
    headless: true,
    launchOptions: executablePath ? { executablePath } : {},
    trace: "off",
    screenshot: "off",
    video: "off",
  },
  projects: [
    {
      name: "clerk-setup",
      testMatch: "global.setup.ts",
    },
    {
      name: "chromium",
      testMatch: "**/*.spec.ts",
      dependencies: ["clerk-setup"],
    },
  ],
});
