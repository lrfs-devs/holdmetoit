import type { AnnouncementKind } from "./announcement.js";

export type AnnouncementVarFormat = "SOLOS" | "DUOS" | "TEAM_VS_TEAM";

export interface AnnouncementVarChallenge {
   id: string;
   title: string;
   format?: string | null;
   startAt?: string | Date | null;
   endAt?: string | Date | null;
   hostId?: string | null;
   resultsLockedAt?: string | Date | null;
   punishmentPfpUrl?: string | null;
}

export interface AnnouncementVarTeam {
   id: string;
   name: string;
   iconEmoji?: string | null;
   discordRoleId?: string | null;
   sortOrder?: number | null;
}

export interface AnnouncementVarParticipant {
   userId: string;
   discordId?: string | null;
   displayName?: string | null;
   teamId?: string | null;
   targetSeconds?: number | null;
   scoredSeconds?: number | null;
   status?: string | null;
   isWithdrawn?: boolean | null;
   isPunished?: boolean | null;
}

export interface AnnouncementVarSettings {
   maxSessionHours?: number | null;
   maxDailyHours?: number | null;
   minWeeklyHours?: number | null;
}

export interface AnnouncementVarConfig {
   websiteUrl?: string | null;
   yptGroupLink?: string | null;
   registrationFormLink?: string | null;
   discordEventLink?: string | null;
   pingRoleId?: string | null;
   participantRoleId?: string | null;
   rewardRoleId?: string | null;
   winnerRoleId?: string | null;
   loserRoleId?: string | null;
   accountabilityChannelId?: string | null;
   weeklyTodoChannelId?: string | null;
   dailyTodoChannelId?: string | null;
   gloryGardenChannelId?: string | null;
   reflectionThreadId?: string | null;
   stakesLine?: string | null;
   punishmentPreviewLine?: string | null;
   resultsStakesBlock?: string | null;
   consistencyShoutout?: string | null;
   movieNightLine?: string | null;
   emojiOrNameStep?: string | null;
}

export interface AnnouncementVarInput {
   kind: AnnouncementKind;
   challenge: AnnouncementVarChallenge;
   teams?: AnnouncementVarTeam[];
   participants?: AnnouncementVarParticipant[];
   settings?: AnnouncementVarSettings;
   config?: AnnouncementVarConfig;
   missingUsers?: Array<{
      discordId?: string | null;
      displayName?: string | null;
   }>;
}

export interface AnnouncementPlaceholderMeta {
   token: string;
   aliases: string[];
   group: string;
   description: string;
   sample: string;
   dynamic?: boolean;
}

export const DEFAULT_ANNOUNCEMENT_WEBSITE_URL = "https://holdmetoit.com";

export const DEFAULT_MAX_SESSION_HOURS = 4;
export const DEFAULT_MAX_DAILY_HOURS = 14;
export const DEFAULT_SOLO_MIN_WEEKLY_HOURS = 21;

