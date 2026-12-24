import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { buildGallery } from "../scripts/yearly-gallery";
import { storyFixture } from "../features/yearly-wrapped/test/edition-fixtures";
import { composeStory } from "../features/yearly-wrapped/domain/story";

let mount: Awaited<ReturnType<typeof buildGallery>>;
test.beforeAll(async () => {
   mount = await buildGallery();
});
async function open(page: Page) {
   await page.getByText("Play your 2026 Wrapped").click();
   await expect(page.locator("svg[data-scene]")).toHaveAttribute(
      "data-scene",
      "opening"
   );
}
async function save(page: Page, label = "Save PNG") {
   const pending = page.waitForEvent("download", { timeout: 10000 });
   await page.getByLabel(label).click();
   const file = await pending;
   const bytes = await readFile(await file.path());
   expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
   return {
      name: file.suggestedFilename(),
      width: bytes.readUInt32BE(16),
      height: bytes.readUInt32BE(20),
      png: bytes.toString("base64"),
   };
}
// Compare browser-composited artwork and the saved file at a common scale.
// Downsampling tolerates differences in hinting and subpixel positioning.
async function compare(page: Page, png: string) {
   const live = await page
      .locator("svg[data-scene]")
      .screenshot({ style: '[role="status"] {visibility:hidden}' });
   const ratio = await page.evaluate(
      async ([live, png]) => {
         async function pixels(data: string) {
            const image = new Image();
            image.src = "data:image/png;base64," + data;
            await image.decode();
            const canvas = document.createElement("canvas");
            canvas.width = 240;
            canvas.height = image.width > image.height ? 135 : 300;
            const ctx = canvas.getContext("2d")!;
            ctx.imageSmoothingQuality = "high";
            ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
            return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
         }
         const a = await pixels(live),
            b = await pixels(png);
         let error = 0,
            ink = 0,
            bright = 0;
         for (let i = 0; i < a.length; i += 4) {
            for (let c = i; c < i + 3; c++) {
               error += Math.abs(a[c] - b[c]);
               ink += Math.max(0, a[c] - 40);
            }
            if (b[i] > 135) bright++;
         }
         return { relative: error / ink, bright };
      },
      [live.toString("base64"), png]
   );
   expect(ratio.bright).toBeGreaterThan(40);
   expect(ratio.relative).toBeLessThan(0.4);
}
for (const width of [1366, 360]) {
   test.describe("artwork " + width, () => {
      test.use({ deviceScaleFactor: width === 360 ? 3 : 2 });
      test(
         "all settled scenes, one private PNG per click at " + width,
         async ({ page }) => {
            await page.setViewportSize({
               width,
               // 698px leaves a 960×540 stage at 2×, matching the export grid.
               height: width === 360 ? 640 : 698,
            });
            await page.emulateMedia({ reducedMotion: "reduce" });
            const full = storyFixture("full");
            if (full.kind !== "ready") throw Error();
            full.data.ownerImage =
               width === 360
                  ? "https://cdn.discordapp.com/embed/avatars/3.png"
                  : "https://cdn.discordapp.com/avatars/123/abcdef.png";
            const photo = await page.evaluate(() => {
               const canvas = document.createElement("canvas");
               canvas.width = canvas.height = 64;
               const ctx = canvas.getContext("2d")!;
               ctx.fillStyle = "#00ddaa";
               ctx.fillRect(0, 0, 64, 64);
               return canvas.toDataURL().split(",")[1];
            });

            full.data.facts.partners[0].avatar =
               "data:image/png;base64," + photo;
            full.data.facts.unpardonedCount = 1;
            full.data.facts.verifiedTasksDone = 4;
            full.data.facts.events.forEach(
               (e) => (e.title += "光Study".repeat(15))
            );
            const list = composeStory(full);
            if (list.kind !== "ready") throw Error();
            expect(list.data).toHaveLength(15);
            const downloads: string[] = [];
            const writes: string[] = [];
            page.on("download", (d) => downloads.push(d.suggestedFilename()));
            page.on("request", (r) => {
               if (r.method() !== "GET") writes.push(r.url());
            });
            await mount(
               page,
               () => full,
               () => Date.now() + 60000
            );
            await page.route("https://cdn.discordapp.com/**", (route) =>
               route.fulfill({
                  contentType: "image/png",
                  headers: { "access-control-allow-origin": "*" },
                  body: Buffer.from(photo, "base64"),
               })
            );
            await open(page);
            for (const [index, scene] of list.data.entries()) {
               await test.step(scene.id, async () => {
                  if (index) await page.keyboard.press("ArrowRight");
                  await expect(page.locator("svg[data-scene]")).toHaveAttribute(
                     "data-scene",
                     scene.id
                  );
                  if (scene.id === "teammates") {
                     await expect(
                        page.locator("svg[data-scene]")
                     ).toContainText("Sky");
                     await expect(
                        page.locator("svg[data-scene] image")
                     ).toHaveCount(1);
                     if (width === 1366)
                        full.data.facts.partners.forEach((p) => delete p.name);
                  }
                  if (["opening", "personality", "finale"].includes(scene.id))
                     await expect(
                        page.locator("svg[data-scene] image")
                     ).toHaveAttribute("href", /^data:image\/png/);
                  const file = await save(page);
                  if (scene.id === "teammates" || scene.id === "buddies") {
                     const art = page.locator("svg[data-scene]");
                     await expect(art.locator("image")).toHaveCount(
                        width === 1366 ? 0 : scene.id === "buddies" ? 2 : 1
                     );
                     if (width === 1366)
                        await expect(art).not.toContainText("Sky");
                     else await expect(art).toContainText("Sky");
                  }
                  expect(file.name).toBe(
                     "holdmetoit-2026-" +
                        String(index + 1).padStart(2, "0") +
                        "-" +
                        scene.id +
                        ".png"
                  );
                  expect([file.width, file.height]).toEqual(
                     width === 360 ? [1080, 1350] : [1920, 1080]
                  );
                  await compare(page, file.png);
                  expect(downloads).toHaveLength(index + 1);
               });
            }
            const card = page.locator("svg[data-story-card]");
            await expect(card).not.toContainText("Sky");
            await expect(card.locator("image")).toHaveCount(1);
            const portrait = await save(page, "Save 9:16 story PNG");
            expect(portrait.name).toBe("holdmetoit-2026-story.png");
            expect([portrait.width, portrait.height]).toEqual([1080, 1920]);
            await test.info().attach("story-card.png", {
               body: Buffer.from(portrait.png, "base64"),
               contentType: "image/png",
            });
            expect(writes).toEqual([]);
         }
      );
      test("failed owner portrait and anonymous peers match the saved artwork", async ({
         page,
      }) => {
         await page.setViewportSize({
            width,
            height: width === 360 ? 640 : 698,
         });
         const story = storyFixture("anonymous");
         if (story.kind !== "ready") throw Error();
         story.data.ownerImage =
            "https://cdn.discordapp.com/avatars/123/abcdef.png";
         const list = composeStory(story);
         if (list.kind !== "ready") throw Error();
         await mount(
            page,
            () => story,
            () => Date.now() + 60000
         );
         let failed = false;
         await page.route("https://cdn.discordapp.com/**", (route) => {
            failed = true;
            return route.abort();
         });
         await open(page);
         const art = page.locator("svg[data-scene]");
         const checked: string[] = [];
         for (const [index, scene] of list.data.entries()) {
            if (index) await page.keyboard.press("ArrowRight");
            await expect(art).toHaveAttribute("data-scene", scene.id);
            if (
               !["opening", "teammates", "buddies", "finale"].includes(scene.id)
            )
               continue;
            await expect(art.locator("image")).toHaveCount(0);
            await expect(art).not.toContainText("Sky");
            await compare(page, (await save(page)).png);
            checked.push(scene.id);
         }
         expect(failed).toBe(true);
         expect(checked).toEqual(["opening", "teammates", "buddies", "finale"]);
      });
   });
}
test("keyboard navigation resumes after a window focus check", async ({
   page,
}) => {
   let pending = false;
   let release!: (value: number) => void;
   const session = new Promise<number>((resolve) => {
      release = resolve;
   });
   function check() {
      return pending ? session : Date.now() + 60000;
   }
   await mount(page, () => storyFixture("full"), check);
   await open(page);
   const controls = page.getByRole("group", { name: "Story controls" });
   await controls.focus();
   pending = true;
   await page.evaluate(() => window.dispatchEvent(new Event("focus")));
   await expect(page.getByText("Checking access…")).toBeVisible();
   release(Date.now() + 60000);
   await expect(controls).toBeFocused();
   await page.keyboard.press("ArrowRight");
   await expect(page.locator("svg[data-scene]")).toHaveAttribute(
      "data-scene",
      "time"
   );
});
test("encoding failure, retry and half-size fallback preserve filtered position", async ({
   page,
}) => {
   await page.emulateMedia({ reducedMotion: "reduce" });
   await mount(
      page,
      () => storyFixture("sparse"),
      () => Date.now() + 60000
   );
   await open(page);
   await page.keyboard.press("ArrowRight");
   await page.keyboard.press("ArrowRight");
   await page.evaluate(() => {
      const real = HTMLCanvasElement.prototype.toBlob;
      let failures = 3;
      HTMLCanvasElement.prototype.toBlob = function (cb, type) {
         if (failures-- > 0) cb(null);
         else real.call(this, cb, type);
      };
   });
   await page.getByLabel("Save PNG").click();
   const retry = page.getByText(/Couldn’t save/);
   await expect(retry).toBeVisible();
   const pending = page.waitForEvent("download");
   await retry.click();
   const file = await pending;
   expect(file.suggestedFilename()).toBe("holdmetoit-2026-03-heatmap.png");
   const bytes = await readFile(await file.path());
   expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([960, 540]);
   await expect(page.locator("svg[data-scene]")).toHaveAttribute(
      "data-scene",
      "heatmap"
   );
});
test("slow decode, duplicate clicks, navigation, close, changed revision and expiry cancel unsafe saves", async ({
   page,
}) => {
   const full = storyFixture("full");
   if (full.kind !== "ready") throw Error();
   let valid = true;
   let downloads = 0;
   page.on("download", () => downloads++);
   await mount(
      page,
      () => full,
      () => (valid ? Date.now() + 60000 : null)
   );
   await open(page);
   await page.evaluate(() => {
      const decode = Image.prototype.decode;
      Image.prototype.decode = async function () {
         document.body.dataset.waiting = "yes";
         await new Promise<void>((resolve) =>
            window.addEventListener("release", () => resolve(), { once: true })
         );
         await decode.call(this);
      };
   });
   const save = page.getByLabel("Save PNG");
   for (const action of ["seek", "close", "revision", "expire"]) {
      await save.focus();
      await save.evaluate((b) => {
         (b as HTMLElement).click();
         (b as HTMLElement).click();
      });
      await expect(save).toBeDisabled();
      await expect(page.getByText("Preparing image…")).toBeVisible();
      await page.waitForSelector("body[data-waiting]");
      await page.evaluate(() => delete document.body.dataset.waiting);
      if (action === "seek") await page.keyboard.press("ArrowRight");
      if (action === "close") await page.keyboard.press("Escape");
      if (action === "revision") full.data.revision++;
      if (action === "expire") valid = false;
      await page.evaluate(() => window.dispatchEvent(new Event("release")));
      if (action === "seek") await expect(save).toBeEnabled();
      else {
         if (action !== "close") {
            await expect(
               page.getByText("This story is unavailable.")
            ).toBeVisible();
            await page.keyboard.press("Escape");
         }
         if (valid) await open(page);
      }
   }
   expect(downloads).toBe(0);
});

