/**
 * HoldMeToIt — Unified ChallengeParticipant & Study Log CLI
 *
 * Combines participant enrollment/management (ChallengeParticipant) and daily
 * study log management (DailyStudyLog) into a single configurable CLI script.
 *
 * Pre-filled defaults:
 *   - User ID:      cmuzojayv0002ju0684zbszkq
 *   - Challenge ID: cmx0ve6ye000008lbgbo3sg2u
 *
 * Usage (from apps/web):
 *   npx tsx --env-file=.env scripts/challenge-participant.ts --help
 *   npx tsx --env-file=.env scripts/challenge-participant.ts --inspect
 *   npx tsx --env-file=.env scripts/challenge-participant.ts --team <teamId> --target-hours 14
 *   npx tsx --env-file=.env scripts/challenge-participant.ts --duration 01:06:36 --weekday Tue
 *   npx tsx --env-file=.env scripts/challenge-participant.ts --team <teamId> --target-hours 14 --duration 01:06:36 --weekday Tue
 */

import { type PrismaClient, createPrismaClient } from "@holdmetoit/database";
import {
   calculateChallengeTotalDays,
   getChallengeDayOptions,
} from "../features/study-logs/domain/challenge-day";
import {
   MAX_DAILY_LOG_SECONDS,
   formatSecondsToClock,
   formatSecondsToHuman,
   parseDurationToSeconds,
} from "../features/study-logs/domain/duration";
import { assertLeaveAllowance } from "../features/study-logs/domain/leave-allowance";

const DEFAULT_USER_ID = "cmuzojayv0002ju0684zbszkq";
const DEFAULT_CHALLENGE_ID = "cmx0ve6ye000008lbgbo3sg2u";
const SECONDS_PER_DAY = 86_400;

const VALID_WEEKDAYS = [
   "Sun",
   "Mon",
   "Tue",
   "Wed",
   "Thu",
   "Fri",
   "Sat",
] as const;
const VALID_PARTICIPANT_STATUSES = [
   "NORMAL",
   "DEFICIT",
   "EXCUSED",
   "PUNISHED",
] as const;

type WeekdayShort = (typeof VALID_WEEKDAYS)[number];
type ParticipantStatusValue = (typeof VALID_PARTICIPANT_STATUSES)[number];
type WriteMode = "add" | "set";
type OccurrenceMode = "last" | "first" | "all";

/** Flags that consume a following (or inline `=`) value. Everything else is a switch. */
const FLAGS_WITH_VALUES = new Set([
   "--user",
   "--user-id",
   "--userId",
   "--discord-id",
   "--discordId",
   "--username",
   "--challenge",
   "--challenge-id",
   "--challengeId",
   "--db-url",
   "--database-url",
   "--team",
   "--team-id",
   "--teamId",
   "--target",
   "--target-clock",
   "--target-hours",
   "--targetHours",
   "--target-seconds",
   "--targetSeconds",
   "--leave-days",
   "--leaveDays",
   "--used-leave-days",
   "--participant-status",
   "--wrapped-seen",
   "--feedback-filled",
   "--duration",
   "--hours",
   "--minutes",
   "--seconds",
   "--total-seconds",
   "--date",
   "--day",
   "--weekday",
   "--occurrence",
   "--mode",
   "--source",
   "--ypt-subject",
   "--external-id",
   "--log-status",
   "--override-by",
   "--override-reason",
]);

interface CliOptions {
   // Target & DB
   userId: string;
   userIdExplicit: boolean;
   discordId: string | null;
   username: string | null;
   challengeId: string;
   dbUrl: string | undefined;

   // Inspection & execution mode
   inspect: boolean;
   listChallenges: boolean;
   listTeams: boolean;
   dryRun: boolean;
   json: boolean;
   verbose: boolean;
   help: boolean;

   // Participant enrollment / mutation
   skipEnroll: boolean;
   updateExisting: boolean;
   reenroll: boolean;
   withdraw: boolean;
   teamId: string | null;
   teamProvided: boolean;
   targetSeconds: number | null;
   plannedLeaveDays: number | null;
   usedLeaveDays: number | null;
   participantStatus: ParticipantStatusValue | null;
   isWrappedSeen: boolean | null;
   isFeedbackFilled: boolean | null;

   // Study log mutation
   hasStudyOp: boolean;
   durationClock: string | null;
   hours: number | null;
   minutes: number | null;
   seconds: number | null;
   totalSeconds: number | null;
   dateKey: string | null;
   dayNumber: number | null;
   weekday: WeekdayShort | null;
   today: boolean;
   yesterday: boolean;
   occurrence: OccurrenceMode;
   mode: WriteMode;
   source: string;
   yptSubject: string | null;
   externalActivityId: string | null;
   logStatus: string;
   markLeave: boolean;
   clearLog: boolean;
   isOverride: boolean;
   overrideById: string | null;
   overrideReason: string | null;
   allowLocked: boolean;
   allowOverMax: boolean;
}

function splitArgToken(token: string): { flag: string; inlineValue?: string } {
   const eqIdx = token.indexOf("=");
   if (eqIdx === -1 || !token.startsWith("--")) {
      return { flag: token };
   }
   return {
      flag: token.slice(0, eqIdx),
      inlineValue: token.slice(eqIdx + 1),
   };
}

function readFlagValue(
   argv: string[],
   index: number,
   flag: string,
   inlineValue?: string
): { value: string; nextIndex: number } {
   if (inlineValue !== undefined) {
      if (inlineValue.length === 0) {
         throw new Error(`Empty value provided for ${flag}`);
      }
      return { value: inlineValue, nextIndex: index };
   }
   const next = argv[index + 1];
   if (!next || next.startsWith("--") || next === "-h" || next === "-v") {
      throw new Error(`Missing value for ${flag}`);
   }
   return { value: next, nextIndex: index + 1 };
}

function parseNonNegativeInt(raw: string, flag: string): number {
   const parsed = Number(raw);
   if (!Number.isInteger(parsed) || parsed < 0) {
      throw new Error(`${flag} must be a non-negative integer, got "${raw}"`);
   }
   return parsed;
}

function parseBooleanFlag(raw: string, flag: string): boolean {
   const lower = raw.trim().toLowerCase();
   if (lower === "true" || lower === "1" || lower === "yes") return true;
   if (lower === "false" || lower === "0" || lower === "no") return false;
   throw new Error(`${flag} must be true or false, got "${raw}"`);
}

function normalizeWeekday(raw: string): WeekdayShort {
   const lower = raw.trim().toLowerCase();
   const match = VALID_WEEKDAYS.find(
      (day) =>
         day.toLowerCase() === lower || lower.startsWith(day.toLowerCase())
   );
   if (!match) {
      throw new Error(
         `Invalid weekday "${raw}". Expected one of: ${VALID_WEEKDAYS.join(", ")}`
      );
   }
   return match;
}

