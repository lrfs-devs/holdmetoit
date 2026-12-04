import fs from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";

import {
   E2E_PARTICIPANT_2_ID,
   resetSeededTasks,
   seedLockedWeeklyTask,
} from "../support/database";
import { expectNoHorizontalOverflow } from "../support/layout";
import { STORAGE_STATE } from "../support/state";

const screenshotDir = path.resolve(
   process.cwd(),
   "../../test-results/web-e2e/screenshots"
);

const mobileViewport = { width: 360, height: 800 };
const OPEN_GOAL = "E2E Locked Weekly Open Goal";
const LOCK_BADGE = '[data-testid="weekly-task-lock-badge"]';

/**
 * Parses a CSS colour into 0-255 channels. Handles the forms a browser can
 * report for computed styles: `rgb()`, `rgba()`, `color(srgb ...)`, and hex.
 */
function parseColor(value: string): [number, number, number] {
   const trimmed = value.trim();

   const hex = trimmed.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
   if (hex) {
      const raw =
         hex[1].length === 3
            ? hex[1]
                 .split("")
                 .map((part) => part + part)
                 .join("")
            : hex[1];
      return [
         Number.parseInt(raw.slice(0, 2), 16),
         Number.parseInt(raw.slice(2, 4), 16),
         Number.parseInt(raw.slice(4, 6), 16),
      ];
   }

   const srgb = trimmed.match(/^color\(\s*srgb\s+([^)]+)\)$/i);
   if (srgb) {
      const [r, g, b] = srgb[1]
         .trim()
         .split(/\s+/)
         .slice(0, 3)
         .map((part) => Number.parseFloat(part) * 255);
      return [r, g, b];
   }

   const rgb = trimmed.match(/^rgba?\(([^)]+)\)$/i);
   if (rgb) {
      const [r, g, b] = rgb[1]
         .split(",")
         .slice(0, 3)
         .map((part) => Number.parseFloat(part));
      return [r, g, b];
   }

   throw new Error(`Unparsed colour: ${value}`);
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
   const channel = (value: number) => {
      const normalized = value / 255;
      return normalized <= 0.04045
         ? normalized / 12.92
         : ((normalized + 0.055) / 1.055) ** 2.4;
   };
   return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastRatio(foreground: string, background: string): number {
   const light = relativeLuminance(parseColor(foreground));
   const dark = relativeLuminance(parseColor(background));
   const [hi, lo] = light > dark ? [light, dark] : [dark, light];
   return (hi + 0.05) / (lo + 0.05);
}

/** Reads a design token from `:root` exactly as the component consumes it. */
async function designToken(
   page: import("@playwright/test").Page,
   name: string
): Promise<string> {
   const value = await page.evaluate(
      (token) =>
         getComputedStyle(document.documentElement)
            .getPropertyValue(token)
            .trim(),
      name
   );
   expect(value).not.toBe("");
   return value;
}

async function openWeeklyBoard(page: import("@playwright/test").Page) {
   await page.goto("/", { waitUntil: "domcontentloaded" });

   // Wait for hydration; the board only renders once the client tree is live.
   await expect(page.getByTestId("daily-tasks-board")).toBeVisible();

   // Below `sm` the weekly column is hidden behind the mobile switcher.
   await page
      .getByRole("tablist", { name: "Tasks board view switcher" })
      .getByRole("tab", { name: "Weekly" })
      .click();

   const weeklyBoard = page.getByTestId("weekly-tasks-board");
   await expect(weeklyBoard).toBeVisible();
   return weeklyBoard;
}