test("real audio starts on gesture, suspends while hidden, remembers mute and closes all sources", async ({
   page,
}) => {
   await page.emulateMedia({ reducedMotion: "no-preference" });
   await page.addInitScript(() => {
      const contexts: AudioContext[] = [];
      const sources = new Set<AudioScheduledSourceNode>();
      window.AudioContext = class extends AudioContext {
         constructor() {
            super();
            contexts.push(this);
         }
         createBufferSource() {
            const node = super.createBufferSource();
            sources.add(node);
            // Chromium can suppress ended when a context closes immediately.
            const stop = node.stop.bind(node);
            node.stop = (when) => {
               stop(when);
               sources.delete(node);
            };
            return node;
         }
      };
      Object.defineProperty(window, "audioStats", {
         get: () => [contexts.length, contexts.at(-1)?.state, sources.size],
      });
   });
   const stats = () => page.evaluate(() => Reflect.get(window, "audioStats"));
   await mount(
      page,
      () => storyFixture("sparse"),
      () => Date.now() + 60000
   );
   expect(await stats()).toEqual([0, undefined, 0]);
   await open(page);
   await expect.poll(stats).toEqual([1, "running", 2]);
   await page.evaluate(() => {
      Object.defineProperty(document, "hidden", {
         configurable: true,
         value: true,
      });
      document.dispatchEvent(new Event("visibilitychange"));
   });
   await expect.poll(stats).toEqual([1, "suspended", 2]);
   await page.evaluate(() => {
      Reflect.deleteProperty(document, "hidden");
      document.dispatchEvent(new Event("visibilitychange"));
   });
   await page.getByRole("button", { name: "Play", exact: true }).click();
   await expect.poll(stats).toEqual([1, "running", 2]);
   await page.getByLabel("Mute sound", { exact: true }).click();
   await expect.poll(stats).toEqual([1, "closed", 0]);
   await page.keyboard.press("Escape");
   await open(page);
   await page.getByRole("button", { name: "Pause", exact: true }).click();
   await page.getByLabel("Unmute sound").click();
   await expect.poll(stats).toEqual([2, "suspended", 0]);
   await page.getByRole("button", { name: "Play", exact: true }).click();
   await expect.poll(stats).toEqual([2, "running", 2]);
   for (let replay = 0; replay < 2; replay++) {
      for (let n = 0; n < 5; n++) await page.keyboard.press("ArrowRight");
      await page.getByText("Replay", { exact: true }).click();
      await expect(page.locator("svg[data-scene]")).toHaveAttribute(
         "data-scene",
         "opening"
      );
   }
   await page.keyboard.press("Escape");
   await expect.poll(stats).toEqual([2, "closed", 0]);
});
test("blocked audio and missing assets leave playback and download available", async ({
   page,
}) => {
   await page.emulateMedia({ reducedMotion: "no-preference" });
   await page.addInitScript(() => {
      window.AudioContext = class extends AudioContext {
         resume() {
            return Promise.reject(new Error("blocked"));
         }
      };
   });
   await mount(
      page,
      () => storyFixture("sparse"),
      () => Date.now() + 60000
   );
   await page.route("**/*.wav", (route) => route.abort());
   await open(page);
   await expect(page.locator("svg[data-scene]")).toHaveAttribute(
      "data-scene",
      "time",
      { timeout: 7500 }
   );
   expect((await save(page)).name).toContain("02-time");
   await expect(
      page.getByRole("button", { name: "Play", exact: true })
   ).toBeVisible();
});