/** Static placeholder catalog (used by the admin help panel + validation tests). */
export const ANNOUNCEMENT_PLACEHOLDERS: readonly AnnouncementPlaceholderMeta[] =
   [
      // Challenge
      {
         token: "challengeTitle",
         aliases: ["CHALLENGE_NAME"],
         group: "Challenge",
         description: "Challenge title",
         sample: "December Team Battle",
      },
      {
         token: "challengeUrl",
         aliases: ["CHALLENGE_URL"],
         group: "Challenge",
         description: "Public challenge page URL",
         sample: "https://holdmetoit.com/challenge/abc",
      },
      {
         token: "challengeFormat",
         aliases: [],
         group: "Challenge",
         description: "Short format label (SOLO/DUO/TEAM)",
         sample: "TEAM",
      },
      {
         token: "durationDays",
         aliases: ["DURATION_DAYS"],
         group: "Challenge",
         description: "Challenge length in days",
         sample: "6",
      },
      {
         token: "startAt",
         aliases: [],
         group: "Challenge",
         description: "Raw ISO start timestamp",
         sample: "2026-12-01T05:00:00.000Z",
      },
      {
         token: "endAt",
         aliases: [],
         group: "Challenge",
         description: "Raw ISO end timestamp",
         sample: "2026-12-07T05:00:00.000Z",
      },
      {
         token: "START_TS",
         aliases: [],
         group: "Challenge",
         description: "Discord timestamp for start",
         sample: "<t:1796101200:f>",
      },
      {
         token: "END_TS",
         aliases: [],
         group: "Challenge",
         description: "Discord timestamp for end",
         sample: "<t:1796620000:f>",
      },
      {
         token: "DEADLINE_TS",
         aliases: [],
         group: "Challenge",
         description: "Registration deadline timestamp (defaults to start)",
         sample: "<t:1796101200:f>",
      },
      {
         token: "PAIR_REVEAL_TS",
         aliases: [],
         group: "Challenge",
         description: "Duo pair reveal timestamp (defaults to start)",
         sample: "<t:1796101200:f>",
      },
      {
         token: "TEAM_REVEAL_TS",
         aliases: [],
         group: "Challenge",
         description: "Team reveal timestamp (defaults to start)",
         sample: "<t:1796101200:f>",
      },
      {
         token: "FORMATION_TS",
         aliases: [],
         group: "Challenge",
         description: "Roster/matchup reveal timestamp (defaults to start)",
         sample: "<t:1796101200:f>",
      },
      {
         token: "teamCount",
         aliases: [],
         group: "Challenge",
         description: "Number of teams",
         sample: "2",
      },
      {
         token: "participantCount",
         aliases: [],
         group: "Challenge",
         description: "Number of active participants",
         sample: "24",
      },

      // Limits
      {
         token: "maxSessionHours",
         aliases: ["MAX_SESSION_HRS"],
         group: "Limits",
         description: "Max continuous session hours",
         sample: "4",
      },
      {
         token: "maxDailyHours",
         aliases: ["MAX_DAILY_HRS"],
         group: "Limits",
         description: "Daily counted study cap in hours",
         sample: "14",
      },
      {
         token: "minWeeklyHours",
         aliases: ["MIN_WEEKLY_HRS"],
         group: "Limits",
         description: "SOLOS minimum weekly hours (empty for other formats)",
         sample: "21",
      },

      // Links
      {
         token: "hmtiUrl",
         aliases: ["HMTI_URL"],
         group: "Links",
         description: "HoldMeToIt public URL",
         sample: "https://holdmetoit.com",
      },
      {
         token: "yptLink",
         aliases: ["YPT_LINK"],
         group: "Links",
         description: "YPT group link",
         sample: "https://link.yeolpumta.com/...",
      },
      {
         token: "formLink",
         aliases: ["FORM_LINK"],
         group: "Links",
         description: "Registration form link",
         sample: "https://forms.gle/...",
      },
      {
         token: "discordEventLink",
         aliases: ["DISCORD_EVENT_LINK"],
         group: "Links",
         description: "Discord event link",
         sample: "https://discord.com/events/...",
      },

      // Mentions
      {
         token: "teamMentions",
         aliases: ["TEAM_MENTIONS"],
         group: "Mentions",
         description: "All team Discord role mentions",
         sample: "<@&111> <@&222>",
      },
      {
         token: "pingRole",
         aliases: ["PING_ROLE"],
         group: "Mentions",
         description: "General ping role mention",
         sample: "<@&100>",
      },
      {
         token: "participantRole",
         aliases: ["PARTICIPANT_ROLE"],
         group: "Mentions",
         description: "Participant role mention",
         sample: "<@&101>",
      },
      {
         token: "rewardRole",
         aliases: ["REWARD_ROLE"],
         group: "Mentions",
         description: "Reward role mention",
         sample: "<@&102>",
      },
      {
         token: "winnerRole",
         aliases: ["WINNER_ROLE"],
         group: "Mentions",
         description: "Winner role mention",
         sample: "<@&103>",
      },
      {
         token: "loserRole",
         aliases: ["LOSER_ROLE"],
         group: "Mentions",
         description: "Loser role mention",
         sample: "<@&104>",
      },
      {
         token: "accountabilityChannel",
         aliases: ["ACC_CHAT"],
         group: "Mentions",
         description: "Accountability channel mention",
         sample: "<#201>",
      },
      {
         token: "weeklyTodoChannel",
         aliases: ["WEEKLY_TODO_CHANNEL"],
         group: "Mentions",
         description: "Weekly to-do channel mention",
         sample: "<#202>",
      },
      {
         token: "dailyTodoChannel",
         aliases: ["DAILY_TODO_CHANNEL"],
         group: "Mentions",
         description: "Daily to-do channel mention",
         sample: "<#203>",
      },
      {
         token: "gloryGarden",
         aliases: ["GLORY_GARDEN"],
         group: "Mentions",
         description: "Glory garden channel mention",
         sample: "<#204>",
      },
      {
         token: "reflectionThread",
         aliases: ["REFLECTION_THREAD"],
         group: "Mentions",
         description: "Reflection thread mention",
         sample: "<#205>",
      },

      // Roster
      {
         token: "rosterBlock",
         aliases: [
            "ROSTER_BLOCK",
            "PARTICIPANTS_LIST",
            "DUOS_LIST",
            "ROSTER_OR_TEAMS_BLOCK",
         ],
         group: "Roster",
         description: "Format-aware roster (target hours, teams/duos/solos)",
         sample: "1. <@123> - Target: 35h",
      },
      {
         token: "TEAM_1_NAME",
         aliases: [],
         group: "Roster",
         description: "Team 1 name (TEAM_N_* repeats)",
         sample: "Team Elves",
         dynamic: true,
      },
      {
         token: "TEAM_1_EMOJI",
         aliases: [],
         group: "Roster",
         description: "Team 1 emoji",
         sample: "🎄",
         dynamic: true,
      },
      {
         token: "TEAM_1_ROLE",
         aliases: [],
         group: "Roster",
         description: "Team 1 role mention or name",
         sample: "<@&111>",
         dynamic: true,
      },
      {
         token: "TEAM_1_COUNT",
         aliases: [],
         group: "Roster",
         description: "Team 1 member count",
         sample: "12",
         dynamic: true,
      },
      {
         token: "TEAM_1_TOTAL",
         aliases: [],
         group: "Roster",
         description: "Team 1 committed target total",
         sample: "420h",
         dynamic: true,
      },
      {
         token: "TEAM_1_MEMBERS",
         aliases: [],
         group: "Roster",
         description: "Team 1 member mentions",
         sample: "<@123>, <@456>",
         dynamic: true,
      },

      // Results
      {
         token: "winnerName",
         aliases: ["WINNER_NAME"],
         group: "Results",
         description: "Winning team/duo name or user mention (SOLOS)",
         sample: "Team Elves",
      },
      {
         token: "standingsBlock",
         aliases: ["STANDINGS_BLOCK"],
         group: "Results",
         description: "Final ranked standings (DUOS uses averages)",
         sample: "1. Team Elves - 94h 58m",
      },
      {
         token: "topOverall",
         aliases: ["TOP_OVERALL"],
         group: "Results",
         description: "Top 3 individual performers",
         sample: "1. <@123> - 94h 58m",
      },
      {
         token: "winMargin",
         aliases: ["MARGIN"],
         group: "Results",
         description: "Winner margin over runner-up",
         sample: "3h 54m 44s",
      },
      {
         token: "topByTeam",
         aliases: ["TOP_BY_TEAM"],
         group: "Results",
         description: "Top 3 per team",
         sample: "🎄 Team Elves\n1. <@123> - 94h 58m",
      },
      {
         token: "incompleteUsers",
         aliases: ["INCOMPLETE_USERS", "INCOMPLETE_LIST", "PUNISHMENT_LIST"],
         group: "Results",
         description: "Mentions of users flagged for punishment PFP",
         sample: "<@123> <@456>",
      },
      {
         token: "WINNER_EMOJI",
         aliases: [],
         group: "Results",
         description: "Winning team emoji",
         sample: "🎄",
      },
      {
         token: "WINNER_TOTAL",
         aliases: [],
         group: "Results",
         description: "Winning team total/average",
         sample: "94h 58m",
      },
      {
         token: "RUNNER_UP_EMOJI",
         aliases: [],
         group: "Results",
         description: "Runner-up emoji",
         sample: "🦌",
      },
      {
         token: "RUNNER_UP_NAME",
         aliases: [],
         group: "Results",
         description: "Runner-up name",
         sample: "Team Reindeers",
      },
      {
         token: "RUNNER_UP_TOTAL",
         aliases: [],
         group: "Results",
         description: "Runner-up total/average",
         sample: "91h 3m",
      },
      {
         token: "WINNERS_BLOCK",
         aliases: [],
         group: "Results",
         description: "Format-aware winners summary",
         sample: "Winning Team: Team Elves (94h 58m)",
      },
      {
         token: "DUO_1_NAME",
         aliases: [],
         group: "Results",
         description: "Top duo 1 name (1-3)",
         sample: "Study Snakes",
         dynamic: true,
      },
      {
         token: "DUO_1_MEMBERS",
         aliases: [],
         group: "Results",
         description: "Top duo 1 members",
         sample: "<@123> & <@456>",
         dynamic: true,
      },
      {
         token: "DUO_1_AVG",
         aliases: [],
         group: "Results",
         description: "Top duo 1 average hours",
         sample: "48h 12m",
         dynamic: true,
      },
      {
         token: "TOP_1_USER",
         aliases: [],
         group: "Results",
         description: "Top individual 1 mention (1-3)",
         sample: "<@123>",
         dynamic: true,
      },
      {
         token: "TOP_1_HRS",
         aliases: [],
         group: "Results",
         description: "Top individual 1 hours",
         sample: "94h 58m",
         dynamic: true,
      },
      {
         token: "MVP_1_USER",
         aliases: [],
         group: "Results",
         description: "Duos MVP 1 mention (1-3)",
         sample: "<@123>",
         dynamic: true,
      },
      {
         token: "MVP_1_HRS",
         aliases: [],
         group: "Results",
         description: "Duos MVP 1 hours",
         sample: "94h 58m",
         dynamic: true,
      },
      {
         token: "OVERALL_1",
         aliases: [],
         group: "Results",
         description: "Top overall line 1 (1-3)",
         sample: "1. <@123> - 94h 58m",
         dynamic: true,
      },
      {
         token: "TOP_1",
         aliases: [],
         group: "Results",
         description: "Top performer line 1 (1-3)",
         sample: "1. <@123> - 94h 58m",
         dynamic: true,
      },
      {
         token: "T1_TOP_1",
         aliases: [],
         group: "Results",
         description: "Team 1 top member line 1",
         sample: "1. <@123> - 40h",
         dynamic: true,
      },

      // Prose
      {
         token: "formatLabel",
         aliases: ["FORMAT_LABEL"],
         group: "Prose",
         description: "Readable format label",
         sample: "Team vs Team",
      },
      {
         token: "formatSummary",
         aliases: ["FORMAT_SUMMARY"],
         group: "Prose",
         description: "One-line format summary",
         sample: "Team vs Team: balanced teams competing by total capped hours",
      },
      {
         token: "formatSpecificRule",
         aliases: ["FORMAT_SPECIFIC_RULE"],
         group: "Prose",
         description: "Format-specific rule sentence",
         sample:
            "Hours past your committed weekly target won't count toward team totals",
      },
      {
         token: "rewardSummary",
         aliases: ["REWARD_SUMMARY"],
         group: "Prose",
         description: "Reward summary line",
         sample: "Top performers earn the reward role.",
      },
      {
         token: "punishmentSummary",
         aliases: ["PUNISHMENT_SUMMARY"],
         group: "Prose",
         description: "Punishment summary line",
         sample:
            "Miss your weekly to-do or finish below target and you wear the punishment PFP.",
      },
      {
         token: "formOptionalLine",
         aliases: ["FORM_OPTIONAL_LINE"],
         group: "Prose",
         description: "Optional registration form line",
         sample: "Registration form: https://forms.gle/...",
      },
      {
         token: "stakesLine",
         aliases: ["STAKES_LINE"],
         group: "Prose",
         description: "Stakes line (configurable)",
         sample: "Both partners share the punishment PFP.",
      },
      {
         token: "punishmentPreviewLine",
         aliases: ["PUNISHMENT_PREVIEW_LINE"],
         group: "Prose",
         description: "Punishment preview line (configurable)",
         sample: "Punishment PFP applies to anyone who misses their goals.",
      },
      {
         token: "resultsStakesBlock",
         aliases: ["RESULTS_STAKES_BLOCK"],
         group: "Prose",
         description: "Results stakes block (configurable)",
         sample: "Top performers earn the reward role.",
      },
      {
         token: "consistencyShoutout",
         aliases: ["CONSISTENCY_SHOUTOUT"],
         group: "Prose",
         description: "Consistency shoutout (configurable)",
         sample: "Zero missed daily targets: <@123>",
      },
      {
         token: "movieNightLine",
         aliases: ["MOVIE_NIGHT_LINE"],
         group: "Prose",
         description: "Optional movie night line",
         sample: "Movie night is Friday!",
      },
      {
         token: "emojiOrNameStep",
         aliases: ["EMOJI_OR_NAME_STEP"],
         group: "Prose",
         description: "Pre-start emoji/name step (configurable)",
         sample: "Add your team emoji in front of your YPT username",
      },

      // Reminder
      {
         token: "missingUsersList",
         aliases: ["MISSING_USERS_LIST"],
         group: "Reminder",
         description: "Website users not enrolled in the upcoming challenge",
         sample: "<@123> <@456>",
      },
   ];

