import {
   calculateChallengeTotalDays,
   getChallengeDayDateKey,
} from "@/features/study-logs/domain/challenge-day";
import {
   capChallengeTargetSeconds,
   capDailyStudySeconds,
   formatSecondsToClock,
} from "@/features/study-logs/domain/duration";

export type AutoTeamEligibleFormat = "TEAM_VS_TEAM" | "DUOS";

export interface AutoTeamHistoryLogInput {
   logDate: Date | string;
   durationSeconds: number;
}

export interface AutoTeamHistoricalBattleInput {
   challengeId: string;
   title: string;
   startAt: Date | string;
   endAt: Date | string;
   resultsLockedAt: Date | string;
   targetSeconds: number;
   maxCountedDailyStudySeconds: number;
   capAtTarget: boolean;
   dailyLogs: AutoTeamHistoryLogInput[];
}

export interface AutoTeamBattleSummary {
   challengeId: string;
   title: string;
   startAt: string;
   endAt: string;
   targetSeconds: number;
   countedStudySeconds: number;
   challengeDays: number;
   averageDailyStudySeconds: number;
}

export interface AutoTeamCandidateInput {
   participantId: string;
   targetSeconds: number;
   name: string;
   recentBattles?: AutoTeamBattleSummary[];
   historicalDailyAverageSeconds?: number;
   caliberScoreSecondsPerDay?: number;
}

export interface AutoTeamTeamInput {
   teamId: string;
   name: string;
   maxMembers: number | null;
}

export type AutoTeamAssignment =
   | {
        kind: "team";
        teamId: string;
        teamName: string;
        participantIds: string[];
     }
   | {
        kind: "duo";
        teamId: string;
        teamName: string;
        participantIds: [string, string];
     };

export interface AutoTeamPreset {
   id: string;
   assignments: AutoTeamAssignment[];
}

export function getAutoTeamPresetFingerprint(preset: AutoTeamPreset): string {
   const canonicalAssignments = preset.assignments
      .map((assignment) => ({
         kind: assignment.kind,
         teamId: assignment.teamId,
         participantIds: [...assignment.participantIds].sort(),
      }))
      .sort((left, right) => {
         const leftKey = JSON.stringify(left);
         const rightKey = JSON.stringify(right);
         return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
      });

   return JSON.stringify(canonicalAssignments);
}

export type AutoTeamCreationErrorCode =
   "SOLOS_NOT_SUPPORTED" | "TEAM_COUNT_INVALID";

export class AutoTeamCreationError extends Error {
   readonly code: AutoTeamCreationErrorCode;

   constructor(code: AutoTeamCreationErrorCode, message: string) {
      super(message);
      this.name = "AutoTeamCreationError";
      this.code = code;
   }
}

/** Row shape accepted by {@link selectAutoTeamCandidates}. */
export interface AutoTeamCandidateRow {
   participantId: string;
   targetSeconds: number;
   name: string;
   teamId?: string | null;
   isWithdrawn?: boolean;
   recentBattles?: AutoTeamHistoricalBattleInput[];
}

export function isAutoTeamFormatSupported(
   format: string
): format is AutoTeamEligibleFormat {
   return format === "TEAM_VS_TEAM" || format === "DUOS";
}

/**
 * Auto team creation is only available while the challenge has not
 * completed and its results have not been locked.
 */
export function canAutoCreateTeams(input: {
   status: string;
   resultsLockedAt?: Date | string | null;
}): boolean {
   if (input.status === "COMPLETED") {
      return false;
   }
   return input.resultsLockedAt == null;
}

const MAX_RECENT_BATTLES = 3;
const DAYS_PER_WEEK = 7;
const MAX_TEAM_VS_TEAM_PRESETS = 3;
const MAX_DUO_PRESETS = 3;

function toUtcDateKey(value: Date | string): string {
   return value instanceof Date
      ? value.toISOString().slice(0, 10)
      : String(value).slice(0, 10);
}