test("a failed refresh or redaction during encoding can never save a stale name", async ({
   page,
}) => {
   await page.emulateMedia({ reducedMotion: "reduce" });
   const full = storyFixture("full");
   if (full.kind !== "ready") throw Error();
   let reads = 0,
      downloads = 0;
   page.on("download", () => downloads++);
   await mount(
      page,
      () => {
         reads++;
         if (reads === 2) return { kind: "retry" };
         if (reads === 4)
            full.data.facts.partners.forEach((p) => delete p.name);
         return full;
      },
      () => Date.now() + 60000
   );
   await open(page);
   for (let n = 0; n < 8; n++) await page.keyboard.press("ArrowRight");
   const art = page.locator("svg[data-scene]");
   await expect(art).toContainText("Sky");
   await page.getByLabel("Save PNG").click();
   const retry = page.getByText(/Couldn’t save/);
   await retry.click();
   await expect(art).toContainText("with a teammate");
   await expect(art).not.toContainText("Sky");
   await expect(retry).toBeVisible();
   expect(downloads).toBe(0);
   const file = await save(page);
   expect(downloads).toBe(1);
   // Reopen with only the anonymous data. A retry must produce the exact
   // same pixels as a session that never received the name.
   await page.keyboard.press("Escape");
   await open(page);
   for (let n = 0; n < 8; n++) await page.keyboard.press("ArrowRight");
   await expect(art).toContainText("with a teammate");
   const anonymous = await save(page);
   expect(file.png === anonymous.png).toBe(true);
});