const DYNAMIC_TOKEN_PATTERNS: RegExp[] = [
   /^TEAM_[1-9]\d*_(NAME|EMOJI|ROLE|COUNT|TOTAL|MEMBERS)$/,
   /^DUO_[1-9]\d*_(NAME|MEMBERS|AVG)$/,
   /^TOP_[1-9]\d*_(USER|HRS)$/,
   /^MVP_[1-9]\d*_(USER|HRS)$/,
   /^OVERALL_[1-9]\d*$/,
   /^TOP_[1-9]\d*$/,
   /^T[1-9]\d*_TOP_[1-9]\d*$/,
];

export function isKnownAnnouncementPlaceholder(token: string): boolean {
   for (const entry of ANNOUNCEMENT_PLACEHOLDERS) {
      if (entry.token === token) return true;
      if (entry.aliases.includes(token)) return true;
   }
   return DYNAMIC_TOKEN_PATTERNS.some((pattern) => pattern.test(token));
}

/** Flat token list (without braces) including dynamic slots up to common sizes. */
export function listAnnouncementPlaceholderTokens(): string[] {
   const tokens = new Set<string>();
   for (const entry of ANNOUNCEMENT_PLACEHOLDERS) {
      tokens.add(entry.token);
      for (const alias of entry.aliases) tokens.add(alias);
   }
   for (let n = 1; n <= 4; n += 1) {
      for (const suffix of [
         "NAME",
         "EMOJI",
         "ROLE",
         "COUNT",
         "TOTAL",
         "MEMBERS",
      ]) {
         tokens.add(`TEAM_${n}_${suffix}`);
      }
      for (let m = 1; m <= 3; m += 1) tokens.add(`T${n}_TOP_${m}`);
   }
   for (let n = 1; n <= 3; n += 1) {
      tokens.add(`DUO_${n}_NAME`);
      tokens.add(`DUO_${n}_MEMBERS`);
      tokens.add(`DUO_${n}_AVG`);
      tokens.add(`TOP_${n}_USER`);
      tokens.add(`TOP_${n}_HRS`);
      tokens.add(`MVP_${n}_USER`);
      tokens.add(`MVP_${n}_HRS`);
      tokens.add(`OVERALL_${n}`);
      tokens.add(`TOP_${n}`);
   }
   return [...tokens];
}

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;

