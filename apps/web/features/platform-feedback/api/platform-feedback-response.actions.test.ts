import { beforeEach, describe, expect, it, vi } from "vitest";

import {
   dismissPlatformFeedbackAction,
   submitPlatformFeedbackResponseAction,
} from "./platform-feedback-response.actions";
import {
   MAX_SESSION_DISMISSALS,
   platformFeedbackDismissCookieName,
} from "../domain/platform-feedback-cookies";

const FORM_ID = "clx1234567890abcdefghij";

const repoMocks = vi.hoisted(() => {
   class PlatformFeedbackError extends Error {
      readonly code: string;

      constructor(code: string, message: string) {
         super(message);
         this.name = "PlatformFeedbackError";
         this.code = code;
      }
   }

   return {
      dismiss: vi.fn(),
      submit: vi.fn(),
      PlatformFeedbackError,
   };
});

vi.mock("../data/platform-feedback.repository", () => ({
   dismissPlatformFeedback: repoMocks.dismiss,
   submitPlatformFeedbackResponse: repoMocks.submit,
   PlatformFeedbackError: repoMocks.PlatformFeedbackError,
}));

vi.mock("@/features/auth/api/require-session", () => ({
   AuthError: class AuthError extends Error {},
   requireSessionUser: vi.fn(async () => ({
      id: "user-1",
      name: "Afnan",
      displayName: "Afnan",
      username: "afnan",
      discordId: "123",
   })),
}));

vi.mock("@/features/auth/api/require-participant", () => ({
   ParticipantAccessError: class ParticipantAccessError extends Error {
      code = "NOT_ENROLLED";
   },
   requireOwnedParticipant: vi.fn(async () => ({
      id: "part-1",
      challenge: { id: "chal-1", title: "October Sprint" },
   })),
}));

vi.mock("@/core/db", () => ({
   prisma: {
      challenge: { findUnique: vi.fn() },
   },
}));

vi.mock("@/core/cache", () => ({
   cacheTags: { challengeScoreboard: (id: string) => `scoreboard:${id}` },
   invalidateTags: vi.fn(),
}));

vi.mock("next/cache", () => ({
   revalidatePath: vi.fn(),
}));

vi.mock("@/core/env/server", () => ({
   getServerEnv: () => ({ AUTH_URL: "https://holdmetoit.com" }),
}));

vi.mock("@/core/observability/logger", () => ({
   createLogger: () => ({ warn: vi.fn(), info: vi.fn() }),
   logEvents: { feedbackDiscordDispatchFailed: "feedback.discord.failed" },
}));

vi.mock("@/features/wrapped/data/challenge-feedback.service", () => ({
   sendChallengeFeedbackToDiscord: vi.fn(async () => ({ success: true })),
}));

const featureMocks = vi.hoisted(() => ({
   isFeatureEnabled: vi.fn(async () => true),
}));

vi.mock("@/features/feature-flags/api/server", () => ({
   isFeatureEnabled: featureMocks.isFeatureEnabled,
}));

const cookieStore = vi.hoisted(() => ({
   getAll: vi.fn(),
   set: vi.fn(),
   delete: vi.fn(),
}));

vi.mock("next/headers", () => ({
   cookies: vi.fn(async () => cookieStore),
}));

beforeEach(() => {
   vi.clearAllMocks();
   cookieStore.getAll.mockReturnValue([]);
   repoMocks.dismiss.mockResolvedValue({ id: "response-1" });
   featureMocks.isFeatureEnabled.mockResolvedValue(true);
});

