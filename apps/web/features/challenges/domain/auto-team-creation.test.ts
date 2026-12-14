import { describe, expect, it } from "vitest";

import {
   AutoTeamCreationError,
   buildAutoTeamMatrix,
   buildAutoTeamPlan,
   calculateCaliberScoreSecondsPerDay,
   canAutoCreateTeams,
   getAutoTeamPresetFingerprint,
   isAutoTeamFormatSupported,
   selectAutoTeamCandidates,
   summarizeAutoTeamHistory,
   type AutoTeamEligibleFormat,
   type AutoTeamPreset,
   type AutoTeamHistoricalBattleInput,
} from "./auto-team-creation";

describe("auto team creation domain", () => {
   describe("getAutoTeamPresetFingerprint", () => {
      it("ignores assignment and participant ordering", () => {
         const first: AutoTeamPreset = {
            id: "auto-1",
            assignments: [
               {
                  kind: "team",
                  teamId: "team-1",
                  teamName: "Team A",
                  participantIds: ["p1", "p2"],
               },
               {
                  kind: "team",
                  teamId: "team-2",
                  teamName: "Team B",
                  participantIds: ["p3"],
               },
            ],
         };
         const reordered: AutoTeamPreset = {
            id: "auto-2",
            assignments: [
               {
                  kind: "team",
                  teamId: "team-2",
                  teamName: "Other display name",
                  participantIds: ["p3"],
               },
               {
                  kind: "team",
                  teamId: "team-1",
                  teamName: "Different display name",
                  participantIds: ["p2", "p1"],
               },
            ],
         };

         expect(getAutoTeamPresetFingerprint(reordered)).toBe(
            getAutoTeamPresetFingerprint(first)
         );
      });

      it("changes when a participant is assigned to a different team", () => {
         const original: AutoTeamPreset = {
            id: "auto-1",
            assignments: [
               {
                  kind: "team",
                  teamId: "team-1",
                  teamName: "Team A",
                  participantIds: ["p1"],
               },
               {
                  kind: "team",
                  teamId: "team-2",
                  teamName: "Team B",
                  participantIds: ["p2"],
               },
            ],
         };
         const changed: AutoTeamPreset = {
            ...original,
            assignments: [
               {
                  kind: "team",
                  teamId: "team-1",
                  teamName: "Team A",
                  participantIds: [],
               },
               {
                  kind: "team",
                  teamId: "team-2",
                  teamName: "Team B",
                  participantIds: ["p1", "p2"],
               },
            ],
         };

         expect(getAutoTeamPresetFingerprint(changed)).not.toBe(
            getAutoTeamPresetFingerprint(original)
         );
      });
   });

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
            {
               participantId: "p1",
               targetSeconds: 3600,
               name: "A",
               recentBattles: [],
               historicalDailyAverageSeconds: 514,
               caliberScoreSecondsPerDay: 514,
            },
         ]);
      });
   });

   describe("caliber scoring", () => {
      const battle = (
         challengeId: string,
         resultsLockedAt: string,
         overrides: Partial<AutoTeamHistoricalBattleInput> = {}
      ): AutoTeamHistoricalBattleInput => ({
         challengeId,
         title: challengeId,
         startAt: "2026-01-01T00:00:00.000Z",
         endAt: "2026-01-04T00:00:00.000Z",
         resultsLockedAt,
         targetSeconds: 20_000,
         maxCountedDailyStudySeconds: 50_400,
         capAtTarget: false,
         dailyLogs: [],
         ...overrides,
      });

      it("blends declared daily target and historical pace at 60/40", () => {
         expect(
            calculateCaliberScoreSecondsPerDay({
               targetSeconds: 70_000,
               historicalDailyAverageSeconds: 20_000,
            })
         ).toBe(14_000);
      });

      it("selects the latest three locked battles by result-lock time", () => {
         const summary = summarizeAutoTeamHistory({
            targetSeconds: 70_000,
            battles: [
               battle("old", "2026-01-01T00:00:00.000Z"),
               battle("newest", "2026-01-04T00:00:00.000Z"),
               battle("middle", "2026-01-03T00:00:00.000Z"),
               battle("recent", "2026-01-02T00:00:00.000Z"),
            ],
         });

         expect(
            summary.recentBattles.map(({ challengeId }) => challengeId)
         ).toEqual(["newest", "middle", "recent"]);
      });

      it("counts zero-log days and honors daily and target caps", () => {
         const summary = summarizeAutoTeamHistory({
            targetSeconds: 70_000,
            battles: [
               battle("capped", "2026-01-01T00:00:00.000Z", {
                  targetSeconds: 4_000,
                  maxCountedDailyStudySeconds: 3_600,
                  capAtTarget: true,
                  dailyLogs: [
                     { logDate: "2026-01-01", durationSeconds: 7_200 },
                     { logDate: "2026-01-03", durationSeconds: 1_800 },
                  ],
               }),
            ],
         });

         expect(summary.recentBattles[0]).toMatchObject({
            countedStudySeconds: 4_000,
            challengeDays: 3,
            averageDailyStudySeconds: 1_333,
         });
         expect(summary.historicalDailyAverageSeconds).toBe(1_333);
      });

      it("uses the declared daily target as a neutral fallback without history", () => {
         const summary = summarizeAutoTeamHistory({
            targetSeconds: 70_000,
            battles: [],
         });

         expect(summary).toEqual({
            recentBattles: [],
            historicalDailyAverageSeconds: 10_000,
            caliberScoreSecondsPerDay: 10_000,
         });
      });
   });

   describe("buildAutoTeamMatrix", () => {
      const PRESETS: AutoTeamPreset[] = [
         {
            id: "auto-1",
            assignments: [
               {
                  kind: "team",
                  teamId: "team-1",
                  teamName: "Team A",
                  participantIds: ["p1", "p2"],
               },
               {
                  kind: "team",
                  teamId: "team-2",
                  teamName: "Team B",
                  participantIds: ["p3", "p4"],
               },
            ],
         },
      ];

      const CANDIDATES = [
         {
            participantId: "p1",
            targetSeconds: 7_200,
            name: "A",
            recentBattles: [
               {
                  challengeId: "b1",
                  title: "Battle one",
                  startAt: "2026-01-01T00:00:00.000Z",
                  endAt: "2026-01-02T00:00:00.000Z",
                  targetSeconds: 3_600,
                  countedStudySeconds: 3_600,
                  challengeDays: 1,
                  averageDailyStudySeconds: 3_600,
               },
            ],
         },
         { participantId: "p2", targetSeconds: 3_600, name: "B" },
         { participantId: "p3", targetSeconds: 1_800, name: "C" },
         { participantId: "p4", targetSeconds: 900, name: "D" },
      ];

      it("sorts members by weekly target desc and computes daily targets", () => {
         const matrix = buildAutoTeamMatrix({
            presets: PRESETS,
            candidates: CANDIDATES,
         });
         expect(matrix.members.map((m) => m.participantId)).toEqual([
            "p1",
            "p2",
            "p3",
            "p4",
         ]);
         expect(matrix.members[0]).toMatchObject({
            name: "A",
            weeklyTargetSeconds: 7_200,
            dailyTargetSeconds: 1_029,
            recentBattles: 1,
         });
         expect(matrix.members[3]).toMatchObject({
            dailyTargetSeconds: 129,
         });
      });

      it("groups preset teams, computes averages and the gap chip", () => {
         const matrix = buildAutoTeamMatrix({
            presets: PRESETS,
            candidates: CANDIDATES,
         });
         expect(matrix.presets).toHaveLength(1);
         const preset = matrix.presets[0]!;
         expect(preset.id).toBe("auto-1");
         expect(preset.teams).toEqual([
            {
               teamId: "team-1",
               teamName: "Team A",
               averageTargetSeconds: 5_400,
               averageLabel: "01:30:00",
            },
            {
               teamId: "team-2",
               teamName: "Team B",
               averageTargetSeconds: 1350,
               averageLabel: "00:22:30",
            },
         ]);
         expect(preset.gapMinutes).toBe(68);
         expect(preset.gapLabel).toBe("68 min gap");
         expect(preset.summary).toBe(
            "Preset auto-1 · Team Team A averages 68 min more per week"
         );
         expect(
            [...preset.memberTeamIdByParticipant.entries()].filter(
               ([, teamId]) => teamId !== null
            )
         ).toEqual([
            ["p1", "team-1"],
            ["p2", "team-1"],
            ["p3", "team-2"],
            ["p4", "team-2"],
         ]);
      });

      it("uses the full average range and summarizes every team for 3+ teams", () => {
         const matrix = buildAutoTeamMatrix({
            presets: [
               {
                  id: "auto-1",
                  assignments: [
                     {
                        kind: "team",
                        teamId: "team-1",
                        teamName: "A",
                        participantIds: ["p1"],
                     },
                     {
                        kind: "team",
                        teamId: "team-2",
                        teamName: "B",
                        participantIds: ["p2"],
                     },
                     {
                        kind: "team",
                        teamId: "team-3",
                        teamName: "C",
                        participantIds: ["p3"],
                     },
                  ],
               },
            ],
            candidates: [
               { participantId: "p1", targetSeconds: 3_600, name: "A" },
               { participantId: "p2", targetSeconds: 5_400, name: "B" },
               { participantId: "p3", targetSeconds: 10_800, name: "C" },
            ],
         });

         const preset = matrix.presets[0]!;
         expect(preset.gapMinutes).toBe(120);
         expect(preset.gapLabel).toBe("120 min gap");
         expect(preset.summary).toBe(
            "Preset auto-1 · Team A averages 01:00:00 per week; Team B averages 01:30:00 per week; Team C averages 03:00:00 per week"
         );
      });

      it("shows an exact sub-minute gap instead of calling it even", () => {
         const matrix = buildAutoTeamMatrix({
            presets: [
               {
                  id: "auto-1",
                  assignments: [
                     {
                        kind: "team",
                        teamId: "team-1",
                        teamName: "A",
                        participantIds: ["p1"],
                     },
                     {
                        kind: "team",
                        teamId: "team-2",
                        teamName: "B",
                        participantIds: ["p2"],
                     },
                  ],
               },
            ],
            candidates: [
               { participantId: "p1", targetSeconds: 3_600, name: "A" },
               { participantId: "p2", targetSeconds: 3_630, name: "B" },
            ],
         });

         const preset = matrix.presets[0]!;
         expect(preset.gapLabel).toBe("30 sec gap");
         expect(preset.summary).toBe(
            "Preset auto-1 · Team B averages 30 sec more per week"
         );
      });

      it("uses Even split when team averages match", () => {
         const matrix = buildAutoTeamMatrix({
            presets: [
               {
                  id: "auto-1",
                  assignments: [
                     {
                        kind: "team",
                        teamId: "team-1",
                        teamName: "A",
                        participantIds: ["p1"],
                     },
                     {
                        kind: "team",
                        teamId: "team-2",
                        teamName: "B",
                        participantIds: ["p2"],
                     },
                  ],
               },
            ],
            candidates: [
               { participantId: "p1", targetSeconds: 3_600, name: "A" },
               { participantId: "p2", targetSeconds: 3_600, name: "B" },
            ],
         });
         const preset = matrix.presets[0]!;
         expect(preset.gapLabel).toBe("Even split");
         expect(preset.summary).toBe(
            "Preset auto-1 · both teams average 01:00:00 per week"
         );
      });

      it("builds Duo pair details and a target-range summary", () => {
         const matrix = buildAutoTeamMatrix({
            presets: [
               {
                  id: "auto-1",
                  assignments: [
                     {
                        kind: "duo",
                        teamId: "team-1",
                        teamName: "Duo A",
                        participantIds: ["p1", "p2"],
                     },
                     {
                        kind: "duo",
                        teamId: "team-2",
                        teamName: "Duo B",
                        participantIds: ["p3", "p4"],
                     },
                  ],
               },
            ],
            candidates: CANDIDATES,
         });

         const preset = matrix.presets[0]!;
         expect(preset.kind).toBe("duo");
         expect(preset.gapMinutes).toBeNull();
         expect(preset.gapLabel).toBe("2 pairs");
         expect(preset.duos).toEqual([
            expect.objectContaining({
               teamId: "team-1",
               teamName: "Duo A",
               averageTargetSeconds: 5_400,
               averageLabel: "01:30:00",
               members: [
                  expect.objectContaining({ participantId: "p1", name: "A" }),
                  expect.objectContaining({ participantId: "p2", name: "B" }),
               ],
            }),
            expect.objectContaining({
               teamId: "team-2",
               teamName: "Duo B",
               averageTargetSeconds: 1_350,
               averageLabel: "00:22:30",
            }),
         ]);
         expect(preset.summary).toBe(
            "Preset auto-1 · 2 pairs · Duo team average range 00:22:30–01:30:00 per week"
         );
      });

      it("maps members missing from a preset to null", () => {
         const matrix = buildAutoTeamMatrix({
            presets: [
               {
                  id: "auto-1",
                  assignments: [
                     {
                        kind: "team",
                        teamId: "team-1",
                        teamName: "A",
                        participantIds: ["p1"],
                     },
                  ],
               },
            ],
            candidates: [
               { participantId: "p1", targetSeconds: 3_600, name: "A" },
               { participantId: "p2", targetSeconds: 3_600, name: "B" },
            ],
         });
         expect(
            matrix.presets[0]!.memberTeamIdByParticipant.get("p2") ?? null
         ).toBeNull();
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

      it("offers unique Duo pairing alternatives ranked by caliber balance", () => {
         const candidates = [
            {
               participantId: "p1",
               targetSeconds: 100,
               name: "A",
               caliberScoreSecondsPerDay: 100,
            },
            {
               participantId: "p2",
               targetSeconds: 90,
               name: "B",
               caliberScoreSecondsPerDay: 300,
            },
            {
               participantId: "p3",
               targetSeconds: 80,
               name: "C",
               caliberScoreSecondsPerDay: 200,
            },
            {
               participantId: "p4",
               targetSeconds: 70,
               name: "D",
               caliberScoreSecondsPerDay: 400,
            },
         ];
         const presets = buildAutoTeamPlan({
            format: "DUOS",
            candidates,
            teams,
         });

         expect(presets).toHaveLength(2);
         expect(presets[0]!.assignments).toHaveLength(2);
         expect(presets[0]!.assignments).toEqual([
            expect.objectContaining({
               kind: "duo",
               participantIds: ["p4", "p1"],
            }),
            expect.objectContaining({
               kind: "duo",
               participantIds: ["p2", "p3"],
            }),
         ]);
      });

      it("generates three unique complete presets for a 30-member Duo roster", () => {
         const candidates = Array.from({ length: 30 }, (_, index) => ({
            participantId: `p${String(index + 1).padStart(2, "0")}`,
            targetSeconds: (index + 1) * 3_600,
            name: `Member ${index + 1}`,
            caliberScoreSecondsPerDay: (index + 1) * 600,
         }));
         const duoTeams = Array.from({ length: 15 }, (_, index) => ({
            teamId: `duo-${index + 1}`,
            name: `Duo ${index + 1}`,
            maxMembers: 2,
         }));

         const presets = buildAutoTeamPlan({
            format: "DUOS",
            candidates,
            teams: duoTeams,
         });

         expect(presets).toHaveLength(3);
         const pairingSignatures = new Set<string>();
         for (const preset of presets) {
            expect(preset.assignments).toHaveLength(15);
            const assigned = preset.assignments.flatMap((assignment) =>
               assignment.kind === "duo" ? assignment.participantIds : []
            );
            expect(assigned).toHaveLength(30);
            expect(new Set(assigned).size).toBe(30);
            pairingSignatures.add(
               preset.assignments
                  .map((assignment) =>
                     assignment.kind === "duo"
                        ? [...assignment.participantIds].sort().join(":")
                        : ""
                  )
                  .sort()
                  .join("|")
            );
         }
         expect(pairingSignatures.size).toBe(3);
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
