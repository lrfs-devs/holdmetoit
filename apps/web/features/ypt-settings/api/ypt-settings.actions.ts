"use server";

import { revalidatePath } from "next/cache";
import { cacheTags, invalidateTags } from "@/core/cache";
import { prisma } from "@/core/db";
import { toClientError } from "@/core/errors";
import {
   DevAccessError,
   requireDevUser,
} from "@/features/auth/api/require-dev";
import { recordAuditEvent } from "@/features/audit/data/audit-log.repository";
import {
   getYptJoinedGroups,
   joinYptGroup,
   searchYptGroups,
} from "@/features/ypt/data/ypt-client.service";
import {
   getYptServiceClient,
   resetYptServiceRoster,
} from "@/features/ypt/data/ypt-service-account";
import {
   appendPolledYptGroupId,
   getYptSettingsViewModel,
   listYptSettingsAuditLogs,
   resetAllYptSettings,
   resetYptSettingsField,
   updateYptCronSettings,
} from "../data/ypt-settings.repository";
import {
   joinYptGroupSchema,
   resetYptSettingFieldSchema,
   searchYptGroupsSchema,
   updateYptSettingsSchema,
} from "../domain/ypt-settings.schema";
import type {
   YptJoinedGroupSummary,
   YptSearchGroupSummary,
   YptSettingsActionResult,
   YptSettingsAuditLogEntry,
   YptSettingsViewModel,
} from "../domain/ypt-settings.types";

const FORBIDDEN = {
   ok: false as const,
   code: "FORBIDDEN_NOT_DEV",
   message: "Developer permissions required.",
};

function isDevAccessError(error: unknown): boolean {
   return (
      error instanceof DevAccessError ||
      (error as { code?: string })?.code === "FORBIDDEN_NOT_DEV"
   );
}

function revalidateSettingsConsumers(): void {
   try {
      revalidatePath("/");
      revalidatePath("/devboard");
      revalidatePath("/leaderboard");
      revalidatePath("/challenges");
      revalidatePath("/wallet");
   } catch {
      // Ignore outside Next.js request context (e.g. Vitest)
   }
}

async function invalidateAllChallengeScoreboards(): Promise<void> {
   try {
      const delegate = (
         prisma as unknown as {
            challenge?: {
               findMany?: (args: unknown) => Promise<Array<{ id: string }>>;
            };
         }
      )?.challenge;
      if (typeof delegate?.findMany !== "function") {
         return;
      }

      const challenges = await delegate.findMany({
         where: { isDeleted: false },
         select: { id: true },
      });
      if (challenges.length > 0) {
         invalidateTags(
            challenges.map((c) => cacheTags.challengeScoreboard(c.id))
         );
      }
   } catch {
      // Best-effort cache invalidation (safe in test / partial-mock contexts)
   }
}

export async function getYptSettingsAction(): Promise<
   YptSettingsActionResult<YptSettingsViewModel>
> {
   try {
      await requireDevUser();
      const viewModel = await getYptSettingsViewModel();
      return { ok: true, data: viewModel };
   } catch (error) {
      if (isDevAccessError(error)) return FORBIDDEN;

      const clientError = toClientError(error, {
         scope: "ypt_settings.get",
         defaultCode: "FETCH_YPT_SETTINGS_FAILED",
         defaultMessage: "Failed to load YPT settings.",
      });
      return {
         ok: false,
         code: clientError.code,
         message: clientError.message,
      };
   }
}

export async function updateYptSettingsAction(
   input: unknown
): Promise<YptSettingsActionResult<YptSettingsViewModel>> {
   try {
      const devUser = await requireDevUser();

      const parsed = updateYptSettingsSchema.safeParse(input);
      if (!parsed.success) {
         return {
            ok: false,
            code: "INVALID_INPUT",
            message:
               parsed.error.issues[0]?.message ??
               "Invalid YPT settings payload.",
         };
      }

      const updated = await updateYptCronSettings(parsed.data, {
         id: devUser.id,
         username: devUser.username,
         displayName: devUser.displayName,
      });

      if (parsed.data.yptGroupIds !== undefined) {
         resetYptServiceRoster();
      }
      if (
         parsed.data.maxCountedDailyStudySeconds !== undefined ||
         parsed.data.capChallengeHoursAtTarget !== undefined
      ) {
         await invalidateAllChallengeScoreboards();
      }
      revalidateSettingsConsumers();

      return { ok: true, data: updated };
   } catch (error) {
      if (isDevAccessError(error)) return FORBIDDEN;

      const clientError = toClientError(error, {
         scope: "ypt_settings.update",
         defaultCode: "UPDATE_YPT_SETTINGS_FAILED",
         defaultMessage:
            error instanceof Error &&
            (error.message.includes("Daily leaderboard limit") ||
               error.message.includes("Minimum weekly target"))
               ? error.message
               : "Failed to save platform settings.",
      });
      return {
         ok: false,
         code: clientError.code,
         message: clientError.message,
      };
   }
}

