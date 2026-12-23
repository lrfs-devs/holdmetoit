import { expect, it } from "vitest";
import { dryRun, writeEdition } from "./edition-builder";
import { storyFixture, syntheticReport } from "../test/edition-fixtures";
import { oneDay } from "../test/fixtures";
import { parseConfig, parseFacts } from "../api/edition.schemas";

it("requires UTC midnight for 2026 and rejects stale IST drafts", () => {
   const report = syntheticReport();
   expect(report.config.releaseAt).toBe("2026-12-24T00:00:00.000Z");
   const config = { ...report.config, releaseAt: "2026-12-23T18:30:00.000Z" };
   expect(parseConfig(config)).toBeNull();
   expect(() => dryRun({ ...report, config })).toThrow();
});

it("reconciles credits from the full and sparse fixtures without persisting", () => {
   expect(dryRun(syntheticReport())).toEqual({
      year: 2026,
      totalSeconds: 266400,
      activeMembers: 3,
   });
   expect(dryRun(syntheticReport([oneDay()]))).toEqual({
      year: 2026,
      totalSeconds: 1020,
      activeMembers: 1,
   });
});
it("rejects unverified sources, invalid windows, wrong totals and post-cutoff days", () => {
   const report = syntheticReport();
   expect(() =>
      dryRun({
         ...report,
         source: { ...report.source, backupStartedAt: "2026-12-11T04:00:00Z" },
      })
   ).toThrow();
   expect(() =>
      dryRun({
         ...report,
         config: {
            ...report.config,
            releaseAt: report.config.homeUntilExclusive,
         },
      })
   ).toThrow();
   expect(() =>
      dryRun({ ...report, community: { ...report.community, totalSeconds: 1 } })
   ).toThrow();
   report.members.get("A")!.days.at(-1)!.date = "2026-12-12";
   expect(() => dryRun(report)).toThrow();
});
it("refuses private fields, inconsistent facts and unknown versions", () => {
   const report = syntheticReport();
   const { partners, ...facts } = report.members.get("A")!;
   expect(parseFacts({ ...facts, partners }, report.config)).toBeNull();
   expect(parseFacts({ ...facts, totalSeconds: 1 }, report.config)).toBeNull();
   expect(
      parseFacts(
         { ...facts, events: [{ ...facts.events[0], taskText: "private" }] },
         report.config
      )
   ).toBeNull();
   expect(parseConfig({ ...report.config, rulesVersion: 2 })).toBeNull();
   expect(parseConfig({ ...report.config, templateVersion: 2 })).toBeNull();
});
it("provides only safe scene keys, suppressed small cohorts and count-only fallbacks", () => {
   for (const variant of ["full", "anonymous", "sparse"] as const) {
      const result = storyFixture(variant);
      if (result.kind !== "ready") throw new Error();
      const { facts, community } = result.data;
      expect(JSON.stringify(result)).not.toMatch(
         /memberRef|sharedEventKeys|peerId|eventKeys|positions|social/
      );
      expect(facts.events.every((e) => /^event-\d+$/.test(e.key))).toBe(true);
      if (variant === "sparse") expect(community).toBeNull();
      else
         expect(facts.events.map((e) => e.key)).toContain(
            facts.bestRecovery?.challengeKey
         );
      if (variant === "anonymous")
         expect(facts.partners).toEqual([{ sharedCount: 2, buddyDays: 3 }]);
   }
   expect(storyFixture("unavailable")).toEqual({ kind: "unavailable" });
});

it("rejects mismatched frozen peer indexes and permits legacy locked peer rows", () => {
   const report = syntheticReport();
   const a = report.members.get("A")!;
   const social = a.social!;
   for (const positions of [[1], [0, 0], []]) {
      a.social = { ...social, buddy: { days: 3, positions } };
      expect(() => dryRun(report)).toThrow();
   }
   a.social = { ...social, buddy: { days: a.activeDays + 1, positions: [0] } };
   expect(() => dryRun(report)).toThrow();
   a.social = { ...social, eventKeys: ["one"] };
   expect(() => dryRun(report)).toThrow();
   delete a.social;
   expect(() => dryRun(report)).not.toThrow();
   a.events.find((e) => e.key === "one")!.result = "unknown";
   expect(() => dryRun(report)).toThrow();
   a.social = social;
   expect(() => dryRun(report)).not.toThrow();
   a.events.find((e) => e.key === "one")!.result = "open";
   expect(() => dryRun(report)).toThrow();
});

it("rejects inconsistent and missing week records", () => {
   const r = syntheticReport();
   const { partners, ...facts } = r.members.get("A")!;
   expect(facts.bestWeek).toBeTruthy();
   for (const bestWeek of [null, { ...facts.bestWeek, seconds: 1 }])
      expect(parseFacts({ ...facts, bestWeek }, r.config)).toBeNull();
});
it("preserves the original failure when the failure audit also fails", async () => {
   const source = syntheticReport();
   const db = {
      user: { findUnique: async () => ({ role: "DEV" }) },
      $transaction: async () => {
         throw new Error("private failure");
      },
   };
   await expect(
      writeEdition(
         db as unknown as Parameters<typeof writeEdition>[0],
         source,
         {
            mode: "generate",
            year: 2026,
            actorId: "operator",
            revision: 1,
            expectedCount: 3,
            expectedSeconds: 1,
            sourceRef: source.source.sourceId,
         }
      )
   ).rejects.toThrow("Edition verification failed");
});
