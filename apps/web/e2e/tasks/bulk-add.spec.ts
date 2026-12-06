import { expect, test, type Locator, type Page } from "@playwright/test";

import { getPrisma, resetPlatformFeedback } from "../support/database";
import { expectNoHorizontalOverflow } from "../support/layout";
import { E2E_BASE_URL, STORAGE_STATE } from "../support/state";

const E2E_PARTICIPANT_3_ID = "e2e-participant-3";
const mobileViewport = { width: 360, height: 800 };

async function pasteTextInto(locator: Locator, text: string): Promise<void> {
   await locator.evaluate((el, value) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.setData("text/plain", value);
      const pasteEvent = new ClipboardEvent("paste", {
         clipboardData: dataTransfer,
         bubbles: true,
         cancelable: true,
      });
      el.dispatchEvent(pasteEvent);
   }, text);
}

async function fillNewCategory(
   dialog: Locator,
   categoryName: string,
   createOptionLabel: string
): Promise<void> {
   const selectTrigger = dialog.getByTestId("todo-category-select");
   if ((await selectTrigger.count()) > 0) {
      await selectTrigger.click();
      await dialog
         .page()
         .getByRole("option", { name: createOptionLabel })
         .click();
   }
   await dialog.getByPlaceholder(/category name/i).fill(categoryName);
}

async function waitForTasksSyncOk(
   page: Page,
   expectedMinMutations: number,
   trigger: () => Promise<void>
) {
   const syncResponsePromise = page.waitForResponse((res) => {
      if (
         !res.url().includes("/api/tasks/sync") ||
         res.request().method() !== "POST"
      ) {
         return false;
      }
      const body = res.request().postDataJSON() as {
         mutations?: unknown[];
      } | null;
      return (body?.mutations?.length ?? 0) >= expectedMinMutations;
   });
   await trigger();
   const syncResponse = await syncResponsePromise;
   expect(syncResponse.ok()).toBe(true);
}