export async function resetYptSettingsFieldAction(
   input: unknown
): Promise<YptSettingsActionResult<YptSettingsViewModel>> {
   try {
      const devUser = await requireDevUser();

      const parsed = resetYptSettingFieldSchema.safeParse(input);
      if (!parsed.success) {
         return {
            ok: false,
            code: "INVALID_INPUT",
            message:
               parsed.error.issues[0]?.message ?? "Invalid setting field.",
         };
      }

      const updated = await resetYptSettingsField(parsed.data.field, {
         id: devUser.id,
         username: devUser.username,
         displayName: devUser.displayName,
      });

      if (parsed.data.field === "yptGroupIds") {
         resetYptServiceRoster();
      }
      if (
         parsed.data.field === "maxCountedDailyStudySeconds" ||
         parsed.data.field === "capChallengeHoursAtTarget"
      ) {
         await invalidateAllChallengeScoreboards();
      }
      revalidateSettingsConsumers();

      return { ok: true, data: updated };
   } catch (error) {
      if (isDevAccessError(error)) return FORBIDDEN;

      const clientError = toClientError(error, {
         scope: "ypt_settings.reset",
         defaultCode: "RESET_YPT_SETTINGS_FAILED",
         defaultMessage:
            error instanceof Error &&
            (error.message.includes("Daily leaderboard limit") ||
               error.message.includes("Minimum weekly target"))
               ? error.message
               : "Failed to reset setting.",
      });
      return {
         ok: false,
         code: clientError.code,
         message: clientError.message,
      };
   }
}

export async function resetAllYptSettingsAction(): Promise<
   YptSettingsActionResult<YptSettingsViewModel>
> {
   try {
      const devUser = await requireDevUser();

      const updated = await resetAllYptSettings({
         id: devUser.id,
         username: devUser.username,
         displayName: devUser.displayName,
      });

      resetYptServiceRoster();
      await invalidateAllChallengeScoreboards();
      revalidateSettingsConsumers();

      return { ok: true, data: updated };
   } catch (error) {
      if (isDevAccessError(error)) return FORBIDDEN;

      const clientError = toClientError(error, {
         scope: "ypt_settings.reset_all",
         defaultCode: "RESET_ALL_YPT_SETTINGS_FAILED",
         defaultMessage: "Failed to reset all platform settings.",
      });
      return {
         ok: false,
         code: clientError.code,
         message: clientError.message,
      };
   }
}

export async function listJoinedYptGroupsAction(): Promise<
   YptSettingsActionResult<YptJoinedGroupSummary[]>
> {
   try {
      await requireDevUser();
      const client = await getYptServiceClient();
      const groups = await getYptJoinedGroups(client);

      return {
         ok: true,
         data: groups.map((g) => ({
            id: String(g.id),
            name: g.name,
            category: g.category ?? null,
            owner: g.owner ?? null,
            role: g.role,
            memberCount: g.memberCount,
            maxCapacity: g.maxCapacity,
            isPrivate: Boolean(g.isPrivate),
         })),
      };
   } catch (error) {
      if (isDevAccessError(error)) return FORBIDDEN;

      const clientError = toClientError(error, {
         scope: "ypt_settings.list_groups",
         defaultCode: "LIST_YPT_GROUPS_FAILED",
         defaultMessage: "Failed to load joined YPT groups.",
      });
      return {
         ok: false,
         code: clientError.code,
         message: clientError.message,
      };
   }
}

