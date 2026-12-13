import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests against the production build: `pnpm build` first, then
 * `pnpm e2e`. The server runs on a throwaway data folder (e2e/.data).
 * Set E2E_BASE_URL to test a running instance instead (e.g. the Docker
 * container); it must be a fresh install, since the first user is the admin.
 */
const PORT = 3299;
const external = process.env.E2E_BASE_URL;
const root = path.resolve(import.meta.dirname, "..");
const data = path.join(import.meta.dirname, ".data");

export default defineConfig({
  testDir: "tests",
  // One shared database: the setup project creates the users the specs use.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }]],
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: external ?? `http://localhost:${PORT}`,
    actionTimeout: 10_000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    ...devices["Desktop Chrome"],
    launchOptions: {
      // Software WebGL, so thumbnails and the 3D viewer work headless.
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    },
  },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    {
      name: "chromium",
      dependencies: ["setup"],
      testIgnore: /auth\.setup\.ts/,
    },
  ],
  webServer: external
    ? undefined
    : {
        command: `rm -rf "${data}" && node apps/server/dist/migrate.mjs && node apps/server/dist/index.mjs`,
        cwd: root,
        url: `http://localhost:${PORT}/api/health`,
        reuseExistingServer: false,
        timeout: 60_000,
        env: {
          NODE_ENV: "production",
          PORT: String(PORT),
          LOG_LEVEL: "warn",
          DATA_DB_DIR: path.join(data, "db"),
          DATA_FILES_DIR: path.join(data, "files"),
          DATA_CACHE_DIR: path.join(data, "cache"),
        },
      },
});
