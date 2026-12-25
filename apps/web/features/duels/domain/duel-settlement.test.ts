import { describe, expect, it } from "vitest";
import { settleDuel } from "./duel-settlement";

const side = (id: string, scoredSeconds: number, extra = {}) => ({
   participantId: id,
   userId: `user-${id}`,
   teamId: `team-${id}`,
   scoredSeconds,
   targetSeconds: 3600,
   ...extra,
});

describe("settleDuel", () => {
   it("punishes the side with fewer seconds even above target", () => {
      expect(settleDuel(side("a", 7200), side("b", 3600))).toMatchObject({
         punishedParticipantIds: ["b"],
         savedParticipantIds: ["a"],
         winningTeamIds: ["team-a"],
      });
   });

   it("punishes a forfeiter who had logged more", () => {
      expect(
         settleDuel(side("a", 9000, { hasForfeited: true }), side("b", 3600))
      ).toMatchObject({
         punishmentReasons: expect.objectContaining({
            a: ["forfeited"],
         }),
         punishedParticipantIds: ["a"],
         savedParticipantIds: ["b"],
         winningTeamIds: ["team-b"],
      });
   });

   it("saves both on a draw that meets the target", () => {
      expect(
         settleDuel(side("a", 3600), side("b", 3600)).savedParticipantIds
      ).toEqual(["a", "b"]);
   });
});
