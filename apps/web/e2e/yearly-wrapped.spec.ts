import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { storyFixture } from "../features/yearly-wrapped/test/edition-fixtures";
import { getPrisma, E2E_PARTICIPANT_1_ID as userId } from "./support/database";
import { newRoleContext, STORAGE_STATE } from "./support/state";

const key = "yearly_wrapped_v1";
test.use({
   storageState: STORAGE_STATE.participant1,
   timezoneId: "America/Los_Angeles",
   reducedMotion: "reduce",
});
for (const width of [360, 1366])
   test(
      width +
         " Home → PNG → dismiss → private archive → historical replay and rollback",
      async ({ page, browser }) => {
         test.setTimeout(180000);
         const db = await getPrisma();
         const sparse = storyFixture("sparse");
         if (sparse.kind !== "ready") throw Error("Expected synthetic facts");
         const { partners, ...base } = sparse.data.facts;
         expect(partners).toEqual([]);
         await db.featureFlag.create({
            data: {
               key,
               createdBy: "e2e-admin",
               name: "Yearly Wrapped",
               rolloutMode: "GLOBAL",
            },
         });
         try {
            for (const year of [2026, 2027]) {
               const facts = JSON.parse(
                  JSON.stringify(base).replaceAll("2026-", year + "-")
               );
               await db.yearlyWrappedEdition.create({
                  data: {
                     year,
                     revision: 1,
                     state: "PUBLISHED",
                     publishedAt: new Date(year + "-12-23"),
                     sourceRef: "synthetic",
                     sourceDigest: "test",
                     sourceAsOf: new Date(year + "-12-12"),
                     coverageStart: new Date(year + "-01-01"),
                     through: new Date(year + "-12-11"),
                     zone: "UTC",
                     releaseAt: new Date(year + "-12-24T00:00:00Z"),
                     homeUntil: new Date(year + 1 + "-01-06T18:30:00Z"),
                     dailyCapSeconds: 50400,
                     rulesVersion: 1,
                     templateVersion: 1,
                     community: {
                        totalSeconds: base.totalSeconds,
                        activeMembers: 1,
                     },
                     expectedCount: 1,
                     snapshots: { create: { userId, facts } },
                  },
               });
            }
            const play = page.getByText("Play your 2027 Wrapped");
            const close = page.getByLabel("Close Wrapped");
            await page.setViewportSize({
               width,
               height: width === 360 ? 640 : 768,
            });
            await page.goto("/");
            await expect(play).toBeVisible();
            await expect(page.locator("[data-scene]")).toHaveCount(0);
            await play.click();
            await expect(page.locator("svg[data-scene]")).toBeVisible();
            const download = page.waitForEvent("download", { timeout: 15000 });
            await page.getByLabel("Save PNG").click();
            expect(
               (await readFile(await (await download).path()))
                  .subarray(0, 8)
                  .toString("hex")
            ).toBe("89504e470d0a1a0a");
            await close.click();
            await page.getByLabel("Dismiss Yearly Wrapped").click();
            await expect
               .poll(() =>
                  db.yearlyWrappedDismissal.count({
                     where: { userId, year: 2027 },
                  })
               )
               .toBe(1);
            await page.reload();
            await expect(play).toHaveCount(0);
            const second = await newRoleContext(browser, "participant1");
            try {
               const other = await second.newPage();
               await other.goto("/");
               await expect(
                  other.getByRole("heading", { name: /Welcome/ })
               ).toBeVisible();
               await expect(
                  other.getByText("Play your 2027 Wrapped")
               ).toHaveCount(0);
            } finally {
               await second.close();
            }
            await page.goto("/profile?tab=wrapped");
            await expect(page).toHaveURL(/@e2e_one\?tab=wrapped/);
            await expect(
               page.getByRole("article").getByRole("heading")
            ).toHaveText(["2027 Wrapped", "2026 Wrapped"]);
            await expect(
               page.getByText("Through December 11, 2026 UTC")
            ).toBeVisible();
            expect(
               await page.evaluate(() => document.documentElement.scrollWidth)
            ).toBeLessThanOrEqual(width);
            await page.getByTestId("tab-settings").click();
            await page.goBack();
            const historical = page.getByText("Play your 2026 Wrapped");
            await historical.click();
            await expect(page.locator("svg[data-scene]")).toBeVisible();
            await close.click();
            await db.featureFlag.update({
               where: { key },
               data: { rolloutMode: "DISABLED" },
            });
            await historical.click();
            await expect(
               page.getByText("This story is unavailable.")
            ).toBeVisible();
            await close.click();
            await page.reload();
            await expect(page.getByTestId("tab-wrapped")).toHaveCount(0);
            expect(
               await db.yearlyWrappedSnapshot.count({ where: { userId } })
            ).toBe(2);
            await db.featureFlag.update({
               where: { key },
               data: { rolloutMode: "GLOBAL" },
            });
            const visitor = await newRoleContext(browser, "participant2");
            try {
               const other = await visitor.newPage();
               await other.goto("/@e2e_one?tab=wrapped");
               await expect(other.getByTestId("tab-overview")).toBeVisible();
               await expect(other.getByTestId("tab-wrapped")).toHaveCount(0);
               await other.goto("/profile?tab=wrapped");
               await expect(
                  other.getByText("Go to Home", { exact: true })
               ).toBeVisible();
            } finally {
               await visitor.close();
            }
         } finally {
            await db.yearlyWrappedDismissal.deleteMany({
               where: { userId, year: 2027 },
            });
            await db.yearlyWrappedEdition.deleteMany({
               where: { sourceRef: "synthetic" },
            });
            await db.featureFlag.delete({ where: { key } });
         }
      }
   );
