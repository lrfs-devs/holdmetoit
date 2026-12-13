import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
   revalidatePath: vi.fn(),
}));

vi.mock("@/core/cache", () => ({
   cacheTags: {
      challengeScoreboard: (id: string) => `challenge:${id}:scoreboard`,
   },
   invalidateTags: vi.fn(),
}));

vi.mock("@/core/db", () => ({
   prisma: {
      challenge: {
         findMany: vi.fn().mockResolvedValue([{ id: "ch_1" }, { id: "ch_2" }]),
      },
   },
}));

vi.mock("@/features/auth/api/require-dev", () => ({
   DevAccessError: class DevAccessError extends Error {
      readonly code = "FORBIDDEN_NOT_DEV";
   },
   requireDevUser: vi.fn(),
}));

vi.mock("@/features/audit/data/audit-log.repository", () => ({
   recordAuditEvent: vi.fn(),
}));

vi.mock("@/features/ypt/data/ypt-service-account", () => ({
   getYptServiceClient: vi.fn(),
   resetYptServiceRoster: vi.fn(),
}));

vi.mock("@/features/ypt/data/ypt-client.service", () => ({
   getYptJoinedGroups: vi.fn(),
   searchYptGroups: vi.fn(),
   joinYptGroup: vi.fn(),
}));

vi.mock("../data/ypt-settings.repository", () => ({
   getYptSettingsViewModel: vi.fn(),
   updateYptCronSettings: vi.fn(),
   resetYptSettingsField: vi.fn(),
   resetAllYptSettings: vi.fn(),
   appendPolledYptGroupId: vi.fn(),
   listYptSettingsAuditLogs: vi.fn(),
}));

import { invalidateTags } from "@/core/cache";
import { prisma } from "@/core/db";

import {
   DevAccessError,
   requireDevUser,
} from "@/features/auth/api/require-dev";
import { recordAuditEvent } from "@/features/audit/data/audit-log.repository";
import {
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
   getYptSettingsAction,
   getYptSettingsAuditLogsAction,
   joinYptGroupAction,
   resetAllYptSettingsAction,
   resetYptSettingsFieldAction,
   searchYptGroupsAction,
   updateYptSettingsAction,
} from "./ypt-settings.actions";

const DEV_USER = {
   id: "dev_1",
   username: "afnan",
   displayName: "Afnan",
   role: "DEV" as const,
};