function toIsoString(value: Date | string): string {
   return value instanceof Date
      ? value.toISOString()
      : new Date(value).toISOString();
}

function summarizeBattle(
   battle: AutoTeamHistoricalBattleInput
): AutoTeamBattleSummary {
   const challengeDays = calculateChallengeTotalDays(
      battle.startAt,
      battle.endAt
   );
   const logsByDate = new Map<string, number>();

   for (const log of battle.dailyLogs) {
      const dateKey = toUtcDateKey(log.logDate);
      const seconds = Math.max(0, Math.floor(log.durationSeconds));
      logsByDate.set(dateKey, (logsByDate.get(dateKey) ?? 0) + seconds);
   }

   let countedStudySeconds = 0;
   for (let dayNumber = 1; dayNumber <= challengeDays; dayNumber += 1) {
      const dateKey = getChallengeDayDateKey(battle.startAt, dayNumber);
      countedStudySeconds += capDailyStudySeconds(
         logsByDate.get(dateKey) ?? 0,
         battle.maxCountedDailyStudySeconds
      );
   }

   countedStudySeconds = capChallengeTargetSeconds(
      countedStudySeconds,
      Math.max(0, Math.floor(battle.targetSeconds)),
      battle.capAtTarget
   );

   return {
      challengeId: battle.challengeId,
      title: battle.title,
      startAt: toIsoString(battle.startAt),
      endAt: toIsoString(battle.endAt),
      targetSeconds: battle.targetSeconds,
      countedStudySeconds,
      challengeDays,
      averageDailyStudySeconds: Math.round(countedStudySeconds / challengeDays),
   };
}

/** Combines the last three completed battles into a daily pace and caliber score. */
export function summarizeAutoTeamHistory(input: {
   targetSeconds: number;
   battles: AutoTeamHistoricalBattleInput[];
}): {
   recentBattles: AutoTeamBattleSummary[];
   historicalDailyAverageSeconds: number;
   caliberScoreSecondsPerDay: number;
} {
   const recentBattles = [...input.battles]
      .sort((a, b) => {
         const lockedAtDifference =
            new Date(b.resultsLockedAt).getTime() -
            new Date(a.resultsLockedAt).getTime();
         return (
            lockedAtDifference || a.challengeId.localeCompare(b.challengeId)
         );
      })
      .slice(0, MAX_RECENT_BATTLES)
      .map(summarizeBattle);

   const totalChallengeDays = recentBattles.reduce(
      (total, battle) => total + battle.challengeDays,
      0
   );
   const totalCountedStudySeconds = recentBattles.reduce(
      (total, battle) => total + battle.countedStudySeconds,
      0
   );
   const declaredDailyTargetSeconds = Math.round(
      Math.max(0, Math.floor(input.targetSeconds)) / DAYS_PER_WEEK
   );
   const historicalDailyAverageSeconds =
      totalChallengeDays > 0
         ? Math.round(totalCountedStudySeconds / totalChallengeDays)
         : declaredDailyTargetSeconds;

   return {
      recentBattles,
      historicalDailyAverageSeconds,
      caliberScoreSecondsPerDay: calculateCaliberScoreSecondsPerDay({
         targetSeconds: input.targetSeconds,
         historicalDailyAverageSeconds,
      }),
   };
}

/** Uses the documented 60/40 blend of declared daily target and historic pace. */
export function calculateCaliberScoreSecondsPerDay(input: {
   targetSeconds: number;
   historicalDailyAverageSeconds: number;
}): number {
   const declaredDailyTargetSeconds =
      Math.max(0, Math.floor(input.targetSeconds)) / DAYS_PER_WEEK;
   const historicalDailyAverageSeconds = Math.max(
      0,
      Math.floor(input.historicalDailyAverageSeconds)
   );

   return Math.round(
      declaredDailyTargetSeconds * 0.6 + historicalDailyAverageSeconds * 0.4
   );
}