function normalizeParticipantStatus(raw: string): ParticipantStatusValue {
   const upper = raw.trim().toUpperCase();
   const match = VALID_PARTICIPANT_STATUSES.find((s) => s === upper);
   if (!match) {
      throw new Error(
         `Invalid status "${raw}". Expected one of: ${VALID_PARTICIPANT_STATUSES.join(", ")}`
      );
   }
   return match;
}

function toUtcDateOnly(dateKey: string): Date {
   const [year, month, day] = dateKey.split("-").map(Number);
   return new Date(Date.UTC(year, month - 1, day));
}

function assertValidUtcDateKey(dateKey: string): void {
   const [year, month, day] = dateKey.split("-").map(Number);
   const date = new Date(Date.UTC(year, month - 1, day));
   if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
   ) {
      throw new Error(
         `--date "${dateKey}" is not a valid UTC calendar date (e.g. 2026-02-30).`
      );
   }
}

function getSafeDbTarget(overrideUrl?: string): string {
   const raw =
      overrideUrl?.trim() ||
      process.env.DATABASE_URL?.trim() ||
      process.env.DIRECT_URL?.trim();
   if (!raw) return "unknown";
   try {
      const parsed = new URL(raw);
      return `${parsed.hostname}${parsed.port ? `:${parsed.port}` : ""}${parsed.pathname}`;
   } catch {
      return "configured (unparseable URL)";
   }
}

function parseArgs(argv: string[]): CliOptions {
   const options: CliOptions = {
      userId: DEFAULT_USER_ID,
      userIdExplicit: false,
      discordId: null,
      username: null,
      challengeId: DEFAULT_CHALLENGE_ID,
      dbUrl: undefined,

      inspect: false,
      listChallenges: false,
      listTeams: false,
      dryRun: false,
      json: false,
      verbose: false,
      help: false,

      skipEnroll: false,
      updateExisting: false,
      reenroll: false,
      withdraw: false,
      teamId: null,
      teamProvided: false,
      targetSeconds: null,
      plannedLeaveDays: null,
      usedLeaveDays: null,
      participantStatus: null,
      isWrappedSeen: null,
      isFeedbackFilled: null,

      hasStudyOp: false,
      durationClock: null,
      hours: null,
      minutes: null,
      seconds: null,
      totalSeconds: null,
      dateKey: null,
      dayNumber: null,
      weekday: null,
      today: false,
      yesterday: false,
      occurrence: "last",
      mode: "add",
      source: "MANUAL",
      yptSubject: null,
      externalActivityId: null,
      logStatus: "Offline",
      markLeave: false,
      clearLog: false,
      isOverride: false,
      overrideById: null,
      overrideReason: null,
      allowLocked: false,
      allowOverMax: false,
   };

   for (let i = 0; i < argv.length; i++) {
      const { flag, inlineValue } = splitArgToken(argv[i]);

      if (inlineValue !== undefined && !FLAGS_WITH_VALUES.has(flag)) {
         throw new Error(
            `${flag} does not take a value (got "${inlineValue}"). Use ${flag} without "=value".`
         );
      }

      const readVal = () => {
         const res = readFlagValue(argv, i, flag, inlineValue);
         i = res.nextIndex;
         return res.value;
      };

      switch (flag) {
         case "--help":
         case "-h":
            options.help = true;
            break;

         // Target & DB
         case "--user":
         case "--user-id":
         case "--userId":
            options.userId = readVal();
            options.userIdExplicit = true;
            break;
         case "--discord-id":
         case "--discordId":
            options.discordId = readVal();
            break;
         case "--username":
            options.username = readVal();
            break;
         case "--challenge":
         case "--challenge-id":
         case "--challengeId":
            options.challengeId = readVal();
            break;
         case "--db-url":
         case "--database-url":
            options.dbUrl = readVal();
            break;

         // Inspection & output
         case "--inspect":
         case "--status":
            options.inspect = true;
            break;
         case "--list-challenges":
            options.listChallenges = true;
            break;
         case "--list-teams":
            options.listTeams = true;
            break;
         case "--dry-run":
            options.dryRun = true;
            break;
         case "--json":
            options.json = true;
            break;
         case "--verbose":
         case "-v":
            options.verbose = true;
            break;

         // Participant options
         case "--skip-enroll":
            options.skipEnroll = true;
            break;
         case "--update-existing":
         case "--update":
            options.updateExisting = true;
            break;
         case "--reenroll":
            options.reenroll = true;
            break;
         case "--withdraw":
            options.withdraw = true;
            break;
         case "--team":
         case "--team-id":
         case "--teamId": {
            const val = readVal();
            options.teamId =
               val === "none" || val === "null" || val === "no-assigned"
                  ? null
                  : val;
            options.teamProvided = true;
            break;
         }
         case "--unassign-team":
            options.teamId = null;
            options.teamProvided = true;
            break;
         case "--target":
         case "--target-clock":
            options.targetSeconds = parseDurationToSeconds(readVal());
            break;
         case "--target-hours":
         case "--targetHours":
            options.targetSeconds =
               parseNonNegativeInt(readVal(), flag) * 3_600;
            break;
         case "--target-seconds":
         case "--targetSeconds":
            options.targetSeconds = parseNonNegativeInt(readVal(), flag);
            break;
         case "--leave-days":
         case "--leaveDays":
            options.plannedLeaveDays = parseNonNegativeInt(readVal(), flag);
            break;
         case "--used-leave-days":
            options.usedLeaveDays = parseNonNegativeInt(readVal(), flag);
            break;
         case "--participant-status":
            options.participantStatus = normalizeParticipantStatus(readVal());
            break;
         case "--wrapped-seen":
            options.isWrappedSeen = parseBooleanFlag(readVal(), flag);
            break;
         case "--feedback-filled":
            options.isFeedbackFilled = parseBooleanFlag(readVal(), flag);
            break;

         // Study log options
         case "--duration":
            options.durationClock = readVal();
            options.hasStudyOp = true;
            break;
         case "--hours":
            options.hours = parseNonNegativeInt(readVal(), flag);
            options.hasStudyOp = true;
            break;
         case "--minutes": {
            const m = parseNonNegativeInt(readVal(), flag);
            if (m > 59) throw new Error("--minutes must be between 0 and 59");
            options.minutes = m;
            options.hasStudyOp = true;
            break;
         }
         case "--seconds": {
            const s = parseNonNegativeInt(readVal(), flag);
            if (s > 59) throw new Error("--seconds must be between 0 and 59");
            options.seconds = s;
            options.hasStudyOp = true;
            break;
         }
         case "--total-seconds":
            options.totalSeconds = parseNonNegativeInt(readVal(), flag);
            options.hasStudyOp = true;
            break;
         case "--date": {
            const d = readVal();
            if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) {
               throw new Error(
                  `--date must be in YYYY-MM-DD format, got "${d}"`
               );
            }
            assertValidUtcDateKey(d);
            options.dateKey = d;
            break;
         }
         case "--day": {
            const dayNum = parseNonNegativeInt(readVal(), flag);
            if (dayNum < 1) throw new Error("--day must be >= 1");
            options.dayNumber = dayNum;
            break;
         }
         case "--weekday":
            options.weekday = normalizeWeekday(readVal());
            break;
         case "--today":
            options.today = true;
            break;
         case "--yesterday":
            options.yesterday = true;
            break;
         case "--occurrence": {
            const occ = readVal().toLowerCase();
            if (occ !== "last" && occ !== "first" && occ !== "all") {
               throw new Error(
                  `--occurrence must be "last", "first", or "all", got "${occ}"`
               );
            }
            options.occurrence = occ;
            break;
         }
         case "--mode": {
            const mode = readVal().toLowerCase();
            if (mode !== "add" && mode !== "set") {
               throw new Error(`--mode must be "add" or "set", got "${mode}"`);
            }
            options.mode = mode;
            break;
         }
         case "--source":
            options.source = readVal();
            break;
         case "--ypt-subject":
            options.yptSubject = readVal();
            break;
         case "--external-id":
            options.externalActivityId = readVal();
            break;
         case "--log-status":
            options.logStatus = readVal();
            break;
         case "--mark-leave":
            options.markLeave = true;
            options.hasStudyOp = true;
            break;
         case "--clear-log":
            options.clearLog = true;
            options.hasStudyOp = true;
            break;
         case "--override":
            options.isOverride = true;
            break;
         case "--override-by":
            options.overrideById = readVal();
            options.isOverride = true;
            break;
         case "--override-reason":
            options.overrideReason = readVal();
            options.isOverride = true;
            break;
         case "--allow-locked":
            options.allowLocked = true;
            break;
         case "--allow-over-max":
            options.allowOverMax = true;
            break;

         default:
            throw new Error(
               `Unknown argument: ${flag}. Run with --help to see all options.`
            );
      }
   }

   return options;
}

