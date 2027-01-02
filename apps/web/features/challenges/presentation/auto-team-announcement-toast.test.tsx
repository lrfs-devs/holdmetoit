// @vitest-environment jsdom
import * as React from "react";
import {
   act,
   cleanup,
   fireEvent,
   render,
   screen,
   waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
   custom: vi.fn(),
   dismiss: vi.fn(),
   refresh: vi.fn(),
   accept: vi.fn(),
   decline: vi.fn(),
}));

vi.mock("sonner", () => ({
   toast: {
      custom: mocks.custom,
      dismiss: mocks.dismiss,
   },
}));

vi.mock("next/navigation", () => ({
   useRouter: () => ({ refresh: mocks.refresh }),
}));

vi.mock("@/features/challenges/api/auto-team.actions", () => ({
   acceptTeamFormationAnnouncementAction: mocks.accept,
   declineTeamFormationAnnouncementAction: mocks.decline,
}));

import {
   dismissAutoTeamAnnouncementToast,
   showAutoTeamAnnouncementToast,
} from "./auto-team-announcement-toast";

let capturedRender: ((toastId: number | string) => React.ReactElement) | null =
   null;
let capturedOptions: Record<string, unknown> | null = null;

function renderPendingToast(
   overrides: Partial<{
      challengeId: string;
      acceptReadyAt: string;
      remainingMs: number;
   }> = {}
) {
   const input = {
      challengeId: "chal-1",
      acceptReadyAt: new Date(Date.now() + 60_000).toISOString(),
      remainingMs: 60_000,
      ...overrides,
   };
   showAutoTeamAnnouncementToast(input);
   if (!capturedRender) throw new Error("toast.custom was not called");
   return {
      input,
      ...render(capturedRender("toast-1")),
   };
}

beforeEach(() => {
   vi.clearAllMocks();
   capturedRender = null;
   capturedOptions = null;
   let nextId = 1;
   mocks.custom.mockImplementation(
      (
         renderFn: (toastId: number | string) => React.ReactElement,
         options: Record<string, unknown>
      ) => {
         capturedRender = renderFn;
         capturedOptions = options;
         return `toast-${nextId++}`;
      }
   );
   mocks.accept.mockResolvedValue({ ok: true });
   mocks.decline.mockResolvedValue({ ok: true });
});

afterEach(() => {
   cleanup();
   dismissAutoTeamAnnouncementToast("chal-1");
   vi.useRealTimers();
});

describe("auto-team announcement toast", () => {
   it("registers a persistent top-right custom toast and shows immediate Accept", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2027-01-01T00:00:00.000Z"));

      renderPendingToast({
         acceptReadyAt: "2027-01-01T00:01:00.000Z",
         remainingMs: 60_000,
      });

      expect(capturedOptions).toMatchObject({
         position: "top-right",
         duration: Infinity,
         dismissible: false,
         testId: "auto-team-announcement-toast",
      });
      expect(
         screen.getByTestId("auto-team-announcement-toast-countdown")
            .textContent
      ).toBe("1:00");
      const accept = screen.getByTestId(
         "auto-team-announcement-toast-accept"
      ) as HTMLButtonElement;
      expect(accept.disabled).toBe(false);
      expect(
         screen.getByTestId("auto-team-announcement-toast-decline")
      ).toBeTruthy();
   });

   it("accepts immediately while the countdown is still running", async () => {
      renderPendingToast();

      fireEvent.click(
         screen.getByTestId("auto-team-announcement-toast-accept")
      );

      await waitFor(() =>
         expect(mocks.accept).toHaveBeenCalledWith({ challengeId: "chal-1" })
      );
      expect(mocks.dismiss).toHaveBeenCalledWith("toast-1");
      expect(mocks.refresh).toHaveBeenCalled();
   });

   it("declines the pending announcement and dismisses the toast", async () => {
      renderPendingToast();

      fireEvent.click(
         screen.getByTestId("auto-team-announcement-toast-decline")
      );

      await waitFor(() =>
         expect(mocks.decline).toHaveBeenCalledWith({ challengeId: "chal-1" })
      );
      expect(mocks.dismiss).toHaveBeenCalledWith("toast-1");
      expect(mocks.refresh).toHaveBeenCalled();
   });

   it("shows an inline error when accepting fails and keeps the toast available", async () => {
      mocks.accept.mockResolvedValue({
         ok: false,
         code: "ACCEPT_FAILED",
         message: "Failed to accept the team formation announcement.",
      });
      renderPendingToast();

      fireEvent.click(
         screen.getByTestId("auto-team-announcement-toast-accept")
      );

      expect(
         await screen.findByText(
            "Failed to accept the team formation announcement."
         )
      ).toBeTruthy();
      expect(mocks.dismiss).not.toHaveBeenCalled();
   });

   it("switches to sending and auto-dismisses when the countdown expires", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2027-01-01T00:00:00.000Z"));
      renderPendingToast({
         acceptReadyAt: "2027-01-01T00:00:05.000Z",
         remainingMs: 5_000,
      });

      expect(
         screen.getByTestId("auto-team-announcement-toast-countdown")
            .textContent
      ).toBe("0:05");

      act(() => {
         vi.advanceTimersByTime(5_000);
      });

      expect(
         screen.getByText("Sending the team formation announcement…")
      ).toBeTruthy();
      expect(
         screen.queryByTestId("auto-team-announcement-toast-accept")
      ).toBeNull();
      expect(mocks.accept).not.toHaveBeenCalled();
      expect(mocks.decline).not.toHaveBeenCalled();

      act(() => {
         vi.advanceTimersByTime(1_500);
      });
      expect(mocks.dismiss).toHaveBeenCalledWith("toast-1");
   });

   it("dismisses the tracked toast and ignores repeated dismissals", () => {
      renderPendingToast();
      expect(mocks.custom).toHaveBeenCalledTimes(1);

      dismissAutoTeamAnnouncementToast("chal-1");
      dismissAutoTeamAnnouncementToast("chal-1");

      expect(mocks.dismiss).toHaveBeenCalledTimes(1);
      expect(mocks.dismiss).toHaveBeenCalledWith("toast-1");
   });
});
