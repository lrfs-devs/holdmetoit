import { z } from "zod";
import { MIN_BUDDY_DAYS } from "../domain/team-highlights";
import { assertEdition } from "../domain/edition";
import type { EditionConfig } from "../domain/annual.types";
import {
   achievements,
   matchesAssignment,
   titles,
} from "../domain/achievements";
import { reconciles, type FrozenFacts } from "../domain/replay";

const count = z.int().nonnegative();
const positive = z.int().positive();
const key = z.string().min(1);
const date = z.iso.date();
export const yearSchema = z.int().min(2026).max(9999);
export const communitySchema = z.strictObject({
   activeMembers: positive,
   totalSeconds: positive,
});
const day = z.strictObject({
   date,
   state: z.enum(["credited", "leave", "no-log"]),
   seconds: count,
});
export const peerSchema = z.strictObject({
   memberRef: key,
   sharedEventKeys: z.array(key).nonempty(),
});
const factsSchema = z.strictObject({
   social: z
      .strictObject({
         eventKeys: z.array(key).nonempty(),
         buddy: z
            .strictObject({
               days: z.int().min(MIN_BUDDY_DAYS),
               positions: z.array(count).nonempty(),
            })
            .nullable(),
      })
      .optional(),
   badge: z
      .strictObject({
         version: z.literal(2),
         primary: z.enum(titles),
         secondary: z.array(z.enum(titles)).max(2),
         recipients: positive.nullable(),
      })
      .optional(),
   days: z.array(day).min(1).max(366),
   totalSeconds: positive,
   activeDays: positive,
   longestRun: positive,
   bestDay: day,
   bestWeek: z
      .strictObject({ start: date, end: date, seconds: positive })
      .nullable(),
   events: z
      .array(
         z.strictObject({
            key,
            title: z.string(),
            start: date,
            end: date,
            studied: z.boolean(),
            result: z.enum(["open", "withdrawn", "locked", "unknown"]),
            targetMet: z.boolean().nullable(),
            team: z.enum(["won", "shared-first", "other", "none"]).nullable(),
            tasks: z.strictObject({ done: count, total: count }).nullable(),
         })
      )
      .nonempty(),
   targetsMet: count,
   verifiedTasksDone: count.nullable(),
   recoveryCount: count,
   bestRecovery: z
      .strictObject({
         challengeKey: key,
         gapDate: date,
         gapSeconds: positive,
         targetSeconds: positive,
         points: z
            .array(
               z.strictObject({
                  date,
                  paceSeconds: count,
                  creditedSeconds: count,
               })
            )
            .min(2)
            .max(366),
      })
      .nullable(),
   unpardonedCount: count.nullable(),
   growth: z
      .strictObject({
         firstDailySeconds: positive,
         latestDailySeconds: positive,
      })
      .nullable(),
});

export function parseFacts(
   value: unknown,
   config: EditionConfig
): FrozenFacts | null {
   const parsed = factsSchema.safeParse(value);
   if (!parsed.success || !reconciles(parsed.data, config)) return null;
   const facts = parsed.data;
   if (
      facts.badge &&
      !matchesAssignment(
         facts.badge,
         achievements(facts, config.dailyCapSeconds)
      )
   )
      return null;
   return facts;
}

const configSchema = z.strictObject({
   year: yearSchema,
   zone: z.literal("UTC"),
   coverageStart: date,
   through: date,
   releaseAt: z.iso.datetime(),
   homeUntilExclusive: z.iso.datetime(),
   dailyCapSeconds: positive.max(86400),
   rulesVersion: z.literal(1),
   templateVersion: z.literal(1),
});
export function parseConfig(value: unknown): EditionConfig | null {
   const parsed = configSchema.safeParse(value);
   if (!parsed.success) return null;
   const c = parsed.data;
   if (
      !c.coverageStart.startsWith(String(c.year)) ||
      !c.through.startsWith(String(c.year)) ||
      c.coverageStart > c.through ||
      Date.parse(c.through) + 86400000 > Date.parse(c.releaseAt) ||
      Date.parse(c.releaseAt) >= Date.parse(c.homeUntilExclusive)
   )
      return null;
   if (c.year === 2026) {
      try {
         assertEdition(c);
      } catch {
         return null;
      }
   }
   return c;
}