function printUsage() {
   console.log(`
HoldMeToIt — Unified ChallengeParticipant & Study Log CLI

Usage (from apps/web):
  npx tsx --env-file=.env scripts/challenge-participant.ts [options]

Behavior:
  1. Ensures/updates ChallengeParticipant for the user & challenge (unless --skip-enroll).
  2. If any study-log flag is provided (--duration, --hours, --minutes, --seconds,
     --total-seconds, --mark-leave, --clear-log), also updates DailyStudyLog.
  3. Supports --flag value and --flag=value syntax.

Defaults:
  --user       ${DEFAULT_USER_ID}
  --challenge  ${DEFAULT_CHALLENGE_ID}
  --mode       add
  --source     MANUAL

Target & Database Options:
  --user, --user-id <id>          User ID (cuid)
  --discord-id <snowflake>        Look up user by Discord snowflake instead of ID
  --username <name>               Look up user by username (case-insensitive)
  --challenge, --challenge-id <id> Challenge ID (cuid)
  --db-url <postgres-url>         Override DATABASE_URL / DIRECT_URL for this run

Inspection & Safety Options:
  --inspect, --status             Read-only view of user, challenge, teams & study logs
  --list-challenges               List the 15 most recent challenges in DB and exit
  --list-teams                    List active teams for the target challenge and exit
  --dry-run                       Validate and print planned changes without writing
  --json                          Print machine-readable JSON summary at the end
  -v, --verbose                   Print extra diagnostic details
  -h, --help                      Show this help message

Participant Enrollment & Update Options:
  --team, --team-id <id|none>     Assign team ID ("none" sets teamId to null)
  --unassign-team                 Shortcut for --team none
  --target <HH:MM[:SS]>           Weekly target clock (e.g. 35:00:00 or 14:00)
  --target-hours <n>              Weekly target in whole hours
  --target-seconds <n>            Weekly target in integer seconds
  --leave-days <n>                Planned leave days allowance
  --used-leave-days <n>           Explicitly set usedLeaveDays counter
  --participant-status <status>   NORMAL | DEFICIT | EXCUSED | PUNISHED
  --update-existing, --update     Apply passed fields to an already-active participant
  --reenroll                      Restore a withdrawn participant to active NORMAL
  --withdraw                      Mark an active participant as withdrawn
  --skip-enroll                   Do not create/update participant (study-log ops only)
  --wrapped-seen <true|false>     Set isWrappedSeen flag
  --feedback-filled <true|false>  Set isFeedbackFilled flag

Study Log Options (triggered when duration, --mark-leave, or --clear-log is set):
  --duration <HH:MM[:SS]>         Duration clock string (e.g. 01:06:36)
  --hours <n>                     Hours component (combinable with --minutes/--seconds)
  --minutes <n>                   Minutes component (0..59)
  --seconds <n>                   Seconds component (0..59)
  --total-seconds <n>             Raw integer seconds (overrides clock/HMS)
  --date <YYYY-MM-DD>             Explicit UTC date key (e.g. 2026-12-01)
  --day <n>                       Challenge day number (1..totalDays)
  --weekday <Sun..Sat>            Match weekday in challenge (defaults to Tue if no
                                  --date/--day/--today/--yesterday is passed)
  --today                         Target today's challenge day
  --yesterday                     Target yesterday's challenge day
  --occurrence <last|first|all>   Which matching weekday to update (default: last)
  --mode <add|set>                "add" increments existing log; "set" overwrites
  --source <src>                  DailyStudyLog.source (default: MANUAL; e.g. YPT)
  --ypt-subject <text>            Optional DailyStudyLog.yptSubject tag
  --external-id <text>            Optional DailyStudyLog.externalActivityId
  --log-status <text>             DailyStudyLog.status (default: Offline)
  --mark-leave                    Mark target day(s) as leave (isLeave=true, 0s)
  --clear-log                     Delete DailyStudyLog row on target day(s)
  --override                      Flag log with isOverride=true
  --override-by <userId>          Admin User.id for overrideById (implies --override)
  --override-reason <text>        Reason for overrideReason (implies --override)
  --allow-locked                  Allow edits even when challenge.resultsLockedAt is set
  --allow-over-max                Allow the configured daily max (up to 24h = 86400s) for a single day

Examples:
  # 1. Inspect current participant, teams, and daily logs
  npx tsx --env-file=.env scripts/challenge-participant.ts --inspect

  # 2. Enroll user into a team with 14h weekly target (dry-run first)
  npx tsx --env-file=.env scripts/challenge-participant.ts --team cmx0ve6yr000108lbwah60n96 --target-hours 14 --dry-run

  # 3. Add 1h 6m 36s on Tuesday (enroll if needed, then add study time)
  npx tsx --env-file=.env scripts/challenge-participant.ts --duration 01:06:36 --weekday Tue

  # 4. Enroll + add 1h 6m 36s on Tuesday in one command
  npx tsx --env-file=.env scripts/challenge-participant.ts --team cmx0ve6yr000108lbwah60n96 --target-hours 14 --hours 1 --minutes 6 --seconds 36 --weekday Tue

  # 5. Admin override on a specific date
  npx tsx --env-file=.env scripts/challenge-participant.ts --skip-enroll --date 2026-12-01 --duration 02:30:00 --mode set --override --override-reason "YPT timer recovery"
`);
}