test.describe("weekly todos with results-locked challenge goals", () => {
   test.use({
      storageState: STORAGE_STATE.participant2,
      viewport: mobileViewport,
   });

   test.beforeEach(async () => {
      await resetSeededTasks();
      await seedLockedWeeklyTask(E2E_PARTICIPANT_2_ID);
   });

   test.afterEach(async () => {
      await resetSeededTasks();
   });

   test("renders locked goals read-only inside a 360px viewport", async ({
      page,
   }) => {
      const weeklyBoard = await openWeeklyBoard(page);

      await expect(weeklyBoard.getByText(OPEN_GOAL)).toBeVisible();
      await expect(
         weeklyBoard.getByText("E2E Locked Weekly Done Goal")
      ).toBeVisible();

      // Counters agree with the rendered list.
      await expect(weeklyBoard.getByText("1/2 Completed")).toBeVisible();
      await expect(
         weeklyBoard.getByText("No weekly todos for this week")
      ).toHaveCount(0);

      await expectNoHorizontalOverflow(page);

      const badges = page.locator(LOCK_BADGE);
      await expect(badges).toHaveCount(2);

      // Resolve the row by its visible title, not a seeded id: the page may be
      // served from a cached read, so ids are not guaranteed to be the ones
      // this run just inserted.
      const openRow = page.locator("[data-task-id]", {
         has: page.getByText(OPEN_GOAL),
      });
      await expect(openRow).toHaveCount(1);

      // Collect every DOM measurement in one synchronous pass: the board
      // re-renders while it hydrates, and a detached node would make separate
      // locator calls race.
      const readSnapshot = () =>
         page.evaluate(
            ({ goal, badgeSelector }) => {
               const row = Array.from(
                  document.querySelectorAll<HTMLElement>("[data-task-id]")
               ).find((element) => element.textContent?.includes(goal));
               const badge = document.querySelector<HTMLElement>(badgeSelector);
               if (!row || !badge) return null;

               const badgeRect = badge.getBoundingClientRect();
               const rowRect = row.getBoundingClientRect();
               const checkbox =
                  row.querySelector<HTMLElement>("[role='checkbox']");
               const grip = Array.from(
                  document.querySelectorAll<HTMLElement>("[aria-label]")
               ).find((element) =>
                  element
                     .getAttribute("aria-label")
                     ?.startsWith("Drag category E2E Locked Weekly")
               );
               const header = grip?.closest<HTMLElement>("[draggable]");

               return {
                  badgeFontSize: Number.parseFloat(
                     window.getComputedStyle(badge).fontSize
                  ),
                  badgeClass: badge.className,
                  badgeRight: badgeRect.right,
                  badgeLeft: badgeRect.left,
                  rowRight: rowRect.right,
                  rowLeft: rowRect.left,
                  rowClass: row.className,
                  checkboxDisabled: checkbox?.getAttribute("aria-disabled"),
                  deleteButtons: row.querySelectorAll(
                     "[aria-label^='Delete task']"
                  ).length,
                  optionButtons: row.querySelectorAll(
                     "[aria-label^='Options for task']"
                  ).length,
                  headerDraggable: header?.getAttribute("draggable") ?? null,
               };
            },
            { goal: OPEN_GOAL, badgeSelector: LOCK_BADGE }
         );

      // The board re-renders while it settles; retry until every node exists.
      let snapshot: Awaited<ReturnType<typeof readSnapshot>> = null;
      await expect(async () => {
         snapshot = await readSnapshot();
         expect(snapshot).not.toBeNull();
      }).toPass({ timeout: 15_000 });

      expect(snapshot).not.toBeNull();

      // Legible at 11px, not the old 8px micro size.
      expect(snapshot!.badgeFontSize).toBeGreaterThanOrEqual(11);

      // The badge consumes the system tokens, and that pair clears AA.
      expect(snapshot!.badgeClass).toContain("text-text-secondary");
      expect(snapshot!.badgeClass).toContain("bg-surface-nested");
      expect(
         contrastRatio(
            await designToken(page, "--color-text-secondary"),
            await designToken(page, "--color-surface-nested")
         )
      ).toBeGreaterThanOrEqual(4.5);

      // The pill does not clip its row at 360px.
      expect(snapshot!.badgeRight).toBeLessThanOrEqual(snapshot!.rowRight + 1);
      expect(snapshot!.badgeLeft).toBeGreaterThanOrEqual(snapshot!.rowLeft - 1);

      // Locked rows do not advertise interactivity. Assert the class contract
      // rather than the computed colour: the row sits inside a
      // `bg-surface-nested` category shell, so a hover reading is subject to
      // transition timing and ancestor bleed.
      expect(snapshot!.rowClass).not.toContain("hover:bg-surface-nested");
      expect(snapshot!.checkboxDisabled).toBe("true");
      expect(snapshot!.deleteButtons).toBe(0);
      expect(snapshot!.optionButtons).toBe(0);

      // The category holding locked goals is not draggable.
      expect(snapshot!.headerDraggable).toBe("false");

      fs.mkdirSync(screenshotDir, { recursive: true });
      await page.screenshot({
         path: path.join(screenshotDir, "weekly-lock-360.png"),
      });
   });
});
