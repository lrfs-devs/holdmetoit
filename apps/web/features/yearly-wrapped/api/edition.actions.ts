"use server";

import {
   listYears,
   readStory,
   dismissPromotion,
} from "../data/edition.repository";
import { fetchDiscordUserAvatarViaOAuth } from "@/features/auth/data/discord-avatar.service";
import { withOwner } from "./access";
import { yearSchema } from "./edition.schemas";
import type { ReadResult, YearEntry } from "../domain/replay";

export async function listMyWrappedYears(
   expectedOwner?: string,
   ...extra: never[]
): Promise<ReadResult<YearEntry[]>> {
   if (extra.length) return { kind: "unavailable" } as const;
   return withOwner<YearEntry[]>((id, now) =>
      expectedOwner !== undefined && expectedOwner !== id
         ? Promise.resolve({ kind: "unavailable" })
         : listYears(id, now)
   );
}

// Revalidate playback without transmitting the Auth.js session or reading facts.
export async function getMyWrappedSession(...extra: never[]) {
   if (extra.length) return { kind: "unavailable" } as const;
   return withOwner<{ id: string; expiresAt: number }>(
      async (id, _now, expires) => {
         const expiresAt = Date.parse(expires);
         if (!Number.isFinite(expiresAt) || expiresAt <= Date.now())
            return { kind: "unavailable" };
         return { kind: "ready", data: { id, expiresAt } };
      }
   );
}

function forYear<T>(
   year: unknown,
   expectedOwner: string | undefined,
   extra: never[],
   read: (id: string, year: number, now: Date) => Promise<ReadResult<T>>
): Promise<ReadResult<T>> {
   const parsed = yearSchema.safeParse(year);
   if (!parsed.success || extra.length)
      return Promise.resolve({ kind: "unavailable" });
   // The expected account can veto a stale tab. Only auth() selects the owner.
   return withOwner<T>((id, now) =>
      expectedOwner !== undefined && expectedOwner !== id
         ? Promise.resolve({ kind: "unavailable" })
         : read(id, parsed.data, now)
   );
}

export async function getMyWrapped(
   year: number,
   expectedOwner?: string,
   ...extra: never[]
) {
   return forYear(year, expectedOwner, extra, async (id, year, now) => {
      const story = await readStory(id, year, now);
      if (story.kind !== "ready") return story;

      // Only refresh on playback, outside the snapshot transaction. Export
      // reuses the displayed portrait even if Discord changes mid-story.
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
         const avatar = await Promise.race([
            fetchDiscordUserAvatarViaOAuth(id),
            new Promise<null>((resolve) => {
               timer = setTimeout(() => resolve(null), 1500);
            }),
         ]);
         if (!avatar?.success) return story;
         return {
            kind: "ready",
            data: { ...story.data, ownerImage: avatar.avatarUrl },
         };
      } catch {
         return story;
      } finally {
         clearTimeout(timer);
      }
   });
}

export async function refreshMyWrappedForExport(
   year: number,
   expectedOwner?: string,
   ...extra: never[]
) {
   return forYear(year, expectedOwner, extra, readStory);
}

export async function dismissMyWrappedPromotion(
   year: number,
   expectedOwner?: string,
   ...extra: never[]
) {
   return forYear(year, expectedOwner, extra, dismissPromotion);
}
