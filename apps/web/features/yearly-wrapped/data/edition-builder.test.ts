import { expect, it } from "vitest";
import { dryRun } from "./edition-builder";
import { storyFixture, syntheticReport } from "../test/edition-fixtures";
import { oneDay } from "../test/fixtures";
import { parseConfig, parseFacts } from "../api/edition.schemas";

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
         /memberRef|sharedEventKeys|peerId/
      );
      expect(facts.events.every((e) => /^event-\d+$/.test(e.key))).toBe(true);
      if (variant === "sparse") expect(community).toBeNull();
      else
         expect(facts.events.map((e) => e.key)).toContain(
            facts.bestRecovery?.challengeKey
         );
      if (variant === "anonymous")
         expect(facts.partners).toEqual([{ sharedCount: 2 }]);
   }
   expect(storyFixture("unavailable")).toEqual({ kind: "unavailable" });
});
