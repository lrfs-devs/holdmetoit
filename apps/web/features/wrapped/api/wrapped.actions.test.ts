import { beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "@/core/db";
import {
   markWrappedSeenAction,
   markWrappedSeenIfExpiredAction,
} from "./wrapped.actions";
import * as sessionModule from "@/features/auth/api/require-session";
import * as participantModule from "@/features/auth/api/require-participant";

vi.mock("@/core/db", () => {
   const mockPrisma = {
      challenge: {
         findUnique: vi.fn(),
      },
      challengeParticipant: {
         update: vi.fn(),
      },
   };
   return { prisma: mockPrisma };
});

vi.mock("@/features/auth/api/require-session", () => ({
   AuthError: class AuthError extends Error {},
   requireSessionUser: vi.fn(),
}));

vi.mock("@/features/auth/api/require-participant", () => ({
   ParticipantAccessError: class ParticipantAccessError extends Error {
      code = "NOT_ENROLLED";
   },
   requireOwnedParticipant: vi.fn(),
}));

const DAY_MS = 86_400_000;
const PARTICIPANT = {
   id: "part_1",
   isWrappedSeen: false,
   isFeedbackFilled: false,
   challenge: {
      id: "chal_1",
      title: "October Sprint",
   },
};

describe("wrapped.actions", () => {
   beforeEach(() => {
      vi.clearAllMocks();
      vi.mocked(sessionModule.requireSessionUser).mockResolvedValue({
         id: "user_1",
         name: "Afnan",
         displayName: "Afnan P",
         discordId: "123456789",
      } as never);
      vi.mocked(participantModule.requireOwnedParticipant).mockResolvedValue(
         PARTICIPANT as never
      );
      vi.mocked(prisma.challengeParticipant.update).mockResolvedValue(
         {} as never
      );
   });

   describe("markWrappedSeenAction", () => {
      it("flips isWrappedSeen for the owned participant", async () => {
         const result = await markWrappedSeenAction("chal_1");

         expect(result).toEqual({ ok: true });
         expect(prisma.challengeParticipant.update).toHaveBeenCalledWith({
            where: { id: "part_1" },
            data: { isWrappedSeen: true },
         });
      });

      it("is idempotent when the wrapped was already seen", async () => {
         vi.mocked(participantModule.requireOwnedParticipant).mockResolvedValue(
            {
               ...PARTICIPANT,
               isWrappedSeen: true,
            } as never
         );

         const result = await markWrappedSeenAction("chal_1");

         expect(result).toEqual({ ok: true });
         expect(prisma.challengeParticipant.update).not.toHaveBeenCalled();
      });

      it("maps AuthError to UNAUTHORIZED", async () => {
         vi.mocked(sessionModule.requireSessionUser).mockRejectedValue(
            new sessionModule.AuthError()
         );

         const result = await markWrappedSeenAction("chal_1");

         expect(result.ok).toBe(false);
         if (!result.ok) {
            expect(result.code).toBe("UNAUTHORIZED");
         }
      });

      it("maps enrollment failures to NOT_ENROLLED", async () => {
         vi.mocked(participantModule.requireOwnedParticipant).mockRejectedValue(
            new participantModule.ParticipantAccessError() as never
         );

         const result = await markWrappedSeenAction("chal_1");

         expect(result.ok).toBe(false);
         if (!result.ok) {
            expect(result.code).toBe("NOT_ENROLLED");
         }
      });
   });

   describe("markWrappedSeenIfExpiredAction", () => {
      it("does nothing while the 3-day window is still open", async () => {
         vi.mocked(prisma.challenge.findUnique).mockResolvedValue({
            resultsLockedAt: new Date(Date.now() - 1 * DAY_MS),
         } as never);

         const result = await markWrappedSeenIfExpiredAction("chal_1");

         expect(result).toEqual({ ok: true });
         expect(prisma.challengeParticipant.update).not.toHaveBeenCalled();
      });

      it("auto-marks seen once the window has expired", async () => {
         vi.mocked(prisma.challenge.findUnique).mockResolvedValue({
            resultsLockedAt: new Date(Date.now() - 4 * DAY_MS),
         } as never);

         const result = await markWrappedSeenIfExpiredAction("chal_1");

         expect(result).toEqual({ ok: true });
         expect(prisma.challengeParticipant.update).toHaveBeenCalledWith({
            where: { id: "part_1" },
            data: { isWrappedSeen: true },
         });
      });

      it("never forces the flag when the challenge is not locked", async () => {
         vi.mocked(prisma.challenge.findUnique).mockResolvedValue({
            resultsLockedAt: null,
         } as never);

         const result = await markWrappedSeenIfExpiredAction("chal_1");

         expect(result).toEqual({ ok: true });
         expect(prisma.challengeParticipant.update).not.toHaveBeenCalled();
      });
   });
});
