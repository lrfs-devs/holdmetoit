import { Prisma } from "@prisma/client";
import { prisma } from "@/core/db";
import { getServerEnv } from "@/core/env/server";
import { createLogger, logEvents } from "@/core/observability/logger";
import { recordAuditEvent } from "@/features/audit/data/audit-log.repository";
import type { AuditEventType } from "@/features/audit/domain/audit-log";
import {
   resolveYptSettings,
   type RawYptSettingsRow,
} from "../domain/ypt-settings.domain";
import type { UpdateYptSettingsInput } from "../domain/ypt-settings.schema";
import {
   YPT_SETTING_FIELDS,
   type EffectiveYptSettings,
   type YptSettingField,
   type YptSettingsAuditLogEntry,
   type YptSettingsViewModel,
} from "../domain/ypt-settings.types";

const logger = createLogger("ypt-settings.repository");

export const YPT_CRON_SETTINGS_ID = "default";
const SETTINGS_CACHE_TTL_MS = 15_000;
const MAX_SERIALIZATION_RETRIES = 3;

let cachedRow: RawYptSettingsRow | null | undefined = undefined;
let cachedAt = 0;
let inflightRow: Promise<RawYptSettingsRow | null> | null = null;
let cacheGeneration = 0;

function isSerializationConflict(error: unknown): boolean {
   return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2034"
   );
}

export interface SettingsActor {
   id: string;
   username: string;
   displayName?: string | null;
}

/**
 * Clears the in-process YptCronSettings cache.
 */
export function resetYptSettingsCache(): void {
   cacheGeneration += 1;
   cachedRow = undefined;
   cachedAt = 0;
   inflightRow = null;
}

async function fetchSettingsRowSafe(
   forceRefresh = false
): Promise<RawYptSettingsRow | null> {
   const isTestEnv = process.env.NODE_ENV === "test";
   const now = Date.now();

   if (
      !isTestEnv &&
      !forceRefresh &&
      cachedRow !== undefined &&
      now - cachedAt < SETTINGS_CACHE_TTL_MS
   ) {
      return cachedRow;
   }

   if (!isTestEnv && !forceRefresh && inflightRow) {
      return inflightRow;
   }

   const load = async (): Promise<RawYptSettingsRow | null> => {
      try {
         const delegate = (
            prisma as unknown as {
               yptCronSettings?: {
                  findUnique?: (
                     args: unknown
                  ) => Promise<RawYptSettingsRow | null>;
               };
            }
         )?.yptCronSettings;

         if (typeof delegate?.findUnique !== "function") {
            return null;
         }

         return await delegate.findUnique({
            where: { id: YPT_CRON_SETTINGS_ID },
         });
      } catch (error) {
         logger.warn(logEvents.appError, {
            context: {
               action: "fetchSettingsRowSafe",
               reason: "Falling back to env/default settings",
            },
            error,
         });
         return null;
      }
   };

   if (isTestEnv) {
      return load();
   }

   const generation = cacheGeneration;

   inflightRow = load()
      .then((row) => {
         if (generation === cacheGeneration) {
            cachedRow = row;
            cachedAt = Date.now();
         }
         return row;
      })
      .finally(() => {
         inflightRow = null;
      });

   return inflightRow;
}

/**
 * Returns effective settings merged from DB override -> server env -> defaults.
 */
export async function getEffectiveYptSettings(options?: {
   forceRefresh?: boolean;
}): Promise<EffectiveYptSettings> {
   const row = await fetchSettingsRowSafe(Boolean(options?.forceRefresh));
   const env = getServerEnv();
   return resolveYptSettings(row, { YPT_GROUP_IDS: env.YPT_GROUP_IDS })
      .effective;
}

/**
 * Strict settings read for settlement paths. A missing row still inherits
 * env/defaults, but a failed query propagates so the caller's transaction
 * rolls back instead of settling under a silently-wrong cap.
 */
export async function getEffectiveYptSettingsStrict(
   client: Prisma.TransactionClient
): Promise<EffectiveYptSettings> {
   const row = await client.yptCronSettings.findUnique({
      where: { id: YPT_CRON_SETTINGS_ID },
   });
   const env = getServerEnv();
   return resolveYptSettings(row, { YPT_GROUP_IDS: env.YPT_GROUP_IDS })
      .effective;
}