test.describe.serial("multi-task split-field paste", () => {
   test.use({
      storageState: STORAGE_STATE.participant3,
   });

   test.beforeAll(async () => {
      await resetPlatformFeedback();
   });

   test.afterAll(async () => {
      const prisma = await getPrisma();
      await prisma.task.deleteMany({
         where: { userId: E2E_PARTICIPANT_3_ID },
      });
      await prisma.category.deleteMany({
         where: { userId: E2E_PARTICIPANT_3_ID },
      });
   });

   test("pastes bulleted list into 3 editable fields and persists 3 Daily tasks with shared category and status", async ({
      page,
   }) => {
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("daily-tasks-board")).toBeVisible();

      await page
         .getByRole("button", { name: /\+ Add (first|more) todos? for/i })
         .click();

      const dialog = page.getByRole("dialog");
      await expect(
         dialog.getByRole("heading", { name: "Add Daily Todo" })
      ).toBeVisible();

      const contentField = dialog.locator("#add-todo-content");
      await pasteTextInto(
         contentField,
         [
            "- relogin button when session fails ",
            "- login screen redesign",
            "- themes ",
         ].join("\n")
      );

      await expect(dialog.getByTestId("bulk-tasks-count")).toHaveText(
         "3 tasks"
      );
      await expect(
         dialog.getByRole("textbox", { name: "Task 1", exact: true })
      ).toHaveValue("relogin button when session fails");
      await expect(
         dialog.getByRole("textbox", { name: "Task 2", exact: true })
      ).toHaveValue("login screen redesign");
      await expect(
         dialog.getByRole("textbox", { name: "Task 3", exact: true })
      ).toHaveValue("themes");

      await fillNewCategory(
         dialog,
         "E2E Bulk Auth",
         "+ Create Independent Category..."
      );

      await dialog.getByRole("button", { name: "In Progress" }).click();

      const submitBtn = dialog.getByRole("button", { name: "Add 3 Tasks" });
      await expect(submitBtn).toBeEnabled();

      await waitForTasksSyncOk(page, 4, () => submitBtn.click());
      await expect(dialog).toHaveCount(0);

      const dailyBoard = page.getByTestId("daily-tasks-board");
      await expect(dailyBoard.getByText("E2E Bulk Auth")).toBeVisible();
      await expect(
         dailyBoard.getByText("relogin button when session fails")
      ).toBeVisible();
      await expect(dailyBoard.getByText("login screen redesign")).toBeVisible();
      await expect(dailyBoard.getByText("themes")).toBeVisible();

      // Reload and verify PostgreSQL persistence and preserved task order
      await page.reload({ waitUntil: "domcontentloaded" });
      const reloadedBoard = page.getByTestId("daily-tasks-board");
      await expect(
         reloadedBoard.getByText("relogin button when session fails")
      ).toBeVisible();
      await expect(
         reloadedBoard.getByText("login screen redesign")
      ).toBeVisible();
      await expect(reloadedBoard.getByText("themes")).toBeVisible();

      const prisma = await getPrisma();
      const persisted = await prisma.task.findMany({
         where: {
            userId: E2E_PARTICIPANT_3_ID,
            taskType: "DAILY",
            isDeleted: false,
         },
         orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      });
      expect(persisted.map((t) => t.title)).toEqual([
         "relogin button when session fails",
         "login screen redesign",
         "themes",
      ]);
      expect(persisted.map((t) => t.sortOrder)).toEqual([0, 1, 2]);
      expect(new Set(persisted.map((t) => t.categoryId)).size).toBe(1);
      persisted.forEach((t) => {
         expect(t.status).toBe("IN_PROGRESS");
         expect(t.isComplete).toBe(false);
      });
   });

   test("supports split-field editing, row add/remove, >255 char guard, and Weekly bulk sync on 360px viewport", async ({
      page,
   }) => {
      await page.setViewportSize(mobileViewport);
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("daily-tasks-board")).toBeVisible();

      await page
         .getByRole("tablist", { name: "Tasks board view switcher" })
         .getByRole("tab", { name: "Weekly" })
         .click();

      const weeklyBoard = page.getByTestId("weekly-tasks-board");
      await expect(weeklyBoard).toBeVisible();

      await weeklyBoard
         .getByRole("button", { name: /^\+ Add (first todo|more todos)$/ })
         .click();

      const dialog = page.getByRole("dialog");
      await expect(
         dialog.getByRole("heading", { name: "Add Weekly Todo" })
      ).toBeVisible();

      // Paste oversized second item to verify validation guard & 360px layout
      await pasteTextInto(
         dialog.locator("#add-todo-content"),
         `- E2E mobile task 1\n- ${"x".repeat(260)}`
      );

      await expect(dialog.getByRole("alert")).toContainText(
         "Task #2 exceeds 255 characters"
      );
      await expect(
         dialog.getByRole("button", { name: "Add 2 Tasks" })
      ).toBeDisabled();
      await expectNoHorizontalOverflow(page);

      // Fix row 2, add row 3, then remove row 2 -> leaves 2 valid tasks
      await dialog
         .getByRole("textbox", { name: "Task 2", exact: true })
         .fill("throwaway row");
      await expect(dialog.getByRole("alert")).toHaveCount(0);

      await dialog.getByRole("button", { name: /Add another task/i }).click();
      await dialog
         .getByRole("textbox", { name: "Task 3", exact: true })
         .fill("E2E mobile task 2");

      await dialog
         .getByRole("button", { name: "Remove task 2", exact: true })
         .click();
      await expect(dialog.getByTestId("bulk-tasks-count")).toHaveText(
         "2 tasks"
      );

      await fillNewCategory(
         dialog,
         "E2E Weekly Batch",
         "+ Create New Category..."
      );
      await dialog.getByRole("button", { name: "Completed" }).click();

      await waitForTasksSyncOk(page, 3, () =>
         dialog.getByRole("button", { name: "Add 2 Tasks" }).click()
      );
      await expect(dialog).toHaveCount(0);

      await expect(weeklyBoard.getByText("E2E Weekly Batch")).toBeVisible();
      await expect(weeklyBoard.getByText("E2E mobile task 1")).toBeVisible();
      await expect(weeklyBoard.getByText("E2E mobile task 2")).toBeVisible();
      await expect(weeklyBoard.getByText("2/2 Completed")).toBeVisible();
      await expectNoHorizontalOverflow(page);

      // Reload in mobile viewport and confirm persistence
      await page.reload({ waitUntil: "domcontentloaded" });
      await page
         .getByRole("tablist", { name: "Tasks board view switcher" })
         .getByRole("tab", { name: "Weekly" })
         .click();
      await expect(weeklyBoard.getByText("E2E mobile task 1")).toBeVisible();
      await expect(weeklyBoard.getByText("E2E mobile task 2")).toBeVisible();
      await expect(weeklyBoard.getByText("2/2 Completed")).toBeVisible();
      await expectNoHorizontalOverflow(page);
   });

   test("queues bulk tasks offline in IndexedDB and syncs to PostgreSQL on reconnect", async ({
      page,
   }) => {
      await waitForTasksSyncOk(page, 0, async () => {
         await page.goto("/", { waitUntil: "domcontentloaded" });
      });
      await expect(page.getByTestId("daily-tasks-board")).toBeVisible();

      await page.context().setOffline(true);

      await page
         .getByRole("button", { name: /\+ Add (first|more) todos? for/i })
         .click();

      const dialog = page.getByRole("dialog");
      await pasteTextInto(
         dialog.locator("#add-todo-content"),
         "- Offline task one\n- Offline task two\n- Offline task three"
      );

      await fillNewCategory(
         dialog,
         "E2E Offline Batch",
         "+ Create Independent Category..."
      );

      await dialog.getByRole("button", { name: "Add 3 Tasks" }).click();
      await expect(dialog).toHaveCount(0);

      const dailyBoard = page.getByTestId("daily-tasks-board");
      await expect(dailyBoard.getByText("Offline task one")).toBeVisible();
      await expect(dailyBoard.getByText("Offline task two")).toBeVisible();
      await expect(dailyBoard.getByText("Offline task three")).toBeVisible();

      // Verify not yet in PostgreSQL while offline
      const prisma = await getPrisma();
      const beforeReconnect = await prisma.task.findMany({
         where: {
            userId: E2E_PARTICIPANT_3_ID,
            title: { startsWith: "Offline task" },
         },
      });
      expect(beforeReconnect).toHaveLength(0);

      // Reconnect and wait for online-triggered batch sync
      await waitForTasksSyncOk(page, 3, async () => {
         await page.context().setOffline(false);
         await page.evaluate(() => window.dispatchEvent(new Event("online")));
      });

      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(
         page.getByTestId("daily-tasks-board").getByText("Offline task one")
      ).toBeVisible();

      const afterReconnect = await prisma.task.findMany({
         where: {
            userId: E2E_PARTICIPANT_3_ID,
            title: { startsWith: "Offline task" },
            isDeleted: false,
         },
         orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      });
      expect(afterReconnect.map((t) => t.title)).toEqual([
         "Offline task one",
         "Offline task two",
         "Offline task three",
      ]);
   });

   test("splices nested paste into an existing row and preserves drafts across accidental Escape close", async ({
      page,
   }) => {
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("daily-tasks-board")).toBeVisible();

      await page
         .getByRole("button", { name: /\+ Add (first|more) todos? for/i })
         .click();

      const dialog = page.getByRole("dialog");
      await pasteTextInto(
         dialog.locator("#add-todo-content"),
         "- keep first\n- replace middle\n- keep last"
      );

      // Select Task 2 and paste multi-line snippet to splice into 4 rows
      const task2Input = dialog.getByRole("textbox", {
         name: "Task 2",
         exact: true,
      });
      await task2Input.selectText();
      await pasteTextInto(task2Input, "* spliced A\n* spliced B");

      await expect(dialog.getByTestId("bulk-tasks-count")).toHaveText(
         "4 tasks"
      );
      await expect(
         dialog.getByRole("textbox", { name: "Task 1", exact: true })
      ).toHaveValue("keep first");
      await expect(
         dialog.getByRole("textbox", { name: "Task 2", exact: true })
      ).toHaveValue("spliced A");
      await expect(
         dialog.getByRole("textbox", { name: "Task 3", exact: true })
      ).toHaveValue("spliced B");
      await expect(
         dialog.getByRole("textbox", { name: "Task 4", exact: true })
      ).toHaveValue("keep last");

      // Accidental Escape preserves bulk draft on reopen
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);

      await page
         .getByRole("button", { name: /\+ Add (first|more) todos? for/i })
         .click();
      await expect(dialog.getByTestId("bulk-tasks-count")).toHaveText(
         "4 tasks"
      );

      // Back to 1 field joins all 4 lines without losing any
      await dialog.getByRole("button", { name: "Back to 1 field" }).click();
      await expect(dialog.locator("#add-todo-content")).toHaveValue(
         "keep first\nspliced A\nspliced B\nkeep last"
      );

      // Explicit Cancel discards draft
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).toHaveCount(0);
   });
});