describe("submitPlatformFeedbackResponseAction", () => {
   it("passes text and poll answers through with the session user", async () => {
      repoMocks.submit.mockResolvedValue({
         id: "response-1",
         formTitle: "Survey",
         kind: "PLATFORM",
         submittedAnswers: [],
      });

      const result = await submitPlatformFeedbackResponseAction({
         formId: FORM_ID,
         answers: [
            { questionId: "q-text", value: "Deep work" },
            { questionId: "q-choice", optionId: "option-1" },
         ],
      });

      expect(result).toEqual({ ok: true });
      expect(repoMocks.submit).toHaveBeenCalledWith({
         formId: FORM_ID,
         userId: "user-1",
         challengeId: undefined,
         answers: [
            { questionId: "q-text", value: "Deep work" },
            { questionId: "q-choice", optionId: "option-1" },
         ],
      });
   });

   it("scopes challenge feedback submissions and verifies participant ownership", async () => {
      repoMocks.submit.mockResolvedValue({
         id: "response-2",
         formTitle: "Challenge Feedback",
         kind: "CHALLENGE",
         submittedAnswers: [
            {
               prompt: "Fairness?",
               type: "RATING",
               answerText: "5",
               ratingValue: 5,
            },
         ],
      });

      const result = await submitPlatformFeedbackResponseAction({
         formId: FORM_ID,
         challengeId: "chal-1",
         answers: [{ questionId: "q-rate", value: "5" }],
      });

      expect(result).toEqual({ ok: true });
      expect(repoMocks.submit).toHaveBeenCalledWith({
         formId: FORM_ID,
         userId: "user-1",
         challengeId: "chal-1",
         answers: [{ questionId: "q-rate", value: "5" }],
      });
   });

   it("rejects an answer with neither value nor optionId", async () => {
      const result = await submitPlatformFeedbackResponseAction({
         formId: FORM_ID,
         answers: [{ questionId: "q-empty" }],
      });

      expect(result).toMatchObject({ ok: false, code: "VALIDATION_ERROR" });
      expect(repoMocks.submit).not.toHaveBeenCalled();
   });

   it("short-circuits when the feature flag is disabled", async () => {
      featureMocks.isFeatureEnabled.mockResolvedValue(false);

      const result = await submitPlatformFeedbackResponseAction({
         formId: FORM_ID,
         answers: [{ questionId: "q-text", value: "answer" }],
      });

      expect(result).toMatchObject({ ok: false, code: "FEATURE_DISABLED" });
      expect(repoMocks.submit).not.toHaveBeenCalled();
   });
});

describe("dismissPlatformFeedbackAction", () => {
   it("sets an httpOnly session cookie without maxAge", async () => {
      const result = await dismissPlatformFeedbackAction({ id: FORM_ID });

      expect(result).toEqual({ ok: true });
      expect(cookieStore.set).toHaveBeenCalledWith(
         expect.objectContaining({
            name: platformFeedbackDismissCookieName(FORM_ID),
            value: expect.any(String),
            httpOnly: true,
            sameSite: "lax",
            path: "/",
         })
      );
      expect(cookieStore.set.mock.calls[0][0]).not.toHaveProperty("maxAge");
      expect(cookieStore.set.mock.calls[0][0]).not.toHaveProperty("expires");
   });

   it("evicts exactly one oldest other cookie at the cap", async () => {
      const existing = Array.from(
         { length: MAX_SESSION_DISMISSALS },
         (_, i) => ({
            name: platformFeedbackDismissCookieName(
               `clx1234567890abcdefgh${String(i).padStart(2, "0")}`
            ),
            value: String(i + 1),
         })
      );

      cookieStore.getAll.mockReturnValue(existing);

      await dismissPlatformFeedbackAction({ id: FORM_ID });

      expect(cookieStore.delete).toHaveBeenCalledTimes(1);
      expect(cookieStore.delete).toHaveBeenCalledWith(existing[0].name);
   });

   it("does not evict when the form already owns a dismissal cookie", async () => {
      const existing = Array.from(
         { length: MAX_SESSION_DISMISSALS },
         (_, i) => ({
            name: platformFeedbackDismissCookieName(
               `clx1234567890abcdefgh${String(i).padStart(2, "0")}`
            ),
            value: String(i + 1),
         })
      );
      existing[0] = {
         name: platformFeedbackDismissCookieName(FORM_ID),
         value: "1",
      };

      cookieStore.getAll.mockReturnValue(existing);

      await dismissPlatformFeedbackAction({ id: FORM_ID });

      expect(cookieStore.delete).not.toHaveBeenCalled();
   });

   it("sets no cookie when the form was already submitted", async () => {
      repoMocks.dismiss.mockResolvedValue(null);

      const result = await dismissPlatformFeedbackAction({ id: FORM_ID });

      expect(result).toEqual({ ok: true });
      expect(cookieStore.set).not.toHaveBeenCalled();
   });

   it("returns STRICT_FEEDBACK and sets no cookie for strict forms", async () => {
      repoMocks.dismiss.mockRejectedValue(
         new repoMocks.PlatformFeedbackError(
            "STRICT_FEEDBACK",
            "This feedback form must be completed."
         )
      );

      const result = await dismissPlatformFeedbackAction({ id: FORM_ID });

      expect(result).toMatchObject({ ok: false, code: "STRICT_FEEDBACK" });
      expect(cookieStore.set).not.toHaveBeenCalled();
   });

   it("short-circuits before any cookie write when the flag is disabled", async () => {
      featureMocks.isFeatureEnabled.mockResolvedValue(false);

      const result = await dismissPlatformFeedbackAction({ id: FORM_ID });

      expect(result).toMatchObject({ ok: false, code: "FEATURE_DISABLED" });
      expect(repoMocks.dismiss).not.toHaveBeenCalled();
      expect(cookieStore.set).not.toHaveBeenCalled();
   });
});
