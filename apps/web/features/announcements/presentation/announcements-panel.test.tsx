// @vitest-environment jsdom
import {
   cleanup,
   fireEvent,
   render,
   screen,
   waitFor,
   within,
} from "@testing-library/react";
import {
   afterEach,
   beforeAll,
   beforeEach,
   describe,
   expect,
   it,
   vi,
} from "vitest";
import { buildAnnouncementPreview } from "../domain/announcement-preview";
import type {
   AnnouncementAdminView,
   AnnouncementGuildOptions,
} from "../domain/announcement.types";

beforeAll(() => {
   if (!globalThis.ResizeObserver) {
      class ResizeObserverMock {
         observe() {}
         unobserve() {}
         disconnect() {}
      }
      globalThis.ResizeObserver =
         ResizeObserverMock as unknown as typeof ResizeObserver;
   }
   if (!Element.prototype.scrollIntoView) {
      Element.prototype.scrollIntoView = vi.fn();
   }
   if (!Element.prototype.hasPointerCapture) {
      Element.prototype.hasPointerCapture = () => false;
   }
   if (!Element.prototype.releasePointerCapture) {
      Element.prototype.releasePointerCapture = () => {};
   }
});

const mocks = vi.hoisted(() => ({
   routerRefresh: vi.fn(),
   toast: {
      success: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
   },
   actions: {
      previewAnnouncementAction: vi.fn(),
      requeueAnnouncementAction: vi.fn(),
      saveAnnouncementScheduleAction: vi.fn(),
      saveAnnouncementSetupAction: vi.fn(),
      saveAnnouncementTemplateAction: vi.fn(),
      setAnnouncementKindEnabledAction: vi.fn(),
      setAnnouncementsEnabledAction: vi.fn(),
      testAnnouncementAction: vi.fn(),
   },
}));

vi.mock("next/navigation", () => ({
   useRouter: () => ({ refresh: mocks.routerRefresh }),
}));
vi.mock("sonner", () => ({ toast: mocks.toast }));
vi.mock("../api/announcement.actions", () => mocks.actions);

import { AnnouncementsPanel } from "./announcements-panel";

const view: AnnouncementAdminView = {
   templates: [],
   schedule: {
      enabled: true,
      createdLeadSec: null,
      teamFormationSec: null,
      startedOffsetSec: null,
      endedOffsetSec: null,
      updatedAt: null,
   },
   outbox: [
      {
         id: "out-1",
         kind: "CHALLENGE_CREATED",
         challengeId: "chal-1",
         challengeTitle: "First Challenge",
         channelId: "1503063279423979551",
         status: "FAILED",
         attempts: 3,
         lastError: "Failed to deliver the announcement to Discord.",
         dedupeKey: "created:chal-1",
         sentAt: null,
         messageId: null,
         createdAt: "2026-12-29T10:00:00.000Z",
         acceptReadyAt: null,
      },
      {
         id: "out-2",
         kind: "TEAM_FORMATION_DONE",
         challengeId: "chal-2",
         challengeTitle: "Second Challenge",
         channelId: "1503063279423979551",
         status: "PENDING",
         attempts: 0,
         lastError: null,
         dedupeKey: "teamformed:chal-2",
         sentAt: null,
         messageId: null,
         createdAt: "2027-01-01T00:00:00.000Z",
         acceptReadyAt: "2027-01-01T00:01:00.000Z",
      },
      {
         id: "out-3",
         kind: "CHALLENGE_STARTED",
         challengeId: "chal-3",
         challengeTitle: "Third Challenge",
         channelId: "1503063279423979551",
         status: "SENT",
         attempts: 1,
         lastError: null,
         dedupeKey: "started:chal-3",
         sentAt: "2027-01-02T10:00:05.000Z",
         messageId: "discord-message-3",
         createdAt: "2027-01-02T10:00:00.000Z",
         acceptReadyAt: null,
      },
      {
         id: "out-4",
         kind: "TEAM_FORMATION_DONE",
         challengeId: "chal-4",
         challengeTitle: "Fourth Challenge",
         channelId: "1503063279423979551",
         status: "SKIPPED",
         attempts: 0,
         lastError: "Declined by admin",
         dedupeKey: "teamformed:chal-4",
         sentAt: null,
         messageId: null,
         createdAt: "2027-01-02T11:00:00.000Z",
         acceptReadyAt: null,
      },
   ],
   settings: { channelId: "1503063279423979551", enabled: true },
};

