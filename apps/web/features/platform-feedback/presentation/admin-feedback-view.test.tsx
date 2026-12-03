// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { AdminFeedbackView } from "./admin-feedback-view";

vi.mock("next/navigation", () => ({
   useRouter: () => ({ refresh: vi.fn() }),
}));

vi.mock(
   "@/features/platform-feedback/api/admin-platform-feedback.actions",
   () => ({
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
});