/** Keeps only participants that are enrolled, not withdrawn, and unassigned. */
export function selectAutoTeamCandidates(
   participants: AutoTeamCandidateRow[]
): AutoTeamCandidateInput[] {
   return participants
      .filter(
         (participant) =>
            (participant.teamId ?? null) === null &&
            participant.isWithdrawn !== true
      )
      .map((participant) => ({
         participantId: participant.participantId,
         targetSeconds: participant.targetSeconds,
         name: participant.name,
         ...summarizeAutoTeamHistory({
            targetSeconds: participant.targetSeconds,
            battles: participant.recentBattles ?? [],
         }),
      }));
}

function caliberScore(candidate: AutoTeamCandidateInput): number {
   return (
      candidate.caliberScoreSecondsPerDay ??
      Math.round(Math.max(0, candidate.targetSeconds) / DAYS_PER_WEEK)
   );
}

function compareCandidatesDesc(
   a: AutoTeamCandidateInput,
   b: AutoTeamCandidateInput
): number {
   const scoreDifference = caliberScore(b) - caliberScore(a);
   if (scoreDifference !== 0) {
      return scoreDifference;
   }
   return a.participantId.localeCompare(b.participantId);
}

function countAssignments(
   mapping: Map<string, string>,
   teamId: string
): number {
   let count = 0;
   for (const teamIdOfParticipant of mapping.values()) {
      if (teamIdOfParticipant === teamId) {
         count += 1;
      }
   }
   return count;
}

function respectsCapacity(
   teams: AutoTeamTeamInput[],
   mapping: Map<string, string>
): boolean {
   for (const team of teams) {
      if (!capacityAllows(team, countAssignments(mapping, team.teamId))) {
         return false;
      }
   }
   return true;
}

function capacityAllows(team: AutoTeamTeamInput, count: number): boolean {
   return team.maxMembers == null || count <= team.maxMembers;
}

function presetKey(
   mapping: Map<string, string>,
   teams: AutoTeamTeamInput[]
): string {
   return teams
      .map((team) => {
         const participantIds = [...mapping.entries()]
            .filter(([, teamId]) => teamId === team.teamId)
            .map(([participantId]) => participantId)
            .sort();
         return `${team.teamId}:${participantIds.join(",")}`;
      })
      .join("|");
}

function toTeamAssignments(
   mapping: Map<string, string>,
   ordered: AutoTeamCandidateInput[],
   teams: AutoTeamTeamInput[]
): AutoTeamAssignment[] {
   return teams.map((team) => {
      const participantIds = ordered
         .filter(
            (candidate) => mapping.get(candidate.participantId) === team.teamId
         )
         .map((candidate) => candidate.participantId);
      return {
         kind: "team",
         teamId: team.teamId,
         teamName: team.name,
         participantIds,
      };
   });
}

/** Greedy strategy: always give the next candidate to the least-loaded team. */
function greedyLeastLoaded(
   candidates: AutoTeamCandidateInput[],
   teams: AutoTeamTeamInput[]
): Map<string, string> {
   const totals = new Map<string, number>(
      teams.map((team) => [team.teamId, 0])
   );
   const mapping = new Map<string, string>();

   for (const candidate of candidates) {
      let bestTeam = teams[0]!;
      let bestTotal = totals.get(bestTeam.teamId)!;
      for (const team of teams) {
         const total = totals.get(team.teamId)!;
         if (total < bestTotal) {
            bestTeam = team;
            bestTotal = total;
         }
      }
      mapping.set(candidate.participantId, bestTeam.teamId);
      totals.set(bestTeam.teamId, bestTotal + caliberScore(candidate));
   }

   return mapping;
}