test.describe("guest mode multi-task paste", () => {
   test("persists pasted bulk tasks locally in IndexedDB without calling /api/tasks/sync", async ({
      browser,
   }) => {
      const guestContext = await browser.newContext({
         baseURL: E2E_BASE_URL,
      });
      const page = await guestContext.newPage();

      let syncCallCount = 0;
      page.on("request", (req) => {
         if (req.url().includes("/api/tasks/sync")) {
            syncCallCount += 1;
         }
      });

      try {
         await page.goto("/", { waitUntil: "domcontentloaded" });
         await expect(page.getByTestId("daily-tasks-board")).toBeVisible();

         await page
            .getByRole("button", { name: /\+ Add (first|more) todos? for/i })
            .click();

         const dialog = page.getByRole("dialog");
         await pasteTextInto(
            dialog.locator("#add-todo-content"),
            "- Guest task 1\n- Guest task 2\n- Guest task 3"
         );

         await fillNewCategory(
            dialog,
            "Guest Study",
            "+ Create Independent Category..."
         );

         await dialog.getByRole("button", { name: "Add 3 Tasks" }).click();
         await expect(dialog).toHaveCount(0);

         const dailyBoard = page.getByTestId("daily-tasks-board");
         await expect(dailyBoard.getByText("Guest task 1")).toBeVisible();
         await expect(dailyBoard.getByText("Guest task 2")).toBeVisible();
         await expect(dailyBoard.getByText("Guest task 3")).toBeVisible();

         await page.reload({ waitUntil: "domcontentloaded" });
         await expect(
            page.getByTestId("daily-tasks-board").getByText("Guest task 1")
         ).toBeVisible();
         await expect(
            page.getByTestId("daily-tasks-board").getByText("Guest task 2")
         ).toBeVisible();
         await expect(
            page.getByTestId("daily-tasks-board").getByText("Guest task 3")
         ).toBeVisible();

         expect(syncCallCount).toBe(0);
      } finally {
         await guestContext.close();
      }
   });
});
