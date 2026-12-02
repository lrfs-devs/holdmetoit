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
   listJoinedYptGroupsAction: vi.fn(),
   searchYptGroupsAction: vi.fn(),
   joinYptGroupAction: vi.fn(),
   getYptSettingsAuditLogsAction: vi.fn(),
}));

import {
   getYptSettingsAction,
   getYptSettingsAuditLogsAction,
   listJoinedYptGroupsAction,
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
      vi.mocked(listJoinedYptGroupsAction).mockResolvedValue({
         ok: true,
         data: [
            {
               id: "6814572",
               name: "HoldMeToIt Main",
               category: "Study",
               owner: "afnan",
               role: "Member",
               memberCount: 25,
               maxCapacity: 50,
               isPrivate: false,
            },
         ],
      });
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

   it("renders study limits separated clearly and group search/join without credentials", async () => {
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
      expect(
         screen.getByLabelText("Search & Join New YPT Groups (by name or ID)")
      ).toBeTruthy();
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
});
