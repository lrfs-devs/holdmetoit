import { describe, it, expect } from "vitest";
import { buildAnnualReport } from "./annual-facts";
import { CUTOFF_EXCLUSIVE } from "./edition";
import {
   comeback,
   config,
   longHistory,
   repeatedPartners,
   tiedTeams,
   participant,
   HOUR,
   log,
} from "../test/fixtures";

describe("independent event outcomes", () => {
   it("keeps verified tasks for everyone when a positive leave row invalidates scores", () => {
      const e = tiedTeams();
      const [a, b] = e.participants;
      a.logs[0].isLeave = true;
      a.tasksAtLock = { done: 1, total: 2 };
      b.tasksAtLock = { done: 3, total: 3 };
      const { members } = buildAnnualReport(config, [e]);
      for (const p of [a, b]) {
         expect(members.get(p.memberRef)).toMatchObject({
            verifiedTasksDone: p.tasksAtLock!.done,
            events: [
               {
                  result: "unknown",
                  tasks: p.tasksAtLock,
                  targetMet: null,
                  team: null,
               },
            ],
         });
      }
      expect(members.get("C")?.verifiedTasksDone).toBeNull();
   });
   it("ignores task evidence outside an eligible lock or after withdrawal", () => {
      for (const lockedAt of [null, CUTOFF_EXCLUSIVE, tiedTeams().lockedAt]) {
         const e = tiedTeams();
         e.lockedAt = lockedAt;
         const p = e.participants[0];
         p.tasksAtLock = { done: 1, total: 1 };
         if (lockedAt && lockedAt !== CUTOFF_EXCLUSIVE) {
            p.isWithdrawn = true;
            p.withdrawalAt = "2026-12-09T00:00:00Z";
         }
         expect(
            buildAnnualReport(config, [e]).members.get("A")?.verifiedTasksDone
         ).toBeNull();
      }
   });
   it.each([true, false])(
      "never derives a comeback from an unknown target (cap %s)",
      (cap) => {
         const e = comeback();
         e.capAtTarget = cap;
         e.participants[0].targetSeconds = null;
         expect(buildAnnualReport(config, [e]).members.get("A")).toMatchObject({
            totalSeconds: 43200,
            events: [{ targetMet: null }],
            recoveryCount: 0,
            bestRecovery: null,
         });
      }
   );
   it("separates saved teammates from unverified standings", () => {
      const e = tiedTeams();
      e.rosterVerifiedAtLock = false;
      const a = buildAnnualReport(config, [e]).members.get("A")!;
      expect(a).toMatchObject({
         totalSeconds: 25200,
         targetsMet: 1,
         partners: [{ memberRef: "B", sharedEventKeys: ["teams"] }],
         events: [{ team: null }],
      });
   });
   it("counts distinct matching study dates within the same event and keeps all tied leaders", () => {
      const events = repeatedPartners();
      for (const e of events) {
         e.rosterVerifiedAtLock = false;
         e.lockedDailyCap = null;
         const [a, b] = e.participants;
         a.logs.push(
            log("2026-12-09", 1),
            log("2026-12-10", 2),
            log("2026-12-11", 1)
         );
         b.logs.push(
            log("2026-12-09", 1),
            log("2026-12-10", 1),
            log("2026-12-11", 1, true)
         );
         e.participants.push(participant("Z", b.logs, { teamId: "red" }));
      }
      const report = () => buildAnnualReport(config, events).members.get("A")!;
      expect(report().social).toEqual({
         eventKeys: ["one", "two"],
         buddy: { days: 3, positions: [0, 1] },
      });
      const first = report();
      events.reverse().forEach((e) => e.participants.reverse());
      expect(report()).toEqual(first);
      events[0].participants.find((p) => p.memberRef === "A")!.logs[1].seconds =
         0;
      events[1].participants.find((p) => p.memberRef === "B")!.logs[1].seconds =
         0;
      expect(report().social?.buddy).toBeNull();
   });
   it("omits excluded rosters even if both parties logged time", () => {
      for (const event of [
         { ...tiedTeams(), format: "SOLOS" as const },
         { ...tiedTeams(), lockedAt: null },
         { ...tiedTeams(), lockedAt: CUTOFF_EXCLUSIVE },
         { ...tiedTeams(), teamIds: [] },
         tiedTeams("late"),
      ]) {
         if (event.key === "late")
            event.participants[1].enrolledAt = "2026-12-11T17:00:00Z";
         const a = buildAnnualReport(config, [event]).members.get("A")!;
         expect(a.partners).toEqual([]);
         expect(a.social).toBeUndefined();
      }
   });
   it("blocks competitive reconstruction for positive leave but accepts ordinary leave", () => {
      const e = tiedTeams();
      const leave = log("2026-12-09", 3600, true);
      e.participants[1].logs.push(leave);
      const facts = () => buildAnnualReport(config, [e]).members.get("A")!;
      expect(facts()).toMatchObject({
         totalSeconds: 25200,
         events: [{ team: null, targetMet: null, result: "unknown" }],
      });
      leave.seconds = 0;
      expect(facts().events[0].team).toBe("shared-first");
   });
   it("caps only event credit at the declared target, shares first and respects pardons", () => {
      const e = tiedTeams();
      const r = buildAnnualReport(config, [e]);
      for (const id of ["A", "B", "C"])
         expect(r.members.get(id)?.events[0].team).toBe("shared-first");
      expect(r.members.get("D")?.events[0].team).toBe("none");
      expect(r.members.get("A")).toMatchObject({
         unpardonedCount: 0,
         totalSeconds: 25200,
         targetsMet: 1,
         verifiedTasksDone: null,
      });
      e.capAtTarget = false;
      expect(
         buildAnnualReport(config, [e]).members.get("C")?.events[0].team
      ).toBe("other");
   });
   it("uses locked daily settings and separates reached targets from a team loss", () => {
      const e = tiedTeams();
      e.lockedDailyCap = 5 * HOUR;
      e.participants[2].targetSeconds = 5 * HOUR;
      e.participants[2].tasksAtLock = { done: 2, total: 3 };
      e.participants[2].punishment = { pardoned: false };
      const c = buildAnnualReport(config, [e]).members.get("C")!;
      expect(c.events[0]).toMatchObject({
         targetMet: true,
         team: "other",
         tasks: { done: 2, total: 3 },
      });
      expect(c).toMatchObject({
         totalSeconds: 36000,
         unpardonedCount: 1,
         verifiedTasksDone: 2,
      });
      e.participants[2].excused = true;
      expect(
         buildAnnualReport(config, [e]).members.get("C")!.unpardonedCount
      ).toBe(0);
   });
   it("keeps pre-withdrawal credit for annual and team totals only", () => {
      const e = tiedTeams();
      const p = e.participants[1];
      p.isWithdrawn = true;
      p.withdrawalAt = "2026-12-08T10:00:00Z";
      p.logs.push(log("2026-12-09", 3600));
      const r = buildAnnualReport(config, [e]);
      expect(r.members.get("B")).toMatchObject({
         totalSeconds: 14400,
         partners: [],
         unpardonedCount: null,
         events: [{ result: "withdrawn", team: null, targetMet: null }],
      });
      expect(r.members.get("A")).toMatchObject({
         partners: [],
         events: [{ team: "shared-first" }],
      });
   });
   it("groups repeated teammates, preserves tied partners and ignores deleted teams", () => {
      const events = repeatedPartners();
      for (const e of events)
         e.participants.push(
            participant("AA", [], { teamId: "red" }),
            participant("gone", [], { teamId: "deleted" })
         );
      const r = buildAnnualReport(config, events);
      expect(r.members.get("A")!.partners).toEqual(
         ["AA", "B"].map((memberRef) => ({
            memberRef,
            sharedEventKeys: ["one", "two"],
         }))
      );
      expect(r.members.get("gone")!.events[0].team).toBeNull();
      expect(r.members.get("gone")!.partners).toEqual([]);
      expect(
         buildAnnualReport(config, [comeback()]).members.get("A")!.events[0]
            .team
      ).toBe("none");
   });
   it("does not infer missing lock settings, late locks, or altered lock evidence", () => {
      for (const e of [
         { ...comeback(), lockedDailyCap: null },
         { ...comeback(), capAtTarget: null },
         { ...comeback(), lockedAt: CUTOFF_EXCLUSIVE },
         comeback(),
      ]) {
         if (
            e.lockedDailyCap &&
            e.capAtTarget &&
            e.lockedAt !== CUTOFF_EXCLUSIVE
         )
            e.participants[0].logs[0].updatedAt = "2026-12-11T17:00:00Z";
         expect(buildAnnualReport(config, [e]).members.get("A")).toMatchObject({
            totalSeconds: 43200,
            bestRecovery: null,
            targetsMet: 0,
            events: [{ targetMet: null, team: null }],
         });
      }
   });
   it("removes leave from pace and breaks tied gaps by earliest date then finish and key", () => {
      const e = comeback();
      const p = e.participants[0];
      p.logs = [
         log("2026-12-08", HOUR),
         log("2026-12-09", 0, true),
         log("2026-12-10", 4 * HOUR),
         log("2026-12-11", 7 * HOUR),
      ];
      const r = buildAnnualReport(config, [
         e,
         { ...e, key: "a", endAt: "2026-12-11T15:30:00Z" },
         { ...e, key: "b" },
      ]).members.get("A")!;
      expect(r.recoveryCount).toBe(3);
      expect(r.bestRecovery).toMatchObject({
         challengeKey: "b",
         gapDate: "2026-12-08",
         gapSeconds: 10800,
      });
      expect(r.bestRecovery?.points.map((d) => d.paceSeconds)).toEqual([
         14400, 28800, 43200,
      ]);
      expect(r.longestRun).toBe(2);
   });
   it("uses six non-overlapping comparable events and floors each daily cohort once", () => {
      const events = longHistory();
      const result = () =>
         buildAnnualReport(config, events).members.get("A")!.growth;
      expect(result()).toEqual({
         firstDailySeconds: 10800,
         latestDailySeconds: 14400,
      });
      events[0].participants[0].logs[0].seconds += 5;
      expect(result()?.firstDailySeconds).toBe(10800);
      events[0].format = "DUOS";
      expect(result()).toBeNull();
      events[0] = { ...events[1], key: "overlap" };
      expect(result()).toBeNull();
      events.shift();
      expect(result()).toBeNull();
   });
   it("suppresses a zero baseline or a decline", () => {
      for (const hours of [0, 9]) {
         const events = longHistory();
         for (const e of events.slice(0, 3))
            e.participants[0].logs[0].seconds = hours * HOUR;
         expect(
            buildAnnualReport(config, events).members.get("A")!.growth
         ).toBeNull();
      }
   });
});

it("withholds competition when a pre-coverage log could change the lock", () => {
   const e = comeback(4);
   e.participants[0].logs.push(log("2026-12-07", HOUR));
   expect(
      buildAnnualReport({ ...config, coverageStart: "2026-12-08" }, [
         e,
      ]).members.get("A")
   ).toMatchObject({
      totalSeconds: 11 * HOUR,
      events: [{ result: "unknown", targetMet: null, team: null }],
   });
});
