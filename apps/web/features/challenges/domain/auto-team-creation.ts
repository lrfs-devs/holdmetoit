import {
   calculateChallengeTotalDays,
   getChallengeDayDateKey,
} from "@/features/study-logs/domain/challenge-day";
import {
   capChallengeTargetSeconds,
   capDailyStudySeconds,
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

/**
 * Duo pairing: sort by caliber desc, then pair the largest with the smallest
 * (two pointers) so partner averages stay as close as possible.
 */
function buildDuoPreset(
   candidates: AutoTeamCandidateInput[],
   teams: AutoTeamTeamInput[]
): AutoTeamPreset[] {
   if (teams.length === 0) {
      return [];
   }

   const ordered = [...candidates].sort(compareCandidatesDesc);
   const pairs: Array<[AutoTeamCandidateInput, AutoTeamCandidateInput]> = [];
   let low = 0;
   let high = ordered.length - 1;
   while (low < high) {
      pairs.push([ordered[low]!, ordered[high]!]);
      low += 1;
      high -= 1;
   }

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

   if (assignments.length === 0) {
      return [];
   }

   return [{ id: "auto-1", assignments }];
}

/**
 * Builds auto team creation presets for the given format.
 *
 * - TEAM_VS_TEAM: up to 3 unique balanced rosters over the existing teams,
 *   balancing each participant's caliber score.
 * - DUOS: one preset of pairs (highest caliber with lowest), capacity permitting.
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
      return buildDuoPreset(input.candidates, input.teams);
   }

   return buildTeamVsTeamPresets(input.candidates, input.teams);
}