describe("ypt-settings server actions", () => {
   beforeEach(() => {
      vi.clearAllMocks();
      vi.mocked(requireDevUser).mockResolvedValue(DEV_USER);
   });

   it("rejects non-DEV callers with FORBIDDEN_NOT_DEV", async () => {
      vi.mocked(requireDevUser).mockRejectedValue(new DevAccessError());
      const res = await getYptSettingsAction();
      expect(res).toEqual({
         ok: false,
         code: "FORBIDDEN_NOT_DEV",
         message: "Developer permissions required.",
      });
   });

   it("updates settings and resets roster cache when yptGroupIds changes", async () => {
      vi.mocked(updateYptCronSettings).mockResolvedValue({} as any);
      const res = await updateYptSettingsAction({
         yptGroupIds: ["6814572"],
         maxCountedDailyStudySeconds: 50_400,
         maxDailyStudySeconds: 72_000,
      });

      expect(res.ok).toBe(true);
      expect(updateYptCronSettings).toHaveBeenCalledTimes(1);
      expect(resetYptServiceRoster).toHaveBeenCalledTimes(1);
      expect(prisma.challenge.findMany).toHaveBeenCalledTimes(1);
      expect(invalidateTags).toHaveBeenCalledWith([
         "challenge:ch_1:scoreboard",
         "challenge:ch_2:scoreboard",
      ]);
   });

   it("searches joined and public YPT groups", async () => {
      vi.mocked(getYptServiceClient).mockResolvedValue({} as any);
      vi.mocked(searchYptGroups).mockResolvedValue({
         joinedMatches: [
            {
               id: 6814572,
               name: "HoldMeToIt Main",
               category: "Study",
               owner: "afnan",
               role: "Member",
               memberCount: 20,
               maxCapacity: 50,
               isPrivate: false,
               notice: null,
            },
         ],
         publicMatches: [
            {
               id: 6814572,
               name: "HoldMeToIt Main",
               description: null,
               category: "Study",
               categoryId: null,
               owner: "afnan",
               memberCount: 20,
               maxCapacity: 50,
               isPrivate: false,
               hasCam: false,
               joinType: "DIRECT",
               averageStudySeconds: null,
               attendanceRate: null,
            },
            {
               id: 999999,
               name: "Focus Squad",
               description: "Daily study",
               category: "Exam",
               categoryId: null,
               owner: "host",
               memberCount: 10,
               maxCapacity: 30,
               isPrivate: false,
               hasCam: false,
               joinType: "DIRECT",
               averageStudySeconds: null,
               attendanceRate: null,
            },
         ],
      });

      const res = await searchYptGroupsAction({ query: "Focus" });
      expect(res.ok).toBe(true);
      if (res.ok) {
         expect(res.data).toHaveLength(2);
         expect(res.data[0].isJoined).toBe(true);
         expect(res.data[1].isJoined).toBe(false);
      }
   });

   it("joins a new group, logs audit event, and appends to polled group IDs", async () => {
      vi.mocked(getYptServiceClient).mockResolvedValue({} as any);
      vi.mocked(joinYptGroup).mockResolvedValue({ mode: "JOINED" });
      vi.mocked(appendPolledYptGroupId).mockResolvedValue({} as any);
      vi.mocked(getYptSettingsViewModel).mockResolvedValue({} as any);

      const res = await joinYptGroupAction({
         groupId: "999999",
         addToPolling: true,
      });

      expect(res.ok).toBe(true);
      expect(joinYptGroup).toHaveBeenCalledWith(expect.anything(), {
         groupId: "999999",
         password: undefined,
         answers: undefined,
      });
      expect(recordAuditEvent).toHaveBeenCalledTimes(1);
      expect(appendPolledYptGroupId).toHaveBeenCalledWith("999999", {
         id: DEV_USER.id,
         username: DEV_USER.username,
         displayName: DEV_USER.displayName,
      });
      expect(resetYptServiceRoster).toHaveBeenCalledTimes(1);
   });

   it("lists platform settings audit logs for DEV callers", async () => {
      vi.mocked(listYptSettingsAuditLogs).mockResolvedValue([
         {
            id: "audit_1",
            actionType: "YPT_SETTINGS_UPDATED",
            actorId: "dev_1",
            actorUsername: "afnan",
            actorDisplayName: "Afnan",
            actorImage: null,
            previousValue: { pollIntervalSeconds: null },
            newValue: { pollIntervalSeconds: 45 },
            auditReason: "Updated poll interval",
            createdAt: "2026-12-02T12:00:00.000Z",
         },
      ]);

      const res = await getYptSettingsAuditLogsAction(25);
      expect(res.ok).toBe(true);
      if (res.ok) {
         expect(res.data).toHaveLength(1);
         expect(res.data[0].actionType).toBe("YPT_SETTINGS_UPDATED");
      }
      expect(listYptSettingsAuditLogs).toHaveBeenCalledWith(25);
   });

   it("invalidates scoreboard cache when resetting maxCountedDailyStudySeconds", async () => {
      vi.mocked(resetYptSettingsField).mockResolvedValue({} as any);
      const res = await resetYptSettingsFieldAction({
         field: "maxCountedDailyStudySeconds",
      });

      expect(res.ok).toBe(true);
      expect(resetYptSettingsField).toHaveBeenCalledWith(
         "maxCountedDailyStudySeconds",
         {
            id: DEV_USER.id,
            username: DEV_USER.username,
            displayName: DEV_USER.displayName,
         }
      );
      expect(invalidateTags).toHaveBeenCalledWith([
         "challenge:ch_1:scoreboard",
         "challenge:ch_2:scoreboard",
      ]);
   });

   it("resets all overrides and invalidates roster + scoreboard caches", async () => {
      vi.mocked(resetAllYptSettings).mockResolvedValue({} as any);
      const res = await resetAllYptSettingsAction();

      expect(res.ok).toBe(true);
      expect(resetAllYptSettings).toHaveBeenCalledTimes(1);
      expect(resetYptServiceRoster).toHaveBeenCalledTimes(1);
      expect(invalidateTags).toHaveBeenCalledWith([
         "challenge:ch_1:scoreboard",
         "challenge:ch_2:scoreboard",
      ]);
   });

   it("invalidates scoreboard cache when updating or resetting capChallengeHoursAtTarget", async () => {
      vi.mocked(updateYptCronSettings).mockResolvedValue({} as any);
      const updateRes = await updateYptSettingsAction({
         capChallengeHoursAtTarget: false,
      });

      expect(updateRes.ok).toBe(true);
      expect(invalidateTags).toHaveBeenCalledWith([
         "challenge:ch_1:scoreboard",
         "challenge:ch_2:scoreboard",
      ]);

      vi.clearAllMocks();
      vi.mocked(requireDevUser).mockResolvedValue(DEV_USER);
      vi.mocked(resetYptSettingsField).mockResolvedValue({} as any);

      const resetRes = await resetYptSettingsFieldAction({
         field: "capChallengeHoursAtTarget",
      });

      expect(resetRes.ok).toBe(true);
      expect(resetYptSettingsField).toHaveBeenCalledWith(
         "capChallengeHoursAtTarget",
         {
            id: DEV_USER.id,
            username: DEV_USER.username,
            displayName: DEV_USER.displayName,
         }
      );
      expect(invalidateTags).toHaveBeenCalledWith([
         "challenge:ch_1:scoreboard",
         "challenge:ch_2:scoreboard",
      ]);
   });
});
