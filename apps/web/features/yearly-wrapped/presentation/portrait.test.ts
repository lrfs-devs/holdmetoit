import { it, expect, vi } from "vitest";
import { loadPortrait } from "./portrait";
it("uses a monogram on decode failure and ignores non-Discord sources", async () => {
   const decode = vi.fn().mockRejectedValue(new Error("offline"));
   vi.stubGlobal(
      "Image",
      class {
         decode = decode;
      }
   );
   vi.stubGlobal("window", globalThis);
   try {
      expect(
         await loadPortrait(
            "https://cdn.discordapp.com.invalid/avatars/123/abc.png"
         )
      ).toBeUndefined();
      expect(decode).not.toHaveBeenCalled();
      expect(
         await loadPortrait(
            "https://cdn.discordapp.com/avatars/123/a_abc.gif?size=64"
         )
      ).toBeUndefined();
      expect(decode).toHaveBeenCalledOnce();
      await loadPortrait("https://cdn.discordapp.com/embed/avatars/6.png");
      expect(decode).toHaveBeenCalledOnce();
      await loadPortrait("https://cdn.discordapp.com/embed/avatars/5.png");
      expect(decode).toHaveBeenCalledTimes(2);
   } finally {
      vi.unstubAllGlobals();
   }
});