function safeNumber(value: number | null | undefined, fallback = 0): number {
   const n = Number(value ?? fallback);
   return Number.isFinite(n) ? n : fallback;
}

function toTimestampMs(value: string | Date | null | undefined): number | null {
   if (!value) return null;
   const ms = new Date(value).getTime();
   return Number.isFinite(ms) ? ms : null;
}

function isoOrTbd(value: string | Date | null | undefined): string {
   const ms = toTimestampMs(value);
   return ms == null ? "TBD" : new Date(ms).toISOString();
}

function discordTimestamp(ms: number | null): string {
   if (ms == null) return "";
   return `<t:${Math.floor(ms / 1000)}:f>`;
}

/** Compact hours/minutes used in rosters/standings: `94h 58m` or `35h`. */
export function formatCompactHours(seconds: number): string {
   const total = Math.max(0, Math.round(safeNumber(seconds)));
   const hours = Math.floor(total / 3600);
   const minutes = Math.floor((total % 3600) / 60);
   if (minutes === 0) return `${hours}h`;
   return `${hours}h ${minutes}m`;
}

/** Full duration used for margins: `3h 54m 44s`. */
export function formatFullDuration(seconds: number): string {
   const total = Math.max(0, Math.round(safeNumber(seconds)));
   if (total === 0) return "0s";
   const hours = Math.floor(total / 3600);
   const minutes = Math.floor((total % 3600) / 60);
   const secs = total % 60;
   const parts: string[] = [];
   if (hours > 0) parts.push(`${hours}h`);
   if (minutes > 0) parts.push(`${minutes}m`);
   if (secs > 0 || parts.length === 0) parts.push(`${secs}s`);
   return parts.join(" ");
}

