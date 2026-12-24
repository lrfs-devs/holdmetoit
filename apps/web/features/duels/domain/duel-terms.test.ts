import { describe, expect, it } from "vitest";
import { buildDuelScoreboard } from "./duel-scoreboard";
import { DuelRuleError } from "./duel.types";
import {
   DUEL_DECLINE_COOLDOWN_HOURS,
   DUEL_INVITE_TTL_HOURS,
   DUEL_TEAM_COLORS,
   MAX_DUEL_DAYS,
   MAX_DUEL_TITLE_LENGTH,
   MAX_PENDING_OUTGOING_DUELS,
   MIN_DUEL_DAYS,
   MIN_DUEL_TARGET_SECONDS,
   buildDuelChallengeTitle,
   buildDuelTeamNames,
   computeDeclineCooldownEnd,
   computeDuelSchedule,
   computeInviteExpiry,
   validateDuelTerms,
   windowsShareAUtcDay,
} from "./duel-terms";

const H = 3600;
const DAY_MS = 24 * H * 1000;

describe("limits", () => {
   it("match the documented rules (and the migration's CHECK constraints)", () => {
      expect(MIN_DUEL_DAYS).toBe(1);
      expect(MAX_DUEL_DAYS).toBe(14);
      expect(MIN_DUEL_TARGET_SECONDS).toBe(H);
      expect(MAX_DUEL_TITLE_LENGTH).toBe(60);
      expect(DUEL_INVITE_TTL_HOURS).toBe(72);
      expect(DUEL_DECLINE_COOLDOWN_HOURS).toBe(24);
      expect(MAX_PENDING_OUTGOING_DUELS).toBe(10);
      expect(DUEL_TEAM_COLORS[0]).not.toBe(DUEL_TEAM_COLORS[1]);
   });
});

