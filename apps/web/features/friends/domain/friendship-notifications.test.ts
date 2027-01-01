import { describe, expect, it } from "vitest";
import {
   FRIEND_REQUESTS_PATH,
   buildFriendshipNotificationMessage,
   getFriendshipNotificationIntent,
   sanitizeNotificationName,
} from "./friendship-notifications";
import {
   decideAcceptRequest,
   decideBlock,
   decideCancelRequest,
   decideDeclineRequest,
   decideSendRequest,
   decideUnblock,
   decideUnfriend,
} from "./friendship";
import type {
   FriendshipDecision,
   FriendshipRecord,
   FriendshipStatus,
} from "./friendship.types";

const ALICE = "user_alice";
const BOB = "user_bob";
const NOW = new Date("2026-12-16T12:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;

function record(
   status: FriendshipStatus,
   senderId = ALICE,
   receiverId = BOB,
   declinedAt: Date | null = null
): FriendshipRecord {
   return { senderId, receiverId, status, declinedAt };
}

describe("getFriendshipNotificationIntent", () => {
   it("notifies the receiver when a new request is sent", () => {
      const decision = decideSendRequest({
         requesterId: ALICE,
         targetId: BOB,
         existing: null,
         now: NOW,
      });

      expect(getFriendshipNotificationIntent(decision)).toEqual({
         kind: "REQUEST_RECEIVED",
         recipientId: BOB,
         actorId: ALICE,
      });
   });

   it("notifies the receiver when a request is re-sent after a decline", () => {
      const decision = decideSendRequest({
         requesterId: ALICE,
         targetId: BOB,
         existing: record(
            "DECLINED",
            ALICE,
            BOB,
            new Date(NOW.getTime() - 8 * DAY_MS)
         ),
         now: NOW,
      });

      expect(decision).toMatchObject({ outcome: "REQUEST_RESENT" });
      expect(getFriendshipNotificationIntent(decision)).toEqual({
         kind: "REQUEST_RECEIVED",
         recipientId: BOB,
         actorId: ALICE,
      });
   });

   it("notifies the NEW receiver when a decliner re-requests (direction flips)", () => {
      // Bob declined Alice; Bob now asks Alice. Alice is the one to be told.
      const decision = decideSendRequest({
         requesterId: BOB,
         targetId: ALICE,
         existing: record("DECLINED", ALICE, BOB, NOW),
         now: NOW,
      });

      expect(getFriendshipNotificationIntent(decision)).toEqual({
         kind: "REQUEST_RECEIVED",
         recipientId: ALICE,
         actorId: BOB,
      });
   });

   it("notifies the original sender when the receiver accepts", () => {
      const decision = decideAcceptRequest({
         actorId: BOB,
         existing: record("PENDING", ALICE, BOB),
      });

      expect(getFriendshipNotificationIntent(decision)).toEqual({
         kind: "REQUEST_ACCEPTED",
         recipientId: ALICE,
         actorId: BOB,
      });
   });

   it("on auto-accept, notifies the person whose request was waiting", () => {
      // Alice's request to Bob was pending; Bob now sends Alice one too.
      const decision = decideSendRequest({
         requesterId: BOB,
         targetId: ALICE,
         existing: record("PENDING", ALICE, BOB),
         now: NOW,
      });

      expect(decision).toMatchObject({ outcome: "AUTO_ACCEPTED" });
      expect(getFriendshipNotificationIntent(decision)).toEqual({
         kind: "REQUEST_ACCEPTED",
         recipientId: ALICE,
         actorId: BOB,
      });
   });

   describe("stays silent for everything else", () => {
      const silent: Array<[string, FriendshipDecision]> = [
         [
            "decline",
            decideDeclineRequest({
               actorId: BOB,
               existing: record("PENDING"),
               now: NOW,
            }),
         ],
         [
            "cancel",
            decideCancelRequest({
               actorId: ALICE,
               existing: record("PENDING"),
            }),
         ],
         [
            "unfriend",
            decideUnfriend({ actorId: ALICE, existing: record("ACCEPTED") }),
         ],
         [
            "block",
            decideBlock({
               actorId: ALICE,
               targetId: BOB,
               existing: record("ACCEPTED"),
            }),
         ],
         [
            "unblock",
            decideUnblock({
               actorId: ALICE,
               existing: record("BLOCKED"),
               now: new Date("2026-12-16T12:00:00.000Z"),
            }),
         ],
         [
            "second user's block",
            decideBlock({
               actorId: ALICE,
               targetId: BOB,
               existing: record("BLOCKED", BOB, ALICE),
            }),
         ],
      ];

      it.each(silent)("%s", (_label, decision) => {
         expect(decision.ok).toBe(true);
         expect(getFriendshipNotificationIntent(decision)).toBeNull();
      });
   });

   it("never notifies for denied decisions", () => {
      const denied = decideSendRequest({
         requesterId: BOB,
         targetId: ALICE,
         existing: record("BLOCKED", ALICE, BOB),
         now: NOW,
      });

      expect(denied.ok).toBe(false);
      expect(getFriendshipNotificationIntent(denied)).toBeNull();
   });

   it("never notifies someone about their own action", () => {
      expect(
         getFriendshipNotificationIntent({
            ok: true,
            outcome: "REQUEST_SENT",
            mutation: {
               type: "CREATE",
               senderId: ALICE,
               receiverId: ALICE,
               status: "PENDING",
            },
         })
      ).toBeNull();
   });

   it("ignores request outcomes that carry no sender/receiver mutation", () => {
      expect(
         getFriendshipNotificationIntent({
            ok: true,
            outcome: "REQUEST_SENT",
            mutation: { type: "NOOP" },
         })
      ).toBeNull();
   });
});

describe("sanitizeNotificationName", () => {
   it("passes ordinary names through", () => {
      expect(sanitizeNotificationName("Alice Chen")).toBe("Alice Chen");
   });

   it("falls back for empty or whitespace-only names", () => {
      expect(sanitizeNotificationName("")).toBe("Someone");
      expect(sanitizeNotificationName("   \n\t ")).toBe("Someone");
      expect(sanitizeNotificationName(null)).toBe("Someone");
      expect(sanitizeNotificationName(undefined)).toBe("Someone");
   });

   it("collapses newlines and control characters to a single line", () => {
      expect(sanitizeNotificationName("Al\nice\r\n\u0007Chen")).toBe(
         "Al ice Chen"
      );
   });

   it("escapes markdown so a name cannot restyle the message", () => {
      expect(sanitizeNotificationName("**boss** _x_ ~~y~~ `z` ||s||")).toBe(
         "\\*\\*boss\\*\\* \\_x\\_ \\~\\~y\\~\\~ \\`z\\` \\|\\|s\\|\\|"
      );
      expect(
         sanitizeNotificationName("[click](https://evil.example)")
      ).not.toContain("](https://");
   });

   it("neutralises @mentions, <@id> mentions and auto-links", () => {
      expect(sanitizeNotificationName("@everyone")).toBe("@\u200beveryone");
      expect(sanitizeNotificationName("<@123456789>")).toBe(
         "<\u200b@\u200b123456789\\>"
      );
      const linked = sanitizeNotificationName("https://evil.example");
      expect(linked).not.toContain("https://");
      expect(linked.replace(/\u200b/g, "")).toBe("https://evil.example");
   });

   it("removes zero-width and bidi tricks", () => {
      expect(sanitizeNotificationName("A\u200bB\u202eC")).toBe("A B C");
   });

   it("caps the length without splitting emoji", () => {
      const long = "😀".repeat(100);
      const result = sanitizeNotificationName(long);
      expect(Array.from(result)).toHaveLength(64);
      expect(result).not.toMatch(/\ufffd/);
   });
});

describe("buildFriendshipNotificationMessage", () => {
   const actor = { id: ALICE, username: "alice", displayName: "Alice Chen" };

   it("builds the request-received embed linking to the requests page", () => {
      const { embeds } = buildFriendshipNotificationMessage({
         kind: "REQUEST_RECEIVED",
         actor,
         appUrl: "https://hold.example/",
      });

      expect(embeds).toHaveLength(1);
      expect(embeds[0]).toMatchObject({
         title: "New friend request",
         url: `https://hold.example${FRIEND_REQUESTS_PATH}`,
         footer: { text: "HoldMeToIt" },
      });
      expect(embeds[0].description).toContain("**Alice Chen**");
      expect(embeds[0].description).toContain("wants to be your friend");
   });

   it("builds the accepted embed linking to the accepter's profile", () => {
      const { embeds } = buildFriendshipNotificationMessage({
         kind: "REQUEST_ACCEPTED",
         actor,
         appUrl: "https://hold.example",
      });

      expect(embeds[0]).toMatchObject({
         title: "Friend request accepted",
         url: "https://hold.example/@alice",
      });
      expect(embeds[0].description).toContain("**Alice Chen** accepted");
   });

   it("prefers display name, then username, then a fallback", () => {
      const nameOf = (a: object) =>
         buildFriendshipNotificationMessage({
            kind: "REQUEST_RECEIVED",
            actor: a,
         }).embeds[0].description;

      expect(nameOf({ username: "alice", displayName: "Alice" })).toContain(
         "**Alice**"
      );
      expect(nameOf({ username: "alice", displayName: "  " })).toContain(
         "**alice**"
      );
      expect(nameOf({})).toContain("**Someone**");
   });

   it("omits the link when the app URL is missing or not http(s)", () => {
      for (const appUrl of [
         undefined,
         null,
         "",
         "javascript:alert(1)",
         "hold.example",
      ]) {
         const { embeds } = buildFriendshipNotificationMessage({
            kind: "REQUEST_RECEIVED",
            actor,
            appUrl,
         });
         expect(embeds[0].url).toBeUndefined();
      }
   });

   it("cannot be hijacked by a hostile display name", () => {
      const { embeds } = buildFriendshipNotificationMessage({
         kind: "REQUEST_RECEIVED",
         actor: {
            username: "x",
            displayName: "@everyone **FREE NITRO** https://evil.example",
         },
      });
      const description = embeds[0].description ?? "";

      expect(description).not.toMatch(/@everyone/);
      expect(description).not.toContain("https://");
      expect(description).not.toContain("**FREE");
   });
});
