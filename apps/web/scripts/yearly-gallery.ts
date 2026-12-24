import assert from "node:assert/strict";
import path from "node:path";
import { readFileSync, readdirSync } from "node:fs";
import type { Page } from "@playwright/test";
import { build } from "vite";
// Use the same local Outfit font as Next when a production build is available.
function font() {
   const root = ".next/static/chunks";
   try {
      for (const file of readdirSync(root).filter((f) => f.endsWith(".css"))) {
         const styles = readFileSync(path.join(root, file), "utf8");
         const match = styles.match(
            /font-family:Outfit;[^}]*?url\(\.\.\/media\/([^)]*)\)[^}]*?unicode-range:U\+(?:0+-|\?\?)/
         );
         if (match)
            return readFileSync(path.join(".next/static/media", match[1]));
      }
   } catch {
      /* A clean checkout can still test system fallback. */
   }
   return null;
}

export async function buildGallery() {
   const bundle = await build({
      configFile: false,
      publicDir: false,
      define: {
         "process.env.NODE_ENV": JSON.stringify("production"),
         "process.env": "{}",
      },
      logLevel: "error",
      resolve: { alias: { "@": process.cwd() } },
      build: {
         write: false,
         lib: {
            entry: "features/yearly-wrapped/test/gallery.tsx",
            formats: ["es"],
            fileName: "gallery",
         },
      },
   });
   const resultBundle = Array.isArray(bundle) ? bundle[0] : bundle;
   assert("output" in resultBundle);
   const { output } = resultBundle;
   const css = output.find(
      (a) => a.type === "asset" && a.fileName.endsWith(".css")
   );
   const js = output.find((a) => a.type === "chunk");
   assert(css?.type === "asset" && js);
   const face = font();

   return async function mount(
      page: Page,
      fixture: () => unknown,
      session: () => number | null | Promise<number | null>,
      closing: () => string | null = () => null
   ) {
      await page.route("**/*", async (route) => {
         const url = new URL(route.request().url());
         assert.equal(url.origin, "http://wrapped.test");
         switch (url.pathname) {
            case "/":
               return route.fulfill({
                  contentType: "text/html",
                  body:
                     "<!doctype html><style>" +
                     css.source +
                     (face
                        ? "@font-face{font-family:Outfit;font-weight:100 900;src:url(/outfit.woff2)}"
                        : "") +
                     ':root{--font-display:Outfit;--font-sans:system-ui}</style><div id="gallery"></div><script type="module" src="/gallery.js"></script>',
               });
            case "/outfit.woff2":
               return face
                  ? route.fulfill({ body: face, contentType: "font/woff2" })
                  : route.abort();
            case "/gallery.js":
               return route.fulfill({
                  contentType: "text/javascript",
                  body: js.code,
               });
            case "/closing":
               return route.fulfill({ json: closing() });
            case "/fixture":
               return route.fulfill({ json: fixture() });
            case "/session":
               return route.fulfill({
                  json: await session(),
               });
            case "/yearly-wrapped/v1/warm.wav":
            case "/yearly-wrapped/v1/bright.wav":
               return route.fulfill({
                  path: "public" + url.pathname,
                  contentType: "audio/wav",
               });
            default:
               return route.abort();
         }
      });
      await page.goto("http://wrapped.test/");
      return Boolean(face);
   };
}