function formatHoursNumber(value: number): string {
   if (Number.isInteger(value)) return String(value);
   return String(Math.round(value * 100) / 100);
}

export function formatAnnouncementChallengeFormat(
   format?: string | null
): string {
   switch (format) {
      case "DUOS":
         return "DUO";
      case "SOLOS":
         return "SOLO";
      case "TEAM_VS_TEAM":
         return "TEAM";
      default:
         return "CHALLENGE";
   }
}

function normalizeFormat(format?: string | null): AnnouncementVarFormat | null {
   if (format === "SOLOS" || format === "DUOS" || format === "TEAM_VS_TEAM") {
      return format;
   }
   return null;
}

function formatLabelFor(format: AnnouncementVarFormat | null): string {
   switch (format) {
      case "SOLOS":
         return "Solos";
      case "DUOS":
         return "Duos";
      case "TEAM_VS_TEAM":
         return "Team vs Team";
      default:
         return "Challenge";
   }
}

function roleMention(id?: string | null): string {
   const trimmed = String(id ?? "").trim();
   return /^\d{17,20}$/.test(trimmed) ? `<@&${trimmed}>` : "";
}

function channelMention(id?: string | null): string {
   const trimmed = String(id ?? "").trim();
   return /^\d{17,20}$/.test(trimmed) ? `<#${trimmed}>` : "";
}

function cleanUrl(value?: string | null): string {
   return String(value ?? "").trim();
}

function trimTrailingSlash(url: string): string {
   return url.replace(/\/+$/, "");
}

// ---------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------

interface TeamStats {
   id: string;
   name: string;
   emoji: string;
   roleRef: string;
   discordRoleId: string;
   order: number;
   activeMembers: AnnouncementVarParticipant[];
   allMembers: AnnouncementVarParticipant[];
   targetTotalSeconds: number;
   targetAverageSeconds: number;
   scoredTotalSeconds: number;
   scoredAverageSeconds: number;
}

