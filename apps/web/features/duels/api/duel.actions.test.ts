import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { revalidatePath } from "next/cache";
import { requireSessionUser } from "@/features/auth/api/require-session";
import { isFeatureEnabled } from "@/features/feature-flags/api/server";
import { FEATURE_FLAG_KEYS } from "@/features/feature-flags/domain/feature-flag-keys";
import {
   acceptDuelInviteAction,
   cancelDuelInviteAction,
   declineDuelInviteAction,
   getDuelInvitesAction,
   sendDuelInviteAction,
} from "./duel.actions";
import {
   listIncomingDuelInvites,
   listOutgoingDuelInvites,
   userExists,
   type DuelActionResult,
} from "../data/duel.repository";
import {
   acceptDuel,
   cancelDuel,
   declineDuel,
   sendDuelInvite,
} from "../data/duel.service";

vi.mock("@/features/ypt-settings/data/ypt-settings.repository", () => ({
   getEffectiveYptSettingsStrict: vi.fn(async () => ({
      maxCountedDailyStudySeconds: 50_400,
   })),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/features/auth/api/require-session", () => ({
   requireSessionUser: vi.fn(),
}));
vi.mock("@/features/feature-flags/api/server", () => ({
   isFeatureEnabled: vi.fn(),
}));
vi.mock("../data/duel.repository", () => ({
   findDuelChallengerId: vi.fn(),
   listIncomingDuelInvites: vi.fn(),
   listOutgoingDuelInvites: vi.fn(),
   userExists: vi.fn(),
}));
vi.mock("../data/duel.service", () => ({
   sendDuelInvite: vi.fn(),
   acceptDuel: vi.fn(),
   declineDuel: vi.fn(),
   cancelDuel: vi.fn(),
}));

const H = 3600;
const ALICE = "user_alice";
const BOB = "user_bob";

const summary = {
   id: "duel_1",
   challengerId: ALICE,
   opponentId: BOB,
   durationDays: 2,
   targetSeconds: 10 * H,
   title: null,
   startAt: null,
   endAt: null,
   challengeId: null,
};

const allowed = (
   outcome: "INVITED" | "ACCEPTED" | "DECLINED" | "CANCELLED" = "INVITED",
   challengeId: string | null = null
): DuelActionResult => ({
   ok: true,
   outcome,
   duelId: "duel_1",
   challengeId,
   duel: { ...summary, challengeId },
});

const validSend = {
   userId: BOB,
   durationDays: 2,
   targetSeconds: 10 * H,
};

const authError = () =>
   Object.assign(new Error("You must sign in to continue."), {
      name: "AuthError",
   });