function resolveDeltaSeconds(options: CliOptions): number | null {
   if (options.markLeave || options.clearLog) return null;

   if (options.totalSeconds !== null) {
      return options.totalSeconds;
   }
   if (options.durationClock !== null) {
      return parseDurationToSeconds(options.durationClock);
   }
   if (
      options.hours !== null ||
      options.minutes !== null ||
      options.seconds !== null
   ) {
      return (
         (options.hours ?? 0) * 3_600 +
         (options.minutes ?? 0) * 60 +
         (options.seconds ?? 0)
      );
   }
   return null;
}

async function resolveUser(prisma: PrismaClient, options: CliOptions) {
   if (options.discordId) {
      const user = await prisma.user.findUnique({
         where: { discordId: options.discordId },
         select: {
            id: true,
            username: true,
            displayName: true,
            discordId: true,
            role: true,
         },
      });
      if (!user) {
         throw new Error(`User not found for discordId=${options.discordId}`);
      }
      return user;
   }

   if (options.username && !options.userIdExplicit) {
      const user = await prisma.user.findFirst({
         where: {
            username: { equals: options.username, mode: "insensitive" },
         },
         select: {
            id: true,
            username: true,
            displayName: true,
            discordId: true,
            role: true,
         },
      });
      if (!user) {
         throw new Error(`User not found for username="${options.username}"`);
      }
      return user;
   }

   const user = await prisma.user.findUnique({
      where: { id: options.userId },
      select: {
         id: true,
         username: true,
         displayName: true,
         discordId: true,
         role: true,
      },
   });
   if (!user) {
      throw new Error(`User not found: ${options.userId}`);
   }
   return user;
}

async function resolveChallenge(prisma: PrismaClient, options: CliOptions) {
   const challenge = await prisma.challenge.findUnique({
      where: { id: options.challengeId },
      include: {
         teams: {
            where: { isDeleted: false },
            orderBy: { sortOrder: "asc" },
            include: {
               _count: {
                  select: {
                     participants: { where: { isWithdrawn: false } },
                  },
               },
            },
         },
      },
   });

   if (!challenge) {
      console.error(`\nChallenge not found in DB: ${options.challengeId}`);

      if (options.teamId) {
         const teamHint = await prisma.team.findUnique({
            where: { id: options.teamId },
            select: {
               id: true,
               name: true,
               isDeleted: true,
               challenge: {
                  select: { id: true, title: true, isDeleted: true },
               },
            },
         });
         if (teamHint) {
            console.error(
               `Team ${teamHint.id} ("${teamHint.name}", isDeleted=${teamHint.isDeleted}) belongs to challenge: ${teamHint.challenge.id} ("${teamHint.challenge.title}", isDeleted=${teamHint.challenge.isDeleted})`
            );
         } else {
            console.error(`Team ${options.teamId} was also not found in DB.`);
         }
      }

      const recentChallenges = await prisma.challenge.findMany({
         orderBy: { createdAt: "desc" },
         take: 10,
         select: {
            id: true,
            title: true,
            format: true,
            isDeleted: true,
         },
      });
      if (recentChallenges.length > 0) {
         console.error("\nRecent challenges in this DB:");
         for (const c of recentChallenges) {
            console.error(
               `  - ${c.id} | "${c.title}" | ${c.format} | isDeleted=${c.isDeleted}`
            );
         }
      }

      process.exit(1);
   }

   if (challenge.isDeleted) {
      throw new Error(
         `Challenge ${challenge.id} ("${challenge.title}") is marked as deleted.`
      );
   }

   return challenge;
}

async function resolveEffectiveMaxDailyStudySeconds(
   prisma: PrismaClient
): Promise<number> {
   const row = await prisma.yptCronSettings.findUnique({
      where: { id: "default" },
      select: { maxDailyStudySeconds: true },
   });

   const configured = row?.maxDailyStudySeconds;
   if (typeof configured === "number" && Number.isFinite(configured)) {
      return Math.min(SECONDS_PER_DAY, Math.max(3_600, Math.floor(configured)));
   }

   return MAX_DAILY_LOG_SECONDS;
}

function resolveTargetDateKeys(
   challengeStartAt: Date,
   challengeEndAt: Date,
   options: CliOptions
): { dateKeys: string[]; note: string | null } {
   const totalDays = calculateChallengeTotalDays(
      challengeStartAt,
      challengeEndAt
   );
   const dayOptions = getChallengeDayOptions(
      challengeStartAt,
      new Date(),
      totalDays
   );

   if (options.dateKey) {
      return { dateKeys: [options.dateKey], note: null };
   }

   if (options.dayNumber !== null) {
      const matched = dayOptions.find((d) => d.dayNumber === options.dayNumber);
      if (!matched) {
         throw new Error(
            `Day ${options.dayNumber} is outside challenge range (1..${totalDays}).`
         );
      }
      return { dateKeys: [matched.dateKey], note: null };
   }

   if (options.today) {
      const todayOpt = dayOptions.find((d) => d.isToday);
      if (!todayOpt) {
         throw new Error(
            `Today does not fall within challenge days (${dayOptions[0]?.dateKey ?? "?"} .. ${dayOptions[dayOptions.length - 1]?.dateKey ?? "?"}). Pass --date YYYY-MM-DD explicitly.`
         );
      }
      return { dateKeys: [todayOpt.dateKey], note: null };
   }

   if (options.yesterday) {
      const yesterdayOpt = dayOptions.find((d) => d.isYesterday);
      if (!yesterdayOpt) {
         throw new Error(
            `Yesterday does not fall within challenge days (${dayOptions[0]?.dateKey ?? "?"} .. ${dayOptions[dayOptions.length - 1]?.dateKey ?? "?"}). Pass --date YYYY-MM-DD explicitly.`
         );
      }
      return { dateKeys: [yesterdayOpt.dateKey], note: null };
   }

   const targetWeekday = options.weekday ?? "Tue";
   const matches = dayOptions.filter((d) => d.weekday === targetWeekday);
   if (matches.length === 0) {
      throw new Error(
         `No "${targetWeekday}" found inside challenge days (${dayOptions[0]?.dateKey ?? "?"} .. ${dayOptions[dayOptions.length - 1]?.dateKey ?? "?"}). Pass --date YYYY-MM-DD explicitly.`
      );
   }

   if (options.occurrence === "all") {
      return {
         dateKeys: matches.map((m) => m.dateKey),
         note: `Matched all ${matches.length} "${targetWeekday}" days in challenge.`,
      };
   }

   if (options.occurrence === "first") {
      return {
         dateKeys: [matches[0].dateKey],
         note:
            options.weekday === null
               ? `Defaulted to --weekday Tue (${matches[0].dateKey}); pass --date / --day / --today / --yesterday to override.`
               : null,
      };
   }

   const nonFuture = matches.filter((m) => !m.isFuture);
   const chosen =
      nonFuture.length > 0 ? nonFuture[nonFuture.length - 1] : matches[0];
   const noteParts: string[] = [];
   if (options.weekday === null) {
      noteParts.push(
         `Defaulted to --weekday Tue (${chosen.dateKey}); pass --date / --day / --today / --yesterday to override.`
      );
   }
   if (matches.length > 1) {
      noteParts.push(
         `Found ${matches.length} "${targetWeekday}" days (${matches.map((m) => m.dateKey).join(", ")}); selected ${chosen.dateKey}.`
      );
   }

   return {
      dateKeys: [chosen.dateKey],
      note: noteParts.length > 0 ? noteParts.join(" ") : null,
   };
}