export function buildAnnouncementVars(
   input: AnnouncementVarInput
): Record<string, string> {
   const vars: Record<string, string> = {};

   for (const entry of ANNOUNCEMENT_PLACEHOLDERS) {
      vars[entry.token] = "";
      for (const alias of entry.aliases) vars[alias] = "";
   }
   // Prefill dynamic token slots so default templates never show literal braces.
   for (let n = 1; n <= 4; n += 1) {
      for (const suffix of [
         "NAME",
         "EMOJI",
         "ROLE",
         "COUNT",
         "TOTAL",
         "MEMBERS",
      ]) {
         vars[`TEAM_${n}_${suffix}`] = "";
      }
      for (let m = 1; m <= 3; m += 1) vars[`T${n}_TOP_${m}`] = "";
   }
   for (let n = 1; n <= 3; n += 1) {
      vars[`DUO_${n}_NAME`] = "";
      vars[`DUO_${n}_MEMBERS`] = "";
      vars[`DUO_${n}_AVG`] = "";
      vars[`TOP_${n}_USER`] = "";
      vars[`TOP_${n}_HRS`] = "";
      vars[`MVP_${n}_USER`] = "";
      vars[`MVP_${n}_HRS`] = "";
      vars[`OVERALL_${n}`] = "";
      vars[`TOP_${n}`] = "";
   }

   const challenge = input.challenge;
   const format = normalizeFormat(challenge.format);
   const config = input.config ?? {};
   const settings = input.settings ?? {};
   const participants = input.participants ?? [];
   const activeParticipants = participants.filter((p) => !p.isWithdrawn);

   const hmtiUrl =
      trimTrailingSlash(cleanUrl(config.websiteUrl)) ||
      DEFAULT_ANNOUNCEMENT_WEBSITE_URL;
   const startMs = toTimestampMs(challenge.startAt);
   const endMs = toTimestampMs(challenge.endAt);
   const durationDays =
      startMs != null && endMs != null && endMs >= startMs
         ? Math.max(1, Math.round((endMs - startMs) / DAY_MS))
         : null;

   const userRef = (p: AnnouncementVarParticipant): string =>
      p.discordId
         ? `<@${p.discordId}>`
         : p.displayName?.trim() || "Participant";
   const scored = (p: AnnouncementVarParticipant): number =>
      Math.max(0, Math.round(safeNumber(p.scoredSeconds)));
   const target = (p: AnnouncementVarParticipant): number =>
      Math.max(0, Math.round(safeNumber(p.targetSeconds)));

   const roleForConfig = {
      pingRole: roleMention(config.pingRoleId),
      participantRole: roleMention(config.participantRoleId),
      rewardRole: roleMention(config.rewardRoleId),
      accountabilityChannel: channelMention(config.accountabilityChannelId),
      weeklyTodoChannel: channelMention(config.weeklyTodoChannelId),
      dailyTodoChannel: channelMention(config.dailyTodoChannelId),
      gloryGarden: channelMention(config.gloryGardenChannelId),
      reflectionThread: channelMention(config.reflectionThreadId),
   };

   const maxSessionHours = safeNumber(
      settings.maxSessionHours,
      DEFAULT_MAX_SESSION_HOURS
   );
   const maxDailyHours = safeNumber(
      settings.maxDailyHours,
      DEFAULT_MAX_DAILY_HOURS
   );
   const minWeeklyHours =
      format === "SOLOS"
         ? formatHoursNumber(
              safeNumber(settings.minWeeklyHours, DEFAULT_SOLO_MIN_WEEKLY_HOURS)
           )
         : "";

   // Ordered teams (sortOrder, then input order).
   const orderedTeams: AnnouncementVarTeam[] = (input.teams ?? [])
      .map((team, index) => ({ team, index }))
      .sort(
         (a, b) =>
            safeNumber(a.team.sortOrder) - safeNumber(b.team.sortOrder) ||
            a.index - b.index
      )
      .map(({ team }) => team);

   const useTeams = format === "DUOS" || format === "TEAM_VS_TEAM";

   const teams: TeamStats[] = orderedTeams.map((team, index) => {
      const allMembers = participants.filter((p) => p.teamId === team.id);
      const activeMembers = activeParticipants.filter(
         (p) => p.teamId === team.id
      );
      const memberList = activeMembers.length ? activeMembers : allMembers;
      const targetTotalSeconds = memberList.reduce(
         (sum, p) => sum + target(p),
         0
      );
      const scoredTotalSeconds = allMembers.reduce(
         (sum, p) => sum + scored(p),
         0
      );
      const memberCount = memberList.length;
      return {
         id: team.id,
         name: team.name?.trim() || `Team ${index + 1}`,
         emoji: String(team.iconEmoji ?? "").trim(),
         discordRoleId: String(team.discordRoleId ?? "").trim(),
         roleRef: team.discordRoleId
            ? roleMention(team.discordRoleId) || team.name
            : team.name?.trim() || `Team ${index + 1}`,
         order: index,
         activeMembers: memberList,
         allMembers,
         targetTotalSeconds,
         targetAverageSeconds:
            memberCount > 0 ? Math.round(targetTotalSeconds / memberCount) : 0,
         scoredTotalSeconds,
         scoredAverageSeconds:
            allMembers.length > 0
               ? Math.round(scoredTotalSeconds / allMembers.length)
               : 0,
      };
   });

   // Individual ranking (active participants only).
   const individualRanking = [...activeParticipants]
      .map((p, index) => ({ p, index }))
      .sort((a, b) => scored(b.p) - scored(a.p) || a.index - b.index)
      .map(({ p }) => p);

   // Team standings by format-specific measure.
   const measureOf = (t: TeamStats): number =>
      format === "DUOS" ? t.scoredAverageSeconds : t.scoredTotalSeconds;
   const teamRanking = useTeams
      ? [...teams]
           .map((t, index) => ({ t, index }))
           .sort((a, b) => measureOf(b.t) - measureOf(a.t) || a.index - b.index)
           .map(({ t }) => t)
      : [];

   // Roster block (formation-oriented: target hours).
   let rosterBlock = "";
   if (format === "SOLOS" || !useTeams || teams.length === 0) {
      rosterBlock = activeParticipants
         .map(
            (p, index) =>
               `${index + 1}. ${userRef(p)} - Target: ${formatCompactHours(target(p))}`
         )
         .join("\n");
   } else if (format === "DUOS") {
      rosterBlock = teams
         .map((team, index) => {
            const members = team.activeMembers.length
               ? team.activeMembers
               : team.allMembers;
            const memberText = members
               .map((p) => `${userRef(p)} (${formatCompactHours(target(p))})`)
               .join(" & ");
            return `${index + 1}. ${team.name}: ${memberText} | Avg target: ${formatCompactHours(team.targetAverageSeconds)}`;
         })
         .join("\n");
   } else {
      rosterBlock = teams
         .map((team) => {
            const header = `${team.emoji ? `${team.emoji} ` : ""}${team.name} (${team.roleRef}) - ${team.activeMembers.length} members - Total: ${formatCompactHours(team.targetTotalSeconds)}`;
            const memberLines = team.activeMembers.map(
               (p) => `  • ${userRef(p)} - ${formatCompactHours(target(p))}`
            );
            return [header, ...memberLines].join("\n");
         })
         .join("\n\n");
   }

   // Standings block (ending-oriented: scored hours; DUOS uses average).
   let standingsBlock = "";
   if (format === "SOLOS" || !useTeams || teams.length === 0) {
      standingsBlock = individualRanking
         .map(
            (p, index) =>
               `${index + 1}. ${userRef(p)} - ${formatCompactHours(scored(p))}`
         )
         .join("\n");
   } else {
      standingsBlock = teamRanking
         .map((team, index) => {
            const value = formatCompactHours(measureOf(team));
            const suffix = format === "DUOS" ? " avg" : "";
            return `${index + 1}. ${team.emoji ? `${team.emoji} ` : ""}${team.name} - ${value}${suffix}`;
         })
         .join("\n");
   }

   // Top 3 overall lines.
   const topLines = individualRanking.slice(0, 3).map((p, index) => ({
      p,
      line: `${index + 1}. ${userRef(p)} - ${formatCompactHours(scored(p))}`,
      rank: index + 1,
   }));
   const topOverall = topLines.map((entry) => entry.line).join("\n");

   // Per-team top 3 blocks and indexed slots.
   let topByTeam = "";
   if (useTeams && teams.length > 0) {
      const blocks: string[] = [];
      teams.forEach((team, teamIndex) => {
         const orderedMembers = [...team.activeMembers]
            .map((p, index) => ({ p, index }))
            .sort((a, b) => scored(b.p) - scored(a.p) || a.index - b.index)
            .map(({ p }) => p);
         const top = orderedMembers.slice(0, 3);
         const lines = top.map(
            (p, idx) =>
               `${idx + 1}. ${userRef(p)} - ${formatCompactHours(scored(p))}`
         );
         top.forEach((p, idx) => {
            vars[`T${teamIndex + 1}_TOP_${idx + 1}`] = lines[idx]!;
         });
         if (lines.length) {
            blocks.push(
               `${team.emoji ? `${team.emoji} ` : ""}${team.name}\n${lines.join("\n")}`
            );
         }
      });
      topByTeam = blocks.join("\n\n");
   }

   // Winner / runner-up / margin.
   let winnerName = "";
   let winnerEmoji = "";
   let winnerTotal = "";
   let runnerUpName = "";
   let runnerUpEmoji = "";
   let runnerUpTotal = "";
   let marginSeconds = 0;
   let winnerRole = roleMention(config.winnerRoleId);
   let loserRole = roleMention(config.loserRoleId);

   if (format === "SOLOS" || (!useTeams && format !== "DUOS")) {
      const first = individualRanking[0];
      const second = individualRanking[1];
      winnerName = first ? userRef(first) : "";
      winnerEmoji = "";
      winnerTotal = first ? formatCompactHours(scored(first)) : "";
      runnerUpName = second ? userRef(second) : "";
      runnerUpEmoji = "";
      runnerUpTotal = second ? formatCompactHours(scored(second)) : "";
      marginSeconds =
         first && second ? Math.max(0, scored(first) - scored(second)) : 0;
   } else {
      const first = teamRanking[0];
      const second = teamRanking[1];
      const maxMeasure = first ? measureOf(first) : 0;
      const winners = teamRanking.filter((t) => measureOf(t) === maxMeasure);
      winnerName = winners.map((t) => t.name).join(" & ");
      winnerEmoji = first?.emoji ?? "";
      winnerTotal = first ? formatCompactHours(maxMeasure) : "";
      runnerUpName = second ? second.name : "";
      runnerUpEmoji = second?.emoji ?? "";
      runnerUpTotal = second ? formatCompactHours(measureOf(second)) : "";
      marginSeconds = second ? Math.max(0, maxMeasure - measureOf(second)) : 0;

      if (!winnerRole && first) {
         winnerRole = first.discordRoleId
            ? roleMention(first.discordRoleId) || first.name
            : first.name;
      }
      if (!loserRole) {
         const winnerIds = new Set(winners.map((t) => t.id));
         const losingTeam = teamRanking.find((t) => !winnerIds.has(t.id));
         if (losingTeam) {
            loserRole = losingTeam.discordRoleId
               ? roleMention(losingTeam.discordRoleId) || losingTeam.name
               : losingTeam.name;
         }
      }
   }

   // Incomplete / punished user mentions.
   const incompleteMentions = activeParticipants
      .filter((p) => p.isPunished === true || p.status === "PUNISHED")
      .map(userRef)
      .join(" ");

   // Missing users (enrollment reminder).
   const missingUsersList = (input.missingUsers ?? [])
      .map((u) =>
         u.discordId ? `<@${u.discordId}>` : u.displayName?.trim() || ""
      )
      .filter(Boolean)
      .join(" ");

   // Team indexed slots.
   teams.forEach((team, index) => {
      const n = index + 1;
      vars[`TEAM_${n}_NAME`] = team.name;
      vars[`TEAM_${n}_EMOJI`] = team.emoji;
      vars[`TEAM_${n}_ROLE`] = team.roleRef;
      vars[`TEAM_${n}_COUNT`] = String(team.activeMembers.length);
      vars[`TEAM_${n}_TOTAL`] = formatCompactHours(team.targetTotalSeconds);
      vars[`TEAM_${n}_MEMBERS`] = team.activeMembers.map(userRef).join(", ");
   });

   // Top 3 individual slots.
   topLines.forEach(({ p, line, rank }) => {
      vars[`TOP_${rank}_USER`] = userRef(p);
      vars[`TOP_${rank}_HRS`] = formatCompactHours(scored(p));
      vars[`MVP_${rank}_USER`] = userRef(p);
      vars[`MVP_${rank}_HRS`] = formatCompactHours(scored(p));
      vars[`OVERALL_${rank}`] = line;
      vars[`TOP_${rank}`] = line;
   });

   // Top 3 duos slots.
   if (format === "DUOS") {
      teamRanking.slice(0, 3).forEach((team, index) => {
         const n = index + 1;
         vars[`DUO_${n}_NAME`] = team.name;
         vars[`DUO_${n}_MEMBERS`] = team.allMembers.map(userRef).join(" & ");
         vars[`DUO_${n}_AVG`] = formatCompactHours(team.scoredAverageSeconds);
      });
   }

   // Winners block (universal template).
   let winnersBlock = "";
   if (format === "SOLOS") {
      const first = individualRanking[0];
      if (first) {
         winnersBlock = `Winner: ${userRef(first)} - ${formatCompactHours(scored(first))}`;
      }
   } else if (format === "DUOS") {
      const first = teamRanking[0];
      if (first) {
         winnersBlock = `Top Duo: ${first.name} (${first.allMembers.map(userRef).join(" & ")}) - Avg ${formatCompactHours(first.scoredAverageSeconds)}`;
      }
   } else if (format === "TEAM_VS_TEAM") {
      const first = teamRanking[0];
      if (first) {
         winnersBlock = `Winning Team: ${first.emoji ? `${first.emoji} ` : ""}${winnerName} (${winnerTotal})`;
      }
   }

   // Prose defaults + config overrides.
   const formatLabel = formatLabelFor(format);
   const formatSummary =
      format === "SOLOS"
         ? "Solo: individual weekly goals"
         : format === "DUOS"
           ? "Duos: balanced pairs scored by average hours"
           : format === "TEAM_VS_TEAM"
             ? "Team vs Team: balanced teams competing by total capped hours"
             : "Study challenge";
   const formatSpecificRule =
      format === "SOLOS"
         ? `Minimum weekly target: ${minWeeklyHours || formatHoursNumber(DEFAULT_SOLO_MIN_WEEKLY_HOURS)} hrs`
         : format === "DUOS"
           ? "Duos are scored by average combined study time ((Partner A + Partner B) / 2)"
           : "Hours past your committed weekly target won't count toward team totals";
   const rewardSummary = roleForConfig.rewardRole
      ? `Top performers earn the ${roleForConfig.rewardRole} role.`
      : "Top performers earn the reward role.";
   const punishmentSummary =
      "Miss your weekly to-do or finish below target and you wear the punishment PFP.";
   const formOptionalLine = cleanUrl(config.registrationFormLink)
      ? `Registration form: ${cleanUrl(config.registrationFormLink)}`
      : "";
   const stakesLine =
      config.stakesLine?.trim() ||
      (format === "DUOS"
         ? "Both partners share the punishment PFP if the duo misses its goals or falls short."
         : "");
   const punishmentPreviewLine =
      config.punishmentPreviewLine?.trim() ||
      "Punishment PFP applies to anyone who misses their weekly to-do or finishes under target.";
   const resultsStakesBlock =
      config.resultsStakesBlock?.trim() ||
      "Top performers earn the reward role; anyone who misses their goals wears the punishment PFP.";
   const consistencyShoutout = config.consistencyShoutout?.trim() || "";
   const movieNightLine = config.movieNightLine?.trim() || "";
   const emojiOrNameStep =
      config.emojiOrNameStep?.trim() ||
      (format === "SOLOS"
         ? "Optional: call out a 1v1 rival"
         : format === "DUOS"
           ? "Pick your duo name on the site"
           : "Add your team emoji in front of your YPT username");

   const values: Record<string, string> = {
      challengeTitle: challenge.title?.trim() || "Challenge",
      challengeUrl: `${hmtiUrl}/challenge/${challenge.id}`,
      challengeFormat: formatAnnouncementChallengeFormat(challenge.format),
      durationDays: durationDays == null ? "" : String(durationDays),
      startAt: isoOrTbd(challenge.startAt),
      endAt: isoOrTbd(challenge.endAt),
      START_TS: discordTimestamp(startMs),
      END_TS: discordTimestamp(endMs),
      DEADLINE_TS: discordTimestamp(startMs),
      PAIR_REVEAL_TS: discordTimestamp(startMs),
      TEAM_REVEAL_TS: discordTimestamp(startMs),
      FORMATION_TS: discordTimestamp(startMs),
      teamCount: teams.length ? String(teams.length) : "",
      participantCount: String(activeParticipants.length),

      maxSessionHours: formatHoursNumber(maxSessionHours),
      maxDailyHours: formatHoursNumber(maxDailyHours),
      minWeeklyHours,

      hmtiUrl,
      yptLink: cleanUrl(config.yptGroupLink),
      formLink: cleanUrl(config.registrationFormLink),
      discordEventLink: cleanUrl(config.discordEventLink),

      teamMentions: teams
         .map((t) => (t.discordRoleId ? roleMention(t.discordRoleId) : ""))
         .filter(Boolean)
         .join(" "),
      pingRole: roleForConfig.pingRole,
      participantRole: roleForConfig.participantRole,
      rewardRole: roleForConfig.rewardRole,
      winnerRole,
      loserRole,
      accountabilityChannel: roleForConfig.accountabilityChannel,
      weeklyTodoChannel: roleForConfig.weeklyTodoChannel,
      dailyTodoChannel: roleForConfig.dailyTodoChannel,
      gloryGarden: roleForConfig.gloryGarden,
      reflectionThread: roleForConfig.reflectionThread,

      rosterBlock,
      winnerName,
      standingsBlock,
      topOverall,
      winMargin: formatFullDuration(marginSeconds),
      topByTeam,
      incompleteUsers: incompleteMentions,
      WINNER_EMOJI: winnerEmoji,
      WINNER_TOTAL: winnerTotal,
      RUNNER_UP_EMOJI: runnerUpEmoji,
      RUNNER_UP_NAME: runnerUpName,
      RUNNER_UP_TOTAL: runnerUpTotal,
      WINNERS_BLOCK: winnersBlock,

      formatLabel,
      formatSummary,
      formatSpecificRule,
      rewardSummary,
      punishmentSummary,
      formOptionalLine,
      stakesLine,
      punishmentPreviewLine,
      resultsStakesBlock,
      consistencyShoutout,
      movieNightLine,
      emojiOrNameStep,

      missingUsersList,
   };

   for (const [key, value] of Object.entries(values)) {
      vars[key] = value ?? "";
   }

   // Copy canonical values to aliases.
   for (const entry of ANNOUNCEMENT_PLACEHOLDERS) {
      const canonical = vars[entry.token] ?? "";
      for (const alias of entry.aliases) {
         vars[alias] = canonical;
      }
   }

   return vars;
}
