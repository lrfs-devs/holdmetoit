import type { SceneId } from "../domain/scene.types";

// Next serves Outfit in local unicode subsets. Never proxy a third-party font.
async function fonts(signal: AbortSignal) {
   const faces: string[] = [];
   for (const sheet of Array.from(document.styleSheets)) {
      let rules: CSSRuleList;
      try {
         rules = sheet.cssRules;
      } catch {
         continue;
      }
      for (const rule of Array.from(rules)) {
         if (
            !(rule instanceof CSSFontFaceRule) ||
            rule.style.fontFamily.replace(/['"]/g, "") !== "Outfit"
         )
            continue;
         const src = rule.style
            .getPropertyValue("src")
            .match(/url\(["']?([^"')]+)["']?\)/)?.[1];
         if (!src) continue;
         if (src.startsWith("data:font/")) {
            faces.push(rule.cssText);
            continue;
         }
         const url = new URL(src, sheet.href || document.baseURI);
         if (url.origin !== location.origin) continue;
         const response = await fetch(url, { signal, mode: "same-origin" });
         if (!response.ok) continue;
         const blob = await response.blob();
         const data = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
         });
         faces.push(rule.cssText.replace(src, data));
      }
   }
   return faces.join("\n");
}
async function raster(
   copy: SVGSVGElement,
   width: number,
   height: number,
   signal: AbortSignal
) {
   copy.setAttribute("width", String(width));
   copy.setAttribute("height", String(height));
   const url = URL.createObjectURL(
      new Blob([new XMLSerializer().serializeToString(copy)], {
         type: "image/svg+xml",
      })
   );
   const image = new Image();
   const canvas = document.createElement("canvas");
   function release() {
      URL.revokeObjectURL(url);
      image.removeAttribute("src");
      canvas.width = canvas.height = 0;
   }
   signal.addEventListener("abort", release, { once: true });
   try {
      image.src = url;
      await image.decode();
      signal.throwIfAborted();
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw Error();
      ctx.drawImage(image, 0, 0);
      return await new Promise<Blob>((resolve, reject) =>
         canvas.toBlob(
            (blob) =>
               blob?.type === "image/png" ? resolve(blob) : reject(Error()),
            "image/png"
         )
      );
   } finally {
      signal.removeEventListener("abort", release);
      release();
   }
}
export async function renderPng(
   svg: SVGSVGElement,
   mobile: boolean,
   signal: AbortSignal,
   storyCard = false
) {
   const [css] = await Promise.all([fonts(signal), document.fonts.ready]);
   // Allow measured lines to commit after the last font settles.
   await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
   );
   signal.throwIfAborted();
   if (
      !svg.isConnected ||
      svg.querySelector("foreignObject,script") ||
      Array.from(svg.querySelectorAll("image")).some(
         (image) =>
            !/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(
               image.getAttribute("href") ?? ""
            ) || image.hasAttributeNS("http://www.w3.org/1999/xlink", "href")
      )
   )
      throw Error();
   const copy = svg.cloneNode(true) as SVGSVGElement;
   copy.removeAttribute("aria-label");
   if (storyCard) copy.removeAttribute("style");
   copy
      .querySelectorAll('[visibility="hidden"],title,desc')
      .forEach((node) => node.remove());
   const computed = getComputedStyle(svg);
   for (const token of Array.from(computed)) {
      if (token.startsWith("--color-"))
         copy.style.setProperty(token, computed.getPropertyValue(token));
   }
   copy.style.fontFamily = computed.fontFamily;
   copy.style.color = computed.color;
   const style = document.createElementNS(svg.namespaceURI, "style");
   style.textContent = css;
   copy.prepend(style);
   const [width, height] = storyCard
      ? [1080, 1920]
      : mobile
        ? [1080, 1350]
        : [1920, 1080];
   try {
      return await raster(copy, width, height, signal);
   } catch {
      signal.throwIfAborted();
      return raster(copy, width / 2, height / 2, signal);
   }
}
export function downloadScene(
   blob: Blob,
   year: number,
   index: number,
   id: SceneId | "story"
) {
   const link = document.createElement("a");
   const url = URL.createObjectURL(blob);
   try {
      link.download =
         id === "story"
            ? `holdmetoit-${year}-story.png`
            : ["holdmetoit", year, String(index + 1).padStart(2, "0"), id].join(
                 "-"
              ) + ".png";
      link.href = url;
      link.click();
   } finally {
      setTimeout(() => URL.revokeObjectURL(url), 0);
   }
}
