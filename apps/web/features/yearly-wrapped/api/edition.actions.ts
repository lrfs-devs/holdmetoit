"use server";

import {
   listYears,
   readStory,
   dismissPromotion,
} from "../data/edition.repository";
import { withOwner } from "./access";
import { yearSchema } from "./edition.schemas";
import type { ReadResult, YearEntry } from "../domain/replay";

export async function listMyWrappedYears(
   ...extra: never[]
): Promise<ReadResult<YearEntry[]>> {
   if (extra.length) return { kind: "unavailable" } as const;
   return withOwner((id, now) => listYears(id, now));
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
   extra: never[],
   read: (id: string, year: number, now: Date) => Promise<ReadResult<T>>
): Promise<ReadResult<T>> {
   const parsed = yearSchema.safeParse(year);
   if (!parsed.success || extra.length)
      return Promise.resolve({ kind: "unavailable" });
   return withOwner((id, now) => read(id, parsed.data, now));
}

export async function getMyWrapped(year: number, ...extra: never[]) {
   return forYear(year, extra, readStory);
}

export async function refreshMyWrappedForExport(
   year: number,
   ...extra: never[]
) {
   return forYear(year, extra, readStory);
}

export async function dismissMyWrappedPromotion(
   year: number,
   ...extra: never[]
) {
   return forYear(year, extra, dismissPromotion);
}