/**
 * Returns the full DevBoard view model including overrides, fallbacks, and sources.
 */
export async function getYptSettingsViewModel(): Promise<YptSettingsViewModel> {
   const generation = cacheGeneration;

   const row = await prisma.yptCronSettings.findUnique({
      where: { id: YPT_CRON_SETTINGS_ID },
      include: {
         updatedBy: {
            select: {
               id: true,
               username: true,
               displayName: true,
            },
         },
      },
   });

   if (generation === cacheGeneration) {
      cachedRow = row;
      cachedAt = Date.now();
   }

   const env = getServerEnv();
   const resolved = resolveYptSettings(row, {
      YPT_GROUP_IDS: env.YPT_GROUP_IDS,
   });

   return {
      ...resolved,
      updatedAt: row?.updatedAt ? row.updatedAt.toISOString() : null,
      updatedBy: row?.updatedBy ?? null,
   };
}

/**
 * Updates DB-backed YPT cron settings overrides inside a transaction with AuditLog.
 */
export async function updateYptCronSettings(
   input: UpdateYptSettingsInput,
   actor: SettingsActor,
   auditReason?: string,
   actionType: AuditEventType = "YPT_SETTINGS_UPDATED"
): Promise<YptSettingsViewModel> {
   for (let attempt = 0; attempt < MAX_SERIALIZATION_RETRIES; attempt += 1) {
      try {
         await prisma.$transaction(
            async (tx) => {
               const existing = await tx.yptCronSettings.findUnique({
                  where: { id: YPT_CRON_SETTINGS_ID },
               });

               const merged = resolveYptSettings(
                  {
                     ...existing,
                     ...input,
                  },
                  { YPT_GROUP_IDS: getServerEnv().YPT_GROUP_IDS }
               );

               const nextCounted =
                  input.maxCountedDailyStudySeconds !== undefined
                     ? input.maxCountedDailyStudySeconds
                     : (existing?.maxCountedDailyStudySeconds ?? null);
               const nextRawMax =
                  input.maxDailyStudySeconds !== undefined
                     ? input.maxDailyStudySeconds
                     : (existing?.maxDailyStudySeconds ?? null);

               const effectiveCounted =
                  nextCounted ?? merged.fallbacks.maxCountedDailyStudySeconds;
               const effectiveRawMax =
                  nextRawMax ?? merged.fallbacks.maxDailyStudySeconds;

               if (effectiveCounted > effectiveRawMax) {
                  throw new Error(
                     "Daily leaderboard limit cannot exceed the full daily max log limit."
                  );
               }

               const nextMinTarget =
                  input.minWeeklyTargetSeconds !== undefined
                     ? input.minWeeklyTargetSeconds
                     : (existing?.minWeeklyTargetSeconds ?? null);
               const nextMaxTarget =
                  input.maxWeeklyTargetSeconds !== undefined
                     ? input.maxWeeklyTargetSeconds
                     : (existing?.maxWeeklyTargetSeconds ?? null);

               const effectiveMinTarget =
                  nextMinTarget ?? merged.fallbacks.minWeeklyTargetSeconds;
               const effectiveMaxTarget =
                  nextMaxTarget ?? merged.fallbacks.maxWeeklyTargetSeconds;

               if (effectiveMinTarget > effectiveMaxTarget) {
                  throw new Error(
                     "Minimum weekly target cannot exceed maximum weekly target."
                  );
               }

               const data: Record<string, unknown> = {
                  updatedById: actor.id,
               };

               if (input.ingestEnabled !== undefined) {
                  data.ingestEnabled = input.ingestEnabled;
               }
               if (input.yptGroupIds !== undefined) {
                  data.yptGroupIds =
                     input.yptGroupIds === null
                        ? Prisma.DbNull
                        : input.yptGroupIds;
               }
               if (input.pollIntervalSeconds !== undefined) {
                  data.pollIntervalSeconds = input.pollIntervalSeconds;
               }
               if (input.maxCountedDailyStudySeconds !== undefined) {
                  data.maxCountedDailyStudySeconds =
                     input.maxCountedDailyStudySeconds;
               }
               if (input.maxDailyStudySeconds !== undefined) {
                  data.maxDailyStudySeconds = input.maxDailyStudySeconds;
               }
               if (input.maxContinuousSessionSeconds !== undefined) {
                  data.maxContinuousSessionSeconds =
                     input.maxContinuousSessionSeconds;
               }
               if (input.cronLogRetentionDays !== undefined) {
                  data.cronLogRetentionDays = input.cronLogRetentionDays;
               }
               if (input.backupEnabled !== undefined) {
                  data.backupEnabled = input.backupEnabled;
               }
               if (input.backupCatchUpEnabled !== undefined) {
                  data.backupCatchUpEnabled = input.backupCatchUpEnabled;
               }
               if (input.backupCatchUpDelaySeconds !== undefined) {
                  data.backupCatchUpDelaySeconds =
                     input.backupCatchUpDelaySeconds;
               }
               if (input.backupRetentionDays !== undefined) {
                  data.backupRetentionDays = input.backupRetentionDays;
               }
               if (input.backupPrefix !== undefined) {
                  data.backupPrefix = input.backupPrefix;
               }
               if (input.coinSecondsPerCoin !== undefined) {
                  data.coinSecondsPerCoin = input.coinSecondsPerCoin;
               }
               if (input.minWeeklyTargetSeconds !== undefined) {
                  data.minWeeklyTargetSeconds = input.minWeeklyTargetSeconds;
               }
               if (input.maxWeeklyTargetSeconds !== undefined) {
                  data.maxWeeklyTargetSeconds = input.maxWeeklyTargetSeconds;
               }
               if (input.capChallengeHoursAtTarget !== undefined) {
                  data.capChallengeHoursAtTarget =
                     input.capChallengeHoursAtTarget;
               }
               if (input.enrollmentReminderLeadHours !== undefined) {
                  data.enrollmentReminderLeadHours =
                     input.enrollmentReminderLeadHours;
               }
               if (input.soloMinWeeklyHours !== undefined) {
                  data.soloMinWeeklyHours = input.soloMinWeeklyHours;
               }
               if (input.wrappedDisclosureAt !== undefined) {
                  data.wrappedDisclosureAt =
                     input.wrappedDisclosureAt === null
                        ? null
                        : new Date(input.wrappedDisclosureAt);
               }

               const saved = await tx.yptCronSettings.upsert({
                  where: { id: YPT_CRON_SETTINGS_ID },
                  create: {
                     id: YPT_CRON_SETTINGS_ID,
                     ...data,
                  },
                  update: data,
               });

               await recordAuditEvent(
                  {
                     actorId: actor.id,
                     actorUsername: actor.username,
                     actorDisplayName: actor.displayName ?? null,
                     actionType,
                     targetEntityId: YPT_CRON_SETTINGS_ID,
                     targetEntityType: "YPT_SETTINGS",
                     targetEntityName: "Platform Settings",
                     previousValue: existing ?? null,
                     newValue: saved,
                     auditReason:
                        auditReason ?? "Updated platform settings via DevBoard",
                  },
                  { transactionClient: tx }
               );
            },
            { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
         );
         break;
      } catch (error) {
         if (
            !isSerializationConflict(error) ||
            attempt === MAX_SERIALIZATION_RETRIES - 1
         ) {
            throw error;
         }
      }
   }

   resetYptSettingsCache();
   return getYptSettingsViewModel();
}

/**
 * Builds a single-field reset patch using an explicit allowlist so user-supplied
 * field names can never become arbitrary database column writes.
 */
function buildFieldResetPatch(field: YptSettingField): UpdateYptSettingsInput {
   switch (field) {
      case "ingestEnabled":
         return { ingestEnabled: null };
      case "yptGroupIds":
         return { yptGroupIds: null };
      case "pollIntervalSeconds":
         return { pollIntervalSeconds: null };
      case "maxCountedDailyStudySeconds":
         return { maxCountedDailyStudySeconds: null };
      case "maxDailyStudySeconds":
         return { maxDailyStudySeconds: null };
      case "maxContinuousSessionSeconds":
         return { maxContinuousSessionSeconds: null };
      case "cronLogRetentionDays":
         return { cronLogRetentionDays: null };
      case "backupEnabled":
         return { backupEnabled: null };
      case "backupCatchUpEnabled":
         return { backupCatchUpEnabled: null };
      case "backupCatchUpDelaySeconds":
         return { backupCatchUpDelaySeconds: null };
      case "backupRetentionDays":
         return { backupRetentionDays: null };
      case "backupPrefix":
         return { backupPrefix: null };
      case "coinSecondsPerCoin":
         return { coinSecondsPerCoin: null };
      case "minWeeklyTargetSeconds":
         return { minWeeklyTargetSeconds: null };
      case "maxWeeklyTargetSeconds":
         return { maxWeeklyTargetSeconds: null };
      case "capChallengeHoursAtTarget":
         return { capChallengeHoursAtTarget: null };
      case "enrollmentReminderLeadHours":
         return { enrollmentReminderLeadHours: null };
      case "soloMinWeeklyHours":
         return { soloMinWeeklyHours: null };
      case "wrappedDisclosureAt":
         return { wrappedDisclosureAt: null };
      default:
         throw new Error(`Unknown YPT setting field: ${String(field)}`);
   }
}

/**
 * Resets a single DB override column back to NULL (inheriting env / default).
 */
export async function resetYptSettingsField(
   field: YptSettingField,
   actor: SettingsActor
): Promise<YptSettingsViewModel> {
   return updateYptCronSettings(
      buildFieldResetPatch(field),
      actor,
      `Reset ${field} override to env/default`
   );
}

/**
 * Resets all DB override columns back to NULL (inheriting env / defaults).
 */
export async function resetAllYptSettings(
   actor: SettingsActor
): Promise<YptSettingsViewModel> {
   const resetPayload = Object.fromEntries(
      YPT_SETTING_FIELDS.map((field) => [field, null])
   ) as UpdateYptSettingsInput;

   return updateYptCronSettings(
      resetPayload,
      actor,
      "Reset all platform settings to env/defaults",
      "YPT_SETTINGS_RESET_ALL"
   );
}

/**
 * Appends a YPT group ID to the DB polled list (initializing from env if not yet overridden).
 */
export async function appendPolledYptGroupId(
   groupId: string,
   actor: SettingsActor
): Promise<YptSettingsViewModel> {
   const current = await getEffectiveYptSettings({ forceRefresh: true });

   // An empty polled scope means "every joined group". Turning it into an
   // explicit [newGroup] override would silently drop previously joined groups.
   if (current.yptGroupIds.length === 0) {
      return getYptSettingsViewModel();
   }

   const next = Array.from(new Set([...current.yptGroupIds, groupId.trim()]));

   return updateYptCronSettings(
      { yptGroupIds: next },
      actor,
      `Added joined YPT group ${groupId} to polled groups`
   );
}

/**
 * Lists immutable AuditLog entries for Platform Settings (YPT_SETTINGS) newest first.
 */
export async function listYptSettingsAuditLogs(
   limit = 50
): Promise<YptSettingsAuditLogEntry[]> {
   const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)));
   const rows = await prisma.auditLog.findMany({
      where: { targetEntityType: "YPT_SETTINGS" },
      orderBy: { createdAt: "desc" },
      take: safeLimit,
      include: {
         actor: {
            select: {
               displayName: true,
               username: true,
               image: true,
            },
         },
      },
   });

   return rows.map((row) => ({
      id: row.id,
      actionType: row.actionType,
      actorId: row.actorId,
      actorUsername: row.actorUsername,
      actorDisplayName: row.actor?.displayName ?? row.actorDisplayName,
      actorImage: row.actor?.image ?? row.actorImage,
      previousValue:
         row.previousValue &&
         typeof row.previousValue === "object" &&
         !Array.isArray(row.previousValue)
            ? (row.previousValue as Record<string, unknown>)
            : null,
      newValue:
         row.newValue &&
         typeof row.newValue === "object" &&
         !Array.isArray(row.newValue)
            ? (row.newValue as Record<string, unknown>)
            : null,
      auditReason: row.auditReason,
      createdAt: row.createdAt.toISOString(),
   }));
}
