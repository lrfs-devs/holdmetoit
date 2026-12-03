import { expect, test } from "@playwright/test";

import {
   closeForm,
   createMixedForm,
   publishForm,
   rowFor,
} from "../support/admin-ui";
import {
   E2E_PARTICIPANT_1_ID,
   resetPlatformFeedback,
   seedPlatformForm,
   seedSubmittedResponse,
   setPlatformFormRollout,
} from "../support/database";
import { STORAGE_STATE } from "../support/state";

test.use({ storageState: STORAGE_STATE.admin });

test.beforeEach(async () => {
   await resetPlatformFeedback();
   await setPlatformFormRollout("GLOBAL");
});

test.describe("platform feedback admin console", () => {
   test("creates a mixed text and poll draft with a live preview", async ({
      page,
   }) => {
      const title = "E2E mixed feedback";

      await createMixedForm(page, {
         title,
         beforeCreate: async (dialog) => {
            const preview = dialog.getByRole("complementary", {
               name: "Participant preview",
            });
            await expect(preview).toContainText(
               "Which study block do you prefer?"
            );
            await expect(preview).toContainText("Morning");
            await expect(preview).toContainText("Evening");
         },
      });

      const row = rowFor(page, title);
      await expect(row).toBeVisible();
      await expect(
         row.getByText("Draft", { exact: true }).filter({ visible: true })
      ).toBeVisible();
      await expect(row.getByText("2", { exact: true })).toBeVisible();
   });

   test("publishes, closes, and reopens a form", async ({ page }) => {
      const title = "E2E lifecycle form";
      await seedPlatformForm({
         title,
         status: "DRAFT",
         questions: [{ prompt: "How is your week going?", type: "TEXT" }],
      });

      await page.goto("/admin/feedback");
      await publishForm(page, title);

      const row = rowFor(page, title);
      await closeForm(page, title);
      await expect(row.getByRole("button", { name: "Reopen" })).toBeVisible();

      await row.getByRole("button", { name: "Reopen" }).click();
      await expect(page.getByText("Feedback form published.")).toBeVisible();
      await expect(
         row.getByText("Active", { exact: true }).filter({ visible: true })
      ).toBeVisible();
   });

   test("locks question structure after the first submitted response", async ({
      page,
   }) => {
      const title = "E2E locked form";
      const form = await seedPlatformForm({
         title,
         questions: [
            { prompt: "Written question", type: "TEXT" },
            {
               prompt: "Poll question",
               type: "CHOICE",
               options: ["Option A", "Option B"],
            },
         ],
      });
      await seedSubmittedResponse({
         formId: form.id,
         userId: E2E_PARTICIPANT_1_ID,
      });

      await page.goto("/admin/feedback");
      const row = rowFor(page, title);
      await expect(
         row.getByRole("button", { name: /Responses \(1\)/ })
      ).toBeVisible();

      await row.getByRole("button", { name: "Edit" }).click();
      const dialog = page.getByRole("dialog", { name: "Edit feedback form" });

      await expect(
         dialog.getByText(/Questions are locked because this form/)
      ).toBeVisible();
      await expect(
         dialog.getByRole("textbox", { name: "Question 1" })
      ).toBeDisabled();
      await expect(
         dialog.getByRole("combobox", { name: "Answer type" }).first()
      ).toBeDisabled();
      await expect(
         dialog.getByRole("textbox", { name: "Question 2 option 1" })
      ).toBeDisabled();

      await dialog.getByLabel("Title").fill("E2E locked form updated");
      await dialog.getByRole("button", { name: "Save changes" }).click();

      await expect(page.getByText("Feedback form updated.")).toBeVisible();
      await expect(rowFor(page, "E2E locked form updated")).toBeVisible();
   });

   test("deletes a form and returns focus to the heading", async ({ page }) => {
      const title = "E2E delete form";
      await seedPlatformForm({
         title,
         status: "DRAFT",
         questions: [{ prompt: "Delete me?", type: "TEXT" }],
      });

      await page.goto("/admin/feedback");
      const row = rowFor(page, title);
      await row.getByRole("button", { name: `Delete ${title}` }).click();

      const alert = page.getByRole("alertdialog", {
         name: "Delete feedback form?",
      });
      await expect(alert).toBeVisible();
      await alert.getByRole("button", { name: "Delete form" }).click();

      await expect(page.getByText("Feedback form deleted.")).toBeVisible();
      await expect(row).toBeHidden();
      await expect(page.getByText("No feedback forms yet")).toBeVisible();
      await expect(
         page.getByRole("heading", { name: "Platform Feedback", exact: true })
      ).toBeFocused();
   });

   test("hides the route and admin chip when the flag is disabled", async ({
      page,
   }) => {
      await setPlatformFormRollout("DISABLED");

      try {
         await page.goto("/admin/feedback");
         await expect(page).toHaveURL(/\/admin$/);
         await expect(
            page.getByRole("link", { name: "Platform Feedback" })
         ).toHaveCount(0);
      } finally {
         await setPlatformFormRollout("GLOBAL");
      }
   });
});
