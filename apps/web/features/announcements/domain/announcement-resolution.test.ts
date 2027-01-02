import { describe, expect, it } from "vitest";
import {
   isAnnouncementEnabled,
   pickAnnouncementTemplate,
} from "./announcement-resolution";

const row = (
   id: string,
   overrides: Partial<{
      challengeId: string | null;
      format: string | null;
      enabled: boolean;
   }> = {}
) => ({
   id,
   challengeId: null as string | null,
   format: null as string | null,
   enabled: true,
   ...overrides,
});

describe("pickAnnouncementTemplate", () => {
   const rows = [
      row("global-shared"),
      row("global-duo", { format: "DUOS" }),
      row("challenge-shared", { challengeId: "c1" }),
      row("challenge-duo", { challengeId: "c1", format: "DUOS" }),
   ];

   it("prefers challenge+format, then challenge, then global+format, then global", () => {
      expect(pickAnnouncementTemplate(rows, "c1", "DUOS")?.id).toBe(
         "challenge-duo"
      );
      expect(pickAnnouncementTemplate(rows, "c1", "SOLOS")?.id).toBe(
         "challenge-shared"
      );
      expect(pickAnnouncementTemplate(rows, "c2", "DUOS")?.id).toBe(
         "global-duo"
      );
      expect(pickAnnouncementTemplate(rows, "c2", "SOLOS")?.id).toBe(
         "global-shared"
      );
   });

   it("returns null when nothing matches", () => {
      expect(pickAnnouncementTemplate([], "c1", "DUOS")).toBeNull();
   });
});

describe("isAnnouncementEnabled", () => {
   it("defaults to enabled when no rows exist", () => {
      expect(isAnnouncementEnabled([], null, "DUOS")).toBe(true);
   });

   it("turning the shared row off silences every format", () => {
      const rows = [
         row("shared", { enabled: false }),
         row("duo", { format: "DUOS", enabled: true }),
      ];
      expect(isAnnouncementEnabled(rows, null, "DUOS")).toBe(false);
      expect(isAnnouncementEnabled(rows, null, "SOLOS")).toBe(false);
   });

   it("a format row can be muted without affecting other formats", () => {
      const rows = [
         row("shared", { enabled: true }),
         row("duo", { format: "DUOS", enabled: false }),
      ];
      expect(isAnnouncementEnabled(rows, null, "DUOS")).toBe(false);
      expect(isAnnouncementEnabled(rows, null, "TEAM_VS_TEAM")).toBe(true);
   });

   it("ignores rows for other challenges and other formats", () => {
      const rows = [
         row("other-challenge", { challengeId: "c2", enabled: false }),
         row("solo", { format: "SOLOS", enabled: false }),
      ];
      expect(isAnnouncementEnabled(rows, "c1", "DUOS")).toBe(true);
   });
});
