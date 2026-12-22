import { expect, test } from "@playwright/test";
import { STORAGE_STATE } from "./support/state";

const cookie = "holdmetoit_preview_as_participant";

test.describe("Participant preview", () => {
   test.use({ storageState: STORAGE_STATE.admin });

   test("switches in both directions and persists across reloads", async ({
      page,
      context,
   }) => {
      await page.goto("/");
      const enter = page.getByRole("button", {
         name: "Switch to participant view",
      });
      const exit = page.getByRole("button", { name: "Exit participant view" });
      const admin = page.getByTestId("admin-nav-link");
      await expect(admin).toBeVisible();
      await enter.click();
      await expect(exit).toBeEnabled();
      await expect(admin).toHaveCount(0);
      expect(
         (await context.cookies()).find((c) => c.name === cookie)?.value
      ).toBe("true");
      await page.reload();
      await expect(exit).toBeEnabled();
      await page.keyboard.press("Control+Shift+KeyU");
      await expect(enter).toBeEnabled();
      await expect(admin).toBeVisible();
      await page.reload();
      await expect(admin).toBeVisible();
      expect((await context.cookies()).some((c) => c.name === cookie)).toBe(
         false
      );
      await expect(enter).toBeEnabled();
      await page.keyboard.press("Control+Shift+KeyU");
      await exit.click();
      await expect(admin).toBeVisible();
   });

   test("ignores repeated input during a request and can retry a network failure", async ({
      page,
      context,
   }) => {
      await page.goto("/");
      const enter = page.getByRole("button", {
         name: "Switch to participant view",
      });
      let requests = 0;
      let unblock!: () => void;
      const gate = new Promise<void>((resolve) => {
         unblock = resolve;
      });
      await page.route("**/*", async (route) => {
         if (!route.request().headers()["next-action"]) return route.continue();
         requests++;
         await gate;
         await route.abort("failed");
      });
      try {
         await enter.click();
         await expect.poll(() => requests).toBe(1);
         await expect(enter).toBeDisabled();
         await page.keyboard.press("Control+Shift+KeyU");
         await page.keyboard.press("Control+Shift+KeyU");
      } finally {
         unblock();
      }
      await expect(
         page.getByText("Couldn’t switch views.", { exact: false })
      ).toBeVisible();
      expect(requests).toBe(1);
      expect((await context.cookies()).some((c) => c.name === cookie)).toBe(
         false
      );
      await page.unrouteAll({ behavior: "wait" });
      await enter.click();
      await expect(
         page.getByRole("button", { name: "Exit participant view" })
      ).toBeEnabled();
   });
   test("exits query preview and retains unrelated URL state at 360px", async ({
      page,
   }) => {
      await page.setViewportSize({ width: 360, height: 740 });
      await page.goto("/?as=participant&tab=tasks#today");
      await page.getByRole("button", { name: "Exit participant view" }).click();
      await expect(page).toHaveURL(/\/\?tab=tasks#today$/);
      await expect(page.getByTestId("admin-nav-link")).toBeVisible();
      expect(
         await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth
         )
      ).toBe(true);
   });
});

for (const role of ["guest", "participant"] as const) {
   test.describe(role, () => {
      test.use({
         storageState:
            role === "guest"
               ? { cookies: [], origins: [] }
               : STORAGE_STATE.participant1,
      });
      test("does not offer preview controls", async ({ page, context }) => {
         await page.goto("/");
         await expect(page.locator("header").first()).toBeVisible();
         await expect(page.locator("header [aria-keyshortcuts]")).toHaveCount(
            0
         );
         await page.keyboard.press("Control+Shift+KeyU");
         expect((await context.cookies()).some((c) => c.name === cookie)).toBe(
            false
         );
      });
   });
}
