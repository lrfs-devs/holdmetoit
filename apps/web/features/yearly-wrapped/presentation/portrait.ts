// Re-encode only a bounded Discord raster. Never put a remote URL in the SVG.
export async function loadPortrait(url?: string | null) {
   const match = url?.match(
      /^https:\/\/cdn\.discordapp\.com\/avatars\/(\d+)\/((?:a_)?[a-f0-9]+)\.(?:png|gif|webp|jpg)(?:\?size=\d+)?$/i
   );
   const defaultAvatar = url?.match(
      /^https:\/\/cdn\.discordapp\.com\/embed\/avatars\/([0-5])\.png(?:\?size=\d+)?$/i
   );
   if (!match && !defaultAvatar) return;
   try {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.referrerPolicy = "no-referrer";
      image.src = match
         ? `https://cdn.discordapp.com/avatars/${match[1]}/${match[2]}.png?size=512`
         : `https://cdn.discordapp.com/embed/avatars/${defaultAvatar![1]}.png`;
      const timer = window.setTimeout(() => image.removeAttribute("src"), 2200);
      try {
         await image.decode();
      } finally {
         window.clearTimeout(timer);
      }
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 512;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(image, 0, 0, 512, 512);
      return canvas.toDataURL("image/png");
   } catch {
      return;
   }
}
