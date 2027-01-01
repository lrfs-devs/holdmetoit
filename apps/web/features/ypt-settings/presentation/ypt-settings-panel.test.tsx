// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
   cleanup,
   fireEvent,
   render,
   screen,
   waitFor,
} from "@testing-library/react";

vi.mock("../api/ypt-settings.actions", () => ({
   getYptSettingsAction: vi.fn(),
   updateYptSettingsAction: vi.fn(),
   resetYptSettingsFieldAction: vi.fn(),
   resetAllYptSettingsAction: vi.fn(),
   listJoinedYptGroupsAction: vi.fn(),
   searchYptGroupsAction: vi.fn(),
   joinYptGroupAction: vi.fn(),
   getYptSettingsAuditLogsAction: vi.fn(),
}));

import {
   getYptSettingsAction,
   getYptSettingsAuditLogsAction,
   resetAllYptSettingsAction,
   updateYptSettingsAction,
} from "../api/ypt-settings.actions";
import { YptSettingsPanel } from "./ypt-settings-panel";

const MOCK_VIEW_MODEL = {
   effective: {
      ingestEnabled: true,
      yptGroupIds: ["6814572"],
      pollIntervalSeconds: 30,
      maxCountedDailyStudySeconds: 50_400,
      maxDailyStudySeconds: 72_000,
      maxContinuousSessionSeconds: 14_400,
      cronLogRetentionDays: 30,
      backupEnabled: false,
      backupCatchUpEnabled: true,
      backupCatchUpDelaySeconds: 60,
      backupRetentionDays: 30,
      backupPrefix: "backups",
      coinSecondsPerCoin: 36,
      minWeeklyTargetSeconds: 3_600,
      maxWeeklyTargetSeconds: 378_000,
      capChallengeHoursAtTarget: true,
      enrollmentReminderLeadHours: 12,
      soloMinWeeklyHours: 21,
      wrappedDisclosureAt: null,
   },
   overrides: {
      ingestEnabled: null,
      yptGroupIds: ["6814572"],
      pollIntervalSeconds: null,
      maxCountedDailyStudySeconds: null,
      maxDailyStudySeconds: null,
      maxContinuousSessionSeconds: null,
      cronLogRetentionDays: null,
      backupEnabled: null,
      backupCatchUpEnabled: null,
      backupCatchUpDelaySeconds: null,
      backupRetentionDays: null,
      backupPrefix: null,
      coinSecondsPerCoin: null,
      minWeeklyTargetSeconds: null,
      maxWeeklyTargetSeconds: null,
      capChallengeHoursAtTarget: null,
      enrollmentReminderLeadHours: null,
      soloMinWeeklyHours: null,
      wrappedDisclosureAt: null,
   },
   fallbacks: {
      ingestEnabled: true,
      yptGroupIds: [],
      pollIntervalSeconds: 30,
      maxCountedDailyStudySeconds: 50_400,
      maxDailyStudySeconds: 72_000,
      maxContinuousSessionSeconds: 14_400,
      cronLogRetentionDays: 30,
      backupEnabled: false,
      backupCatchUpEnabled: true,
      backupCatchUpDelaySeconds: 60,
      backupRetentionDays: 30,
      backupPrefix: "backups",
      coinSecondsPerCoin: 36,
      minWeeklyTargetSeconds: 3_600,
      maxWeeklyTargetSeconds: 378_000,
      capChallengeHoursAtTarget: true,
      enrollmentReminderLeadHours: 12,
      soloMinWeeklyHours: 21,
      wrappedDisclosureAt: null,
   },
   sources: {
      ingestEnabled: "DEFAULT" as const,
      yptGroupIds: "DB_OVERRIDE" as const,
      pollIntervalSeconds: "DEFAULT" as const,
      maxCountedDailyStudySeconds: "DEFAULT" as const,
      maxDailyStudySeconds: "DEFAULT" as const,
      maxContinuousSessionSeconds: "DEFAULT" as const,
      cronLogRetentionDays: "DEFAULT" as const,
      backupEnabled: "DEFAULT" as const,
      backupCatchUpEnabled: "DEFAULT" as const,
      backupCatchUpDelaySeconds: "DEFAULT" as const,
      backupRetentionDays: "DEFAULT" as const,
      backupPrefix: "DEFAULT" as const,
      coinSecondsPerCoin: "DEFAULT" as const,
      minWeeklyTargetSeconds: "DEFAULT" as const,
      maxWeeklyTargetSeconds: "DEFAULT" as const,
      capChallengeHoursAtTarget: "DEFAULT" as const,
      enrollmentReminderLeadHours: "DEFAULT" as const,
      soloMinWeeklyHours: "DEFAULT" as const,
      wrappedDisclosureAt: "DEFAULT" as const,
   },
   updatedAt: "2026-12-02T12:51:49.000Z",
   updatedBy: {
      id: "dev_1",
      username: "afnan",
      displayName: "Afnan",
   },
};

