export type DayKey = string;
export type EditionConfig = {
   year: number;
   zone: string;
   coverageStart: DayKey;
   through: DayKey;
   releaseAt: string;
   homeUntilExclusive: string;
   dailyCapSeconds: number;
   rulesVersion: 1;
   templateVersion: 1;
};
export type Day = {
   date: DayKey;
   state: "credited" | "leave" | "no-log";
   seconds: number;
};
export type ChallengeFact = {
   key: string;
   title: string;
   start: DayKey;
   end: DayKey;
   studied: boolean;
   result: "open" | "withdrawn" | "locked" | "unknown";
   targetMet: boolean | null;
   team: "won" | "shared-first" | "other" | "none" | null;
   tasks: { done: number; total: number } | null;
};
export type Recovery = {
   challengeKey: string;
   gapDate: DayKey;
   gapSeconds: number;
   targetSeconds: number;
   points: { date: DayKey; paceSeconds: number; creditedSeconds: number }[];
};
export type MemberFactsV1 = {
   days: Day[];
   totalSeconds: number;
   activeDays: number;
   longestRun: number;
   bestDay: Day | null;
   bestWeek: { start: DayKey; end: DayKey; seconds: number } | null;
   events: ChallengeFact[];
   targetsMet: number;
   verifiedTasksDone: number | null;
   recoveryCount: number;
   bestRecovery: Recovery | null;
   // Frozen alongside the ordered peer rows. Never send these keys or positions to clients.
   social?: {
      eventKeys: string[];
      buddy: { days: number; positions: number[] } | null;
   };
   partners: { memberRef: string; sharedEventKeys: string[] }[];
   unpardonedCount: number | null;
   growth: { firstDailySeconds: number; latestDailySeconds: number } | null;
};
export type CommunityV1 = { totalSeconds: number; activeMembers: number };

// Internal evidence only. Never serialize these records into a client response.
export interface StudyLog {
   date: DayKey;
   seconds: number;
   isLeave: boolean;
   createdAt: string;
   updatedAt: string;
}
export interface ParticipantInput {
   memberRef: string;
   enrolledAt: string;
   teamId: string | null;
   /** Null means the target at lock cannot be verified. */
   targetSeconds: number | null;
   isWithdrawn: boolean;
   withdrawalAt: string | null;
   excused: boolean;
   punishment: { pardoned: boolean } | null;
   tasksAtLock: ChallengeFact["tasks"];
   logs: StudyLog[];
}
export interface EventInput {
   key: string;
   title: string;
   format: "SOLOS" | "DUOS" | "TEAM_VS_TEAM";
   startAt: string;
   endAt: string;
   isDeleted: boolean;
   rosterVerifiedAtLock: boolean;
   teamIds: string[];
   lockedAt: string | null;
   lockedDailyCap: number | null;
   capAtTarget: boolean | null;
   participants: ParticipantInput[];
}
export type AnnualReport = {
   members: Map<string, MemberFactsV1>;
   community: CommunityV1;
};

export interface WrappedPromotionEntry {
   year: number;
   /** True while the effective disclosure instant is still in the future. */
   locked: boolean;
   /** Effective disclosure instant: admin wrappedDisclosureAt override ?? edition releaseAt. */
   unlocksAt: string;
}