/** Snake draft: alternate team order on each round (A, B, B, A, ...). */
function snakeDraft(
   candidates: AutoTeamCandidateInput[],
   teams: AutoTeamTeamInput[]
): Map<string, string> {
   const mapping = new Map<string, string>();
   const teamCount = teams.length;

   candidates.forEach((candidate, index) => {
      const round = Math.floor(index / teamCount);
      const teamIndex =
         round % 2 === 0
            ? index % teamCount
            : teamCount - 1 - (index % teamCount);
      mapping.set(candidate.participantId, teams[teamIndex]!.teamId);
   });

   return mapping;
}

/** Reverse fill: iterate candidates from last to first. */
function reverseFill(
   candidates: AutoTeamCandidateInput[],
   teams: AutoTeamTeamInput[]
): Map<string, string> {
   const mapping = new Map<string, string>();

   candidates
      .slice()
      .reverse()
      .forEach((candidate, index) => {
         mapping.set(
            candidate.participantId,
            teams[index % teams.length]!.teamId
         );
      });

   return mapping;
}

function buildTeamVsTeamPresets(
   candidates: AutoTeamCandidateInput[],
   teams: AutoTeamTeamInput[]
): AutoTeamPreset[] {
   if (teams.length < 2) {
      throw new AutoTeamCreationError(
         "TEAM_COUNT_INVALID",
         "Team vs Team requires at least 2 teams."
      );
   }

   const ordered = [...candidates].sort(compareCandidatesDesc);
   const strategies: Array<
      (
         candidates: AutoTeamCandidateInput[],
         teams: AutoTeamTeamInput[]
      ) => Map<string, string>
   > = [greedyLeastLoaded, snakeDraft, reverseFill];

   const seen = new Set<string>();
   const presets: AutoTeamPreset[] = [];

   for (const strategy of strategies) {
      const mapping = strategy(ordered, teams);
      if (!mapping || !respectsCapacity(teams, mapping)) {
         continue;
      }
      const key = presetKey(mapping, teams);
      if (seen.has(key)) {
         continue;
      }
      seen.add(key);
      presets.push({
         id: `auto-${presets.length + 1}`,
         assignments: toTeamAssignments(mapping, ordered, teams),
      });
      if (presets.length >= MAX_TEAM_VS_TEAM_PRESETS) {
         break;
      }
   }

   return presets;
}

/** Builds the available Duo assignments for one candidate pairing. */
function buildDuoAssignments(
   pairs: Array<[AutoTeamCandidateInput, AutoTeamCandidateInput]>,
   teams: AutoTeamTeamInput[]
): AutoTeamAssignment[] {
   const used = new Map<string, number>(teams.map((team) => [team.teamId, 0]));
   const assignments: AutoTeamAssignment[] = [];

   for (const [first, second] of pairs) {
      const team = teams.find((candidate) => {
         const alreadyUsed = used.get(candidate.teamId)!;
         return (
            candidate.maxMembers == null ||
            alreadyUsed + 2 <= candidate.maxMembers
         );
      });
      if (!team) {
         break;
      }
      used.set(team.teamId, used.get(team.teamId)! + 2);
      assignments.push({
         kind: "duo",
         teamId: team.teamId,
         teamName: team.name,
         participantIds: [first.participantId, second.participantId],
      });
   }

   return assignments;
}

function duoPairingKey(assignments: AutoTeamAssignment[]): string {
   return assignments
      .filter(
         (
            assignment
         ): assignment is Extract<AutoTeamAssignment, { kind: "duo" }> =>
            assignment.kind === "duo"
      )
      .map(({ participantIds }) => [...participantIds].sort().join(":"))
      .sort()
      .join("|");
}

