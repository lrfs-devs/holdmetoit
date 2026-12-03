import { expect, test, type Page } from "@playwright/test";

import { openEditor } from "../support/admin-ui";
import {
   resetPlatformFeedback,
   seedPlatformForm,
   setPlatformFormRollout,
} from "../support/database";
import { STORAGE_STATE } from "../support/state";

test.beforeEach(async () => {
   await resetPlatformFeedback();
   await setPlatformFormRollout("GLOBAL");
});

async function gotoHome(page: Page): Promise<void> {
   await page.goto("/");
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
   const overflow = await page.evaluate(
      () =>
         document.documentElement.scrollWidth -
         document.documentElement.clientWidth
   );
   expect(overflow).toBeLessThanOrEqual(1);
}

async function expectLocatorInsideViewport(
   locator: ReturnType<Page["locator"]>,
   width: number
): Promise<void> {
   const overflow = await locator.evaluate(
      (element) => element.scrollWidth - element.clientWidth
   );
   expect(overflow).toBeLessThanOrEqual(1);

   const box = await locator.boundingBox();
   expect(box).not.toBeNull();
   expect(box!.x).toBeGreaterThanOrEqual(0);
   expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
}

const mobileViewport = { width: 320, height: 800 };

test.describe("participant mobile layout", () => {
   test.use({
      storageState: STORAGE_STATE.participant1,
      viewport: mobileViewport,
   });

   test("keeps the text/poll popup inside a 320px viewport", async ({
      page,
   }) => {
      await seedPlatformForm({
         title: "E2E mobile feedback",
         questions: [
            {
               prompt: "What is working well?",
               type: "TEXT",
               isRequired: true,
            },
            {
               prompt: "Which study block do you prefer?",
               type: "CHOICE",
               isRequired: true,
               options: ["Morning", "Evening"],
            },
         ],
      });

      await gotoHome(page);
      const dialog = page.getByRole("dialog", {
         name: "E2E mobile feedback",
      });
      await expect(dialog).toBeVisible();
      await expectLocatorInsideViewport(dialog, mobileViewport.width);

      const textarea = page.getByRole("textbox", {
         name: /what is working well/i,
      });
      const fontSize = await textarea.evaluate((element) =>
         Number.parseFloat(window.getComputedStyle(element).fontSize)
      );
      expect(fontSize).toBeGreaterThanOrEqual(16);

      const optionHeight = await page
         .getByRole("radio", { name: "Morning" })
         .evaluate((element) => {
            const label = element.closest("label");
            return label?.getBoundingClientRect().height ?? 0;
         });
      expect(optionHeight).toBeGreaterThanOrEqual(44);

      await expect(
         page.getByRole("button", { name: "Submit feedback" })
      ).toBeVisible();
   });

   test("remains usable at 200% text zoom", async ({ page }) => {
      await seedPlatformForm({
         title: "E2E zoom feedback",
         questions: [
            { prompt: "What is working well?", type: "TEXT", isRequired: true },
         ],
      });

      await gotoHome(page);
      const dialog = page.getByRole("dialog", {
         name: "E2E zoom feedback",
      });
      await expect(dialog).toBeVisible();

      await page.evaluate(() => {
         document.documentElement.style.fontSize = "200%";
      });

      await expectLocatorInsideViewport(dialog, mobileViewport.width);
      await expect(
         page.getByRole("button", { name: "Submit feedback" })
      ).toBeVisible();
   });
});

test.describe("admin mobile layout", () => {
   test.use({
      storageState: STORAGE_STATE.admin,
      viewport: mobileViewport,
   });

   test("keeps the list and editor inside a 320px viewport", async ({
      page,
   }) => {
      await seedPlatformForm({
         title: "E2E mobile admin form",
         questions: [{ prompt: "Question?", type: "TEXT" }],
      });

      await page.goto("/admin/feedback");
      await expect(
         page.getByRole("heading", { name: "Platform Feedback", exact: true })
      ).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await expect(
         page.getByRole("button", { name: "Delete E2E mobile admin form" })
      ).toBeVisible();

      await openEditor(page);
      await expectNoHorizontalOverflow(page);
      await expect(
         page.getByRole("button", { name: "Create draft" })
      ).toBeVisible();
   });
});
