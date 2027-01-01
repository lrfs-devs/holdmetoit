import { describe, expect, it } from "vitest";
import {
   draftKeyFor,
   draftsEqual,
   getBaseDraft,
   isKindGloballyEnabled,
} from "./announcement-draft";
import type { AnnouncementTemplateView } from "./announcement.types";

function templateRow(
   overrides: Partial<AnnouncementTemplateView>
): AnnouncementTemplateView {
   return {
      id: "row",
      kind: "CHALLENGE_STARTED",
      format: null,
      challengeId: null,
      enabled: true,
      channelId: null,
      title: "Saved title",
      body: "Saved body",
      color: null,
      updatedAt: null,
      updatedBy: null,
      ...overrides,
   };
}

describe("announcement-draft", () => {
   it("normalizes reminder draft keys and formats to shared", () => {
      expect(draftKeyFor("ENROLLMENT_REMINDER", "SOLOS")).toBe(
         "ENROLLMENT_REMINDER|ALL"
      );
      expect(draftKeyFor("CHALLENGE_STARTED", "DUOS")).toBe(
         "CHALLENGE_STARTED|DUOS"
      );
   });

   it("uses the built-in default when no rows are saved", () => {
      const info = getBaseDraft("CHALLENGE_STARTED", null, []);
      expect(info.draft.title).toContain("{CHALLENGE_NAME}");
      expect(info.formatNote).not.toContain("Built-in");
   });

   it("uses the saved shared row as the base for an unsaved format override", () => {
      const rows = [templateRow({})];
      const info = getBaseDraft("CHALLENGE_STARTED", "SOLOS", rows);
      expect(info.draft.title).toBe("Saved title");
      expect(info.savedRow).toBeNull();
      expect(info.formatNote).toContain("Saving creates a Solos version");
   });

   it("prefers a saved format-specific row", () => {
      const rows = [
         templateRow({}),
         templateRow({
            id: "solos-row",
            format: "SOLOS",
            title: "Solos title",
            body: "Solos body",
         }),
      ];
      const info = getBaseDraft("CHALLENGE_STARTED", "SOLOS", rows);
      expect(info.draft.title).toBe("Solos title");
      expect(info.savedRow?.id).toBe("solos-row");
      expect(info.formatNote).toBe("Used only for Solos challenges.");
   });

   it("treats enrollment reminder as format-independent", () => {
      const rows = [
         templateRow({
            kind: "ENROLLMENT_REMINDER",
            format: "SOLOS",
            title: "Wrong",
         }),
         templateRow({
            id: "reminder-shared",
            kind: "ENROLLMENT_REMINDER",
            format: null,
            title: "Shared reminder",
         }),
      ];
      const info = getBaseDraft("ENROLLMENT_REMINDER", "SOLOS", rows);
      expect(info.draft.title).toBe("Shared reminder");
      expect(info.formatNote).toContain("Applies to every format");
   });

   it("compares drafts by title, body and channel", () => {
      expect(
         draftsEqual(
            { title: "A", body: "B", channelId: "" },
            { title: "A", body: "B", channelId: "" }
         )
      ).toBe(true);
      expect(
         draftsEqual(
            { title: "A", body: "B", channelId: "" },
            { title: "A", body: "B", channelId: "1" }
         )
      ).toBe(false);
   });

   it("treats a kind with no rows as globally enabled and any disabled row as off", () => {
      expect(isKindGloballyEnabled([], "CHALLENGE_STARTED")).toBe(true);
      expect(
         isKindGloballyEnabled(
            [
               templateRow({ format: null, enabled: true }),
               templateRow({ format: "SOLOS", enabled: false }),
            ],
            "CHALLENGE_STARTED"
         )
      ).toBe(false);
      expect(
         isKindGloballyEnabled(
            [
               templateRow({ format: null, enabled: true }),
               templateRow({ format: "SOLOS", enabled: true }),
               templateRow({ kind: "CHALLENGE_ENDED", enabled: false }),
            ],
            "CHALLENGE_STARTED"
         )
      ).toBe(true);
   });
});
