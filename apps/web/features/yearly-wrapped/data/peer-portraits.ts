import { socialLeaders, type PartnerCard } from "../domain/replay";

// Only a small Discord raster may cross the server boundary. A CDN path
// contains the peer's Discord ID, even when their display name is public.
async function discordPng(url: string) {
   const match = url.match(
      /^https:\/\/cdn\.discordapp\.com\/(avatars\/\d+\/(?:a_)?[a-f0-9]+|embed\/avatars\/[0-5])\.(?:png|gif|webp|jpg)(?:\?size=\d+)?$/i
   );
   if (!match) return;
   try {
      const response = await fetch(
         "https://cdn.discordapp.com/" + match[1] + ".png?size=128",
         {
            cache: "no-store",
            redirect: "error",
            signal: AbortSignal.timeout(2000),
         }
      );
      const length = Number(response.headers.get("content-length"));
      if (
         !response.ok ||
         response.headers.get("content-type") !== "image/png" ||
         !(length > 0 && length <= 131072)
      )
         return;
      const bytes = Buffer.from(await response.arrayBuffer());
      if (
         bytes.length !== length ||
         bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a"
      )
         return;
      return "data:image/png;base64," + bytes.toString("base64");
   } catch {
      return;
   }
}

// Called after roster authorization, outside the database transaction.
export async function attachPeerPortraits(partners: PartnerCard[]) {
   const { teammates, visibleBuddies } = socialLeaders(partners);
   const selected = new Set([...teammates.slice(0, 3), ...visibleBuddies]);
   const pending = new Map<string, Promise<string | undefined>>();
   await Promise.all(
      partners.map(async (p) => {
         const source = p.avatar;
         delete p.avatar;
         if (!source || !p.name?.trim() || !selected.has(p)) return;
         const request = pending.get(source) ?? discordPng(source);
         pending.set(source, request);
         const png = await request;
         if (png) p.avatar = png;
      })
   );
}
