export type AutoTeamEligibleFormat = "TEAM_VS_TEAM" | "DUOS";

export interface AutoTeamCandidateInput {
   participantId: string;
   targetSeconds: number;
   name: string;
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
      }));
}

const MAX_TEAM_VS_TEAM_PRESETS = 3;

function compareCandidatesDesc(
   a: AutoTeamCandidateInput,
   b: AutoTeamCandidateInput
): number {
   if (a.targetSeconds !== b.targetSeconds) {
      return b.targetSeconds - a.targetSeconds;
   }
   return a.participantId < b.participantId ? -1 : 1;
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
      totals.set(bestTeam.teamId, bestTotal + candidate.targetSeconds);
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
 * Duo pairing: sort by target desc, then pair the largest with the smallest
 * (two pointers) so pair averages stay as close as possible.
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
 * - TEAM_VS_TEAM: up to 3 unique balanced rosters over the existing teams.
 * - DUOS: one preset of pairs (largest with smallest), capacity permitting.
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
