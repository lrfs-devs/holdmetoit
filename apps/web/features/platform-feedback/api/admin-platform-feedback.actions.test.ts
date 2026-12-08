import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
   class PlatformFeedbackError extends Error {
      readonly code: string;

      constructor(code: string, message: string) {
         super(message);
         this.name = "PlatformFeedbackError";
         this.code = code;
      }
   }

   return {
      isFeatureEnabled: vi.fn(),
      requireAdminUser: vi.fn(),
      getPlatformFeedbackStatus: vi.fn(),
      setPlatformFeedbackStatus: vi.fn(),
      PlatformFeedbackError,
   };
});

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/features/auth/api/require-admin", () => ({
   AdminAccessError: class AdminAccessError extends Error {},
   requireAdminUser: mocks.requireAdminUser,
}));
vi.mock("@/features/feature-flags/api/server", () => ({
   isFeatureEnabled: mocks.isFeatureEnabled,
}));
vi.mock("../data/platform-feedback.repository", () => ({
   countPlatformFeedbackResponses: vi.fn(),
   createChallengeFeedbackVersion: vi.fn(),
   createPlatformFeedback: vi.fn(),
   deletePlatformFeedback: vi.fn(),
   getPlatformFeedbackResults: vi.fn(),
   getPlatformFeedbackStatus: mocks.getPlatformFeedbackStatus,
   PlatformFeedbackError: mocks.PlatformFeedbackError,
   setPlatformFeedbackStatus: mocks.setPlatformFeedbackStatus,
   updatePlatformFeedback: vi.fn(),
}));

import { setPlatformFeedbackStatusAction } from "./admin-platform-feedback.actions";

beforeEach(() => {
   vi.clearAllMocks();
   mocks.isFeatureEnabled.mockResolvedValue(true);
   mocks.requireAdminUser.mockResolvedValue({ id: "admin-1" });
});

describe("setPlatformFeedbackStatusAction", () => {
   it("returns the actionable error when a concurrent Challenge publish wins", async () => {
      mocks.getPlatformFeedbackStatus.mockResolvedValue("DRAFT");
      mocks.setPlatformFeedbackStatus.mockRejectedValue(
         new mocks.PlatformFeedbackError(
            "ACTIVE_CHALLENGE_FORM_CONFLICT",
            "Another Challenge feedback form was published while this request was in progress. Refresh and try again."
         )
      );

      const result = await setPlatformFeedbackStatusAction({
         id: "cmx1234567890abcdefghij",
         status: "ACTIVE",
      });

      expect(result).toEqual({
         ok: false,
         code: "ACTIVE_CHALLENGE_FORM_CONFLICT",
         message:
            "Another Challenge feedback form was published while this request was in progress. Refresh and try again.",
      });
   });
});
