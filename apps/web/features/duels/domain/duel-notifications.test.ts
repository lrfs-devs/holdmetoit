import { describe, expect, it } from "vitest";
import { formatSecondsToHuman } from "@/features/study-logs/domain/duration";
import type { DuelInviteOutcome } from "./duel-invite";
import {
   DUELS_PATH,
   buildDuelNotificationMessage,
   getDuelNotificationIntent,
} from "./duel-notifications";

const H = 3600;
const duel = { challengerId: "alice", opponentId: "bob" };

describe("getDuelNotificationIntent", () => {
   it("tells the challenged person when an invite arrives", () => {
      expect(getDuelNotificationIntent({ outcome: "INVITED", duel })).toEqual({
         kind: "INVITE_RECEIVED",
         recipientId: "bob",
         actorId: "alice",
      });
   });

   it("tells the challenger when their invite is accepted", () => {
      expect(getDuelNotificationIntent({ outcome: "ACCEPTED", duel })).toEqual({
         kind: "INVITE_ACCEPTED",
         recipientId: "alice",
         actorId: "bob",
      });
   });

   it.each<DuelInviteOutcome>(["DECLINED", "CANCELLED"])(
      "stays silent for %s",
      (outcome) => {
         expect(getDuelNotificationIntent({ outcome, duel })).toBeNull();
      }
   );

   it("never notifies someone about their own action", () => {
      expect(
         getDuelNotificationIntent({
            outcome: "INVITED",
            duel: { challengerId: "alice", opponentId: "alice" },
         })
      ).toBeNull();
   });

   it("ignores a result without both participants", () => {
      expect(
         getDuelNotificationIntent({
            outcome: "INVITED",
            duel: { challengerId: "", opponentId: "bob" },
         })
      ).toBeNull();
   });
});

describe("buildDuelNotificationMessage", () => {
   const actor = { username: "alice", displayName: "Alice Chen" };
   const terms = {
      durationDays: 3,
      targetSeconds: 10 * H,
      title: null,
      startAt: new Date("2026-12-21T00:00:00.000Z"),
      challengeId: "arena_1",
   };

   it("describes an invite with its terms and links to the duels page", () => {
      const { embeds } = buildDuelNotificationMessage({
         kind: "INVITE_RECEIVED",
         actor,
         duel: terms,
         appUrl: "https://hold.example/",
      });

      expect(embeds).toHaveLength(1);
      expect(embeds[0]).toMatchObject({
         title: "New duel invite",
         url: `https://hold.example${DUELS_PATH}`,
         footer: { text: "HoldMeToIt" },
      });
      expect(embeds[0]?.description).toContain("**Alice Chen**");
      expect(embeds[0]?.description).toContain("3-day");
      expect(embeds[0]?.description).toContain(formatSecondsToHuman(10 * H));
   });

   it("mentions a custom title when there is one", () => {
      const { embeds } = buildDuelNotificationMessage({
         kind: "INVITE_RECEIVED",
         actor,
         duel: { ...terms, title: "Finals showdown" },
      });

      expect(embeds[0]?.description).toContain('called "Finals showdown"');
   });

   it("confirms an acceptance with the start date and links to the arena", () => {
      const { embeds } = buildDuelNotificationMessage({
         kind: "INVITE_ACCEPTED",
         actor: { username: "bob", displayName: "Bob" },
         duel: terms,
         appUrl: "https://hold.example",
      });

      expect(embeds[0]).toMatchObject({
         title: "Duel accepted",
         url: "https://hold.example/challenge/arena_1",
      });
      expect(embeds[0]?.description).toContain("**Bob** accepted");
      expect(embeds[0]?.description).toContain("2026-12-21 (UTC)");
   });

   it("omits the start sentence when the date is unknown and links to duels if there is no arena", () => {
      const { embeds } = buildDuelNotificationMessage({
         kind: "INVITE_ACCEPTED",
         actor,
         duel: { ...terms, startAt: null, challengeId: null },
         appUrl: "https://hold.example",
      });

      expect(embeds[0]?.description).not.toContain("starts");
      expect(embeds[0]?.url).toBe(`https://hold.example${DUELS_PATH}`);
   });

   it("prefers the display name, then the username, then a fallback", () => {
      const nameOf = (a: object) =>
         buildDuelNotificationMessage({
            kind: "INVITE_RECEIVED",
            actor: a,
            duel: terms,
         }).embeds[0]?.description;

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
         const { embeds } = buildDuelNotificationMessage({
            kind: "INVITE_RECEIVED",
            actor,
            duel: terms,
            appUrl,
         });
         expect(embeds[0]?.url).toBeUndefined();
      }
   });

   it("cannot be hijacked by a hostile name or title", () => {
      const { embeds } = buildDuelNotificationMessage({
         kind: "INVITE_RECEIVED",
         actor: {
            username: "x",
            displayName: "@everyone **FREE NITRO** https://evil.example",
         },
         duel: { ...terms, title: "[click](https://evil.example) @here" },
      });
      const description = embeds[0]?.description ?? "";

      expect(description).not.toMatch(/@everyone|@here/);
      expect(description).not.toContain("https://");
      expect(description).not.toContain("**FREE");
      expect(description).not.toContain("](");
   });
});
