import { describe, expect, it } from "vitest";

import {
   AutoTeamCreationError,
   buildAutoTeamPlan,
   canAutoCreateTeams,
   isAutoTeamFormatSupported,
   selectAutoTeamCandidates,
   type AutoTeamEligibleFormat,
} from "./auto-team-creation";

describe("auto team creation domain", () => {
   describe("isAutoTeamFormatSupported", () => {
      it("accepts TEAM_VS_TEAM and DUOS", () => {
         expect(isAutoTeamFormatSupported("TEAM_VS_TEAM")).toBe(true);
         expect(isAutoTeamFormatSupported("DUOS")).toBe(true);
      });

      it("rejects SOLOS and unknown formats", () => {
         expect(isAutoTeamFormatSupported("SOLOS")).toBe(false);
         expect(isAutoTeamFormatSupported("WEIRD")).toBe(false);
      });
   });

   describe("canAutoCreateTeams", () => {
      it("allows UPCOMING and ACTIVE while unlocked", () => {
         expect(
            canAutoCreateTeams({ status: "UPCOMING", resultsLockedAt: null })
         ).toBe(true);
         expect(
            canAutoCreateTeams({ status: "ACTIVE", resultsLockedAt: null })
         ).toBe(true);
      });

      it("rejects COMPLETED and locked challenges", () => {
         expect(
            canAutoCreateTeams({ status: "COMPLETED", resultsLockedAt: null })
         ).toBe(false);
         expect(
            canAutoCreateTeams({
               status: "ACTIVE",
               resultsLockedAt: new Date(),
            })
         ).toBe(false);
      });
   });

   describe("selectAutoTeamCandidates", () => {
      it("keeps only unassigned, non-withdrawn participants", () => {
         const rows = [
            {
               participantId: "p1",
               targetSeconds: 3600,
               name: "A",
               teamId: null,
            },
            {
               participantId: "p2",
               targetSeconds: 7200,
               name: "B",
               teamId: "team-1",
            },
            {
               participantId: "p3",
               targetSeconds: 0,
               name: "C",
               teamId: null,
               isWithdrawn: true,
            },
         ];
         expect(selectAutoTeamCandidates(rows)).toEqual([
            { participantId: "p1", targetSeconds: 3600, name: "A" },
         ]);
      });
   });

   describe("buildAutoTeamPlan", () => {
      const teams = [
         { teamId: "team-1", name: "Team A", maxMembers: null },
         { teamId: "team-2", name: "Team B", maxMembers: null },
      ];

      it("throws for SOLOS", () => {
         expect(() =>
            buildAutoTeamPlan({
               format: "SOLOS" as AutoTeamEligibleFormat,
               candidates: [],
               teams,
            })
         ).toThrow(AutoTeamCreationError);
      });

      it("returns no presets when there are no candidates", () => {
         expect(
            buildAutoTeamPlan({ format: "TEAM_VS_TEAM", candidates: [], teams })
         ).toEqual([]);
      });

      it("throws for TEAM_VS_TEAM with fewer than 2 teams", () => {
         expect(() =>
            buildAutoTeamPlan({
               format: "TEAM_VS_TEAM",
               candidates: [
                  { participantId: "p1", targetSeconds: 100, name: "A" },
               ],
               teams: [teams[0]!],
            })
         ).toThrow(AutoTeamCreationError);
      });

      it("generates up to 3 unique balanced presets for TEAM_VS_TEAM", () => {
         const candidates = [
            { participantId: "p1", targetSeconds: 10, name: "A" },
            { participantId: "p2", targetSeconds: 9, name: "B" },
            { participantId: "p3", targetSeconds: 8, name: "C" },
            { participantId: "p4", targetSeconds: 7, name: "D" },
            { participantId: "p5", targetSeconds: 6, name: "E" },
            { participantId: "p6", targetSeconds: 5, name: "F" },
         ];
         const presets = buildAutoTeamPlan({
            format: "TEAM_VS_TEAM",
            candidates,
            teams,
         });

         expect(presets.length).toBeGreaterThanOrEqual(1);
         expect(presets.length).toBeLessThanOrEqual(3);
         for (const preset of presets) {
            const assigned = preset.assignments.flatMap((assignment) =>
               assignment.kind === "team" ? assignment.participantIds : []
            );
            expect(assigned).toHaveLength(candidates.length);
            expect(new Set(assigned).size).toBe(candidates.length);
         }
      });

      it("pairs duos with the largest and smallest targets (averages equalized)", () => {
         const candidates = [
            { participantId: "p1", targetSeconds: 60, name: "A" },
            { participantId: "p2", targetSeconds: 50, name: "B" },
            { participantId: "p3", targetSeconds: 40, name: "C" },
            { participantId: "p4", targetSeconds: 30, name: "D" },
         ];
         const presets = buildAutoTeamPlan({
            format: "DUOS",
            candidates,
            teams,
         });

         expect(presets).toHaveLength(1);
         expect(presets[0]!.assignments).toHaveLength(2);
         const averages = presets[0]!.assignments.map((assignment) => {
            if (assignment.kind !== "duo") {
               throw new Error("Expected duo assignment");
            }
            const [first, second] = assignment.participantIds;
            const firstTarget = candidates.find(
               (c) => c.participantId === first
            )!.targetSeconds;
            const secondTarget = candidates.find(
               (c) => c.participantId === second
            )!.targetSeconds;
            return (firstTarget + secondTarget) / 2;
         });
         expect(averages[0]).toBeCloseTo(averages[1]!);
      });

      it("leaves the median unassigned for an odd number of duos", () => {
         const candidates = [
            { participantId: "p1", targetSeconds: 60, name: "A" },
            { participantId: "p2", targetSeconds: 50, name: "B" },
            { participantId: "p3", targetSeconds: 40, name: "C" },
         ];
         const presets = buildAutoTeamPlan({
            format: "DUOS",
            candidates,
            teams,
         });

         expect(presets).toHaveLength(1);
         const assigned = presets[0]!.assignments.flatMap((assignment) =>
            assignment.kind === "duo" ? assignment.participantIds : []
         );
         expect(assigned).toHaveLength(2);
      });
   });
});
