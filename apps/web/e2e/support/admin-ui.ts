import { expect, type Locator, type Page } from "@playwright/test";

export function rowFor(page: Page, title: string) {
   return page.getByRole("listitem").filter({ hasText: title });
}

export async function openEditor(page: Page): Promise<void> {
   await page.goto("/admin/feedback");
   await expect(
      page.getByRole("heading", { name: "Platform Feedback", exact: true })
   ).toBeVisible();

   const dialog = page.getByRole("dialog", { name: "New feedback form" });
   await expect(async () => {
      await page.getByRole("button", { name: "New feedback" }).click();
      await expect(dialog).toBeVisible({ timeout: 1_000 });
   }).toPass({ timeout: 20_000 });
}

export interface MixedFormOptions {
   title: string;
   description?: string;
   strict?: boolean;
   textRequired?: boolean;
   beforeCreate?: (dialog: Locator) => Promise<void>;
}

/**
 * Creates a two-question form through the real admin editor:
 * question 1 is text, question 2 is a required single-choice poll.
 */
export async function createMixedForm(
   page: Page,
   options: MixedFormOptions
): Promise<void> {
   const {
      title,
      description = "E2E mixed feedback form",
      strict = false,
      textRequired = true,
      beforeCreate,
   } = options;

   await openEditor(page);

   const dialog = page.getByRole("dialog", { name: "New feedback form" });
   await dialog.getByLabel("Title").fill(title);
   await dialog.getByLabel("Description (optional)").fill(description);

   await dialog
      .getByRole("textbox", { name: "Question 1" })
      .fill("What is working well?");

   if (!textRequired) {
      await dialog.getByRole("checkbox", { name: "Required" }).first().click();
   }

   if (strict) {
      await dialog.getByRole("switch", { name: "Strict feedback" }).click();
   }

   await dialog.getByRole("button", { name: "Add question" }).click();
   await dialog
      .getByRole("textbox", { name: "Question 2" })
      .fill("Which study block do you prefer?");

   await dialog.getByRole("combobox", { name: "Answer type" }).nth(1).click();
   await page.getByRole("option", { name: "Single-choice poll" }).click();

   await dialog
      .getByRole("textbox", { name: "Question 2 option 1" })
      .fill("Morning");
   await dialog
      .getByRole("textbox", { name: "Question 2 option 2" })
      .fill("Evening");

   if (beforeCreate) {
      await beforeCreate(dialog);
   }

   await dialog.getByRole("button", { name: "Create draft" }).click();

   await expect(
      page.getByText("Feedback form created as a draft.")
   ).toBeVisible();
   await expect(dialog).toBeHidden();
}

export async function publishForm(page: Page, title: string): Promise<void> {
   const row = rowFor(page, title);
   await row.getByRole("button", { name: "Publish" }).click();
   await expect(page.getByText("Feedback form published.")).toBeVisible();
   await expect(
      row.getByText("Active", { exact: true }).filter({ visible: true })
   ).toBeVisible();
}

export async function closeForm(page: Page, title: string): Promise<void> {
   const row = rowFor(page, title);
   await row.getByRole("button", { name: "Close" }).click();
   await expect(page.getByText("Feedback form closed.")).toBeVisible();
   await expect(
      row.getByText("Closed", { exact: true }).filter({ visible: true })
   ).toBeVisible();
}