describe("validateDuelTerms", () => {
   it("accepts valid terms and normalises the title", () => {
      expect(
         validateDuelTerms({
            durationDays: 3,
            targetSeconds: 10 * H,
            title: "  Midterm   week \n sprint ",
         })
      ).toEqual({
         ok: true,
         terms: {
            durationDays: 3,
            targetSeconds: 10 * H,
            title: "Midterm week sprint",
         },
      });
   });

   it("turns a missing, null, or blank title into null", () => {
      for (const title of [undefined, null, "", "   \n\t "]) {
         const result = validateDuelTerms({
            durationDays: 1,
            targetSeconds: H,
            title,
         });
         expect(result).toMatchObject({ ok: true, terms: { title: null } });
      }
   });

   it.each([0, -1, 15, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
      "rejects a duration of %s",
      (durationDays) => {
         expect(
            validateDuelTerms({ durationDays, targetSeconds: 5 * H })
         ).toMatchObject({ ok: false, code: "INVALID_DURATION" });
      }
   );

   it.each([MIN_DUEL_DAYS, MAX_DUEL_DAYS])("accepts the %s-day bound", (d) => {
      expect(validateDuelTerms({ durationDays: d, targetSeconds: H }).ok).toBe(
         true
      );
   });

   it.each([0, -3600, H - 1, 1.5 * H + 0.5, Number.NaN])(
      "rejects a target of %s seconds",
      (targetSeconds) => {
         expect(
            validateDuelTerms({ durationDays: 2, targetSeconds })
         ).toMatchObject({ ok: false, code: "INVALID_TARGET" });
      }
   );

   it("accepts exactly the minimum target of 1 hour", () => {
      expect(validateDuelTerms({ durationDays: 1, targetSeconds: H }).ok).toBe(
         true
      );
   });

   it("rejects a target that cannot be counted in the time available", () => {
      const cap = 14 * H;

      expect(
         validateDuelTerms({ durationDays: 1, targetSeconds: cap }).ok
      ).toBe(true);
      expect(
         validateDuelTerms({ durationDays: 1, targetSeconds: cap + 1 })
      ).toMatchObject({ ok: false, code: "TARGET_TOO_HIGH" });
      expect(
         validateDuelTerms({ durationDays: 14, targetSeconds: 14 * cap }).ok
      ).toBe(true);
      expect(
         validateDuelTerms({ durationDays: 14, targetSeconds: 14 * cap + 1 })
      ).toMatchObject({ ok: false, code: "TARGET_TOO_HIGH" });
   });

   it("uses the daily cap it is given", () => {
      expect(
         validateDuelTerms({ durationDays: 2, targetSeconds: 9 * H }, 4 * H)
      ).toMatchObject({ ok: false, code: "TARGET_TOO_HIGH" });
      expect(
         validateDuelTerms({ durationDays: 2, targetSeconds: 8 * H }, 4 * H).ok
      ).toBe(true);
   });

   it("allows a title of exactly 60 characters and rejects 61", () => {
      const ok = validateDuelTerms({
         durationDays: 1,
         targetSeconds: H,
         title: "a".repeat(MAX_DUEL_TITLE_LENGTH),
      });
      const tooLong = validateDuelTerms({
         durationDays: 1,
         targetSeconds: H,
         title: "a".repeat(MAX_DUEL_TITLE_LENGTH + 1),
      });

      expect(ok.ok).toBe(true);
      expect(tooLong).toMatchObject({ ok: false, code: "TITLE_TOO_LONG" });
   });

   it("counts emoji as one character each", () => {
      expect(
         validateDuelTerms({
            durationDays: 1,
            targetSeconds: H,
            title: "📚".repeat(MAX_DUEL_TITLE_LENGTH),
         }).ok
      ).toBe(true);
   });

   it("reports the duration problem first when several things are wrong", () => {
      expect(
         validateDuelTerms({
            durationDays: 99,
            targetSeconds: 1,
            title: "x".repeat(500),
         })
      ).toMatchObject({ code: "INVALID_DURATION" });
   });
});

describe("computeDuelSchedule", () => {
   it("starts at the next UTC midnight and ends on the last ms of the final day", () => {
      const schedule = computeDuelSchedule(
         new Date("2026-12-20T15:30:00.000Z"),
         3
      );

      expect(schedule.startAt.toISOString()).toBe("2026-12-21T00:00:00.000Z");
      expect(schedule.endAt.toISOString()).toBe("2026-12-23T23:59:59.999Z");
   });

   it("a 1-day duel starts and ends on the same UTC day", () => {
      const schedule = computeDuelSchedule(
         new Date("2026-12-20T00:00:01.000Z"),
         1
      );

      expect(schedule.startAt.toISOString()).toBe("2026-12-21T00:00:00.000Z");
      expect(schedule.endAt.toISOString()).toBe("2026-12-21T23:59:59.999Z");
   });

   it("accepting exactly at midnight still starts the NEXT day", () => {
      const schedule = computeDuelSchedule(
         new Date("2026-12-20T00:00:00.000Z"),
         2
      );

      expect(schedule.startAt.toISOString()).toBe("2026-12-21T00:00:00.000Z");
   });

   it("accepting in the last millisecond of a day starts one millisecond later", () => {
      const schedule = computeDuelSchedule(
         new Date("2026-12-20T23:59:59.999Z"),
         2
      );

      expect(schedule.startAt.toISOString()).toBe("2026-12-21T00:00:00.000Z");
   });

   it("rolls over month and year boundaries", () => {
      const schedule = computeDuelSchedule(
         new Date("2026-12-31T10:00:00.000Z"),
         2
      );

      expect(schedule.startAt.toISOString()).toBe("2027-01-01T00:00:00.000Z");
      expect(schedule.endAt.toISOString()).toBe("2027-01-02T23:59:59.999Z");
   });

   it("handles a leap day", () => {
      const schedule = computeDuelSchedule(
         new Date("2028-02-28T10:00:00.000Z"),
         2
      );

      expect(schedule.startAt.toISOString()).toBe("2028-02-29T00:00:00.000Z");
      expect(schedule.endAt.toISOString()).toBe("2028-03-01T23:59:59.999Z");
   });

   it("is independent of the machine's timezone (UTC only)", () => {
      const a = computeDuelSchedule(new Date("2026-12-20T23:30:00.000Z"), 1);
      const b = computeDuelSchedule(new Date("2026-12-20T23:30:00+05:30"), 1);

      // 23:30+05:30 is 18:00Z on the same UTC day, so both start on the 21st.
      expect(a.startAt.toISOString()).toBe("2026-12-21T00:00:00.000Z");
      expect(b.startAt.toISOString()).toBe("2026-12-21T00:00:00.000Z");
   });

   it("spans exactly durationDays whole UTC days", () => {
      for (let days = MIN_DUEL_DAYS; days <= MAX_DUEL_DAYS; days++) {
         const { startAt, endAt } = computeDuelSchedule(
            new Date("2026-12-20T08:00:00.000Z"),
            days
         );
         expect(endAt.getTime() - startAt.getTime() + 1).toBe(days * DAY_MS);
      }
   });

   it.each([0, 15, 1.5, Number.NaN])("throws for %s days", (days) => {
      expect(() =>
         computeDuelSchedule(new Date("2026-12-20T00:00:00.000Z"), days)
      ).toThrowError(expect.objectContaining({ code: "INVALID_TERMS" }));
   });

   it("throws for an invalid acceptance time", () => {
      expect(() => computeDuelSchedule(new Date("nope"), 2)).toThrowError(
         DuelRuleError
      );
   });

   describe("agrees with how the platform credits study hours", () => {
      // The ingestion rule (ypt.repository): a log dated D belongs to a
      // challenge when startAt <= endOfDay(D) and endAt >= startOfDay(D).
      const credited = (
         schedule: { startAt: Date; endAt: Date },
         day: string
      ) => {
         const startOfDay = new Date(`${day}T00:00:00.000Z`).getTime();
         const endOfDay = new Date(`${day}T23:59:59.999Z`).getTime();
         return (
            schedule.startAt.getTime() <= endOfDay &&
            schedule.endAt.getTime() >= startOfDay
         );
      };

      it("credits exactly the N duel days and no extra day on either side", () => {
         const schedule = computeDuelSchedule(
            new Date("2026-12-20T15:00:00.000Z"),
            3
         );

         expect(credited(schedule, "2026-12-20")).toBe(false); // acceptance day
         expect(credited(schedule, "2026-12-21")).toBe(true);
         expect(credited(schedule, "2026-12-22")).toBe(true);
         expect(credited(schedule, "2026-12-23")).toBe(true);
         expect(credited(schedule, "2026-12-24")).toBe(false); // would be true with a midnight end
      });

      it("drives the scoreboard through upcoming, live, and ended", () => {
         const schedule = computeDuelSchedule(
            new Date("2026-12-20T15:00:00.000Z"),
            3
         );
         const side = (id: string) => ({
            participantId: `p_${id}`,
            userId: `u_${id}`,
            scoredSeconds: 0,
            targetSeconds: 5 * H,
         });
         const at = (iso: string) =>
            buildDuelScoreboard({
               ...schedule,
               now: new Date(iso),
               a: side("a"),
               b: side("b"),
            });

         expect(at("2026-12-20T15:00:00.000Z")).toMatchObject({
            status: "UPCOMING",
            daysRemaining: 3,
         });
         expect(at("2026-12-21T00:00:00.000Z")).toMatchObject({
            status: "ACTIVE",
            daysRemaining: 3,
         });
         expect(at("2026-12-23T23:59:59.998Z").status).toBe("ACTIVE");
         expect(at("2026-12-24T00:00:00.000Z").status).toBe("COMPLETED");
      });
   });
});

describe("computeInviteExpiry", () => {
   it("expires 72 hours after sending", () => {
      const sent = new Date("2026-12-20T10:00:00.000Z");

      expect(computeInviteExpiry(sent).toISOString()).toBe(
         "2026-12-23T10:00:00.000Z"
      );
   });
});

describe("computeDeclineCooldownEnd", () => {
   it("ends 24 hours after the decline", () => {
      expect(
         computeDeclineCooldownEnd(
            new Date("2026-12-20T10:00:00.000Z")
         ).toISOString()
      ).toBe("2026-12-21T10:00:00.000Z");
   });
});

describe("windowsShareAUtcDay", () => {
   const win = (start: string, end: string) => ({
      startAt: new Date(start),
      endAt: new Date(end),
   });
   const duel = win("2026-12-21T00:00:00.000Z", "2026-12-23T23:59:59.999Z");

   it.each([
      [
         "identical",
         win("2026-12-21T00:00:00.000Z", "2026-12-23T23:59:59.999Z"),
      ],
      [
         "starting inside",
         win("2026-12-22T00:00:00.000Z", "2026-12-30T00:00:00.000Z"),
      ],
      [
         "ending inside",
         win("2026-12-10T00:00:00.000Z", "2026-12-22T12:00:00.000Z"),
      ],
      [
         "containing it",
         win("2026-12-01T00:00:00.000Z", "2027-01-31T00:00:00.000Z"),
      ],
      [
         "contained in it",
         win("2026-12-22T08:00:00.000Z", "2026-12-22T09:00:00.000Z"),
      ],
      [
         "ending on the duel's first day, hours before it starts",
         win("2026-12-15T00:00:00.000Z", "2026-12-21T08:00:00.000Z"),
      ],
      [
         "starting on the duel's last day",
         win("2026-12-23T20:00:00.000Z", "2026-12-31T00:00:00.000Z"),
      ],
   ])("overlaps with a challenge %s", (_label, other) => {
      expect(windowsShareAUtcDay(duel, other)).toBe(true);
      expect(windowsShareAUtcDay(other, duel)).toBe(true);
   });

   it.each([
      [
         "ending the day before",
         win("2026-12-10T00:00:00.000Z", "2026-12-20T23:59:59.999Z"),
      ],
      [
         "starting the day after",
         win("2026-12-24T00:00:00.000Z", "2026-12-31T00:00:00.000Z"),
      ],
      [
         "far in the past",
         win("2026-01-01T00:00:00.000Z", "2026-01-31T00:00:00.000Z"),
      ],
   ])("does not overlap with a challenge %s", (_label, other) => {
      expect(windowsShareAUtcDay(duel, other)).toBe(false);
      expect(windowsShareAUtcDay(other, duel)).toBe(false);
   });

   describe("exact boundaries", () => {
      it("overlaps with a challenge that starts on the very last millisecond of the duel's final day", () => {
         const other = win(
            "2026-12-23T23:59:59.999Z",
            "2026-12-31T00:00:00.000Z"
         );

         expect(windowsShareAUtcDay(duel, other)).toBe(true);
         expect(windowsShareAUtcDay(other, duel)).toBe(true);
      });

      it("overlaps with a challenge that ends on the very first instant of the duel's first day", () => {
         const other = win(
            "2026-12-10T00:00:00.000Z",
            "2026-12-21T00:00:00.000Z"
         );

         expect(windowsShareAUtcDay(duel, other)).toBe(true);
         expect(windowsShareAUtcDay(other, duel)).toBe(true);
      });

      it("does not overlap with a challenge one millisecond outside either edge", () => {
         const before = win(
            "2026-12-10T00:00:00.000Z",
            "2026-12-20T23:59:59.999Z"
         );
         const after = win(
            "2026-12-24T00:00:00.000Z",
            "2026-12-31T00:00:00.000Z"
         );

         expect(windowsShareAUtcDay(duel, before)).toBe(false);
         expect(windowsShareAUtcDay(duel, after)).toBe(false);
      });
   });

   it("back-to-back duels do not overlap", () => {
      const first = computeDuelSchedule(
         new Date("2026-12-20T10:00:00.000Z"),
         2
      );
      const second = computeDuelSchedule(
         new Date("2026-12-22T10:00:00.000Z"),
         2
      );

      expect(windowsShareAUtcDay(first, second)).toBe(false);
   });
});

describe("buildDuelTeamNames", () => {
   it("prefers the display name, then the username", () => {
      expect(
         buildDuelTeamNames(
            { displayName: "Alice", username: "a" },
            { displayName: null, username: "bob" }
         )
      ).toEqual(["Alice", "bob"]);
   });

   it("falls back to 'Player', told apart by role when both are blank", () => {
      expect(buildDuelTeamNames({}, { displayName: "  " })).toEqual([
         "Player (challenger)",
         "Player (opponent)",
      ]);
   });

   it("tells identical names apart, ignoring case", () => {
      expect(
         buildDuelTeamNames({ displayName: "Sam" }, { displayName: "SAM" })
      ).toEqual(["Sam (challenger)", "SAM (opponent)"]);
   });

   it("keeps both names case-insensitively unique (the Team index rule)", () => {
      const names = buildDuelTeamNames(
         { displayName: "Alex" },
         { displayName: "alex" }
      );

      expect(names[0].toLowerCase()).not.toBe(names[1].toLowerCase());
   });

   it("single-lines and collapses whitespace", () => {
      expect(
         buildDuelTeamNames(
            { displayName: "Al\n  ice" },
            { displayName: "\tBob  " }
         )
      ).toEqual(["Al ice", "Bob"]);
   });

   it("truncates long names to 32 characters", () => {
      const [a] = buildDuelTeamNames(
         { displayName: "x".repeat(100) },
         { displayName: "y" }
      );

      expect(Array.from(a)).toHaveLength(32);
   });
});

describe("buildDuelChallengeTitle", () => {
   const names = ["Alice", "Bob"] as const;

   it("defaults to 'A vs B'", () => {
      expect(buildDuelChallengeTitle(null, names)).toBe("Alice vs Bob");
      expect(buildDuelChallengeTitle("   ", names)).toBe("Alice vs Bob");
   });

   it("uses a custom title when given", () => {
      expect(buildDuelChallengeTitle("Finals showdown", names)).toBe(
         "Finals showdown"
      );
   });

   it("caps the arena title at 80 characters", () => {
      expect(
         Array.from(buildDuelChallengeTitle("z".repeat(200), names))
      ).toHaveLength(80);
   });
});
