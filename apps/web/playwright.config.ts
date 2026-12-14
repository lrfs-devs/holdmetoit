import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.E2E_BASE_URL?.trim() || "http://127.0.0.1:3100";
process.env.E2E_BASE_URL = baseURL;

const e2eDatabaseUrl =
   process.env.E2E_DATABASE_URL?.trim() ||
   "postgresql://postgres:postgres@localhost:5433/holdmetoit_e2e";

// Test workers and the web server must both see the disposable database.
process.env.DATABASE_URL = e2eDatabaseUrl;
process.env.DIRECT_URL = e2eDatabaseUrl;

export default defineConfig({
   build: { external: ["**/packages/database/dist/**"] },
   testDir: "./e2e",
   fullyParallel: false,
   workers: 1,
   timeout: 90_000,
   expect: { timeout: 30_000 },
   forbidOnly: Boolean(process.env.CI),
   retries: 0,
   reporter: [
      ["list"],
      [
         "html",
         { open: "never", outputFolder: "../../playwright-report/web-e2e" },
      ],
   ],
   outputDir: "../../test-results/web-e2e",
   globalTeardown: "./e2e/global-teardown.ts",
   use: {
      baseURL,
      trace: "on-first-retry",
      screenshot: "only-on-failure",
      video: "off",
   },
   webServer: {
      command: "npm run e2e:serve",
      url: `${baseURL}/api/auth/session`,
      timeout: 180_000,
      reuseExistingServer: false,
      env: {
         NODE_ENV: "development",
         E2E_DATABASE_URL: e2eDatabaseUrl,
         E2E_WRAPPED_NOW: "2027-12-23T18:30:00.000Z",
         DATABASE_URL: e2eDatabaseUrl,
         DIRECT_URL: e2eDatabaseUrl,
         AUTH_URL: baseURL,
         NEXTAUTH_URL: baseURL,
         E2E_BASE_URL: baseURL,
         AUTH_TRUST_HOST: "true",
         AUTH_SECRET:
            "e2e-platform-feedback-secret-0123456789abcdef0123456789abcdef",
         AUTH_DISCORD_ID: "e2e-discord-client",
         AUTH_DISCORD_SECRET: "e2e-discord-secret",
         ALLOW_DEV_BYPASS: "false",
         NEXT_DIST_DIR: ".next-e2e",
         NEXT_TELEMETRY_DISABLED: "1",
         NEXT_PUBLIC_LOGROCKET_APP_ID: "",
         LOG_LEVEL: "error",
         NEXT_PUBLIC_LOG_LEVEL: "error",
      },
   },
   projects: [
      {
         name: "chromium",
         use: {
            ...devices["Desktop Chrome"],
            channel: process.env.PLAYWRIGHT_CHANNEL,
         },
      },
   ],
});
