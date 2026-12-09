// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
   cleanup,
   fireEvent,
   render,
   screen,
   waitFor,
} from "@testing-library/react";
import { createElement } from "react";

import { enrollInChallengeAction } from "@/features/challenges/api/enroll-participant.actions";
import { EnrollmentModal } from "./enrollment-modal";

vi.mock("@/features/challenges/api/enroll-participant.actions", () => ({
   enrollInChallengeAction: vi.fn(),
}));

vi.mock("@/core/observability/logrocket", () => ({
   captureLogRocketException: vi.fn(),
   trackLogRocketEvent: vi.fn(),
}));

afterEach(cleanup);

beforeEach(() => {
   vi.clearAllMocks();
   vi.mocked(enrollInChallengeAction).mockResolvedValue({ ok: true });
});

function renderEnrollmentModal(
   props: Partial<React.ComponentProps<typeof EnrollmentModal>> = {}
) {
   return render(
      createElement(EnrollmentModal, {
         challengeId: "challenge-1",
         challengeTitle: "Autumn Study Challenge",
         isOpen: true,
         showTrigger: false,
         ...props,
      })
   );
}

describe("EnrollmentModal decimal weekly targets", () => {
   it.each(["24.5", "24,5"])(
      "converts %s hours to 24:30:00 and submits exact clock components",
      async (input) => {
         renderEnrollmentModal();

         const hoursInput = screen.getByLabelText(
            "So how many hours can you put in?"
         );
         fireEvent.change(hoursInput, { target: { value: input } });

         expect(screen.getByText("24:30:00")).toBeTruthy();

         fireEvent.submit(hoursInput.closest("form")!);

         await waitFor(() => {
            expect(enrollInChallengeAction).toHaveBeenCalledWith({
               challengeId: "challenge-1",
               teamId: undefined,
               hours: 24,
               minutes: 30,
               seconds: 0,
               leaveDays: 0,
            });
         });
      }
   );

   it("rejects a decimal target below the configured minimum", () => {
      renderEnrollmentModal();

      const hoursInput = screen.getByLabelText(
         "So how many hours can you put in?"
      );
      fireEvent.change(hoursInput, { target: { value: "0.5" } });
      fireEvent.submit(hoursInput.closest("form")!);

      expect(
         screen.getByText("Weekly target must be at least 1 hour.")
      ).toBeTruthy();
      expect(enrollInChallengeAction).not.toHaveBeenCalled();
   });

   it("allows fractional targets within exact custom bounds", async () => {
      renderEnrollmentModal({
         minTargetSeconds: 5_400,
         maxTargetSeconds: 6_300,
      });

      const hoursInput = screen.getByLabelText(
         "So how many hours can you put in?"
      );
      fireEvent.change(hoursInput, { target: { value: "1.75" } });
      fireEvent.submit(hoursInput.closest("form")!);

      await waitFor(() => {
         expect(enrollInChallengeAction).toHaveBeenCalledWith(
            expect.objectContaining({ hours: 1, minutes: 45, seconds: 0 })
         );
      });
   });
});
