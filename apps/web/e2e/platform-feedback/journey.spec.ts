import { expect, test, type BrowserContext } from "@playwright/test";

import {
   closeForm,
   createMixedForm,
   publishForm,
   rowFor,
} from "../support/admin-ui";
import {
   resetPlatformFeedback,
   setPlatformFormRollout,
} from "../support/database";
import { newRoleContext } from "../support/state";

test.describe.serial("platform feedback cross-role journey", () => {
   const title = "E2E journey feedback";
   let adminContext: BrowserContext;
   let participant1Context: BrowserContext;
   let participant2Context: BrowserContext;

   test.beforeAll(async ({ browser }) => {
      await resetPlatformFeedback();
      await setPlatformFormRollout("GLOBAL");
      adminContext = await newRoleContext(browser, "admin");
      participant1Context = await newRoleContext(browser, "participant1");
      participant2Context = await newRoleContext(browser, "participant2");
   });

   test.afterAll(async () => {
      await Promise.all([
         adminContext?.close(),
         participant1Context?.close(),
         participant2Context?.close(),
      ]);
   });

   test("admin creates, two participants answer, and results stay aggregate-only", async () => {
      const adminPage = await adminContext.newPage();
      await createMixedForm(adminPage, { title, textRequired: false });
      await publishForm(adminPage, title);

      const participant1Page = await participant1Context.newPage();
      await participant1Page.goto("/");
      const participant1Dialog = participant1Page.getByRole("dialog", {
         name: title,
      });
      await expect(participant1Dialog).toBeVisible();
      await participant1Dialog
         .getByRole("textbox", { name: /what is working well/i })
         .fill("Small groups help");
      await participant1Dialog.getByRole("radio", { name: "Morning" }).check();
      await participant1Dialog
         .getByRole("button", { name: "Submit feedback" })
         .click();
      await expect(
         participant1Page.getByText("Thanks for your feedback.")
      ).toBeVisible();
      await expect(
         participant1Page.getByRole("dialog", { name: title })
      ).toHaveCount(0);

      const participant2Page = await participant2Context.newPage();
      await participant2Page.goto("/");
      const participant2Dialog = participant2Page.getByRole("dialog", {
         name: title,
      });
      await expect(participant2Dialog).toBeVisible();
      await participant2Dialog.getByRole("radio", { name: "Evening" }).check();
      await participant2Dialog
         .getByRole("button", { name: "Submit feedback" })
         .click();
      await expect(
         participant2Page.getByText("Thanks for your feedback.")
      ).toBeVisible();
      await expect(
         participant2Page.getByRole("dialog", { name: title })
      ).toHaveCount(0);

      await adminPage.reload();
      const row = rowFor(adminPage, title);
      await expect(
         row.getByRole("button", { name: /Responses \(2\)/ })
      ).toBeVisible();
      await row.getByRole("button", { name: /Responses \(2\)/ }).click();

      const sheet = adminPage.getByRole("dialog", { name: title });
      await expect(sheet).toBeVisible();
      await expect(
         sheet.getByRole("heading", { name: "Poll results" })
      ).toBeVisible();
      await expect(sheet.getByText("2 of 2 answered")).toBeVisible();
      await expect(sheet.getByText("Morning", { exact: true })).toBeVisible();
      await expect(sheet.getByText("Evening", { exact: true })).toBeVisible();
      await expect(sheet.getByText("50%", { exact: true })).toHaveCount(2);

      await expect(
         sheet.getByRole("heading", { name: "Written answers" })
      ).toBeVisible();
      await expect(sheet.getByText("1 of 1")).toBeVisible();
      await expect(
         sheet.getByText("E2E Participant One", { exact: true })
      ).toBeVisible();
      await expect(sheet.getByText("Small groups help")).toBeVisible();
      await expect(
         sheet.getByText("E2E Participant Two", { exact: true })
      ).toHaveCount(0);

      await adminPage.keyboard.press("Escape");
      await expect(sheet).toBeHidden();

      await row.getByRole("button", { name: "Edit" }).click();
      const editor = adminPage.getByRole("dialog", {
         name: "Edit feedback form",
      });
      await expect(
         editor.getByText(/Questions are locked because this form/)
      ).toBeVisible();
   });

   test("closing the form stops new participant popups", async () => {
      const pendingContext = await newRoleContext(
         adminContext.browser()!,
         "participant3"
      );
      try {
         const pendingPage = await pendingContext.newPage();
         await pendingPage.goto("/");
         await expect(
            pendingPage.getByRole("dialog", { name: title })
         ).toBeVisible();

         const adminPage = await adminContext.newPage();
         await adminPage.goto("/admin/feedback");
         await closeForm(adminPage, title);

         await pendingPage.reload();
         await expect(
            pendingPage.getByRole("dialog", { name: title })
         ).toHaveCount(0);
      } finally {
         await pendingContext.close();
      }
   });
});
