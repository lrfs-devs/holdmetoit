import path from "node:path";
import type { Browser, BrowserContext } from "@playwright/test";

const authDir = path.resolve(__dirname, "../.auth");

export const E2E_BASE_URL =
   process.env.E2E_BASE_URL?.trim() || "http://127.0.0.1:3100";

export const STORAGE_STATE = {
   admin: path.join(authDir, "admin.json"),
   dev: path.join(authDir, "dev.json"),
   participant1: path.join(authDir, "participant-1.json"),
   participant2: path.join(authDir, "participant-2.json"),
   participant3: path.join(authDir, "participant-3.json"),
   // Dedicated to task-seeding specs; no other spec loads this user's home
   // page, so the per-user `userTasks` cache cannot serve a stale list.
   participant4: path.join(authDir, "participant-4.json"),
} as const;

export type E2eRole = keyof typeof STORAGE_STATE;

export async function newRoleContext(
   browser: Browser,
   role: E2eRole
): Promise<BrowserContext> {
   return browser.newContext({
      baseURL: E2E_BASE_URL,
      storageState: STORAGE_STATE[role],
   });
}
