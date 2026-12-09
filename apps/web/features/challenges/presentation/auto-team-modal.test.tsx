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
   ],
};

const CANDIDATES = [
   { participantId: "p1", targetSeconds: 3600, name: "Alice" },
   { participantId: "p2", targetSeconds: 1800, name: "Bob" },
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

   it("loads presets and shows their summary", async () => {
      renderModal();

      await waitFor(() =>
         expect(screen.getByTestId("auto-team-preset-option-0")).toBeTruthy()
      );
      expect(
         (screen.getByTestId("auto-team-preset-option-0") as HTMLElement)
            .textContent
      ).toContain("Team A: Alice, Bob");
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

      fireEvent.click(screen.getByTestId("auto-team-preset-option-0"));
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