async function main() {
   const options = parseArgs(process.argv.slice(2));

   if (options.help) {
      printUsage();
      return;
   }

   if (
      !options.dbUrl?.trim() &&
      !process.env.DATABASE_URL?.trim() &&
      !process.env.DIRECT_URL?.trim()
   ) {
      console.error(
         "Missing DATABASE_URL or DIRECT_URL. Run with --env-file=.env, export DATABASE_URL, or pass --db-url."
      );
      process.exit(1);
   }

   if (options.withdraw && options.reenroll) {
      throw new Error("Cannot combine --withdraw and --reenroll.");
   }
   if (options.markLeave && options.clearLog) {
      throw new Error("Cannot combine --mark-leave and --clear-log.");
   }

   const prisma = createPrismaClient(options.dbUrl);
   const log = (...args: unknown[]) => {
      if (!options.json) {
         console.log(...args);
      }
   };

   try {
      log(`DB target: ${getSafeDbTarget(options.dbUrl)}`);

      if (options.listChallenges) {
         const challenges = await prisma.challenge.findMany({
            orderBy: { createdAt: "desc" },
            take: 15,
            select: {
               id: true,
               title: true,
               format: true,
               startAt: true,
               endAt: true,
               isDeleted: true,
               resultsLockedAt: true,
               _count: { select: { participants: true, teams: true } },
            },
         });
         if (options.json) {
            console.log(JSON.stringify({ challenges }, null, 2));
         } else {
            console.log(`\nRecent challenges (${challenges.length}):`);
            for (const c of challenges) {
               const locked = c.resultsLockedAt ? " [LOCKED]" : "";
               const deleted = c.isDeleted ? " [DELETED]" : "";
               console.log(
                  `  - ${c.id} | "${c.title}" | ${c.format} | ${c.startAt.toISOString().slice(0, 10)}..${c.endAt.toISOString().slice(0, 10)} | teams=${c._count.teams} participants=${c._count.participants}${locked}${deleted}`
               );
            }
         }
         return;
      }

      const challenge = await resolveChallenge(prisma, options);

      if (options.listTeams) {
         if (options.json) {
            console.log(
               JSON.stringify(
                  {
                     challengeId: challenge.id,
                     title: challenge.title,
                     format: challenge.format,
                     teams: challenge.teams.map((t) => ({
                        id: t.id,
                        name: t.name,
                        maxMembers: t.maxMembers,
                        activeParticipants: t._count.participants,
                     })),
                  },
                  null,
                  2
               )
            );
         } else {
            console.log(
               `\nTeams for "${challenge.title}" (${challenge.id}, format=${challenge.format}):`
            );
            if (challenge.teams.length === 0) {
               console.log("  (no active teams)");
            } else {
               for (const team of challenge.teams) {
                  const cap = team.maxMembers ? `/${team.maxMembers}` : "";
                  console.log(
                     `  - ${team.id} | ${team.name} [${team._count.participants}${cap} active]`
                  );
               }
            }
         }
         return;
      }

      const user = await resolveUser(prisma, options);
      const existingParticipant = await prisma.challengeParticipant.findUnique({
         where: {
            challengeId_userId: {
               challengeId: challenge.id,
               userId: user.id,
            },
         },
         include: {
            dailyStudyLogs: {
               orderBy: { logDate: "asc" },
            },
         },
      });

      log(
         `User:      ${user.displayName ?? user.username} (${user.id}, discordId=${user.discordId ?? "none"}, role=${user.role})`
      );
      log(
         `Challenge: ${challenge.title} (${challenge.id}, format=${challenge.format}, locked=${challenge.resultsLockedAt ? "yes" : "no"})`
      );

      if (challenge.teams.length > 0) {
         log("Available teams:");
         for (const team of challenge.teams) {
            const cap = team.maxMembers ? `/${team.maxMembers}` : "";
            log(
               `  - ${team.name} (${team.id}) [${team._count.participants}${cap} active]`
            );
         }
      }

      const totalDays = calculateChallengeTotalDays(
         challenge.startAt,
         challenge.endAt
      );
      const dayOptions = getChallengeDayOptions(
         challenge.startAt,
         new Date(),
         totalDays
      );
      const logsByDateKey = new Map(
         (existingParticipant?.dailyStudyLogs ?? []).map((logRow) => [
            logRow.logDate.toISOString().slice(0, 10),
            logRow,
         ])
      );

      if (options.inspect || options.verbose) {
         if (options.json && options.inspect) {
            console.log(
               JSON.stringify(
                  {
                     user,
                     challenge: {
                        id: challenge.id,
                        title: challenge.title,
                        format: challenge.format,
                        startAt: challenge.startAt,
                        endAt: challenge.endAt,
                        resultsLockedAt: challenge.resultsLockedAt,
                        teams: challenge.teams.map((t) => ({
                           id: t.id,
                           name: t.name,
                           maxMembers: t.maxMembers,
                           activeParticipants: t._count.participants,
                        })),
                     },
                     participant: existingParticipant,
                     days: dayOptions.map((opt) => ({
                        ...opt,
                        log: logsByDateKey.get(opt.dateKey) ?? null,
                     })),
                  },
                  null,
                  2
               )
            );
            return;
         }

         if (existingParticipant) {
            log("\nCurrent ChallengeParticipant:", {
               id: existingParticipant.id,
               teamId: existingParticipant.teamId,
               targetSeconds: existingParticipant.targetSeconds,
               targetClock: formatSecondsToClock(
                  existingParticipant.targetSeconds
               ),
               plannedLeaveDays: existingParticipant.plannedLeaveDays,
               usedLeaveDays: existingParticipant.usedLeaveDays,
               status: existingParticipant.status,
               isWithdrawn: existingParticipant.isWithdrawn,
               isWrappedSeen: existingParticipant.isWrappedSeen,
               isFeedbackFilled: existingParticipant.isFeedbackFilled,
               enrolledAt: existingParticipant.enrolledAt.toISOString(),
            });
         } else {
            log("\nCurrent ChallengeParticipant: (not enrolled)");
         }

         log("\nChallenge days & logs:");
         for (const opt of dayOptions) {
            const logRow = logsByDateKey.get(opt.dateKey);
            const summary = logRow
               ? `${formatSecondsToClock(logRow.durationSeconds)} (${logRow.durationSeconds}s, source=${logRow.source}${logRow.isLeave ? ", LEAVE" : ""}${logRow.isOverride ? ", OVERRIDE" : ""})`
               : "00:00:00 (no log)";
            log(
               `  - Day ${opt.dayNumber} (${opt.weekday}) ${opt.dateKey}: ${summary}`
            );
         }
      }

      if (options.inspect) {
         return;
      }

      // Step 1: Resolve Participant enrollment / update
      let participantAction:
         "skip" | "unchanged" | "create" | "update" | "reenroll" | "withdraw" =
         "unchanged";

      const hasParticipantMutationFlags =
         options.teamProvided ||
         options.targetSeconds !== null ||
         options.plannedLeaveDays !== null ||
         options.usedLeaveDays !== null ||
         options.participantStatus !== null ||
         options.isWrappedSeen !== null ||
         options.isFeedbackFilled !== null;

      if (options.skipEnroll) {
         if (!existingParticipant) {
            throw new Error(
               `--skip-enroll set, but ChallengeParticipant does not exist for user=${user.id} and challenge=${challenge.id}.`
            );
         }
         participantAction = "skip";
      } else if (!existingParticipant) {
         if (options.withdraw) {
            throw new Error(
               "Cannot --withdraw: user is not enrolled in this challenge."
            );
         }
         participantAction = "create";
      } else if (options.withdraw) {
         participantAction = existingParticipant.isWithdrawn
            ? "unchanged"
            : "withdraw";
      } else if (existingParticipant.isWithdrawn) {
         if (!options.reenroll) {
            throw new Error(
               `Participant ${existingParticipant.id} exists but is withdrawn (${existingParticipant.withdrawalAt?.toISOString() ?? "unknown"}). Pass --reenroll to restore.`
            );
         }
         participantAction = "reenroll";
      } else if (options.updateExisting) {
         participantAction = "update";
      } else if (hasParticipantMutationFlags) {
         log(
            `\nNote: Participant ${existingParticipant.id} is already active; participant fields were left unchanged. Pass --update-existing to overwrite them.`
         );
      }

      // Validate the effective destination team once the participant action is known.
      // A withdrawn participant does not free a slot unless they are re-added as
      // an active member; the same team ID alone must not bypass capacity.
      const effectiveTeamId = options.teamProvided
         ? options.teamId
         : (existingParticipant?.teamId ?? null);

      if (
         effectiveTeamId &&
         (participantAction === "create" ||
            participantAction === "update" ||
            participantAction === "reenroll")
      ) {
         const targetTeam = challenge.teams.find(
            (t) => t.id === effectiveTeamId
         );
         if (!targetTeam) {
            throw new Error(
               `Team "${effectiveTeamId}" does not exist or is deleted in challenge "${challenge.id}".`
            );
         }

         const alreadyCountsAsActiveMember =
            Boolean(existingParticipant) &&
            !existingParticipant!.isWithdrawn &&
            existingParticipant!.teamId === targetTeam.id;

         if (
            !alreadyCountsAsActiveMember &&
            challenge.format !== "SOLOS" &&
            targetTeam.maxMembers &&
            targetTeam._count.participants >= targetTeam.maxMembers
         ) {
            throw new Error(
               `Team "${targetTeam.name}" is full (max ${targetTeam.maxMembers} members).`
            );
         }
      }

      const participantPayload = {
         teamId: options.teamProvided
            ? options.teamId
            : (existingParticipant?.teamId ?? null),
         targetSeconds:
            options.targetSeconds ?? existingParticipant?.targetSeconds ?? 0,
         plannedLeaveDays:
            options.plannedLeaveDays ??
            existingParticipant?.plannedLeaveDays ??
            0,
         usedLeaveDays:
            options.usedLeaveDays ?? existingParticipant?.usedLeaveDays ?? 0,
         status:
            options.participantStatus ??
            existingParticipant?.status ??
            "NORMAL",
         isWrappedSeen:
            options.isWrappedSeen ??
            existingParticipant?.isWrappedSeen ??
            false,
         isFeedbackFilled:
            options.isFeedbackFilled ??
            existingParticipant?.isFeedbackFilled ??
            false,
      };

      log(`\nParticipant action: ${participantAction}`);
      if (
         participantAction === "create" ||
         participantAction === "update" ||
         participantAction === "reenroll"
      ) {
         log("  Target state:", {
            ...participantPayload,
            targetClock: formatSecondsToClock(participantPayload.targetSeconds),
         });
      }

      // Step 2: Plan Study Log updates (if requested)
      const deltaSeconds = resolveDeltaSeconds(options);
      const effectiveMaxDailyStudySeconds = options.hasStudyOp
         ? await resolveEffectiveMaxDailyStudySeconds(prisma)
         : MAX_DAILY_LOG_SECONDS;
      const maxSingleDaySeconds = options.allowOverMax
         ? SECONDS_PER_DAY
         : effectiveMaxDailyStudySeconds;

      interface PlannedLogOp {
         dateKey: string;
         kind: "clear" | "leave" | "upsert";
         previousSeconds: number;
         nextSeconds: number;
      }

      const plannedLogOps: PlannedLogOp[] = [];
      let dateResolutionNote: string | null = null;

      if (options.hasStudyOp) {
         if (challenge.resultsLockedAt != null && !options.allowLocked) {
            throw new Error(
               `Challenge ${challenge.id} results are locked (${challenge.resultsLockedAt.toISOString()}). Pass --allow-locked to force.`
            );
         }
         if (
            participantAction === "withdraw" ||
            (existingParticipant?.isWithdrawn &&
               participantAction !== "reenroll")
         ) {
            throw new Error(
               "Cannot apply study log operation to a withdrawn participant."
            );
         }
         if (
            deltaSeconds !== null &&
            deltaSeconds <= 0 &&
            !options.markLeave &&
            !options.clearLog &&
            options.mode === "add"
         ) {
            throw new Error(
               `Duration in "add" mode must be > 0 seconds, got ${deltaSeconds}s.`
            );
         }

         const resolved = resolveTargetDateKeys(
            challenge.startAt,
            challenge.endAt,
            options
         );
         dateResolutionNote = resolved.note;

         for (const dateKey of resolved.dateKeys) {
            const existingLog = logsByDateKey.get(dateKey) ?? null;
            const prevSec = existingLog?.durationSeconds ?? 0;

            if (options.clearLog) {
               plannedLogOps.push({
                  dateKey,
                  kind: "clear",
                  previousSeconds: prevSec,
                  nextSeconds: 0,
               });
            } else if (options.markLeave) {
               plannedLogOps.push({
                  dateKey,
                  kind: "leave",
                  previousSeconds: prevSec,
                  nextSeconds: 0,
               });
            } else {
               const delta = deltaSeconds ?? 0;
               const nextSec = options.mode === "add" ? prevSec + delta : delta;
               if (nextSec > maxSingleDaySeconds) {
                  throw new Error(
                     `Resulting duration ${formatSecondsToClock(nextSec)} (${nextSec}s) on ${dateKey} exceeds cap ${formatSecondsToClock(maxSingleDaySeconds)}.`
                  );
               }
               plannedLogOps.push({
                  dateKey,
                  kind: "upsert",
                  previousSeconds: prevSec,
                  nextSeconds: nextSec,
               });
            }
         }

         if (dateResolutionNote) {
            log(`\nDate note: ${dateResolutionNote}`);
         }
         log("Planned study log operations:");
         for (const op of plannedLogOps) {
            log(
               `  - ${op.dateKey} [${op.kind}${op.kind === "upsert" ? ` / ${options.mode}` : ""}]: ${formatSecondsToClock(op.previousSeconds)} -> ${formatSecondsToClock(op.nextSeconds)} (${op.nextSeconds}s)`
            );
         }
      }

      if (options.dryRun) {
         log("\nDry run complete. No database changes made.");
         if (options.json) {
            console.log(
               JSON.stringify(
                  {
                     dryRun: true,
                     userId: user.id,
                     challengeId: challenge.id,
                     participantAction,
                     participantPayload,
                     plannedLogOps,
                  },
                  null,
                  2
               )
            );
         }
         return;
      }

      // Execute changes atomically inside a transaction. Serializable isolation
      // prevents concurrent `--mode add` runs from losing each other's deltas,
      // and the row locks serialise the results-lock check and team admissions.
      const result = await prisma.$transaction(
         async (tx) => {
            await tx.$queryRaw`SELECT "id" FROM "Challenge" WHERE "id" = ${challenge.id} FOR UPDATE`;

            const lockedChallenge = await tx.challenge.findUniqueOrThrow({
               where: { id: challenge.id },
               select: { resultsLockedAt: true },
            });
            if (
               lockedChallenge.resultsLockedAt != null &&
               !options.allowLocked
            ) {
               throw new Error(
                  `Challenge ${challenge.id} results were locked before this write. Pass --allow-locked to force.`
               );
            }

            let participant = existingParticipant;

            if (participant) {
               await tx.$queryRaw`SELECT "id" FROM "ChallengeParticipant" WHERE "id" = ${participant.id} FOR UPDATE`;
               participant = await tx.challengeParticipant.findUniqueOrThrow({
                  where: { id: participant.id },
                  include: {
                     dailyStudyLogs: { orderBy: { logDate: "asc" } },
                  },
               });
            }

            // Re-check capacity inside the transaction under a team row lock so two
            // concurrent runs cannot both consume the last free slot.
            const destinationTeamId =
               participantAction === "create" ||
               participantAction === "update" ||
               participantAction === "reenroll"
                  ? options.teamProvided
                     ? options.teamId
                     : (participant?.teamId ?? null)
                  : null;

            if (destinationTeamId && challenge.format !== "SOLOS") {
               await tx.$queryRaw`SELECT "id" FROM "Team" WHERE "id" = ${destinationTeamId} FOR UPDATE`;

               const team = await tx.team.findUnique({
                  where: { id: destinationTeamId },
                  select: {
                     name: true,
                     maxMembers: true,
                     isDeleted: true,
                     _count: {
                        select: {
                           participants: {
                              where: { isWithdrawn: false },
                           },
                        },
                     },
                  },
               });

               if (!team || team.isDeleted) {
                  throw new Error(
                     `Team "${destinationTeamId}" does not exist or is deleted in challenge "${challenge.id}".`
                  );
               }

               const alreadyCountsAsActiveMember =
                  Boolean(participant) &&
                  !participant!.isWithdrawn &&
                  participant!.teamId === destinationTeamId;

               if (
                  !alreadyCountsAsActiveMember &&
                  team.maxMembers &&
                  team._count.participants >= team.maxMembers
               ) {
                  throw new Error(
                     `Team "${team.name}" is full (max ${team.maxMembers} members).`
                  );
               }
            }

            if (participantAction === "create") {
               participant = await tx.challengeParticipant.create({
                  data: {
                     challengeId: challenge.id,
                     userId: user.id,
                     teamId: participantPayload.teamId,
                     targetSeconds: participantPayload.targetSeconds,
                     plannedLeaveDays: participantPayload.plannedLeaveDays,
                     usedLeaveDays: participantPayload.usedLeaveDays,
                     status: participantPayload.status,
                     isWrappedSeen: participantPayload.isWrappedSeen,
                     isFeedbackFilled: participantPayload.isFeedbackFilled,
                  },
                  include: {
                     dailyStudyLogs: { orderBy: { logDate: "asc" } },
                  },
               });
            } else if (participantAction === "reenroll" && participant) {
               participant = await tx.challengeParticipant.update({
                  where: { id: participant.id },
                  data: {
                     teamId: participantPayload.teamId,
                     targetSeconds:
                        options.targetSeconds ?? participant.targetSeconds,
                     plannedLeaveDays:
                        options.plannedLeaveDays ??
                        participant.plannedLeaveDays,
                     usedLeaveDays:
                        options.usedLeaveDays ?? participant.usedLeaveDays,
                     status: options.participantStatus ?? "NORMAL",
                     isWithdrawn: false,
                     withdrawalAt: null,
                     enrolledAt: new Date(),
                  },
                  include: {
                     dailyStudyLogs: { orderBy: { logDate: "asc" } },
                  },
               });
            } else if (participantAction === "update" && participant) {
               participant = await tx.challengeParticipant.update({
                  where: { id: participant.id },
                  data: {
                     ...(options.teamProvided
                        ? { teamId: options.teamId }
                        : {}),
                     ...(options.targetSeconds !== null
                        ? { targetSeconds: options.targetSeconds }
                        : {}),
                     ...(options.plannedLeaveDays !== null
                        ? { plannedLeaveDays: options.plannedLeaveDays }
                        : {}),
                     ...(options.usedLeaveDays !== null
                        ? { usedLeaveDays: options.usedLeaveDays }
                        : {}),
                     ...(options.participantStatus !== null
                        ? { status: options.participantStatus }
                        : {}),
                     ...(options.isWrappedSeen !== null
                        ? { isWrappedSeen: options.isWrappedSeen }
                        : {}),
                     ...(options.isFeedbackFilled !== null
                        ? { isFeedbackFilled: options.isFeedbackFilled }
                        : {}),
                  },
                  include: {
                     dailyStudyLogs: { orderBy: { logDate: "asc" } },
                  },
               });
            } else if (participantAction === "withdraw" && participant) {
               participant = await tx.challengeParticipant.update({
                  where: { id: participant.id },
                  data: {
                     isWithdrawn: true,
                     withdrawalAt: new Date(),
                  },
                  include: {
                     dailyStudyLogs: { orderBy: { logDate: "asc" } },
                  },
               });
            }

            if (!participant) {
               throw new Error("Participant state unexpectedly missing.");
            }

            const savedLogs = [];
            for (const op of plannedLogOps) {
               const logDate = toUtcDateOnly(op.dateKey);
               const freshExisting = await tx.dailyStudyLog.findUnique({
                  where: {
                     participantId_logDate: {
                        participantId: participant.id,
                        logDate,
                     },
                  },
               });

               if (op.kind === "clear") {
                  if (freshExisting) {
                     if (freshExisting.isLeave) {
                        const decremented = assertLeaveAllowance({
                           plannedLeaveDays: participant.plannedLeaveDays,
                           usedLeaveDays: participant.usedLeaveDays,
                           isExistingLogLeave: true,
                           isLeave: false,
                        });
                        if (decremented !== participant.usedLeaveDays) {
                           participant = await tx.challengeParticipant.update({
                              where: { id: participant.id },
                              data: { usedLeaveDays: decremented },
                              include: {
                                 dailyStudyLogs: {
                                    orderBy: { logDate: "asc" },
                                 },
                              },
                           });
                        }
                     }
                     await tx.dailyStudyLog.delete({
                        where: { id: freshExisting.id },
                     });
                  }
                  savedLogs.push({
                     dateKey: op.dateKey,
                     action: freshExisting ? "deleted" : "not_found",
                  });
                  continue;
               }

               const isLeave = op.kind === "leave";
               const nextUsedLeaveDays = assertLeaveAllowance({
                  plannedLeaveDays: participant.plannedLeaveDays,
                  usedLeaveDays: participant.usedLeaveDays,
                  isExistingLogLeave: Boolean(freshExisting?.isLeave),
                  isLeave,
               });
               if (nextUsedLeaveDays !== participant.usedLeaveDays) {
                  participant = await tx.challengeParticipant.update({
                     where: { id: participant.id },
                     data: { usedLeaveDays: nextUsedLeaveDays },
                     include: {
                        dailyStudyLogs: { orderBy: { logDate: "asc" } },
                     },
                  });
               }

               const finalSeconds = isLeave
                  ? 0
                  : options.mode === "add"
                    ? (freshExisting?.durationSeconds ?? 0) +
                      (deltaSeconds ?? 0)
                    : (deltaSeconds ?? 0);

               if (finalSeconds > maxSingleDaySeconds) {
                  throw new Error(
                     `Resulting duration ${formatSecondsToClock(finalSeconds)} on ${op.dateKey} exceeds cap.`
                  );
               }

               const saved = await tx.dailyStudyLog.upsert({
                  where: {
                     participantId_logDate: {
                        participantId: participant.id,
                        logDate,
                     },
                  },
                  create: {
                     participantId: participant.id,
                     logDate,
                     durationSeconds: finalSeconds,
                     isLeave,
                     status: options.logStatus,
                     source: options.source,
                     isOverride: options.isOverride,
                     overrideById: options.isOverride
                        ? (options.overrideById ?? null)
                        : null,
                     overrideReason: options.isOverride
                        ? (options.overrideReason ?? null)
                        : null,
                     ...(options.yptSubject
                        ? { yptSubject: options.yptSubject }
                        : {}),
                     ...(options.externalActivityId
                        ? { externalActivityId: options.externalActivityId }
                        : {}),
                  },
                  update: {
                     durationSeconds: finalSeconds,
                     isLeave,
                     status: options.logStatus,
                     source: options.source,
                     isOverride: options.isOverride,
                     overrideById: options.isOverride
                        ? (options.overrideById ?? null)
                        : null,
                     overrideReason: options.isOverride
                        ? (options.overrideReason ?? null)
                        : null,
                     ...(options.yptSubject !== null
                        ? { yptSubject: options.yptSubject }
                        : {}),
                     ...(options.externalActivityId !== null
                        ? { externalActivityId: options.externalActivityId }
                        : {}),
                  },
               });

               savedLogs.push({
                  id: saved.id,
                  dateKey: saved.logDate.toISOString().slice(0, 10),
                  durationSeconds: saved.durationSeconds,
                  durationClock: formatSecondsToClock(saved.durationSeconds),
                  durationHuman: formatSecondsToHuman(saved.durationSeconds),
                  isLeave: saved.isLeave,
                  isOverride: saved.isOverride,
                  source: saved.source,
               });
            }

            return { participant, savedLogs };
         },
         { isolationLevel: "Serializable" }
      );

      const summary = {
         participant: {
            id: result.participant.id,
            challengeId: result.participant.challengeId,
            userId: result.participant.userId,
            teamId: result.participant.teamId,
            targetSeconds: result.participant.targetSeconds,
            targetClock: formatSecondsToClock(result.participant.targetSeconds),
            plannedLeaveDays: result.participant.plannedLeaveDays,
            usedLeaveDays: result.participant.usedLeaveDays,
            status: result.participant.status,
            isWithdrawn: result.participant.isWithdrawn,
         },
         studyLogs: result.savedLogs,
      };

      if (options.json) {
         console.log(JSON.stringify(summary, null, 2));
      } else {
         console.log("\nDone.");
         console.log("Participant:", summary.participant);
         if (summary.studyLogs.length > 0) {
            console.log("Study Logs:", summary.studyLogs);
         }
      }
   } finally {
      await prisma.$disconnect();
   }
}

main().catch((error) => {
   console.error("Script failed:", error);
   process.exit(1);
});
