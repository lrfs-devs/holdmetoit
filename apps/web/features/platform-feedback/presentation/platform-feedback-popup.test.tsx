// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { platformFeedbackDraftKey } from "../data/platform-feedback-draft";
import { PlatformFeedbackPopup } from "./platform-feedback-popup";

const actionMocks = vi.hoisted(() => ({
   dismiss: vi.fn(),
   submit: vi.fn(),
}));

const navigationMocks = vi.hoisted(() => ({ refresh: vi.fn() }));

const channelMocks = vi.hoisted(() => ({
   broadcast: vi.fn(),
   subscribe: vi.fn(),
}));

vi.mock("next/navigation", () => ({
   useRouter: () => ({ refresh: navigationMocks.refresh }),
   usePathname: () => "/",
}));

vi.mock("../api/platform-feedback-response.actions", () => ({
   dismissPlatformFeedbackAction: actionMocks.dismiss,
   submitPlatformFeedbackResponseAction: actionMocks.submit,
}));

vi.mock("sonner", () => ({
   toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("./platform-feedback-channel", () => ({
   broadcastPlatformFeedbackHandled: channelMocks.broadcast,
   subscribeToPlatformFeedbackHandled: channelMocks.subscribe,
}));

const nonStrictFeedback = {
   id: "form-1",
   title: "How is the study lounge?",
   description: "Tell us what to improve.",
   kind: "PLATFORM" as const,
   isStrict: false,
   questions: [
      {
         id: "q1",
         prompt: "How do you study?",
         isRequired: true,
         sortOrder: 0,
         type: "TEXT" as const,
         options: [],
      },
   ],
};

const strictFeedback = { ...nonStrictFeedback, isStrict: true };
const scopedNonStrictFeedback = {
   ...nonStrictFeedback,
   kind: "CHALLENGE" as const,
   challengeContext: { id: "chal-1", title: "Challenge" },
};

afterEach(cleanup);

beforeEach(() => {
   window.localStorage.clear();
   actionMocks.dismiss.mockReset();
   actionMocks.submit.mockReset();
   channelMocks.broadcast.mockReset();
   channelMocks.subscribe.mockReset();
   navigationMocks.refresh.mockReset();
   channelMocks.subscribe.mockImplementation(() => () => {});
});

describe("PlatformFeedbackPopup", () => {
   it("hides the close affordances and ignores Escape for strict feedback", async () => {
      const user = userEvent.setup();

      render(
         <PlatformFeedbackPopup feedback={strictFeedback} userId="user-1" />
      );

      expect(screen.queryByLabelText("Close dialog")).toBeNull();
      expect(screen.queryByRole("button", { name: "Not now" })).toBeNull();

      await user.keyboard("{Escape}");

      expect(screen.getByRole("dialog")).toBeTruthy();
   });

   it("dismisses non-strict feedback through the X control", async () => {
      const user = userEvent.setup();
      actionMocks.dismiss.mockResolvedValue({ ok: true });

      render(
         <PlatformFeedbackPopup feedback={nonStrictFeedback} userId="user-1" />
      );

      await user.click(screen.getByLabelText("Close dialog"));

      await waitFor(() => {
         expect(actionMocks.dismiss).toHaveBeenCalledWith({ id: "form-1" });
      });
      expect(channelMocks.broadcast).toHaveBeenCalledWith("form-1", null);
   });

   it("flushes a pending scoped draft before the dismissal callback", async () => {
      const user = userEvent.setup();
      const onDismissed = vi.fn();
      actionMocks.dismiss.mockResolvedValue({ ok: true });

      render(
         <PlatformFeedbackPopup
            feedback={scopedNonStrictFeedback}
            userId="user-1"
            onDismissed={onDismissed}
         />
      );

      await user.type(
         screen.getByRole("textbox", { name: /how do you study/i }),
         "Saved draft"
      );
      await user.click(screen.getByLabelText("Close dialog"));

      await waitFor(() => expect(onDismissed).toHaveBeenCalledOnce());
      const stored = window.localStorage.getItem(
         platformFeedbackDraftKey("user-1", "form-1", "chal-1")
      );
      expect(JSON.parse(stored ?? "{}").answers).toEqual({ q1: "Saved draft" });
   });

   it("closes when another tab handles the same form", async () => {
      render(
         <PlatformFeedbackPopup feedback={nonStrictFeedback} userId="user-1" />
      );

      const handleMessage = channelMocks.subscribe.mock.calls[0][0];
      act(() => handleMessage("form-1"));

      await waitFor(() => {
         expect(screen.queryByRole("dialog")).toBeNull();
      });
   });

   it("ignores handled messages for a different form", async () => {
      render(
         <PlatformFeedbackPopup feedback={nonStrictFeedback} userId="user-1" />
      );

      const handleMessage = channelMocks.subscribe.mock.calls[0][0];
      act(() => handleMessage("another-form"));

      expect(screen.getByRole("dialog")).toBeTruthy();
   });

   it("blocks submission until required answers are filled", async () => {
      const user = userEvent.setup();

      render(
         <PlatformFeedbackPopup feedback={nonStrictFeedback} userId="user-1" />
      );

      await user.click(screen.getByRole("button", { name: "Submit feedback" }));

      expect(screen.getByText("This question is required.")).toBeTruthy();
      expect(actionMocks.submit).not.toHaveBeenCalled();
   });

   it("associates and focuses the first invalid field", async () => {
      const user = userEvent.setup();

      render(
         <PlatformFeedbackPopup feedback={nonStrictFeedback} userId="user-1" />
      );

      await user.click(screen.getByRole("button", { name: "Submit feedback" }));

      const field = screen.getByRole("textbox", {
         name: /how do you study/i,
      });
      const describedBy = field.getAttribute("aria-describedby");

      expect(field.getAttribute("aria-required")).toBe("true");
      expect(field.getAttribute("aria-invalid")).toBe("true");
      expect(describedBy).toBeTruthy();
      expect(document.getElementById(describedBy!)?.textContent).toBe(
         "This question is required."
      );

      await waitFor(() => {
         expect(document.activeElement).toBe(field);
      });
   });
});

const pollFeedback = {
   id: "poll-form",
   title: "Quick poll",
   description: null,
   kind: "PLATFORM" as const,
   isStrict: false,
   questions: [
      {
         id: "q1",
         prompt: "Pick one",
         isRequired: true,
         sortOrder: 0,
         type: "CHOICE" as const,
         options: [
            { id: "o1", label: "One", sortOrder: 0 },
            { id: "o2", label: "Two", sortOrder: 1 },
         ],
      },
   ],
};

describe("PlatformFeedbackPopup poll questions", () => {
   it("requires a choice and focuses the first option", async () => {
      const user = userEvent.setup();

      render(<PlatformFeedbackPopup feedback={pollFeedback} userId="user-1" />);

      await user.click(screen.getByRole("button", { name: "Submit feedback" }));

      const group = screen.getByRole("radiogroup", { name: /pick one/i });
      const describedBy = group.getAttribute("aria-describedby");

      expect(screen.getByText("Choose an option.")).toBeTruthy();
      expect(group.getAttribute("aria-required")).toBe("true");
      expect(group.getAttribute("aria-invalid")).toBe("true");
      expect(document.getElementById(describedBy!)?.textContent).toBe(
         "Choose an option."
      );
      await waitFor(() => {
         expect(document.activeElement).toBe(
            screen.getByRole("radio", { name: "One" })
         );
      });
      expect(actionMocks.submit).not.toHaveBeenCalled();
   });

   it("submits the selected option id without any free text", async () => {
      const user = userEvent.setup();
      actionMocks.submit.mockResolvedValue({ ok: true });

      render(<PlatformFeedbackPopup feedback={pollFeedback} userId="user-1" />);

      await user.click(screen.getByRole("radio", { name: "Two" }));
      await user.click(screen.getByRole("button", { name: "Submit feedback" }));

      await waitFor(() => {
         expect(actionMocks.submit).toHaveBeenCalledWith({
            formId: "poll-form",
            answers: [{ questionId: "q1", optionId: "o2" }],
         });
      });
   });
});

const challengeRatingFeedback = {
   id: "challenge-feedback-default",
   title: "Challenge Feedback",
   description: "Rate your battle experience.",
   kind: "CHALLENGE" as const,
   isStrict: false,
   challengeContext: {
      id: "chal-1",
      title: "October Sprint",
   },
   questions: [
      {
         id: "q-rate",
         prompt: "How fair was the challenge?",
         isRequired: true,
         type: "RATING" as const,
         options: [],
      },
   ],
};

describe("PlatformFeedbackPopup handled submissions", () => {
   it("refreshes the controlled view for a Challenge submission", () => {
      const onSubmitted = vi.fn();
      const onDismissed = vi.fn();
      render(
         <PlatformFeedbackPopup
            feedback={{ ...challengeRatingFeedback, isStrict: true }}
            userId="user-1"
            controlledOpen={true}
            onSubmitted={onSubmitted}
            onDismissed={onDismissed}
         />
      );

      const handleMessage = channelMocks.subscribe.mock.calls[0][0];
      act(() =>
         handleMessage("challenge-feedback-default", "chal-1", {
            submitted: true,
         })
      );

      expect(onSubmitted).toHaveBeenCalledOnce();
      expect(onDismissed).not.toHaveBeenCalled();
      expect(navigationMocks.refresh).toHaveBeenCalledOnce();
   });

   it("does not refresh the controlled view for a dismissal event", () => {
      const onSubmitted = vi.fn();
      const onDismissed = vi.fn();
      render(
         <PlatformFeedbackPopup
            feedback={challengeRatingFeedback}
            userId="user-1"
            controlledOpen={true}
            onSubmitted={onSubmitted}
            onDismissed={onDismissed}
         />
      );

      const handleMessage = channelMocks.subscribe.mock.calls[0][0];
      act(() => handleMessage("challenge-feedback-default", "chal-1"));

      expect(onDismissed).toHaveBeenCalledOnce();
      expect(onSubmitted).not.toHaveBeenCalled();
      expect(navigationMocks.refresh).not.toHaveBeenCalled();
   });
});

describe("PlatformFeedbackPopup rating & challenge questions", () => {
   it("requires a rating selection and submits with challengeId", async () => {
      const user = userEvent.setup();
      actionMocks.submit.mockResolvedValue({ ok: true });

      render(
         <PlatformFeedbackPopup
            feedback={challengeRatingFeedback}
            userId="user-1"
         />
      );

      expect(screen.getByText("October Sprint")).toBeTruthy();

      await user.click(screen.getByRole("button", { name: "Submit feedback" }));
      expect(screen.getByText("Select a rating.")).toBeTruthy();
      expect(actionMocks.submit).not.toHaveBeenCalled();

      await user.click(screen.getByRole("radio", { name: "4 out of 5" }));
      await user.click(screen.getByRole("button", { name: "Submit feedback" }));

      await waitFor(() => {
         expect(actionMocks.submit).toHaveBeenCalledWith({
            formId: "challenge-feedback-default",
            challengeId: "chal-1",
            answers: [{ questionId: "q-rate", value: "4" }],
         });
      });
   });
});
