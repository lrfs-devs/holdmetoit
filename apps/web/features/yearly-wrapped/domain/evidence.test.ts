import { describe, expect, it, vi } from "vitest";
import { buildAnnualReport } from "./annual-facts";
import { edition2026, CUTOFF_EXCLUSIVE } from "./edition";
import { visibleCommunity } from "./community-facts";
import {
   config,
   comeback,
   event,
   participant,
   log,
   overlap,
   HOUR,
   oneDay,
   empty,
} from "../test/fixtures";
import { getUserAuthoritativeStudySeconds } from "@/features/study-logs/data/study-hours.repository";

vi.mock("@/core/db", () => ({ prisma: {} }));
vi.mock("@/features/ypt-settings/data/ypt-settings.repository", () => ({
   getEffectiveYptSettings: async () => ({
      maxCountedDailyStudySeconds: 50400,
   }),
}));

describe("exclusive UTC boundary and traceable time", () => {
   it("rejects historical activity hidden behind a new enrollment date", () => {
      const e = oneDay();
      e.participants[0].enrolledAt = CUTOFF_EXCLUSIVE;
      expect(() => buildAnnualReport(config, [e])).toThrow(
         /retains earlier logs/
      );
   });
   it("matches the existing lifetime calculation for the same eligible rows", async () => {
      const events = overlap();
      const rows = events
         .flatMap((e) =>
            e.participants
               .filter((p) => p.memberRef === "A")
               .flatMap((p) => p.logs)
         )
         .filter((l) => !l.isLeave && l.seconds > 0)
         .map((l) => ({
            logDate: new Date(l.date),
            durationSeconds: l.seconds,
         }));
      const tx = {
         dailyStudyLog: { findMany: vi.fn().mockResolvedValue(rows) },
      } as unknown as Parameters<typeof getUserAuthoritativeStudySeconds>[1];
      expect(
         buildAnnualReport(config, events).members.get("A")!.totalSeconds
      ).toBe(await getUserAuthoritativeStudySeconds("A", tx));
   });
   it("includes the last UTC millisecond, excludes Dec 12, future signups and late inserts", () => {
      const last = "2026-12-11T23:59:59.999Z";
      const e = event("open", [
         participant("A", [
            { ...log("2026-12-11", 1), createdAt: last, updatedAt: last },
            log("2026-12-12", 14400),
            {
               ...log("2026-12-10", 123),
               createdAt: CUTOFF_EXCLUSIVE,
               updatedAt: CUTOFF_EXCLUSIVE,
            },
         ]),
         participant("later", [], { enrolledAt: CUTOFF_EXCLUSIVE }),
      ]);
      const report = buildAnnualReport(config, [e]);
      expect([...report.members.keys()]).toEqual(["A"]);
      expect(report.community.totalSeconds).toBe(1);
      expect(report.members.get("A")!.events[0].result).toBe("open");
   });
   it("uses a final stored override once and refuses to infer an overwritten value", () => {
      const e = oneDay();
      const row = e.participants[0].logs[0];
      row.seconds = 73;
      row.updatedAt = "2026-12-11T23:59:59Z";
      const frozen = buildAnnualReport(config, [e]);
      row.updatedAt = CUTOFF_EXCLUSIVE;
      row.seconds = 14400;
      expect(() => buildAnnualReport(config, [e])).toThrow(/Post-cutoff/);
      expect(frozen.community.totalSeconds).toBe(73);
      expect(frozen.members.get("A")!.days[0].seconds).toBe(73);
   });
   it("scopes effort across year boundaries without reconstructing full outcomes", () => {
      const e = comeback();
      e.startAt = "2025-12-30T00:00:00Z";
      e.participants[0].enrolledAt = e.startAt;
      e.participants[0].logs.push(log("2025-12-31", 300), log("2026-01-01", 1));
      const member = buildAnnualReport(config, [e]).members.get("A")!;
      expect(member.days[0].date).toBe("2026-01-01");
      expect(member.totalSeconds).toBe(43201);
      expect(member.events[0]).toMatchObject({
         targetMet: null,
         result: "unknown",
         team: null,
      });
      expect(member.bestRecovery).toBeNull();
      expect(
         buildAnnualReport(edition2026("2026-12-09", 3600), [e]).members.get(
            "A"
         )!.totalSeconds
      ).toBe(10800);
   });
   it("ignores deleted challenges and nonpositive durations, credit supersedes leave", () => {
      const e = empty();
      e.participants[0].logs.push(
         log("2026-12-08", -7),
         log("2026-12-09", 0),
         log("2026-12-10", 9800, true),
         log("2026-12-11", 0, true)
      );
      const result = buildAnnualReport(config, [
         e,
         oneDay(),
         { ...comeback(), isDeleted: true },
      ]).members.get("A")!;
      expect(result.days.map((d) => d.state)).toEqual([
         "no-log",
         "no-log",
         "leave",
         "credited",
      ]);
      expect(result.events.map((f) => f.studied)).toEqual([false, true]);
      expect(result.totalSeconds).toBe(1020);
   });
   it("takes the earliest best day and earliest rolling seven-calendar-day peak", () => {
      const e = event("run", [
         participant("A", [log("2026-12-05", 500), log("2026-12-07", 500)], {
            enrolledAt: "2026-12-03T12:00:00Z",
         }),
      ]);
      const a = buildAnnualReport(config, [e]).members.get("A")!;
      expect(a.bestWeek).toEqual({
         start: "2026-12-03",
         end: "2026-12-09",
         seconds: 1000,
      });
      expect(a.bestDay?.date).toBe("2026-12-05");
      expect(a.longestRun).toBe(1);
   });
   it("reconciles continuous day totals once per owner regardless of order", () => {
      const events = overlap();
      const before = buildAnnualReport(config, events);
      for (const e of events)
         for (const p of e.participants.reverse()) p.logs.reverse();
      const after = buildAnnualReport(config, events.reverse());
      expect([...before.members]).toEqual([...after.members]);
      expect(before.community).toEqual(after.community);
      expect(
         [...after.members.values()]
            .flatMap((m) => m.days)
            .reduce((s, d) => s + d.seconds, 0)
      ).toBe(after.community.totalSeconds);
      expect(visibleCommunity(after.community)).toEqual({
         totalSeconds: 79201,
         activeMembers: 3,
      });
      expect(
         visibleCommunity({ totalSeconds: 2 * HOUR, activeMembers: 2 })
      ).toBeNull();
   });
   it.each(["2026-02-29", "2026-04-31", "2026-2-01", "bad"])(
      "rejects invalid date %s",
      (date) => {
         const e = oneDay();
         e.participants[0].logs[0].date = date;
         expect(() => buildAnnualReport(config, [e])).toThrow();
      }
   );
   it("rejects ambiguous rows, timestamps, unsafe integers and cutoff drift", () => {
      expect(() => edition2026("2026-01-01", NaN)).toThrow();
      expect(() =>
         buildAnnualReport({ ...config, through: "2026-12-12" }, [])
      ).toThrow();
      const e = oneDay();
      const l = e.participants[0].logs[0];
      l.seconds = Number.MAX_SAFE_INTEGER + 1;
      expect(() => buildAnnualReport(config, [e])).toThrow();
      l.seconds = 1;
      e.participants[0].logs.push(l);
      expect(() => buildAnnualReport(config, [e])).toThrow(/one final log/);
      expect(() => buildAnnualReport(config, [empty(), empty()])).toThrow(
         /distinct/
      );
      expect(() =>
         buildAnnualReport(config, [
            { ...empty(), lockedAt: "2026-12-11T18:30:00" },
         ])
      ).toThrow();
   });
});