describe("YptSettingsPanel", () => {
   beforeEach(() => {
      vi.clearAllMocks();
      vi.mocked(getYptSettingsAuditLogsAction).mockResolvedValue({
         ok: true,
         data: [
            {
               id: "audit_1",
               actionType: "YPT_SETTINGS_UPDATED",
               actorId: "dev_1",
               actorUsername: "afnan",
               actorDisplayName: "Afnan",
               actorImage: null,
               previousValue: { pollIntervalSeconds: 30 },
               newValue: { pollIntervalSeconds: 45 },
               auditReason: "Adjusted polling interval",
               createdAt: "2026-12-02T12:51:49.000Z",
            },
         ],
      });
   });

   afterEach(() => {
      cleanup();
   });

   it("renders study limits separated clearly without exposing credentials or group finder", async () => {
      vi.mocked(getYptSettingsAction).mockResolvedValue({
         ok: true,
         data: MOCK_VIEW_MODEL,
      });

      render(<YptSettingsPanel />);

      await waitFor(() => {
         expect(screen.getByText("Platform Settings")).toBeTruthy();
      });

      expect(
         screen.getByText("Daily Leaderboard & Scoring Limit")
      ).toBeTruthy();
      expect(
         screen.getByText("Full Daily Max Log Limit (maxDailyStudySeconds)")
      ).toBeTruthy();
      expect(
         screen.getByText(
            "Continuous Live Session Cap (maxContinuousSessionSeconds)"
         )
      ).toBeTruthy();
      expect(screen.queryByText("YPT Groups & Group Finder")).toBeNull();
      expect(screen.queryByText("DB Override")).toBeNull();
      expect(screen.queryByText("YPT_EMAIL")).toBeNull();
   });

   it("opens audit trail sidebar when clicking Last saved line", async () => {
      vi.mocked(getYptSettingsAction).mockResolvedValue({
         ok: true,
         data: MOCK_VIEW_MODEL,
      });

      render(<YptSettingsPanel />);

      await waitFor(() => {
         expect(screen.getByText(/Last saved/)).toBeTruthy();
      });

      fireEvent.click(screen.getByRole("button", { name: /Last saved/ }));

      await waitFor(() => {
         expect(screen.getByText("Platform Settings Audit Trail")).toBeTruthy();
      });

      expect(screen.getByText("Adjusted polling interval")).toBeTruthy();
      expect(screen.getByText(/Poll Interval \(s\):/)).toBeTruthy();
   });

   it("renders error fallback with Retry when loading fails", async () => {
      vi.mocked(getYptSettingsAction).mockResolvedValue({
         ok: false,
         code: "FETCH_YPT_SETTINGS_FAILED",
         message: "Failed to load YPT settings.",
      });

      render(<YptSettingsPanel />);

      await waitFor(() => {
         expect(screen.getByRole("alert")).toBeTruthy();
      });
      expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
   });

   it("submits only dirty fields on Save Changes", async () => {
      vi.mocked(getYptSettingsAction).mockResolvedValue({
         ok: true,
         data: MOCK_VIEW_MODEL,
      });
      vi.mocked(updateYptSettingsAction).mockResolvedValue({
         ok: true,
         data: {
            ...MOCK_VIEW_MODEL,
            effective: {
               ...MOCK_VIEW_MODEL.effective,
               coinSecondsPerCoin: 20,
            },
            overrides: {
               ...MOCK_VIEW_MODEL.overrides,
               coinSecondsPerCoin: 20,
            },
            sources: {
               ...MOCK_VIEW_MODEL.sources,
               coinSecondsPerCoin: "DB_OVERRIDE",
            },
         },
      });

      render(<YptSettingsPanel />);

      await waitFor(() => {
         expect(
            screen.getByLabelText("Economy Coin Rate (seconds per coin)")
         ).toBeTruthy();
      });

      fireEvent.change(
         screen.getByLabelText("Economy Coin Rate (seconds per coin)"),
         { target: { value: "20" } }
      );
      fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

      await waitFor(() => {
         expect(updateYptSettingsAction).toHaveBeenCalledTimes(1);
      });

      expect(updateYptSettingsAction).toHaveBeenCalledWith({
         coinSecondsPerCoin: 20,
      });
   });

   it("opens AlertDialog and resets all overrides on confirmation", async () => {
      vi.mocked(getYptSettingsAction).mockResolvedValue({
         ok: true,
         data: MOCK_VIEW_MODEL,
      });
      vi.mocked(resetAllYptSettingsAction).mockResolvedValue({
         ok: true,
         data: {
            ...MOCK_VIEW_MODEL,
            overrides: {
               ...MOCK_VIEW_MODEL.overrides,
               yptGroupIds: null,
            },
            sources: {
               ...MOCK_VIEW_MODEL.sources,
               yptGroupIds: "DEFAULT",
            },
         },
      });

      render(<YptSettingsPanel />);

      await waitFor(() => {
         expect(screen.getByRole("button", { name: "Reset All" })).toBeTruthy();
      });

      fireEvent.click(screen.getByRole("button", { name: "Reset All" }));

      await waitFor(() => {
         expect(
            screen.getByText("Reset all platform settings to defaults?")
         ).toBeTruthy();
      });

      fireEvent.click(
         screen.getByRole("button", { name: "Reset all to defaults" })
      );

      await waitFor(() => {
         expect(resetAllYptSettingsAction).toHaveBeenCalledTimes(1);
      });
   });

   it("toggles Cap Challenge Hours at Weekly Target and submits dirty patch", async () => {
      vi.mocked(getYptSettingsAction).mockResolvedValue({
         ok: true,
         data: MOCK_VIEW_MODEL,
      });
      vi.mocked(updateYptSettingsAction).mockResolvedValue({
         ok: true,
         data: {
            ...MOCK_VIEW_MODEL,
            effective: {
               ...MOCK_VIEW_MODEL.effective,
               capChallengeHoursAtTarget: false,
            },
            overrides: {
               ...MOCK_VIEW_MODEL.overrides,
               capChallengeHoursAtTarget: false,
            },
            sources: {
               ...MOCK_VIEW_MODEL.sources,
               capChallengeHoursAtTarget: "DB_OVERRIDE",
            },
         },
      });

      render(<YptSettingsPanel />);

      const toggle = await screen.findByRole("switch", {
         name: "Cap Challenge Hours at Weekly Target",
      });
      fireEvent.click(toggle);
      fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

      await waitFor(() => {
         expect(updateYptSettingsAction).toHaveBeenCalledWith({
            capChallengeHoursAtTarget: false,
         });
      });
   });
});
