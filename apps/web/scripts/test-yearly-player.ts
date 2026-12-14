import assert from "node:assert/strict";
import path from "node:path";

import { chromium, expect } from "@playwright/test";

import { storyFixture } from "../features/yearly-wrapped/test/edition-fixtures";
import type {
   ReadResult,
   StoryPayload,
} from "../features/yearly-wrapped/domain/replay";
import { composeStory } from "../features/yearly-wrapped/domain/story";

import { buildGallery } from "./yearly-gallery";
async function run() {
   const mount = await buildGallery();
   const browser = await chromium.launch({
      channel: process.env.WRAPPED_BROWSER_CHANNEL || undefined,
   });
   try {
      const page = await browser.newPage({ reducedMotion: "reduce" });
      page.setDefaultTimeout(5000);
      const errors: string[] = [];
      page.on("pageerror", (err) => {
         console.log(err.message);
         errors.push(err.message);
      });
      const full = storyFixture("full");
      assert(full.kind === "ready");
      full.data.facts.unpardonedCount = 1;
      full.data.facts.verifiedTasksDone = 4;
      full.data.facts.events.forEach(
         (e) => (e.title += " · " + "光Study".repeat(15))
      );
      let result: ReadResult<StoryPayload> = full,
         valid = true;
      const face = await mount(
         page,
         () => result,
         () => (valid ? Date.now() + 3600000 : null)
      );
      const launch = page.getByRole("button", {
         name: "Play your 2026 Wrapped",
      });
      const art = page.locator("svg[data-scene]");
      const key = (name: string) => page.keyboard.press(name);
      const capture = async (name: string) => {
         if (process.env.WRAPPED_SCREENSHOTS)
            await page.screenshot({
               path: path.join(process.env.WRAPPED_SCREENSHOTS, name + ".png"),
            });
      };
      const close = async () => {
         await key("Escape");
         await expect(launch).toBeFocused();
      };
      const open = async () => {
         await launch.click();
         await expect(art).toHaveAttribute("data-scene", "opening");
      };
      const list = composeStory(full);
      assert(list.kind === "ready");
      for (const [width, height, mascot] of [
         [1366, 768, "CAT"],
         [1920, 1080, "DOG"],
         [360, 640, "BUNNY"],
         [683, 384, "GOOGLY_EYES"],
      ] as const) {
         await page.setViewportSize({ width, height });
         await page.evaluate(
            (m) => localStorage.setItem("hmt:wrapped:mascot_preference", m),
            mascot
         );
         await open();
         await page.evaluate(() => document.fonts.ready);
         await key("Shift+Tab");
         await expect(page.getByLabel("Next scene")).toBeFocused();
         await key("Tab");
         await expect(
            page.getByRole("group", { name: "Story controls" })
         ).toBeFocused();
         for (const [i, scene] of list.data.entries()) {
            if (i) await key("ArrowRight");
            await expect(art).toHaveAttribute("data-scene", scene.id);
            await expect(
               page.getByText(i + 1 + " / " + list.data.length, { exact: true })
            ).toBeVisible();
            const overflow = await art.evaluate((svg) => {
               const box = svg.getBoundingClientRect();
               const issues: string[] = [];
               for (const node of svg.querySelectorAll("text")) {
                  if (!node.textContent) continue;
                  const r = node.getBoundingClientRect();
                  if (
                     r.x < box.x - 1 ||
                     r.right > box.right + 1 ||
                     r.y < box.y ||
                     r.bottom > box.bottom
                  )
                     issues.push(node.textContent);
               }
               for (const button of document.querySelectorAll(
                  '[role="dialog"] button'
               )) {
                  const r = button.getBoundingClientRect();
                  if (
                     r.left < 0 ||
                     r.right > innerWidth ||
                     r.top < 0 ||
                     r.bottom > innerHeight
                  )
                     issues.push(button.textContent || "button");
               }
               if (document.documentElement.scrollWidth > innerWidth)
                  issues.push("page overflow");
               return issues;
            });
            assert.deepEqual(
               overflow,
               [],
               width + " " + scene.id + " " + overflow.join(", ")
            );
            await capture(width + "-" + scene.id);
            if (["personality", "comeback", "heatmap"].includes(scene.id)) {
               // Exercise the actual browser SVG -> image -> origin-clean canvas path.
               const pixels = await art.evaluate(async (svg) => {
                  const copy = svg.cloneNode(true) as SVGSVGElement;
                  const styles = getComputedStyle(svg);
                  for (const token of Array.from(styles).filter(
                     (k) => k.startsWith("--color-") || k === "--font-display"
                  ))
                     copy.style.setProperty(
                        token,
                        styles.getPropertyValue(token)
                     );
                  const { width, height } = copy.viewBox.baseVal;
                  copy.setAttribute("width", String(width));
                  copy.setAttribute("height", String(height));
                  const image = new Image();
                  const url = URL.createObjectURL(
                     new Blob([new XMLSerializer().serializeToString(copy)], {
                        type: "image/svg+xml",
                     })
                  );
                  try {
                     image.src = url;
                     await image.decode();
                     const canvas = document.createElement("canvas");
                     canvas.width = width;
                     canvas.height = height;
                     const context = canvas.getContext("2d")!;
                     context.drawImage(image, 0, 0);
                     return context
                        .getImageData(0, 0, width, height)
                        .data.filter((v, i) => i % 4 === 0 && v > 175).length;
                  } finally {
                     URL.revokeObjectURL(url);
                  }
               });
               assert(pixels > 300);
            }
         }
         await page.getByRole("button", { name: "Replay" }).click();
         await expect(art).toHaveAttribute("data-scene", "opening");
         await close();
         console.log(
            width + "×" + height + " · all 15 scenes, replay and canvas passed"
         );
      }
      await page.setViewportSize({ width: 360, height: 740 });
      result = { kind: "retry" };
      await launch.click();
      await expect(page.getByText("Try again")).toBeVisible();
      await capture("retry");
      result = storyFixture("sparse");
      assert(result.kind === "ready");
      result.data.ownerName = "";
      await page.getByText("Try again").click();
      await expect(page.getByText("1 / 6", { exact: true })).toBeVisible();
      await expect(art).toContainText("Your 2026 Wrapped");
      await capture("first-day-opening");
      await page.getByLabel("Next scene").click();
      await expect(art).toHaveAttribute("data-scene", "time");
      await expect(art).toContainText("00:17:00");
      await key("Space");
      await expect(art).toHaveAttribute("data-scene", "heatmap");
      await key("ArrowLeft");
      await expect(art).toHaveAttribute("data-scene", "time");
      for (const id of ["heatmap", "personality", "together", "finale"]) {
         await key("ArrowRight");
         await expect(art).toHaveAttribute("data-scene", id);
         await capture("first-day-" + id);
      }
      await expect(art).toContainText("First Chapter");
      await close();
      result = storyFixture("anonymous");
      await open();
      for (let i = 0; i < 8; i++) await key("ArrowRight");
      await expect(art).toHaveAttribute("data-scene", "teammates");
      await expect(art).toContainText("with a teammate");
      await expect(art).not.toContainText("Sky");
      await capture("anonymous-teammate");
      await close();
      // Long clocks, three co-leaders, a hidden name and a missing avatar.
      assert(result.kind === "ready");
      result.data.facts.partners.push(
         { name: "Ari", sharedCount: 2 },
         { name: "光", sharedCount: 2 }
      );
      result.data.facts.totalSeconds = 1234 * 3600 + 1;
      result.data.community = null;
      await open();
      await key("ArrowRight");
      await expect(art).toContainText("1234:00:01");
      await capture("four-digit-hours");
      for (let i = 0; i < 7; i++) await key("ArrowRight");
      await expect(art).toContainText("with each of 3 teammates");
      await capture("tied-teammates");
      await close();
      result = { kind: "empty" };
      await launch.click();
      await expect(page.getByText("Explore challenges")).toBeVisible();
      await capture("empty");
      await close();
      await page.emulateMedia({ reducedMotion: "no-preference" });
      result = storyFixture("anonymous");
      await open();
      await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
      await key("Space");
      await expect(
         page.getByRole("button", { name: "Play", exact: true })
      ).toBeVisible();
      await key("Space");
      await expect(art).toHaveAttribute("data-scene", "time", {
         timeout: 6500,
      });
      await page.evaluate(() => {
         Object.defineProperty(document, "hidden", {
            value: true,
            configurable: true,
         });
         document.dispatchEvent(new Event("visibilitychange"));
      });
      await expect(art).toBeHidden();
      await page.evaluate(() => {
         Reflect.deleteProperty(document, "hidden");
         document.dispatchEvent(new Event("visibilitychange"));
      });
      await expect(
         page.getByRole("button", { name: "Play", exact: true })
      ).toBeVisible();
      valid = false;
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(art).toHaveCount(0);
      await expect(page.getByText("This story is unavailable.")).toBeVisible();
      await capture("expired");
      await close();
      assert.deepEqual(errors, []);
      console.log(
         "Passed retry, empty, sparse, keyboard, pointer, auto-advance, hide/resume and expired session. Outfit loaded",
         Boolean(face)
      );
   } finally {
      await browser.close();
   }
}
run().catch((error) => {
   console.error(error);
   process.exitCode = 1;
});
