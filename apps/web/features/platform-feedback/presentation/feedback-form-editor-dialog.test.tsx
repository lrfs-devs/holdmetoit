// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { updatePlatformFeedbackAction } from "@/features/platform-feedback/api/admin-platform-feedback.actions";

import { FeedbackFormEditorDialog } from "./feedback-form-editor-dialog";

vi.mock(
   "@/features/platform-feedback/api/admin-platform-feedback.actions",
   () => ({
      createPlatformFeedbackAction: vi.fn(),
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

function renderEditor() {
   return render(
      <FeedbackFormEditorDialog
         isOpen
         form={form}
         onClose={vi.fn()}
         onSaved={vi.fn()}
      />
   );
}

describe("FeedbackFormEditorDialog accessibility", () => {
   it("names each question textarea with its question heading", () => {
      renderEditor();

      const question = screen.getByRole("textbox", { name: "Question 1" });
      const labelledBy = question.getAttribute("aria-labelledby");

      expect(labelledBy).toBeTruthy();
      expect(document.getElementById(labelledBy!)?.textContent).toContain(
         "Question 1"
      );
   });

   it("wires the Required label to the checkbox control", async () => {
      const user = userEvent.setup();
      renderEditor();

      const checkbox = screen.getByRole("checkbox", { name: "Required" });
      expect(checkbox.getAttribute("aria-checked")).toBe("true");

      await user.click(screen.getByText("Required"));

      expect(checkbox.getAttribute("aria-checked")).toBe("false");
   });

   it("names and describes the strict switch from visible text", () => {
      renderEditor();

      const strictSwitch = screen.getByRole("switch", {
         name: "Strict feedback",
      });
      const describedBy = strictSwitch.getAttribute("aria-describedby");

      expect(describedBy).toBe("platform-feedback-strict-help");
      expect(document.getElementById(describedBy!)?.textContent).toContain(
         "Users cannot close the popup"
      );
   });
});

const pollForm = {
   ...form,
   questions: [
      {
         id: "question-1",
         prompt: "How do you study?",
         isRequired: true,
         sortOrder: 0,
         type: "CHOICE" as const,
         options: [
            { id: "option-1", label: "Morning", sortOrder: 0 },
            { id: "option-2", label: "Evening", sortOrder: 1 },
         ],
      },
   ],
};

function renderPollEditor() {
   return render(
      <FeedbackFormEditorDialog
         isOpen
         form={pollForm}
         onClose={vi.fn()}
         onSaved={vi.fn()}
      />
   );
}

describe("FeedbackFormEditorDialog poll questions", () => {
   beforeEach(() => {
      vi.mocked(updatePlatformFeedbackAction).mockClear();
   });

   it("saves edited poll options in display order", async () => {
      const user = userEvent.setup();
      vi.mocked(updatePlatformFeedbackAction).mockResolvedValue({
         ok: true,
         data: { id: form.id },
      });

      renderPollEditor();

      const firstOption = screen.getByRole("textbox", {
         name: "Question 1 option 1",
      });
      const secondOption = screen.getByRole("textbox", {
         name: "Question 1 option 2",
      });

      expect(
         screen.getByRole("combobox", { name: "Answer type" })
      ).toBeTruthy();

      await user.clear(firstOption);
      await user.type(firstOption, "Mornings");
      await user.clear(secondOption);
      await user.type(secondOption, "Evenings");
      await user.click(screen.getByRole("button", { name: "Save changes" }));

      await waitFor(() => {
         expect(updatePlatformFeedbackAction).toHaveBeenCalledWith({
            id: form.id,
            title: "Study routine",
            description: "",
            isStrict: false,
            questions: [
               {
                  prompt: "How do you study?",
                  isRequired: true,
                  type: "CHOICE",
                  options: [{ label: "Mornings" }, { label: "Evenings" }],
               },
            ],
         });
      });
   });

   it("blocks a poll with duplicate option labels", async () => {
      const user = userEvent.setup();
      renderPollEditor();

      const secondOption = screen.getByRole("textbox", {
         name: "Question 1 option 2",
      });

      await user.clear(secondOption);
      await user.type(secondOption, "morning");
      await user.click(screen.getByRole("button", { name: "Save changes" }));

      expect(
         screen.getByText("Poll option labels must be unique.")
      ).toBeTruthy();
      expect(updatePlatformFeedbackAction).not.toHaveBeenCalled();
   });
});