function scoreDuoPairing(
   assignments: AutoTeamAssignment[],
   candidateById: Map<string, AutoTeamCandidateInput>
): { range: number; variance: number } {
   const pairAverages = assignments.flatMap((assignment) => {
      if (assignment.kind !== "duo") {
         return [];
      }
      const first = candidateById.get(assignment.participantIds[0]);
      const second = candidateById.get(assignment.participantIds[1]);
      if (!first || !second) {
         return [];
      }
      return [(caliberScore(first) + caliberScore(second)) / 2];
   });

   if (pairAverages.length < 2) {
      return { range: 0, variance: 0 };
   }

   const minimum = Math.min(...pairAverages);
   const maximum = Math.max(...pairAverages);
   const mean =
      pairAverages.reduce((sum, value) => sum + value, 0) / pairAverages.length;
   const variance =
      pairAverages.reduce((sum, value) => sum + (value - mean) ** 2, 0) /
      pairAverages.length;

   return { range: maximum - minimum, variance };
}

/**
 * Builds up to three distinct balanced Duo pairings. Candidates from the upper
 * half are paired with rotated candidates from the lower half; each rotation
 * is ranked by the spread and variance of resulting pair caliber averages.
 * For odd rosters, the median candidate remains unassigned.
 */
function buildDuoPresets(
   candidates: AutoTeamCandidateInput[],
   teams: AutoTeamTeamInput[]
): AutoTeamPreset[] {
   if (teams.length === 0) {
      return [];
   }

   const ordered = [...candidates].sort(compareCandidatesDesc);
   const pairCount = Math.floor(ordered.length / 2);
   if (pairCount === 0) {
      return [];
   }

   const upperHalf = ordered.slice(0, pairCount);
   const lowerHalf = ordered.slice(pairCount + (ordered.length % 2));
   const candidateById = new Map(
      ordered.map((candidate) => [candidate.participantId, candidate])
   );
   const seen = new Set<string>();
   const scoredPresets: Array<{
      assignments: AutoTeamAssignment[];
      range: number;
      variance: number;
      offset: number;
   }> = [];

   for (let offset = 0; offset < pairCount; offset += 1) {
      const pairs = upperHalf.map((first, index) => {
         const lowerIndex = (pairCount - 1 - index + offset) % pairCount;
         return [first, lowerHalf[lowerIndex]!] as [
            AutoTeamCandidateInput,
            AutoTeamCandidateInput,
         ];
      });
      const assignments = buildDuoAssignments(pairs, teams);
      if (assignments.length === 0) {
         continue;
      }

      const key = duoPairingKey(assignments);
      if (seen.has(key)) {
         continue;
      }
      seen.add(key);

      scoredPresets.push({
         assignments,
         ...scoreDuoPairing(assignments, candidateById),
         offset,
      });
   }

   return scoredPresets
      .sort(
         (a, b) =>
            a.range - b.range || a.variance - b.variance || a.offset - b.offset
      )
      .slice(0, MAX_DUO_PRESETS)
      .map(({ assignments }, index) => ({
         id: `auto-${index + 1}`,
         assignments,
      }));
}

/**
 * Builds auto team creation presets for the given format.
 *
 * - TEAM_VS_TEAM: up to 3 unique balanced rosters over the existing teams,
 *   balancing each participant's caliber score.
 * - DUOS: up to three unique pairings, ranked by the spread and variance of
 *   pair caliber averages; odd rosters leave the median unassigned.
 */
export function buildAutoTeamPlan(input: {
   format: AutoTeamEligibleFormat;
   candidates: AutoTeamCandidateInput[];
   teams: AutoTeamTeamInput[];
}): AutoTeamPreset[] {
   if (!isAutoTeamFormatSupported(input.format)) {
      throw new AutoTeamCreationError(
         "SOLOS_NOT_SUPPORTED",
         "Auto team creation is only available for Team vs Team and Duos challenges."
      );
   }

   if (input.candidates.length === 0) {
      return [];
   }

   if (input.format === "DUOS") {
      return buildDuoPresets(input.candidates, input.teams);
   }

   return buildTeamVsTeamPresets(input.candidates, input.teams);
}

export interface AutoTeamMatrixMember {
   participantId: string;
   name: string;
   weeklyTargetSeconds: number;
   dailyTargetSeconds: number;
   recentBattles: number;
}