for (const width of [360, 1366]) {
   test("isolated closing and return at " + width, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.setViewportSize({ width, height: width === 360 ? 640 : 768 });
      let valid = true,
         reads = 0;
      await mount(
         page,
         () => storyFixture("sparse"),
         () => (valid ? Date.now() + 60000 : null),
         () => {
            reads++;
            return (
               "Fixture heading\n\n" +
               "fixture text ".repeat(250) +
               "\n\nFixture end"
            );
         }
      );
      await open(page);
      for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
      await expect(page.getByText("6 / 6")).toBeVisible();
      await expect(page.getByLabel("Save 9:16 story PNG")).toBeVisible();
      expect(reads).toBe(0);
      const frame = await page.locator("svg[data-scene]").boundingBox();
      const article = page.getByRole("article");
      const envelope = page.getByRole("button", { name: "Open letter" });
      await expect(envelope).toBeVisible({ timeout: 15000 });
      await expect(page.getByText("Fixture heading")).toHaveCount(0);
      await expect(page.getByText("6 / 6")).toHaveCount(0);
      await envelope.click();
      const closing = article.locator("..");
      expect(await closing.boundingBox()).toEqual(frame);
      await expect(article.getByRole("heading")).toBeInViewport();
      await expect(page.getByText("Secret letter")).toBeVisible();
      await expect(page.getByLabel(/Save .*PNG/)).toHaveCount(0);
      await expect(page.locator("svg[data-scene]")).toHaveCount(0);
      expect(
         await article.evaluate(
            (el) =>
               el.scrollWidth === el.clientWidth &&
               el.scrollHeight > el.clientHeight &&
               el.parentElement?.getAnimations({ subtree: true }).length === 0
         )
      ).toBe(true);
      await page.emulateMedia({ reducedMotion: "no-preference" });
      const flake = closing.locator("i").first();
      const initialY = await flake.evaluate(
         (el) => el.getBoundingClientRect().y
      );
      await expect
         .poll(() => flake.evaluate((el) => el.getBoundingClientRect().y))
         .toBeGreaterThan(initialY);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.keyboard.press("End");
      await expect(page.getByText("Fixture end")).toBeInViewport();
      await page.evaluate(() => {
         Object.defineProperty(document, "hidden", {
            configurable: true,
            value: true,
         });
         document.dispatchEvent(new Event("visibilitychange"));
      });
      await expect(article).toHaveCount(0);
      await page.evaluate(() => {
         Reflect.deleteProperty(document, "hidden");
         document.dispatchEvent(new Event("visibilitychange"));
      });
      await expect(page.getByText("Fixture end")).toBeInViewport({
         timeout: 3000,
      });
      expect(reads).toBe(2);
      await page.keyboard.press("ArrowLeft");
      await expect(
         page.getByRole("group", { name: "Story controls" })
      ).toBeFocused();
      await page.keyboard.press("ArrowRight");
      await envelope.click();
      await expect(article).toBeVisible();
      await page.getByLabel("Previous scene").click();
      await expect(page.getByText("6 / 6")).toBeVisible();
      await expect(page.getByLabel("Save 9:16 story PNG")).toBeInViewport();
      await page.getByLabel("Next scene").click();
      await expect(envelope).toBeVisible();
      await page.getByText("Replay").click();
      await expect(page.getByText("1 / 6")).toBeVisible();
      await expect(article).toHaveCount(0);
      for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
      await envelope.click({ timeout: 15000 });
      await expect(article).toBeVisible();
      valid = false;
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(page.getByText("This story is unavailable.")).toBeVisible();
      await expect(article).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
   });
}

test("denial preserves the complete finale and controls", async ({ page }) => {
   await page.setViewportSize({ width: 360, height: 640 });
   await mount(
      page,
      () => storyFixture("sparse"),
      () => Date.now() + 60000
   );
   await open(page);
   for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
   const dialog = page.getByRole("dialog");
   await expect(page.getByText("6 / 6")).toBeVisible();
   const denied = page.waitForResponse("**/closing");
   const before = await dialog.screenshot();
   expect(await (await denied).json()).toBeNull();
   await expect(page.getByLabel("Save 9:16 story PNG")).toBeVisible();
   expect((await dialog.screenshot()).equals(before)).toBe(true);
   await page.getByText("Replay").click();
   await expect(page.getByText("1 / 6")).toBeVisible();
});
