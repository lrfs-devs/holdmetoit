import { describe, expect, it } from "vitest";
import {
   decideAcceptDuelInvite,
   decideCancelDuelInvite,
   decideDeclineDuelInvite,
   decideSendDuelInvite,
   isDuelInviteExpired,
   shouldExpireDuelInvite,
   type DuelInviteRecord,
   type DuelInviteStatus,
} from "./duel-invite";
import {
   MAX_PENDING_OUTGOING_DUELS,
   computeDuelSchedule,
   computeInviteExpiry,
   type DuelTerms,
} from "./duel-terms";

const ALICE = "user_alice"; // challenger
const BOB = "user_bob"; // opponent
const EVE = "user_eve"; // bystander
const NOW = new Date("2026-12-20T12:00:00.000Z");
const H = 3600;

const terms: DuelTerms = {
   durationDays: 3,
   targetSeconds: 10 * H,
   title: null,
};

function invite(
   status: DuelInviteStatus = "PENDING",
   overrides: Partial<DuelInviteRecord> = {}
): DuelInviteRecord {
   return {
      challengerId: ALICE,
      opponentId: BOB,
      status,
      durationDays: 3,
      expiresAt: new Date(NOW.getTime() + 60 * 60 * 1000),
      ...overrides,
   };
}

const send = (
   overrides: Partial<Parameters<typeof decideSendDuelInvite>[0]> = {}
) =>
   decideSendDuelInvite({
      challengerId: ALICE,
      opponentId: BOB,
      terms,
      areFriends: true,
      hasPendingInviteBetween: false,
      pendingOutgoingCount: 0,
      now: NOW,
      ...overrides,
   });

const accept = (
   record: DuelInviteRecord | null,
   overrides: Partial<Parameters<typeof decideAcceptDuelInvite>[0]> = {}
) =>
   decideAcceptDuelInvite({
      actorId: BOB,
      invite: record,
      areFriends: true,
      busyUserIds: [],
      now: NOW,
      ...overrides,
   });

describe("decideSendDuelInvite", () => {
   it("creates an invite that expires in 72 hours", () => {
      expect(send()).toEqual({
         ok: true,
         outcome: "INVITED",
         mutation: {
            type: "CREATE",
            challengerId: ALICE,
            opponentId: BOB,
            terms,
            expiresAt: computeInviteExpiry(NOW),
         },
      });
   });

   it("rejects blank users and self-challenges", () => {
      expect(send({ challengerId: "" })).toEqual({
         ok: false,
         reason: "INVALID_USER",
      });
      expect(send({ opponentId: "  " })).toEqual({
         ok: false,
         reason: "INVALID_USER",
      });
      expect(send({ opponentId: ALICE })).toEqual({
         ok: false,
         reason: "SELF_DUEL",
      });
   });

   it("only lets friends be challenged", () => {
      expect(send({ areFriends: false })).toEqual({
         ok: false,
         reason: "NOT_FRIENDS",
      });
   });

   it("allows only one open invite per pair", () => {
      expect(send({ hasPendingInviteBetween: true })).toEqual({
         ok: false,
         reason: "INVITE_ALREADY_PENDING",
      });
   });

   it("caps unanswered outgoing invites", () => {
      expect(
         send({ pendingOutgoingCount: MAX_PENDING_OUTGOING_DUELS - 1 }).ok
      ).toBe(true);
      expect(
         send({ pendingOutgoingCount: MAX_PENDING_OUTGOING_DUELS })
      ).toEqual({ ok: false, reason: "TOO_MANY_PENDING" });
      expect(
         send({ pendingOutgoingCount: MAX_PENDING_OUTGOING_DUELS + 5 })
      ).toEqual({ ok: false, reason: "TOO_MANY_PENDING" });
   });

   describe("decline cooldown", () => {
      const endsAt = new Date(NOW.getTime() + 60 * 60 * 1000);

      it("refuses while the cooldown is running and says when it ends", () => {
         expect(send({ declineCooldownEndsAt: endsAt })).toEqual({
            ok: false,
            reason: "COOLDOWN_ACTIVE",
            availableAt: endsAt,
         });
      });

      it("allows the invite exactly when the cooldown ends", () => {
         expect(send({ declineCooldownEndsAt: NOW }).ok).toBe(true);
         expect(
            send({ declineCooldownEndsAt: new Date(NOW.getTime() - 1) }).ok
         ).toBe(true);
      });

      it("does nothing when there was no recent decline", () => {
         expect(send({ declineCooldownEndsAt: null }).ok).toBe(true);
         expect(send().ok).toBe(true);
      });

      it("is checked after the pair's open invite and before the pending cap", () => {
         expect(
            send({
               declineCooldownEndsAt: endsAt,
               hasPendingInviteBetween: true,
            })
         ).toEqual({ ok: false, reason: "INVITE_ALREADY_PENDING" });
         expect(
            send({
               declineCooldownEndsAt: endsAt,
               pendingOutgoingCount: MAX_PENDING_OUTGOING_DUELS,
            })
         ).toMatchObject({ ok: false, reason: "COOLDOWN_ACTIVE" });
         expect(
            send({ declineCooldownEndsAt: endsAt, areFriends: false })
         ).toEqual({ ok: false, reason: "NOT_FRIENDS" });
      });
   });

   it("reports the most fundamental problem first", () => {
      const everythingWrong = {
         areFriends: false,
         hasPendingInviteBetween: true,
         pendingOutgoingCount: 99,
      };

      expect(send({ ...everythingWrong, opponentId: ALICE })).toEqual({
         ok: false,
         reason: "SELF_DUEL",
      });
      expect(send(everythingWrong)).toEqual({
         ok: false,
         reason: "NOT_FRIENDS",
      });
      expect(send({ ...everythingWrong, areFriends: true })).toEqual({
         ok: false,
         reason: "INVITE_ALREADY_PENDING",
      });
   });
});