export interface AutoTeamMatrixTeam {
   teamId: string;
   teamName: string;
   averageTargetSeconds: number;
   averageLabel: string;
}

export interface AutoTeamMatrixDuo {
   teamId: string;
   teamName: string;
   members: [AutoTeamMatrixMember, AutoTeamMatrixMember];
   averageTargetSeconds: number;
   averageLabel: string;
}

export interface AutoTeamMatrixPreset {
   id: string;
   kind: "team" | "duo";
   teams: AutoTeamMatrixTeam[];
   duos: AutoTeamMatrixDuo[];
   memberTeamIdByParticipant: Map<string, string | null>;
   gapMinutes: number | null;
   gapLabel: string;
   summary: string;
}

export interface AutoTeamMatrix {
   members: AutoTeamMatrixMember[];
   presets: AutoTeamMatrixPreset[];
}

interface PresetTeamAccumulator {
   teamId: string;
   teamName: string;
   participantIds: string[];
}

function collectMemberTeamIds(
   preset: AutoTeamPreset
): Map<string, string | null> {
   const memberTeamIdByParticipant = new Map<string, string | null>();

   for (const assignment of preset.assignments) {
      if (assignment.kind !== "team" && assignment.kind !== "duo") {
         continue;
      }
      for (const participantId of assignment.participantIds) {
         memberTeamIdByParticipant.set(participantId, assignment.teamId);
      }
   }

   return memberTeamIdByParticipant;
}

function averageTeamTargets(
   team: PresetTeamAccumulator,
   candidateById: Map<string, AutoTeamCandidateInput>
): AutoTeamMatrixTeam {
   const targets = team.participantIds
      .map((participantId) => candidateById.get(participantId)?.targetSeconds)
      .filter(
         (targetSeconds): targetSeconds is number => targetSeconds != null
      );

   const sum = targets.reduce(
      (total, targetSeconds) => total + targetSeconds,
      0
   );
   const averageTargetSeconds =
      targets.length > 0 ? Math.round(sum / targets.length) : 0;

   return {
      teamId: team.teamId,
      teamName: team.teamName,
      averageTargetSeconds,
      averageLabel: formatSecondsToClock(averageTargetSeconds),
   };
}

function groupPresetTeams(
   preset: AutoTeamPreset,
   candidateById: Map<string, AutoTeamCandidateInput>
): AutoTeamMatrixTeam[] {
   const teamsById = new Map<string, PresetTeamAccumulator>();

   for (const assignment of preset.assignments) {
      if (assignment.kind !== "team" && assignment.kind !== "duo") {
         continue;
      }
      let team = teamsById.get(assignment.teamId);
      if (!team) {
         team = {
            teamId: assignment.teamId,
            teamName: assignment.teamName,
            participantIds: [],
         };
         teamsById.set(team.teamId, team);
      }
      team.participantIds.push(...assignment.participantIds);
   }

   return [...teamsById.values()].map((team) =>
      averageTeamTargets(team, candidateById)
   );
}

function calculateTeamAverageGapSeconds(teams: AutoTeamMatrixTeam[]): number {
   if (teams.length < 2) {
      return 0;
   }

   const averages = teams.map((team) => team.averageTargetSeconds);
   return Math.max(...averages) - Math.min(...averages);
}