const guildOptions: AnnouncementGuildOptions = {
   available: true,
   reason: null,
   roles: [
      { id: "900000000000000001", name: "Winter Grind Participants", color: 0 },
      { id: "900000000000000002", name: "Winter Grind Participants", color: 0 },
      { id: "900000000000000003", name: "Top Scorer", color: 0 },
      { id: "900000000000000004", name: "Team Elves", color: 0 },
      { id: "900000000000000005", name: "Team Reindeers", color: 0 },
   ],
   channels: [
      {
         id: "1503063279423979551",
         name: "challenge-announcements",
         categoryId: null,
         categoryName: null,
      },
   ],
   emojis: [],
};

beforeEach(() => {
   vi.clearAllMocks();
   mocks.actions.previewAnnouncementAction.mockImplementation(
      async (input: {
         kind: Parameters<typeof buildAnnouncementPreview>[0]["kind"];
         format: Parameters<typeof buildAnnouncementPreview>[0]["format"];
         title: string;
         body: string;
      }) => ({ ok: true as const, data: buildAnnouncementPreview(input) })
   );
   mocks.actions.saveAnnouncementTemplateAction.mockResolvedValue({
      ok: true,
      data: view,
   });
   mocks.actions.saveAnnouncementScheduleAction.mockResolvedValue({
      ok: true,
      data: view,
   });
   mocks.actions.saveAnnouncementSetupAction.mockResolvedValue({
      ok: true,
      data: view,
   });
   mocks.actions.setAnnouncementKindEnabledAction.mockResolvedValue({
      ok: true,
      data: view,
   });
   mocks.actions.setAnnouncementsEnabledAction.mockResolvedValue({
      ok: true,
      data: view,
   });
   mocks.actions.requeueAnnouncementAction.mockResolvedValue({
      ok: true,
      data: view,
   });
   mocks.actions.testAnnouncementAction.mockResolvedValue({
      ok: true,
      data: { channelId: "1503063279423979551" },
   });
});

afterEach(cleanup);

function renderPanel() {
   return render(
      <AnnouncementsPanel initialView={view} guildOptions={guildOptions} />
   );
}