describe("decideAcceptDuelInvite", () => {
   it("lets the opponent accept and schedules the duel from the next UTC midnight", () => {
      expect(accept(invite())).toEqual({
         ok: true,
         outcome: "ACCEPTED",
         mutation: {
            type: "ACCEPT",
            respondedAt: NOW,
            schedule: computeDuelSchedule(NOW, 3),
         },
      });
   });

   it("schedules using the invite's own duration", () => {
      const decision = accept(invite("PENDING", { durationDays: 7 }));

      expect(decision).toMatchObject({
         ok: true,
         mutation: { schedule: computeDuelSchedule(NOW, 7) },
      });
   });

   describe("who may accept", () => {
      it("rejects a missing invite", () => {
         expect(accept(null)).toEqual({ ok: false, reason: "NOT_FOUND" });
      });

      it("tells the challenger they cannot accept their own invite", () => {
         expect(accept(invite(), { actorId: ALICE })).toEqual({
            ok: false,
            reason: "NOT_OPPONENT",
         });
      });

      it("shows a bystander exactly what a missing invite shows (nothing)", () => {
         expect(accept(invite(), { actorId: EVE })).toEqual(accept(null));
      });

      it("rejects a blank actor", () => {
         expect(accept(invite(), { actorId: "" })).toEqual({
            ok: false,
            reason: "INVALID_USER",
         });
      });
   });

   describe("invite state", () => {
      it.each<DuelInviteStatus>([
         "ACCEPTED",
         "DECLINED",
         "CANCELLED",
         "EXPIRED",
      ])("rejects a %s invite", (status) => {
         expect(accept(invite(status))).toEqual({
            ok: false,
            reason: "INVALID_STATE",
         });
      });

      it("expires exactly at expiresAt, not a moment before", () => {
         const expiresAt = new Date("2026-12-20T13:00:00.000Z");

         expect(
            accept(invite("PENDING", { expiresAt }), {
               now: new Date(expiresAt.getTime() - 1),
            }).ok
         ).toBe(true);
         expect(
            accept(invite("PENDING", { expiresAt }), { now: expiresAt })
         ).toEqual({ ok: false, reason: "EXPIRED" });
         expect(
            accept(invite("PENDING", { expiresAt }), {
               now: new Date(expiresAt.getTime() + 86_400_000),
            })
         ).toEqual({ ok: false, reason: "EXPIRED" });
      });
   });

   describe("friendship and availability", () => {
      it("requires the friendship to still exist", () => {
         expect(accept(invite(), { areFriends: false })).toEqual({
            ok: false,
            reason: "NOT_FRIENDS",
         });
      });

      it.each([
         ["the challenger", [ALICE]],
         ["the opponent", [BOB]],
         ["both", [ALICE, BOB]],
      ])("is blocked when %s is busy in another challenge", (_label, busy) => {
         expect(accept(invite(), { busyUserIds: busy })).toEqual({
            ok: false,
            reason: "PARTICIPANT_BUSY",
         });
      });

      it("ignores busy people who are not in this duel", () => {
         expect(
            accept(invite(), { busyUserIds: [EVE, "someone_else"] }).ok
         ).toBe(true);
      });

      it("never reveals WHICH duelist is busy", () => {
         expect(accept(invite(), { busyUserIds: [ALICE] })).toEqual(
            accept(invite(), { busyUserIds: [BOB] })
         );
      });
   });

   it("checks state before expiry before friendship before availability", () => {
      const expired = invite("PENDING", { expiresAt: NOW });
      const everything = { areFriends: false, busyUserIds: [ALICE, BOB] };

      expect(
         accept(invite("DECLINED", { expiresAt: NOW }), everything)
      ).toEqual({
         ok: false,
         reason: "INVALID_STATE",
      });
      expect(accept(expired, everything)).toEqual({
         ok: false,
         reason: "EXPIRED",
      });
      expect(accept(invite(), everything)).toEqual({
         ok: false,
         reason: "NOT_FRIENDS",
      });
      expect(accept(invite(), { busyUserIds: [ALICE, BOB] })).toEqual({
         ok: false,
         reason: "PARTICIPANT_BUSY",
      });
   });
});