export async function searchYptGroupsAction(
   input: unknown
): Promise<YptSettingsActionResult<YptSearchGroupSummary[]>> {
   try {
      await requireDevUser();

      const parsed = searchYptGroupsSchema.safeParse(input);
      if (!parsed.success) {
         return {
            ok: false,
            code: "INVALID_INPUT",
            message:
               parsed.error.issues[0]?.message ?? "Enter a valid search query.",
         };
      }

      const client = await getYptServiceClient();
      const { joinedMatches, publicMatches } = await searchYptGroups(
         client,
         parsed.data.query
      );

      const joinedIds = new Set(joinedMatches.map((g) => String(g.id)));
      const merged = new Map<string, YptSearchGroupSummary>();

      for (const g of joinedMatches) {
         const id = String(g.id);
         merged.set(id, {
            id,
            name: g.name,
            description: g.notice ?? null,
            category: g.category ?? null,
            owner: g.owner ?? null,
            memberCount: g.memberCount,
            maxCapacity: g.maxCapacity,
            isPrivate: Boolean(g.isPrivate),
            hasCam: false,
            joinType: "DIRECT",
            isJoined: true,
         });
      }

      for (const g of publicMatches) {
         const id = String(g.id);
         if (!merged.has(id)) {
            merged.set(id, {
               id,
               name: g.name,
               description: g.description ?? null,
               category: g.category ?? null,
               owner: g.owner ?? null,
               memberCount: g.memberCount,
               maxCapacity: g.maxCapacity,
               isPrivate: Boolean(g.isPrivate),
               hasCam: Boolean(g.hasCam),
               joinType: g.joinType,
               isJoined: joinedIds.has(id),
            });
         }
      }

      return { ok: true, data: Array.from(merged.values()) };
   } catch (error) {
      if (isDevAccessError(error)) return FORBIDDEN;

      const clientError = toClientError(error, {
         scope: "ypt_settings.search_groups",
         defaultCode: "SEARCH_YPT_GROUPS_FAILED",
         defaultMessage: "Failed to search YPT groups.",
      });
      return {
         ok: false,
         code: clientError.code,
         message: clientError.message,
      };
   }
}

export async function joinYptGroupAction(input: unknown): Promise<
   YptSettingsActionResult<{
      groupId: string;
      mode: "JOINED" | "APPLIED";
      settings?: YptSettingsViewModel;
   }>
> {
   try {
      const devUser = await requireDevUser();

      const parsed = joinYptGroupSchema.safeParse(input);
      if (!parsed.success) {
         return {
            ok: false,
            code: "INVALID_INPUT",
            message:
               parsed.error.issues[0]?.message ?? "Invalid join group request.",
         };
      }

      const client = await getYptServiceClient();
      const { mode } = await joinYptGroup(client, {
         groupId: parsed.data.groupId,
         password: parsed.data.password,
         answers: parsed.data.answers,
      });

      resetYptServiceRoster();

      await recordAuditEvent({
         actorId: devUser.id,
         actorUsername: devUser.username,
         actorDisplayName: devUser.displayName,
         actionType: "YPT_GROUP_JOINED",
         targetEntityId: parsed.data.groupId,
         targetEntityType: "YPT_SETTINGS",
         targetEntityName: `YPT Group ${parsed.data.groupId}`,
         newValue: {
            groupId: parsed.data.groupId,
            mode,
            addToPolling: parsed.data.addToPolling,
         },
         auditReason: `Service account ${mode === "APPLIED" ? "applied to" : "joined"} YPT group ${parsed.data.groupId}`,
      });

      let settings: YptSettingsViewModel | undefined;
      if (mode === "JOINED" && parsed.data.addToPolling) {
         settings = await appendPolledYptGroupId(parsed.data.groupId, {
            id: devUser.id,
            username: devUser.username,
            displayName: devUser.displayName,
         });
      }

      revalidateSettingsConsumers();

      return {
         ok: true,
         data: {
            groupId: parsed.data.groupId,
            mode,
            settings,
         },
      };
   } catch (error) {
      if (isDevAccessError(error)) return FORBIDDEN;

      const clientError = toClientError(error, {
         scope: "ypt_settings.join_group",
         defaultCode: "JOIN_YPT_GROUP_FAILED",
         defaultMessage:
            error instanceof Error && error.message
               ? error.message
               : "Failed to join YPT group.",
      });
      return {
         ok: false,
         code: clientError.code,
         message: clientError.message,
      };
   }
}

export async function getYptSettingsAuditLogsAction(
   limit = 50
): Promise<YptSettingsActionResult<YptSettingsAuditLogEntry[]>> {
   try {
      await requireDevUser();
      const logs = await listYptSettingsAuditLogs(limit);
      return { ok: true, data: logs };
   } catch (error) {
      if (isDevAccessError(error)) return FORBIDDEN;

      const clientError = toClientError(error, {
         scope: "ypt_settings.audit_logs",
         defaultCode: "FETCH_YPT_SETTINGS_AUDIT_FAILED",
         defaultMessage: "Failed to load platform settings audit logs.",
      });
      return {
         ok: false,
         code: clientError.code,
         message: clientError.message,
      };
   }
}
