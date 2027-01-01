// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
   act,
   cleanup,
   fireEvent,
   render,
   screen,
   waitFor,
} from "@testing-library/react";

import { AutoTeamModal } from "./auto-team-modal";
import {
   acceptTeamFormationAnnouncementAction,
   applyAutoTeamPresetAction,
   getAutoTeamPresetsAction,
} from "@/features/challenges/api/auto-team.actions";
import {
   getAutoTeamPresetFingerprint,
   type AutoTeamEligibleFormat,
   type AutoTeamPreset,
} from "@/features/challenges/domain/auto-team-creation";

const refreshMock = vi.fn();

vi.mock("next/navigation", () => ({
   useRouter: () => ({ refresh: refreshMock }),
}));

vi.mock("@/features/challenges/api/auto-team.actions", () => ({
   getAutoTeamPresetsAction: vi.fn(),
   applyAutoTeamPresetAction: vi.fn(),
   acceptTeamFormationAnnouncementAction: vi.fn(),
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
   { participantId: "p5", targetSeconds: 900, name: "Eve" },
];

const DUO_CANDIDATES = Array.from({ length: 30 }, (_, index) => ({
   participantId: `duo-member-${index + 1}`,
   targetSeconds: (index + 1) * 3_600,
   name: `Scholar ${String(index + 1).padStart(2, "0")}`,
}));

const DUO_PRESETS: AutoTeamPreset[] = Array.from(
   { length: 3 },
   (_, presetIndex) => ({
      id: `duo-auto-${presetIndex + 1}`,
      assignments: Array.from({ length: 15 }, (_, teamIndex) => {
         const lowerIndex = (14 - teamIndex + presetIndex) % 15;
         return {
            kind: "duo" as const,
            teamId: `duo-team-${teamIndex + 1}`,
            teamName: `Duo ${teamIndex + 1}`,
            participantIds: [
               DUO_CANDIDATES[teamIndex]!.participantId,
               DUO_CANDIDATES[15 + lowerIndex]!.participantId,
            ] as [string, string],
         };
      }),
   })
);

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
            format: "TEAM_VS_TEAM" as AutoTeamEligibleFormat,
            presets: [PRESET],
            teamColors: [
               { teamId: "team-1", color: "#123456" },
               { teamId: "team-2", color: "#abcdef" },
            ],
            candidates: CANDIDATES,
            pendingTeamFormationAnnouncement: null,
         },
      } as never);
      vi.mocked(applyAutoTeamPresetAction).mockResolvedValue({
         ok: true,
         data: { teamFormationAnnouncement: null },
      } as never);
      vi.mocked(acceptTeamFormationAnnouncementAction).mockResolvedValue({
         ok: true,
      });
   });

   it("renders the member x preset matrix", async () => {
      renderModal();

      await waitFor(() =>
         expect(screen.getByTestId("auto-team-matrix")).toBeTruthy()
      );

      const matrix = screen.getByTestId("auto-team-matrix");
      expect(matrix.textContent).toContain("Member");
      expect(matrix.textContent).toContain("Weekly target");
      expect(matrix.textContent).toContain("Daily target");
      expect(matrix.textContent).toContain("Recent battles");

      expect(screen.getByTestId("auto-team-matrix-preset-0")).toBeTruthy();
      expect(screen.getByTestId("auto-team-matrix-gap-0").textContent).toBe(
         "60 min gap"
      );
      expect(
         screen.getByTestId("auto-team-matrix-preset-0").textContent
      ).toContain("Preset 1");
      expect(
         screen.getByTestId("auto-team-matrix-preset-0").textContent
      ).toContain("Team A");
      expect(
         screen.getByTestId("auto-team-matrix-preset-0").textContent
      ).toContain("00:45:00");
      expect(
         screen.getByTestId("auto-team-matrix-team-dot-0-team-1").style
            .backgroundColor
      ).toBe("rgb(18, 52, 86)");
      expect(
         screen.getByTestId("auto-team-matrix-team-dot-0-team-2").style
            .backgroundColor
      ).toBe("rgb(171, 205, 239)");

      // Members sorted by weekly target desc: Casey, Dana, Alice, Bob, Eve
      const memberRow = screen.getByTestId("auto-team-matrix-member-p3");
      expect(memberRow.textContent).toContain("Casey");
      expect(memberRow.textContent).toContain("02:00:00");
      expect(memberRow.textContent).toContain("00:17:09");
      expect(memberRow.textContent).toContain("0");
      expect(memberRow.textContent).toContain("Team B");

      const unassignedRow = screen.getByTestId("auto-team-matrix-member-p5");
      expect(unassignedRow.textContent).toContain("Eve");
      expect(unassignedRow.textContent).toContain("—");

      expect(
         screen.getByTestId("auto-team-matrix-summary").textContent
      ).toContain("Preset auto-1 · Team Team B averages 60 min more per week");
      expect(
         screen.getByTestId("auto-team-matrix-member-p3").style
            .gridTemplateColumns
      ).toContain("140px");
   });

   it("renders three selectable Duo presets as compact pair cards", async () => {
      vi.mocked(getAutoTeamPresetsAction).mockResolvedValue({
         ok: true,
         data: {
            challengeId: "chal-1",
            format: "DUOS" as AutoTeamEligibleFormat,
            presets: DUO_PRESETS,
            teamColors: Array.from({ length: 15 }, (_, index) => ({
               teamId: `duo-team-${index + 1}`,
               color: index === 0 ? "#123456" : null,
            })),
            candidates: DUO_CANDIDATES,
         },
      } as never);

      renderModal();

      await waitFor(() =>
         expect(screen.getByTestId("auto-team-duo-pair-0")).toBeTruthy()
      );

      expect(screen.queryByTestId("auto-team-matrix")).toBeNull();
      expect(
         Array.from({ length: 15 }, (_, index) =>
            screen.getByTestId(`auto-team-duo-pair-${index}`)
         )
      ).toHaveLength(15);
      expect(
         screen
            .getByTestId("auto-team-duo-preset-0")
            .getAttribute("aria-pressed")
      ).toBe("true");
      expect(screen.getByTestId("auto-team-duo-preset-1")).toBeTruthy();
      expect(screen.getByTestId("auto-team-duo-preset-2")).toBeTruthy();

      const firstPair = screen.getByTestId("auto-team-duo-pair-0");
      expect(firstPair.textContent).toContain("Duo 1");
      expect(firstPair.textContent).toContain("Scholar 01");
      expect(firstPair.textContent).toContain("Scholar 30");
      expect(firstPair.textContent).toContain("Wk 01:00:00");
      expect(firstPair.textContent).toContain("Day 00:08:34");
      expect(
         screen.getByTestId("auto-team-duo-team-dot-0-duo-team-1").style
            .backgroundColor
      ).toBe("rgb(18, 52, 86)");
      expect(
         screen.getByTestId("auto-team-matrix-summary").textContent
      ).toContain("15 pairs");

      fireEvent.click(screen.getByTestId("auto-team-duo-preset-1"));
      expect(
         screen
            .getByTestId("auto-team-duo-preset-1")
            .getAttribute("aria-pressed")
      ).toBe("true");
      expect(firstPair.textContent).toContain("Scholar 16");
      expect(firstPair.textContent).not.toContain("Scholar 30");
      fireEvent.click(screen.getByText("Apply Preset 2"));

      await waitFor(() =>
         expect(applyAutoTeamPresetAction).toHaveBeenCalledWith({
            challengeId: "chal-1",
            presetIndex: 1,
            format: "DUOS",
            presetFingerprint: getAutoTeamPresetFingerprint(DUO_PRESETS[1]!),
         })
      );
   });

   it("shows the Duo enrollment state and leaves an empty response unselected", async () => {
      vi.mocked(getAutoTeamPresetsAction).mockResolvedValue({
         ok: true,
         data: {
            challengeId: "chal-1",
            format: "DUOS",
            presets: [],
            teamColors: [],
            candidates: [DUO_CANDIDATES[0]!],
         },
      } as never);

      renderModal();

      expect(
         await screen.findByText("Another participant must enroll")
      ).toBeTruthy();
      expect(
         screen.getByText(/at least two eligible participants/)
      ).toBeTruthy();
      const applyButton = screen.getByRole("button", {
         name: "Apply Preset 1",
      });
      expect(applyButton.getAttribute("disabled")).not.toBeNull();
   });

   it("retains the empty-roster message when there are no candidates", async () => {
      vi.mocked(getAutoTeamPresetsAction).mockResolvedValue({
         ok: true,
         data: {
            challengeId: "chal-1",
            format: "DUOS",
            presets: [],
            teamColors: [],
            candidates: [],
         },
      } as never);

      renderModal();

      expect(
         await screen.findByText("No unassigned participants to organize")
      ).toBeTruthy();
      expect(screen.queryByText("Another participant must enroll")).toBeNull();
   });

   it("clears a selected Duo preset when a reload starts and fails", async () => {
      let resolveReload!: (
         result: Awaited<ReturnType<typeof getAutoTeamPresetsAction>>
      ) => void;
      vi.mocked(getAutoTeamPresetsAction)
         .mockResolvedValueOnce({
            ok: true,
            data: {
               challengeId: "chal-1",
               format: "DUOS",
               presets: DUO_PRESETS,
               teamColors: [],
               candidates: DUO_CANDIDATES,
            },
         } as never)
         .mockReturnValueOnce(
            new Promise<Awaited<ReturnType<typeof getAutoTeamPresetsAction>>>(
               (resolve) => {
                  resolveReload = resolve;
               }
            )
         );

      const { rerender } = renderModal();
      await screen.findByTestId("auto-team-duo-pair-0");
      fireEvent.click(screen.getByTestId("auto-team-duo-preset-2"));
      expect(
         screen.getByRole("button", { name: "Apply Preset 3" })
      ).toBeTruthy();

      rerender(
         <AutoTeamModal challengeId="chal-2" isOpen onOpenChange={vi.fn()} />
      );
      await screen.findByRole("status");
      await waitFor(() =>
         expect(
            screen
               .getByRole("button", { name: "Apply Preset 1" })
               .getAttribute("disabled")
         ).not.toBeNull()
      );

      await act(async () => {
         resolveReload({
            ok: false,
            code: "LOAD_FAILED",
            message: "Could not refresh presets.",
         });
      });
      expect(
         await screen.findByText("Could not refresh presets.")
      ).toBeTruthy();
      expect(
         screen
            .getByRole("button", { name: "Apply Preset 1" })
            .getAttribute("disabled")
      ).not.toBeNull();
   });

   it("marks the default selected preset", async () => {
      renderModal();

      await waitFor(() =>
         expect(screen.getByTestId("auto-team-matrix")).toBeTruthy()
      );

      const presetButton = screen.getByTestId("auto-team-matrix-preset-0");
      expect(presetButton.getAttribute("aria-pressed")).toBe("true");
      fireEvent.click(presetButton);
      expect(presetButton.getAttribute("aria-pressed")).toBe("true");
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
         expect(screen.getByTestId("auto-team-matrix")).toBeTruthy()
      );

      fireEvent.click(screen.getByText("Apply Preset 1"));

      await waitFor(() =>
         expect(applyAutoTeamPresetAction).toHaveBeenCalledWith({
            challengeId: "chal-1",
            presetIndex: 0,
            format: "TEAM_VS_TEAM",
            presetFingerprint: getAutoTeamPresetFingerprint(PRESET),
         })
      );
      await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
      await waitFor(() => expect(refreshMock).toHaveBeenCalled());
   });

   it("shows a 60s cooldown with Accept disabled after applying when announcement is pending", async () => {
      vi.mocked(applyAutoTeamPresetAction).mockResolvedValue({
         ok: true,
         data: {
            teamFormationAnnouncement: {
               id: "out-1",
               acceptReadyAt: new Date(Date.now() + 60_000).toISOString(),
               remainingMs: 60_000,
            },
         },
      } as never);
      const onOpenChange = vi.fn();
      render(
         <AutoTeamModal
            challengeId="chal-1"
            isOpen
            onOpenChange={onOpenChange}
         />
      );

      await waitFor(() =>
         expect(screen.getByTestId("auto-team-matrix")).toBeTruthy()
      );
      fireEvent.click(screen.getByText("Apply Preset 1"));

      await waitFor(() =>
         expect(screen.getByTestId("auto-team-acceptance-step")).toBeTruthy()
      );
      expect(screen.getByTestId("auto-team-cooldown").textContent).toBe("1:00");
      const accept = screen.getByTestId(
         "auto-team-accept-button"
      ) as HTMLButtonElement;
      expect(accept.disabled).toBe(true);
      expect(onOpenChange).not.toHaveBeenCalledWith(false);
   });

   it("enables Accept after the cooldown and releases the announcement", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
         vi.mocked(applyAutoTeamPresetAction).mockResolvedValue({
            ok: true,
            data: {
               teamFormationAnnouncement: {
                  id: "out-1",
                  acceptReadyAt: new Date(Date.now() + 60_000).toISOString(),
                  remainingMs: 60_000,
               },
            },
         } as never);
         const onOpenChange = vi.fn();
         render(
            <AutoTeamModal
               challengeId="chal-1"
               isOpen
               onOpenChange={onOpenChange}
            />
         );

         await waitFor(() =>
            expect(screen.getByTestId("auto-team-matrix")).toBeTruthy()
         );
         fireEvent.click(screen.getByText("Apply Preset 1"));
         await waitFor(() =>
            expect(screen.getByTestId("auto-team-acceptance-step")).toBeTruthy()
         );

         await act(async () => {
            vi.advanceTimersByTime(60_000);
         });

         const accept = screen.getByTestId(
            "auto-team-accept-button"
         ) as HTMLButtonElement;
         await waitFor(() => expect(accept.disabled).toBe(false));
         fireEvent.click(accept);

         await waitFor(() =>
            expect(acceptTeamFormationAnnouncementAction).toHaveBeenCalledWith({
               challengeId: "chal-1",
            })
         );
         await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
         expect(refreshMock).toHaveBeenCalled();
      } finally {
         vi.useRealTimers();
      }
   });

   it("reopens directly into the cooldown step from a pending announcement", async () => {
      vi.mocked(getAutoTeamPresetsAction).mockResolvedValue({
         ok: true,
         data: {
            challengeId: "chal-1",
            format: "TEAM_VS_TEAM" as AutoTeamEligibleFormat,
            presets: [],
            teamColors: [],
            candidates: [],
            pendingTeamFormationAnnouncement: {
               id: "out-1",
               acceptReadyAt: new Date().toISOString(),
               remainingMs: 0,
            },
         },
      } as never);
      const onOpenChange = vi.fn();
      render(
         <AutoTeamModal
            challengeId="chal-1"
            isOpen
            onOpenChange={onOpenChange}
         />
      );

      await waitFor(() =>
         expect(screen.getByTestId("auto-team-acceptance-step")).toBeTruthy()
      );
      expect(screen.getByTestId("auto-team-cooldown").textContent).toBe("0:00");
      const accept = screen.getByTestId(
         "auto-team-accept-button"
      ) as HTMLButtonElement;
      expect(accept.disabled).toBe(false);
      fireEvent.click(accept);

      await waitFor(() =>
         expect(acceptTeamFormationAnnouncementAction).toHaveBeenCalledWith({
            challengeId: "chal-1",
         })
      );
      await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
   });

   it("shows the accept error and keeps the modal open", async () => {
      vi.mocked(applyAutoTeamPresetAction).mockResolvedValue({
         ok: true,
         data: {
            teamFormationAnnouncement: {
               id: "out-1",
               acceptReadyAt: new Date().toISOString(),
               remainingMs: 0,
            },
         },
      } as never);
      vi.mocked(acceptTeamFormationAnnouncementAction).mockResolvedValue({
         ok: false,
         code: "COOLDOWN_ACTIVE",
         message: "Cooldown is still active. Try again in 5s.",
      });
      const onOpenChange = vi.fn();
      render(
         <AutoTeamModal
            challengeId="chal-1"
            isOpen
            onOpenChange={onOpenChange}
         />
      );

      await waitFor(() =>
         expect(screen.getByTestId("auto-team-matrix")).toBeTruthy()
      );
      fireEvent.click(screen.getByText("Apply Preset 1"));
      await waitFor(() =>
         expect(screen.getByTestId("auto-team-accept-button")).toBeTruthy()
      );
      const accept = screen.getByTestId(
         "auto-team-accept-button"
      ) as HTMLButtonElement;
      await waitFor(() => expect(accept.disabled).toBe(false));
      fireEvent.click(accept);

      await waitFor(() =>
         expect(
            screen.getByText("Cooldown is still active. Try again in 5s.")
         ).toBeTruthy()
      );
      expect(onOpenChange).not.toHaveBeenCalledWith(false);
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
