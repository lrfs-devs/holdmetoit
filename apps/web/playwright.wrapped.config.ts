import { defineConfig } from "@playwright/test";
// In-memory synthetic gallery only. No Next server or database setup.
export default defineConfig({
   testDir: "./e2e",
   testMatch: "yearly-wrapped-export.spec.ts",
   workers: 1,
   timeout: 120000,
   use: {
      channel: process.env.WRAPPED_BROWSER_CHANNEL,
      reducedMotion: "reduce",
   },
   outputDir: "../../test-results/yearly-wrapped",
});