function presetSummaryText(
   preset: AutoTeamPreset,
   teams: AutoTeamMatrixTeam[],
   gapSeconds: number | null,
   duos: AutoTeamMatrixDuo[]
): string {
   if (duos.length > 0) {
      const averages = duos.map((duo) => duo.averageTargetSeconds);
      const minimum = Math.min(...averages);
      const maximum = Math.max(...averages);
      const rangeLabel =
         minimum === maximum
            ? formatSecondsToClock(minimum)
            : `${formatSecondsToClock(minimum)}–${formatSecondsToClock(maximum)}`;
      return `Preset ${preset.id} · ${duos.length} pairs · Duo team average range ${rangeLabel} per week`;
   }

   if (teams.length > 2) {
      const teamSummaries = teams.map(
         (team) =>
            `Team ${team.teamName} averages ${team.averageLabel} per week`
      );
      return `Preset ${preset.id} · ${teamSummaries.join("; ")}`;
   }

   if (gapSeconds === 0) {
      return `Preset ${preset.id} · both teams average ${teams[0]?.averageLabel ?? "0:00:00"} per week`;
   }

   let higher = teams[0]!;
   for (const team of teams) {
      if (team.averageTargetSeconds > higher.averageTargetSeconds) {
         higher = team;
      }
   }

   const gapLabel =
      gapSeconds !== null && gapSeconds < 60
         ? `${gapSeconds} sec`
         : `${Math.round((gapSeconds ?? 0) / 60)} min`;
   return `Preset ${preset.id} · Team ${higher.teamName} averages ${gapLabel} more per week`;
}

/**
 * Builds the member x preset matrix model for the auto team creation
 * modal: one row per unassigned candidate (sorted by weekly target
 * descending, then participantId) and one column per preset.
 */
export function buildAutoTeamMatrix(input: {
   presets: AutoTeamPreset[];
   candidates: AutoTeamCandidateInput[];
}): AutoTeamMatrix {
   const candidateById = new Map<string, AutoTeamCandidateInput>();
   for (const candidate of input.candidates) {
      candidateById.set(candidate.participantId, candidate);
   }

   const members: AutoTeamMatrixMember[] = [...input.candidates]
      .sort(
         (a, b) =>
            b.targetSeconds - a.targetSeconds ||
            a.participantId.localeCompare(b.participantId)
      )
      .map((candidate) => ({
         participantId: candidate.participantId,
         name: candidate.name,
         weeklyTargetSeconds: candidate.targetSeconds,
         dailyTargetSeconds: Math.round(
            candidate.targetSeconds / DAYS_PER_WEEK
         ),
         recentBattles: candidate.recentBattles?.length ?? 0,
      }));

   const memberById = new Map(
      members.map((member) => [member.participantId, member])
   );
   const presets: AutoTeamMatrixPreset[] = input.presets.map((preset) => {
      const teams = groupPresetTeams(preset, candidateById);
      const duoAssignments = preset.assignments.filter(
         (
            assignment
         ): assignment is Extract<AutoTeamAssignment, { kind: "duo" }> =>
            assignment.kind === "duo"
      );
      const duos: AutoTeamMatrixDuo[] = duoAssignments.flatMap((assignment) => {
         const first = memberById.get(assignment.participantIds[0]);
         const second = memberById.get(assignment.participantIds[1]);
         if (!first || !second) {
            return [];
         }
         const averageTargetSeconds = Math.round(
            (first.weeklyTargetSeconds + second.weeklyTargetSeconds) / 2
         );
         return [
            {
               teamId: assignment.teamId,
               teamName: assignment.teamName,
               members: [first, second],
               averageTargetSeconds,
               averageLabel: formatSecondsToClock(averageTargetSeconds),
            },
         ];
      });
      const isDuoPreset = duoAssignments.length > 0;
      const gapSeconds = isDuoPreset
         ? null
         : calculateTeamAverageGapSeconds(teams);
      const gapMinutes =
         gapSeconds === null ? null : Math.round(gapSeconds / 60);

      return {
         id: preset.id,
         kind: isDuoPreset ? "duo" : "team",
         teams,
         duos,
         memberTeamIdByParticipant: collectMemberTeamIds(preset),
         gapMinutes,
         gapLabel: isDuoPreset
            ? `${duos.length} pairs`
            : gapSeconds === 0
              ? "Even split"
              : gapSeconds !== null && gapSeconds < 60
                ? `${gapSeconds} sec gap`
                : `${gapMinutes} min gap`,
         summary: presetSummaryText(preset, teams, gapSeconds, duos),
      };
   });

   return { members, presets };
}
