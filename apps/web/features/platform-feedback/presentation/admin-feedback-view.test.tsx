// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { AdminFeedbackView } from "./admin-feedback-view";

vi.mock("next/navigation", () => ({
   useRouter: () => ({ refresh: vi.fn() }),
}));

vi.mock(
   "@/features/platform-feedback/api/admin-platform-feedback.actions",
   () => ({
      createChallengeFeedbackVersionAction: vi.fn(),
      createPlatformFeedbackAction: vi.fn(),
      deletePlatformFeedbackAction: vi.fn(),
      getPlatformFeedbackResponsesAction: vi.fn(),
      setPlatformFeedbackStatusAction: vi.fn(),
      updatePlatformFeedbackAction: vi.fn(),
   })
);

vi.mock("sonner", () => ({
   toast: { success: vi.fn(), error: vi.fn() },
}));

const form = {
   id: "cmx1234567890abcdefghij",
   title: "Study routine",
   description: null,
   kind: "PLATFORM" as const,
   status: "ACTIVE" as const,
   isStrict: false,
   questions: [
      {
         id: "question-1",
         prompt: "How do you study?",
         isRequired: true,
         sortOrder: 0,
         type: "TEXT" as const,
         options: [],
      },
   ],
   hasResponses: false,
   responseCount: 0,
   createdAt: "2026-12-01T00:00:00.000Z",
   updatedAt: "2026-12-02T00:00:00.000Z",
};

afterEach(cleanup);

describe("AdminFeedbackView accessibility", () => {
   it("names the icon-only delete control with the form title", () => {
      render(<AdminFeedbackView initialForms={[form]} />);

      expect(
         screen.getByRole("button", { name: "Delete Study routine" })
      ).toBeTruthy();
   });

   it("renders forms as a list", () => {
      render(<AdminFeedbackView initialForms={[form]} />);

      expect(screen.getByRole("list")).toBeTruthy();
      expect(screen.getAllByRole("listitem")).toHaveLength(1);
   });

   it("opens a history draft in the editor without publishing it", async () => {
      const user = userEvent.setup();
      const activeChallengeForm = {
         ...form,
         id: "active-challenge-form",
         title: "Active challenge form",
         kind: "CHALLENGE" as const,
         status: "ACTIVE" as const,
      };
      const draftChallengeForm = {
         ...form,
         id: "draft-challenge-form",
         title: "Draft challenge feedback",
         kind: "CHALLENGE" as const,
         status: "DRAFT" as const,
      };

      render(
         <AdminFeedbackView
            initialForms={[activeChallengeForm, draftChallengeForm]}
         />
      );

      await user.click(
         screen.getByRole("button", {
            name: /show previous challenge feedback versions/i,
         })
      );
      await user.click(screen.getByRole("button", { name: "Edit draft" }));

      expect(
         screen.getByRole("heading", { name: "Edit challenge feedback" })
      ).toBeTruthy();
      expect(screen.getByDisplayValue("Draft challenge feedback")).toBeTruthy();
   });

   it("surfaces the challenge feedback card at the top when configured", () => {
      const challengeForm = {
         ...form,
         id: "challenge-feedback-default",
         title: "Challenge Feedback",
         kind: "CHALLENGE" as const,
         isStrict: true,
         hasResponses: true,
         responseCount: 3,
      };

      render(<AdminFeedbackView initialForms={[challengeForm, form]} />);

      expect(
         screen.getByRole("button", { name: "Edit challenge feedback" })
      ).toBeTruthy();
      expect(screen.getByRole("button", { name: "New version" })).toBeTruthy();
      expect(screen.getAllByRole("listitem")).toHaveLength(1);
   });
});
