import { afterEach, expect, it, vi } from "vitest";
import { attachPeerPortraits } from "./peer-portraits";
import type { PartnerCard } from "../domain/replay";

afterEach(() => vi.unstubAllGlobals());
it("fetches only visible leaders and removes every Discord URL", async () => {
   const avatar = "https://cdn.discordapp.com/avatars/123/a_abcd.gif?size=256";
   const peers: PartnerCard[] = [
      { sharedCount: 3, name: "A", avatar },
      { sharedCount: 3, avatar },
      { sharedCount: 1, name: "B", avatar, buddyDays: 7 },
      { sharedCount: 1, name: "C", avatar },
   ];
   const png = Buffer.from("89504e470d0a1a0a", "hex");
   const get = vi.fn(
      async () =>
         new Response(png, {
            headers: { "content-length": "8", "content-type": "image/png" },
         })
   );
   vi.stubGlobal("fetch", get);
   await attachPeerPortraits(peers);
   expect(get).toHaveBeenCalledExactlyOnceWith(
      "https://cdn.discordapp.com/avatars/123/a_abcd.png?size=128",
      expect.objectContaining({ redirect: "error" })
   );
   expect(peers.map((p) => p.avatar)).toEqual([
      "data:image/png;base64,iVBORw0KGgo=",
      undefined,
      "data:image/png;base64,iVBORw0KGgo=",
      undefined,
   ]);
});
it("falls back on foreign URLs and unavailable Discord images", async () => {
   const get = vi.fn().mockRejectedValue(Error("offline"));
   vi.stubGlobal("fetch", get);
   const peers = [
      {
         sharedCount: 1,
         name: "A",
         avatar: "https://example.com/avatars/1/abc.png",
      },
      {
         sharedCount: 1,
         name: "B",
         avatar: "https://cdn.discordapp.com/embed/avatars/2.png",
      },
   ];
   await attachPeerPortraits(peers);
   expect(get).toHaveBeenCalledOnce();
   expect(peers.every((p) => !p.avatar)).toBe(true);
});
