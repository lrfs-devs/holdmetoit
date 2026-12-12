// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
   cleanup,
   fireEvent,
   render,
   screen,
   waitFor,
} from "@testing-library/react";

import { AutoTeamModal } from "./auto-team-modal";
import {
   applyAutoTeamPresetAction,
   getAutoTeamPresetsAction,
} from "@/features/challenges/api/auto-team.actions";
import type { AutoTeamPreset } from "@/features/challenges/domain/auto-team-creation";

const refreshMock = vi.fn();

vi.mock("next/navigation", () => ({
   useRouter: () => ({ refresh: refreshMock }),
}));

vi.mock("@/features/challenges/api/auto-team.actions", () => ({
   getAutoTeamPresetsAction: vi.fn(),
   applyAutoTeamPresetAction: vi.fn(),
}));

afterEach(cleanup);

const PRESET: AutoTeamPreset = {
   id: "auto-1",
   assignments: [
      {
         kind: "team",
         teamId: "team-1",
         teamName: "Team A",
         participantIds: ["p1", "p2"],
      },
      {
         kind: "team",
         teamId: "team-2",
         teamName: "Team B",
         participantIds: ["p3", "p4"],
      },
   ],
};

const CANDIDATES = [
   {
      participantId: "p1",
      targetSeconds: 3600,
      name: "Alice",
      historicalDailyAverageSeconds: 1_800,
      caliberScoreSecondsPerDay: 1_029,
      recentBattles: [
         {
            challengeId: "history-1",
            title: "Archived team battle",
            startAt: "2026-01-01T00:00:00.000Z",
            endAt: "2026-01-03T00:00:00.000Z",
            targetSeconds: 7_200,
            countedStudySeconds: 3_600,
            challengeDays: 2,
            averageDailyStudySeconds: 1_800,
         },
      ],
   },
   { participantId: "p2", targetSeconds: 1800, name: "Bob" },
   { participantId: "p3", targetSeconds: 7200, name: "Casey" },
   { participantId: "p4", targetSeconds: 5400, name: "Dana" },
];

function renderModal() {
   return render(
      <AutoTeamModal challengeId="chal-1" isOpen onOpenChange={vi.fn()} />
   );
}

describe("AutoTeamModal", () => {
   beforeEach(() => {
      vi.clearAllMocks();
      vi.mocked(getAutoTeamPresetsAction).mockResolvedValue({
         ok: true,
         data: {
            challengeId: "chal-1",
            presets: [PRESET],
            candidates: CANDIDATES,
         },
      } as never);
      vi.mocked(applyAutoTeamPresetAction).mockResolvedValue({ ok: true });
   });

   it("compares stacked roster proposals without nested horizontal scrolling", async () => {
      renderModal();

      await waitFor(() =>
         expect(screen.getByTestId("auto-team-preset-option-0")).toBeTruthy()
      );

      const dialog = screen.getByRole("dialog");
      const presetList = screen.getByTestId("auto-team-preset-list");
      const rosterColumns = screen.getByTestId("auto-team-roster-columns-0");
      expect(dialog.className).toContain("w-[calc(100%-1.5rem)]");
      expect(dialog.className).toContain("max-h-[min(90dvh,56rem)]");
      expect(presetList.className).toContain("space-y-3");
      expect(presetList.className).not.toContain("overflow-x-auto");
      expect(rosterColumns.className).toContain("grid-cols-1");
      expect(rosterColumns.className).toContain("sm:grid-cols-2");
      expect(rosterColumns.className).not.toContain("grid-flow-col");
      expect(rosterColumns.className).not.toContain("overflow-x-auto");

      const firstTeam = screen.getByTestId("auto-team-column-0-team-1");
      expect(firstTeam.textContent).toContain("Alice");
      expect(firstTeam.textContent).toContain("01:00:00");
      expect(firstTeam.textContent).toContain("Bob");
      expect(firstTeam.textContent).toContain("00:30:00");
      expect(firstTeam.textContent).toContain("00:45:00");

      const secondTeam = screen.getByTestId("auto-team-column-0-team-2");
      expect(secondTeam.textContent).toContain("Casey");
      expect(secondTeam.textContent).toContain("02:00:00");
      expect(secondTeam.textContent).toContain("Dana");
      expect(secondTeam.textContent).toContain("01:30:00");
      expect(secondTeam.textContent).toContain("01:45:00");
   });

   it("shows daily targets and expandable recent battle history outside the selection button", async () => {
      renderModal();

      await waitFor(() =>
         expect(screen.getByTestId("auto-team-preset-option-0")).toBeTruthy()
      );

      const selectionButton = screen.getByTestId("auto-team-preset-option-0");
      const battleHistorySummary = screen.getByText("View battle history");
      const details = battleHistorySummary.closest("details");

      expect(details).not.toBeNull();
      expect(selectionButton.contains(details)).toBe(false);
      expect(selectionButton.querySelector("button")).toBeNull();
      expect(
         screen.getByTestId("auto-team-column-0-team-1").textContent
      ).toContain("Daily target00:08:34History avg00:30:001 recent battle");
      expect(
         screen.getByTestId("auto-team-column-0-team-1").textContent
      ).toContain("No recent history (0 battles)");

      fireEvent.click(battleHistorySummary);

      expect(details?.open).toBe(true);
      expect(screen.getByText("Archived team battle")).toBeTruthy();
      expect(details?.textContent).toContain(
         "Avg 00:30:00/day · Counted 01:00:00"
      );
   });

   it("applies the selected preset", async () => {
      const onOpenChange = vi.fn();
      render(
         <AutoTeamModal
            challengeId="chal-1"
            isOpen
            onOpenChange={onOpenChange}
         />
      );

      await waitFor(() =>
         expect(screen.getByTestId("auto-team-preset-option-0")).toBeTruthy()
      );

      const presetButton = screen.getByTestId("auto-team-preset-option-0");
      expect(presetButton.getAttribute("aria-pressed")).toBe("false");
      fireEvent.click(presetButton);
      expect(presetButton.getAttribute("aria-pressed")).toBe("true");
      fireEvent.click(screen.getByText("Apply Preset"));

      await waitFor(() =>
         expect(applyAutoTeamPresetAction).toHaveBeenCalledWith({
            challengeId: "chal-1",
            presetIndex: 0,
         })
      );
      await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
      await waitFor(() => expect(refreshMock).toHaveBeenCalled());
   });

   it("shows an error state when loading presets fails", async () => {
      vi.mocked(getAutoTeamPresetsAction).mockResolvedValue({
         ok: false,
         code: "NOT_ALLOWED",
         message:
            "Auto team creation is only available before results are locked.",
      } as never);

      renderModal();

      await waitFor(() =>
         expect(
            screen.getByText(/only available before results are locked/)
         ).toBeTruthy()
      );
   });
});
