import fs from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";

import {
   E2E_PARTICIPANT_1_ID,
   E2E_PARTICIPANT_2_ID,
   resetPlatformFeedback,
   seedPlatformForm,
   seedSubmittedResponse,
   setPlatformFormRollout,
} from "../support/database";
import { E2E_BASE_URL, STORAGE_STATE } from "../support/state";

const screenshotDir = path.resolve(
   process.cwd(),
   "../../test-results/web-e2e/screenshots"
);

const mixedQuestions = [
   {
      prompt: "What is working well?",
      type: "TEXT" as const,
      isRequired: false,
   },
   {
      prompt: "Which study block do you prefer?",
      type: "CHOICE" as const,
      isRequired: true,
      options: ["Morning", "Evening"],
   },
];

test.beforeEach(async () => {
   await resetPlatformFeedback();
   await setPlatformFormRollout("GLOBAL");
});

test("captures platform feedback screenshots for the PR", async ({
   browser,
}) => {
   fs.mkdirSync(screenshotDir, { recursive: true });

   const form = await seedPlatformForm({
      title: "Platform feedback",
      description:
         "Help us shape the study cockpit. Written answers are attributed; poll results stay anonymous.",
      questions: mixedQuestions,
   });

   const textQuestion = form.questions.find(
      (question) => question.type === "TEXT"
   )!;
   const pollQuestion = form.questions.find(
      (question) => question.type === "CHOICE"
   )!;
   const [morning, evening] = pollQuestion.options;

   await seedSubmittedResponse({
      formId: form.id,
      userId: E2E_PARTICIPANT_1_ID,
      answers: [
         {
            questionId: textQuestion.id,
            value: "Small groups help me stay consistent.",
         },
         { questionId: pollQuestion.id, optionId: morning.id },
      ],
   });
   await seedSubmittedResponse({
      formId: form.id,
      userId: E2E_PARTICIPANT_2_ID,
      answers: [{ questionId: pollQuestion.id, optionId: evening.id }],
   });

   const adminContext = await browser.newContext({
      baseURL: E2E_BASE_URL,
      storageState: STORAGE_STATE.admin,
      viewport: { width: 1440, height: 1200 },
   });
   try {
      const adminPage = await adminContext.newPage();
      await adminPage.goto("/admin/feedback");
      await expect(
         adminPage.getByRole("heading", {
            name: "Platform Feedback",
            exact: true,
         })
      ).toBeVisible();
      await adminPage.screenshot({
         path: path.join(screenshotDir, "admin-list.png"),
      });

      const editorDialog = adminPage.getByRole("dialog");

      const resultsSheet = adminPage.getByRole("dialog");
      await adminPage.getByRole("button", { name: /Responses \(2\)/ }).click();
      await expect(resultsSheet).toBeVisible();
      await expect(
         resultsSheet.getByRole("heading", { name: "Poll results" })
      ).toBeVisible();
      await expect(
         resultsSheet.getByRole("heading", { name: "Written answers" })
      ).toBeVisible();
      await expect(resultsSheet.getByText("50%", { exact: true })).toHaveCount(
         2
      );
      await adminPage.screenshot({
         path: path.join(screenshotDir, "admin-results.png"),
      });
      await adminPage.keyboard.press("Escape");
      await expect(resultsSheet).toBeHidden();

      await resetPlatformFeedback();
      await seedPlatformForm({
         title: "New feedback form",
         status: "DRAFT",
         questions: mixedQuestions,
      });
      await adminPage.reload();
      await expect(
         adminPage.getByRole("heading", {
            name: "Platform Feedback",
            exact: true,
         })
      ).toBeVisible();
      await adminPage.getByRole("button", { name: "Edit" }).click();
      await expect(editorDialog).toBeVisible();
      await expect(
         editorDialog.getByRole("textbox", { name: "Question 2 option 1" })
      ).toBeVisible();
      await adminPage.waitForTimeout(500);
      await adminPage.screenshot({
         path: path.join(screenshotDir, "admin-editor.png"),
      });
   } finally {
      await adminContext.close();
   }

   await resetPlatformFeedback();
   const previewForm = await seedPlatformForm({
      title: "Quick feedback",
      description: "Two questions, about a minute.",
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

   const participantContext = await browser.newContext({
      baseURL: E2E_BASE_URL,
      storageState: STORAGE_STATE.participant1,
      viewport: { width: 1280, height: 900 },
   });
   try {
      const participantPage = await participantContext.newPage();
      await participantPage.goto("/");
      await expect(
         participantPage.getByRole("dialog", { name: previewForm.title })
      ).toBeVisible();
      await participantPage.screenshot({
         path: path.join(screenshotDir, "participant-popup.png"),
      });

      await participantPage.setViewportSize({ width: 390, height: 844 });
      await participantPage.screenshot({
         path: path.join(screenshotDir, "participant-mobile.png"),
      });
   } finally {
      await participantContext.close();
   }

   await resetPlatformFeedback();
   const strictForm = await seedPlatformForm({
      title: "Required onboarding feedback",
      description:
         "Please answer before continuing. This form cannot be dismissed.",
      isStrict: true,
      questions: [
         {
            prompt: "Why did you join this challenge?",
            type: "TEXT",
            isRequired: true,
         },
      ],
   });

   const strictContext = await browser.newContext({
      baseURL: E2E_BASE_URL,
      storageState: STORAGE_STATE.participant1,
      viewport: { width: 1280, height: 900 },
   });
   try {
      const strictPage = await strictContext.newPage();
      await strictPage.goto("/");
      await expect(
         strictPage.getByRole("dialog", { name: strictForm.title })
      ).toBeVisible();
      await strictPage.screenshot({
         path: path.join(screenshotDir, "participant-strict.png"),
      });
   } finally {
      await strictContext.close();
   }
});
