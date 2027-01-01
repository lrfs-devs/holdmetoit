import { describe, expect, it } from "vitest";
import {
   channelDisplayName,
   friendlyDeliveryError,
   getAnnouncementEventDisplay,
   getAnnouncementStatusDisplay,
} from "./announcement-display";

describe("announcement-display", () => {
   it("returns plain event labels and timing subtitles", () => {
      expect(getAnnouncementEventDisplay("CHALLENGE_CREATED")).toEqual({
         label: "Challenge created",
         timing: "When a host creates a challenge",
      });
      expect(getAnnouncementEventDisplay("TEAM_FORMATION_DONE")).toEqual({
         label: "Teams formed",
         timing: "When rosters are finalized",
      });
   });

   it("includes the reminder lead hours in the reminder subtitle", () => {
      expect(getAnnouncementEventDisplay("ENROLLMENT_REMINDER", 12)).toEqual({
         label: "Enrollment reminder",
         timing: "12 hours before start, only for unenrolled members",
      });
      expect(
         getAnnouncementEventDisplay("ENROLLMENT_REMINDER", 24).timing
      ).toBe("1 day before start, only for unenrolled members");
   });

   it("maps stored statuses to plain labels", () => {
      expect(getAnnouncementStatusDisplay("SENT").label).toBe("Sent");
      expect(getAnnouncementStatusDisplay("PENDING")).toMatchObject({
         label: "Scheduled",
         tone: "neutral",
         icon: "clock",
      });
      expect(getAnnouncementStatusDisplay("FAILED").label).toBe(
         "Needs attention"
      );
      expect(getAnnouncementStatusDisplay("SKIPPED").label).toBe(
         "Needs attention"
      );
   });

   it("maps delivery errors to friendly copy", () => {
      expect(friendlyDeliveryError("SENT", null)).toBeNull();
      expect(friendlyDeliveryError("PENDING", null)).toBeNull();
      expect(
         friendlyDeliveryError("SKIPPED", "Announcement channel not found.")
      ).toBe("The destination channel could not be found in Discord.");
      expect(
         friendlyDeliveryError(
            "FAILED",
            "Failed to deliver the announcement to Discord."
         )
      ).toBe("Discord temporarily rejected the message. Try again.");
      expect(
         friendlyDeliveryError("FAILED", "Invalid announcement payload.")
      ).toContain("could not be prepared");
      expect(friendlyDeliveryError("FAILED", "Something odd")).toContain(
         "Delivery did not finish"
      );
   });

   it("resolves channel names with a safe fallback", () => {
      const channels = [
         {
            id: "1503063279423979551",
            name: "challenge-announcements",
            categoryId: null,
            categoryName: null,
         },
      ];
      expect(channelDisplayName("1503063279423979551", channels)).toBe(
         "#challenge-announcements"
      );
      expect(channelDisplayName("unknown", channels)).toBe("unknown channel");
   });
});