describe("decideDeclineDuelInvite", () => {
   const decline = (record: DuelInviteRecord | null, actorId = BOB) =>
      decideDeclineDuelInvite({ actorId, invite: record, now: NOW });

   it("lets the opponent decline a pending invite", () => {
      expect(decline(invite())).toEqual({
         ok: true,
         outcome: "DECLINED",
         mutation: { type: "CLOSE", status: "DECLINED", respondedAt: NOW },
      });
   });

   it("lets the opponent clear out an invite that has expired but not been swept", () => {
      const stale = invite("PENDING", {
         expiresAt: new Date(NOW.getTime() - 1),
      });

      expect(decline(stale).ok).toBe(true);
   });

   it("rejects the challenger, bystanders, and missing invites", () => {
      expect(decline(invite(), ALICE)).toEqual({
         ok: false,
         reason: "NOT_OPPONENT",
      });
      expect(decline(invite(), EVE)).toEqual({
         ok: false,
         reason: "NOT_FOUND",
      });
      expect(decline(null)).toEqual({ ok: false, reason: "NOT_FOUND" });
   });

   it.each<DuelInviteStatus>(["ACCEPTED", "DECLINED", "CANCELLED", "EXPIRED"])(
      "rejects a %s invite",
      (status) => {
         expect(decline(invite(status))).toEqual({
            ok: false,
            reason: "INVALID_STATE",
         });
      }
   );
});

describe("decideCancelDuelInvite", () => {
   const cancel = (record: DuelInviteRecord | null, actorId = ALICE) =>
      decideCancelDuelInvite({ actorId, invite: record, now: NOW });

   it("lets the challenger withdraw a pending invite", () => {
      expect(cancel(invite())).toEqual({
         ok: true,
         outcome: "CANCELLED",
         mutation: { type: "CLOSE", status: "CANCELLED", respondedAt: NOW },
      });
   });

   it("rejects the opponent, bystanders, and missing invites", () => {
      expect(cancel(invite(), BOB)).toEqual({
         ok: false,
         reason: "NOT_CHALLENGER",
      });
      expect(cancel(invite(), EVE)).toEqual({ ok: false, reason: "NOT_FOUND" });
      expect(cancel(null)).toEqual({ ok: false, reason: "NOT_FOUND" });
   });

   it.each<DuelInviteStatus>(["ACCEPTED", "DECLINED", "CANCELLED", "EXPIRED"])(
      "rejects a %s invite",
      (status) => {
         expect(cancel(invite(status))).toEqual({
            ok: false,
            reason: "INVALID_STATE",
         });
      }
   );
});

describe("expiry helpers", () => {
   const expiresAt = new Date("2026-12-20T13:00:00.000Z");

   it("isDuelInviteExpired flips exactly at expiresAt", () => {
      expect(
         isDuelInviteExpired({ expiresAt }, new Date(expiresAt.getTime() - 1))
      ).toBe(false);
      expect(isDuelInviteExpired({ expiresAt }, expiresAt)).toBe(true);
   });

   it("only PENDING invites are swept to EXPIRED", () => {
      const later = new Date(expiresAt.getTime() + 1);

      expect(
         shouldExpireDuelInvite({ status: "PENDING", expiresAt }, later)
      ).toBe(true);
      for (const status of [
         "ACCEPTED",
         "DECLINED",
         "CANCELLED",
         "EXPIRED",
      ] as const) {
         expect(shouldExpireDuelInvite({ status, expiresAt }, later)).toBe(
            false
         );
      }
      expect(
         shouldExpireDuelInvite(
            { status: "PENDING", expiresAt },
            new Date(expiresAt.getTime() - 1)
         )
      ).toBe(false);
   });
});