describe("AnnouncementsPanel", () => {
   it("renders the event workspace, plain-language event rail and live preview", async () => {
      renderPanel();

      expect(
         screen.getByRole("heading", { name: "Challenge announcements" })
      ).toBeTruthy();
      expect(
         screen.getByRole("tab", { name: "Messages", selected: true })
      ).toBeTruthy();

      const preview = screen.getByLabelText("Message preview");
      await waitFor(() => {
         expect(
            within(preview).getByText(/Winter Grind Is Live/i)
         ).toBeTruthy();
      });
   });

   it("keeps unsaved drafts across event switches and saves without enabled", async () => {
      renderPanel();
      const titleInput = screen.getByLabelText("Title") as HTMLInputElement;
      fireEvent.change(titleInput, { target: { value: "Custom title" } });
      expect(screen.getByText("Unsaved changes")).toBeTruthy();

      fireEvent.click(
         screen.getByRole("button", {
            name: /Challenge created.*When a host creates/i,
         })
      );
      expect(
         (screen.getByLabelText("Title") as HTMLInputElement).value
      ).toContain("{CHALLENGE_NAME}");

      fireEvent.click(
         screen.getByRole("button", {
            name: /Challenge starts.*When the challenge starts/i,
         })
      );
      expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe(
         "Custom title"
      );

      fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
      await waitFor(() => {
         expect(
            mocks.actions.saveAnnouncementTemplateAction
         ).toHaveBeenCalled();
      });
      const payload =
         mocks.actions.saveAnnouncementTemplateAction.mock.calls[0]?.[0];
      expect(payload).toMatchObject({
         kind: "CHALLENGE_STARTED",
         format: null,
         title: "Custom title",
         channelId: null,
      });
      expect("enabled" in payload).toBe(false);
   });

   it("toggles an event immediately through the kind toggle action", async () => {
      renderPanel();
      const toggle = screen.getByRole("switch", {
         name: "Send Challenge starts announcement",
      });
      fireEvent.click(toggle);

      await waitFor(() => {
         expect(
            mocks.actions.setAnnouncementKindEnabledAction
         ).toHaveBeenCalledWith({
            kind: "CHALLENGE_STARTED",
            enabled: false,
         });
      });
   });

   it("shows format override state and saves a format-specific template", async () => {
      renderPanel();
      fireEvent.click(screen.getByRole("button", { name: "Solos" }));

      expect(screen.queryByText("Built-in default")).toBeNull();
      expect(
         screen.getByText(
            "No Solos version yet. Saving creates one for Solos challenges."
         )
      ).toBeTruthy();
      expect(screen.queryByText("Fits in one Discord message")).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
      await waitFor(() => {
         expect(
            mocks.actions.saveAnnouncementTemplateAction
         ).toHaveBeenCalledWith(expect.objectContaining({ format: "SOLOS" }));
      });
   });

   it("resets to default copy without saving", () => {
      renderPanel();
      const titleInput = screen.getByLabelText("Title") as HTMLInputElement;
      fireEvent.change(titleInput, { target: { value: "Custom" } });
      fireEvent.click(screen.getByRole("button", { name: "Reset to default" }));

      expect(titleInput.value).toContain("{CHALLENGE_NAME}");
      expect(mocks.toast.info).toHaveBeenCalledWith(
         "Default copy loaded. Save changes to keep it."
      );
      expect(
         mocks.actions.saveAnnouncementTemplateAction
      ).not.toHaveBeenCalled();
   });

   it("inserts a variable into the message and marks the draft dirty", async () => {
      renderPanel();
      const message = screen.getByLabelText("Message") as HTMLTextAreaElement;
      message.setSelectionRange(message.value.length, message.value.length);
      fireEvent.click(screen.getByRole("button", { name: "Insert variable" }));
      fireEvent.click(await screen.findByText("Challenge title"));

      expect(message.value.endsWith("{challengeTitle}")).toBe(true);
      expect(screen.getByText("Unsaved changes")).toBeTruthy();
   });

   it("autocompletes server roles with @ and renders the role label in preview", async () => {
      renderPanel();
      const message = screen.getByLabelText("Message") as HTMLTextAreaElement;
      fireEvent.change(message, { target: { value: "Hello @Winter" } });

      fireEvent.keyDown(message, { key: "Enter" });

      expect(message.value).toBe("Hello <@&900000000000000001> ");
      await waitFor(() => {
         expect(
            within(screen.getByLabelText("Message preview")).getByText(
               "@Winter Grind Participants"
            )
         ).toBeTruthy();
      });
      expect(screen.queryByText("Built-in default")).toBeNull();
      expect(screen.queryByText("Fits in one Discord message")).toBeNull();
   });

   it("sends a test message to the admin's Discord DMs without requiring a channel", async () => {
      renderPanel();
      await waitFor(() => {
         expect(
            within(screen.getByLabelText("Message preview")).getByText(
               /Winter Grind Is Live/i
            )
         ).toBeTruthy();
      });
      fireEvent.click(
         screen.getByRole("button", { name: "Send test message" })
      );

      await waitFor(() => {
         expect(mocks.actions.testAnnouncementAction).toHaveBeenCalledWith(
            expect.objectContaining({
               kind: "CHALLENGE_STARTED",
               format: null,
            })
         );
      });
      expect(
         mocks.actions.testAnnouncementAction.mock.calls[0]?.[0]
      ).not.toHaveProperty("channelId");
      expect(mocks.toast.success).toHaveBeenCalledWith(
         "Test message sent to your Discord DMs."
      );
   });

   it("converts timing controls to offsets without an enrollment reminder", async () => {
      renderPanel();
      fireEvent.click(screen.getByRole("tab", { name: "Timing" }));
      expect(
         screen.getByRole("heading", { name: "When messages send" })
      ).toBeTruthy();
      expect(screen.queryByText("Enrollment reminder")).toBeNull();

      fireEvent.change(screen.getByLabelText("Start timing direction"), {
         target: { value: "before" },
      });
      fireEvent.change(screen.getByLabelText("Start timing amount"), {
         target: { value: "12" },
      });
      fireEvent.change(screen.getByLabelText("Start timing unit"), {
         target: { value: "hours" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Save timing" }));

      await waitFor(() => {
         expect(
            mocks.actions.saveAnnouncementScheduleAction
         ).toHaveBeenCalledWith({
            createdLeadSec: 0,
            startedOffsetSec: -43200,
            endedOffsetSec: 0,
         });
      });
   });

   it("shows event names and retry buttons for sent and failed delivery history rows", async () => {
      renderPanel();
      fireEvent.click(screen.getByRole("tab", { name: "Delivery history" }));

      expect(screen.getByText("First Challenge")).toBeTruthy();
      expect(screen.getByText("Third Challenge")).toBeTruthy();
      expect(screen.getByText("Fourth Challenge")).toBeTruthy();
      expect(screen.getByText("Needs attention")).toBeTruthy();
      expect(screen.getByText("Awaiting acceptance")).toBeTruthy();
      expect(screen.getByText("Sent")).toBeTruthy();
      expect(screen.getByText("Declined")).toBeTruthy();
      expect(
         screen.getByText(
            "Discord temporarily rejected the message. Try again."
         )
      ).toBeTruthy();
      expect(screen.getAllByRole("button", { name: "Retry" })).toHaveLength(3);
      expect(screen.queryByTestId("retry-announcement-out-2")).toBeNull();
      expect(screen.getByTestId("retry-announcement-out-4")).toBeTruthy();

      fireEvent.click(screen.getByTestId("retry-announcement-out-1"));
      await waitFor(() => {
         expect(mocks.actions.requeueAnnouncementAction).toHaveBeenCalledWith({
            outboxId: "out-1",
         });
      });
      fireEvent.click(screen.getByTestId("retry-announcement-out-3"));
      await waitFor(() => {
         expect(mocks.actions.requeueAnnouncementAction).toHaveBeenCalledWith({
            outboxId: "out-3",
         });
      });
      fireEvent.click(screen.getByTestId("retry-announcement-out-4"));
      await waitFor(() => {
         expect(mocks.actions.requeueAnnouncementAction).toHaveBeenCalledWith({
            outboxId: "out-4",
         });
      });
      expect(mocks.toast.success).toHaveBeenCalledWith(
         "Message added back to the queue."
      );
   });

   it("toggles all announcements through the master switch", async () => {
      renderPanel();
      fireEvent.click(
         screen.getByRole("switch", { name: "All announcements" })
      );

      await waitFor(() => {
         expect(
            mocks.actions.setAnnouncementsEnabledAction
         ).toHaveBeenCalledWith({ enabled: false });
      });
   });

   it("renders Settings with only the default channel and saves setup", async () => {
      renderPanel();
      fireEvent.click(screen.getByRole("tab", { name: "Settings" }));

      expect(screen.getByRole("heading", { name: "Settings" })).toBeTruthy();
      expect(screen.queryByText("Roles & settings")).toBeNull();
      expect(screen.queryByText("Ping role")).toBeNull();
      expect(screen.queryByText("Participant role")).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
      await waitFor(() => {
         expect(mocks.actions.saveAnnouncementSetupAction).toHaveBeenCalledWith(
            {
               channelId: "1503063279423979551",
            }
         );
      });
   });
});