describe("duel actions", () => {
   beforeEach(() => {
      vi.clearAllMocks();
      vi.mocked(requireSessionUser).mockResolvedValue({ id: ALICE } as never);
      vi.mocked(isFeatureEnabled).mockResolvedValue(true);
      vi.mocked(userExists).mockResolvedValue(true);
      vi.mocked(sendDuelInvite).mockResolvedValue(allowed("INVITED"));
      vi.mocked(acceptDuel).mockResolvedValue(allowed("ACCEPTED", "arena_1"));
      vi.mocked(declineDuel).mockResolvedValue(allowed("DECLINED"));
      vi.mocked(cancelDuel).mockResolvedValue(allowed("CANCELLED"));
   });

   const actions = [
      ["send", sendDuelInviteAction, validSend, sendDuelInvite],
      ["accept", acceptDuelInviteAction, { duelId: "duel_1" }, acceptDuel],
      ["decline", declineDuelInviteAction, { duelId: "duel_1" }, declineDuel],
      ["cancel", cancelDuelInviteAction, { duelId: "duel_1" }, cancelDuel],
   ] as const;

   describe.each(actions)("%s", (_name, action, validInput, service) => {
      it("acts as the SESSION user and revalidates on success", async () => {
         const result = await action(validInput);

         expect(result).toMatchObject({ ok: true, duelId: "duel_1" });
         expect(service).toHaveBeenCalledTimes(1);
         expect(vi.mocked(service).mock.calls[0]?.[0]).toMatchObject(
            "userId" in validInput
               ? { challengerId: ALICE, opponentId: BOB }
               : { actorId: ALICE, duelId: "duel_1" }
         );
         expect(revalidatePath).toHaveBeenCalledWith("/duels");
      });

      it("ignores acting-user fields smuggled into the input", async () => {
         await action({
            ...validInput,
            actorId: "evil",
            challengerId: "evil",
            senderId: "evil",
         });

         const params = vi.mocked(service).mock.calls[0]?.[0] as Record<
            string,
            unknown
         >;
         expect(JSON.stringify(params)).not.toContain("evil");
      });

      it.each([
         ["null", null],
         ["a string", "x"],
         ["a number", 7],
         ["an empty object", {}],
         [
            "an oversized id",
            { ...validInput, userId: "x".repeat(65), duelId: "x".repeat(65) },
         ],
         ["a non-string id", { ...validInput, userId: 5, duelId: 5 }],
         ["a blank id", { ...validInput, userId: "  ", duelId: "  " }],
      ])("rejects %s without doing anything", async (_label, input) => {
         expect(await action(input)).toMatchObject({
            ok: false,
            code: "INVALID_INPUT",
         });
         expect(service).not.toHaveBeenCalled();
         expect(revalidatePath).not.toHaveBeenCalled();
      });

      it("returns FEATURE_DISABLED and does nothing when the flag is off", async () => {
         vi.mocked(isFeatureEnabled).mockResolvedValue(false);

         expect(await action(validInput)).toEqual({
            ok: false,
            code: "FEATURE_DISABLED",
            message: "Duels are currently unavailable.",
         });
         expect(isFeatureEnabled).toHaveBeenCalledWith(FEATURE_FLAG_KEYS.duels);
         expect(service).not.toHaveBeenCalled();
         expect(userExists).not.toHaveBeenCalled();
         expect(revalidatePath).not.toHaveBeenCalled();
      });

      it("returns UNAUTHORIZED for signed-out callers and does nothing", async () => {
         vi.mocked(requireSessionUser).mockRejectedValue(authError());

         expect(await action(validInput)).toMatchObject({
            ok: false,
            code: "UNAUTHORIZED",
         });
         expect(service).not.toHaveBeenCalled();
      });

      it("maps denials to safe codes and does not revalidate", async () => {
         vi.mocked(service).mockResolvedValue({
            ok: false,
            reason: "PARTICIPANT_BUSY",
         } as never);

         const result = await action(validInput);

         expect(result).toMatchObject({ ok: false, code: "PARTICIPANT_BUSY" });
         expect(JSON.stringify(result)).toMatch(/you or your opponent/i);
         expect(revalidatePath).not.toHaveBeenCalled();
      });

      it("hides internal errors behind a generic message", async () => {
         vi.mocked(service).mockRejectedValue(
            new Error(
               "connect ECONNREFUSED 10.0.0.5:5432 password=hunter2"
            ) as never
         );

         const result = await action(validInput);

         expect(result).toMatchObject({
            ok: false,
            code: "DUEL_ACTION_FAILED",
         });
         expect(JSON.stringify(result)).not.toMatch(
            /ECONNREFUSED|hunter2|10\.0/
         );
      });

      it("tells the user to retry when the database stayed too contended", async () => {
         vi.mocked(service).mockRejectedValue(
            new Prisma.PrismaClientKnownRequestError("conflict", {
               code: "P2034",
               clientVersion: "test",
            }) as never
         );

         expect(await action(validInput)).toEqual({
            ok: false,
            code: "BUSY_TRY_AGAIN",
            message:
               "That took too long because of other activity. Please try again.",
         });
      });
   });

   describe("sendDuelInviteAction", () => {
      it("passes validated, normalised terms and a timestamp to the service", async () => {
         await sendDuelInviteAction({
            ...validSend,
            title: "  Finals   showdown ",
         });

         expect(sendDuelInvite).toHaveBeenCalledWith({
            challengerId: ALICE,
            opponentId: BOB,
            terms: {
               durationDays: 2,
               targetSeconds: 10 * H,
               title: "Finals showdown",
            },
            now: expect.any(Date),
         });
      });

      it.each([
         ["a duration of 0", { durationDays: 0 }, "INVALID_DURATION"],
         ["a duration of 15", { durationDays: 15 }, "INVALID_DURATION"],
         ["a target under 1 hour", { targetSeconds: 60 }, "INVALID_TARGET"],
         [
            "an unreachable target",
            { durationDays: 1, targetSeconds: 15 * H },
            "TARGET_TOO_HIGH",
         ],
         ["a 61-character title", { title: "x".repeat(61) }, "TITLE_TOO_LONG"],
      ])(
         "rejects %s before touching the database",
         async (_label, patch, code) => {
            expect(
               await sendDuelInviteAction({ ...validSend, ...patch })
            ).toMatchObject({
               ok: false,
               code,
            });
            expect(userExists).not.toHaveBeenCalled();
            expect(sendDuelInvite).not.toHaveBeenCalled();
         }
      );

      it("rejects fractional numbers as invalid input", async () => {
         expect(
            await sendDuelInviteAction({ ...validSend, durationDays: 1.5 })
         ).toMatchObject({ ok: false, code: "INVALID_INPUT" });
      });

      it("reports an unknown user without sending anything", async () => {
         vi.mocked(userExists).mockResolvedValue(false);

         expect(await sendDuelInviteAction(validSend)).toEqual({
            ok: false,
            code: "USER_NOT_FOUND",
            message: "We couldn't find that user.",
         });
         expect(sendDuelInvite).not.toHaveBeenCalled();
      });

      it("evaluates the flag for the RECIPIENT and refuses neutrally when it is off for them", async () => {
         vi.mocked(isFeatureEnabled).mockImplementation(
            async (_key, context) => context?.userId !== BOB
         );

         expect(await sendDuelInviteAction(validSend)).toEqual({
            ok: false,
            code: "DUEL_UNAVAILABLE",
            message: "Unable to send a duel invite to this user.",
         });
         expect(isFeatureEnabled).toHaveBeenCalledWith(
            FEATURE_FLAG_KEYS.duels,
            {
               userId: BOB,
            }
         );
         expect(sendDuelInvite).not.toHaveBeenCalled();
      });

      it("skips the lookups for a self-challenge and lets the domain reject it", async () => {
         vi.mocked(sendDuelInvite).mockResolvedValue({
            ok: false,
            reason: "SELF_DUEL",
         });

         const result = await sendDuelInviteAction({
            ...validSend,
            userId: ALICE,
         });

         expect(result).toMatchObject({ ok: false, code: "SELF_DUEL" });
         expect(userExists).not.toHaveBeenCalled();
      });

      it("shows when a declined opponent can be invited again", async () => {
         const availableAt = new Date(Date.now() + 5 * 3600 * 1000);
         vi.mocked(sendDuelInvite).mockResolvedValue({
            ok: false,
            reason: "COOLDOWN_ACTIVE",
            availableAt,
         });

         const result = await sendDuelInviteAction(validSend);

         expect(result).toMatchObject({
            ok: false,
            code: "COOLDOWN_ACTIVE",
            availableAt,
         });
         expect((result as { message: string }).message).toMatch(/5 hours/);
      });
   });

   describe("acceptDuelInviteAction", () => {
      it("returns the new arena's id", async () => {
         expect(await acceptDuelInviteAction({ duelId: "duel_1" })).toEqual({
            ok: true,
            outcome: "ACCEPTED",
            duelId: "duel_1",
            challengeId: "arena_1",
         });
      });
   });

   describe("getDuelInvitesAction", () => {
      const item = (id: string) => ({
         duelId: id,
         title: null,
         durationDays: 2,
         targetSeconds: 10 * H,
         expiresAt: new Date(),
         createdAt: new Date(),
         user: { id, username: id, displayName: id, image: null },
      });

      it("loads both lists for the session user only", async () => {
         vi.mocked(listIncomingDuelInvites).mockResolvedValue([item("in")]);
         vi.mocked(listOutgoingDuelInvites).mockResolvedValue([item("out")]);

         const result = await getDuelInvitesAction();

         expect(result).toMatchObject({
            ok: true,
            data: {
               incoming: [{ duelId: "in" }],
               outgoing: [{ duelId: "out" }],
            },
         });
         expect(listIncomingDuelInvites).toHaveBeenCalledWith(
            ALICE,
            expect.any(Date)
         );
         expect(listOutgoingDuelInvites).toHaveBeenCalledWith(
            ALICE,
            expect.any(Date)
         );
      });

      it("returns empty lists and queries nothing when the flag is off", async () => {
         vi.mocked(isFeatureEnabled).mockResolvedValue(false);

         expect(await getDuelInvitesAction()).toEqual({
            ok: false,
            code: "FEATURE_DISABLED",
            message: "Duels are currently unavailable.",
            data: { incoming: [], outgoing: [] },
         });
         expect(listIncomingDuelInvites).not.toHaveBeenCalled();
      });

      it("returns empty lists and a safe error for signed-out or failing calls", async () => {
         vi.mocked(requireSessionUser).mockRejectedValue(authError());
         expect(await getDuelInvitesAction()).toMatchObject({
            ok: false,
            code: "UNAUTHORIZED",
            data: { incoming: [], outgoing: [] },
         });

         vi.mocked(requireSessionUser).mockResolvedValue({
            id: ALICE,
         } as never);
         vi.mocked(listIncomingDuelInvites).mockRejectedValue(
            new Error("db secret")
         );
         const failed = await getDuelInvitesAction();
         expect(failed).toMatchObject({
            ok: false,
            code: "DUEL_ACTION_FAILED",
         });
         expect(JSON.stringify(failed)).not.toContain("db secret");
      });
   });
});
