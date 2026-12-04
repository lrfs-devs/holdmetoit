import { expect, test, type Page } from "@playwright/test";

import {
   resetPlatformFeedback,
   seedPlatformForm,
   setPlatformFormRollout,
} from "../support/database";
import { newRoleContext, STORAGE_STATE } from "../support/state";

test.use({ storageState: STORAGE_STATE.participant1 });

test.beforeEach(async () => {
   await resetPlatformFeedback();
   await setPlatformFormRollout("GLOBAL");
});

async function gotoHome(page: Page): Promise<void> {
   await page.goto("/");
}

const textAndPollForm = (isStrict = false) => ({
   title: "E2E participant feedback",
   description: "Help us improve the study cockpit.",
   isStrict,
   questions: [
      {
         prompt: "What is working well?",
         type: "TEXT" as const,
         isRequired: true,
      },
      {
         prompt: "Which study block do you prefer?",
         type: "CHOICE" as const,
         isRequired: true,
         options: ["Morning", "Evening"],
      },
   ],
});

test.describe("platform feedback participant flow", () => {
   test("validates, restores a draft, submits, and stays submitted", async ({
      page,
      browser,
   }) => {
      const form = await seedPlatformForm(textAndPollForm());
      const title = form.title;
      const pollQuestion = form.questions.find(
         (question) => question.type === "CHOICE"
      )!;
      const morningOptionId = pollQuestion.options.find(
         (option) => option.label === "Morning"
      )!.id;

      await gotoHome(page);
      const dialog = page.getByRole("dialog", { name: title });
      await expect(dialog).toBeVisible();

      await dialog.getByRole("button", { name: "Submit feedback" }).click();

      await expect(
         dialog.getByText("This question is required.")
      ).toBeVisible();
      await expect(dialog.getByText("Choose an option.")).toBeVisible();

      const textarea = dialog.getByRole("textbox", {
         name: /what is working well/i,
      });
      const group = dialog.getByRole("radiogroup", {
         name: /which study block/i,
      });
      await expect(textarea).toHaveAttribute("aria-required", "true");
      await expect(textarea).toHaveAttribute("aria-invalid", "true");
      await expect(group).toHaveAttribute("aria-required", "true");
      await expect(group).toHaveAttribute("aria-invalid", "true");

      await textarea.fill("Small groups help");
      await dialog.getByRole("radio", { name: "Morning" }).check();

      await page.waitForFunction(
         ({ text, optionId }) =>
            Object.values(window.localStorage).some((value) => {
               try {
                  const draft = JSON.parse(value) as {
                     v?: number;
                     answers?: Record<string, string>;
                  };
                  const answers = Object.values(draft.answers ?? {});
                  return (
                     draft.v === 3 &&
                     answers.includes(text) &&
                     answers.includes(optionId)
                  );
               } catch {
                  return false;
               }
            }),
         { text: "Small groups help", optionId: morningOptionId }
      );

      await page.reload();
      const restoredDialog = page.getByRole("dialog", { name: title });
      await expect(restoredDialog).toBeVisible();
      await expect(
         restoredDialog.getByRole("textbox", { name: /what is working well/i })
      ).toHaveValue("Small groups help");
      await expect(
         restoredDialog.getByRole("radio", { name: "Morning" })
      ).toBeChecked();

      await restoredDialog
         .getByRole("button", { name: "Submit feedback" })
         .click();

      await expect(page.getByText("Thanks for your feedback.")).toBeVisible();
      await expect(page.getByRole("dialog", { name: title })).toHaveCount(0);

      await page.reload();
      await expect(page.getByRole("dialog", { name: title })).toHaveCount(0);

      const freshContext = await newRoleContext(browser, "participant1");
      try {
         const freshPage = await freshContext.newPage();
         await freshPage.goto("/");
         await expect(
            freshPage.getByRole("dialog", { name: title })
         ).toHaveCount(0);
      } finally {
         await freshContext.close();
      }
   });

   test("dismisses a non-strict form for the browser session only", async ({
      page,
      browser,
   }) => {
      const form = await seedPlatformForm({
         title: "E2E dismissible feedback",
         questions: [
            { prompt: "Anything to share?", type: "TEXT", isRequired: false },
         ],
      });
      const title = form.title;

      await gotoHome(page);
      const dialog = page.getByRole("dialog", { name: title });
      await expect(dialog).toBeVisible();

      await dialog.getByRole("button", { name: "Not now" }).click();
      await expect(page.getByRole("dialog", { name: title })).toHaveCount(0);

      await expect
         .poll(async () =>
            (await page.context().cookies()).some(
               (cookie) =>
                  cookie.name === `hmt_pf_dismissed_${form.id}` &&
                  Boolean(cookie.value)
            )
         )
         .toBe(true);

      await page.reload();
      await expect(page.getByRole("dialog", { name: title })).toHaveCount(0);

      const freshContext = await newRoleContext(browser, "participant1");
      try {
         const freshPage = await freshContext.newPage();
         await freshPage.goto("/");
         await expect(
            freshPage.getByRole("dialog", { name: title })
         ).toBeVisible();
      } finally {
         await freshContext.close();
      }
   });

   test("blocks every dismissal path for strict feedback", async ({ page }) => {
      const form = await seedPlatformForm({
         title: "E2E strict feedback",
         isStrict: true,
         questions: [
            {
               prompt: "Why did you join this challenge?",
               type: "TEXT",
               isRequired: true,
            },
         ],
      });
      const title = form.title;

      await gotoHome(page);
      const dialog = page.getByRole("dialog", { name: title });
      await expect(dialog).toBeVisible();

      await expect(dialog.getByLabel("Close dialog")).toHaveCount(0);
      await expect(dialog.getByRole("button", { name: "Not now" })).toHaveCount(
         0
      );

      await page.keyboard.press("Escape");
      await expect(dialog).toBeVisible();

      await page.mouse.click(5, 5);
      await expect(dialog).toBeVisible();

      await page.context().addCookies([
         {
            name: `hmt_pf_dismissed_${form.id}`,
            value: String(Date.now()),
            domain: "127.0.0.1",
            path: "/",
         },
      ]);
      await page.reload();
      await expect(page.getByRole("dialog", { name: title })).toBeVisible();

      await page.getByRole("button", { name: "Submit feedback" }).click();
      await expect(page.getByText("This question is required.")).toBeVisible();

      await page
         .getByRole("textbox", { name: /why did you join this challenge/i })
         .fill("To build a consistent routine.");
      await page.getByRole("button", { name: "Submit feedback" }).click();

      await expect(page.getByText("Thanks for your feedback.")).toBeVisible();
      await page.reload();
      await expect(page.getByRole("dialog", { name: title })).toHaveCount(0);
   });

   test("does not show the popup when the flag is disabled", async ({
      page,
   }) => {
      const form = await seedPlatformForm({
         title: "E2E flag-off feedback",
         questions: [{ prompt: "Hidden?", type: "TEXT", isRequired: false }],
      });

      await setPlatformFormRollout("DISABLED");
      try {
         await gotoHome(page);
         await expect(
            page.getByRole("dialog", { name: form.title })
         ).toHaveCount(0);
      } finally {
         await setPlatformFormRollout("GLOBAL");
      }
   });
});
