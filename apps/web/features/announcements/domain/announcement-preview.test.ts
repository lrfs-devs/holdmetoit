import { describe, expect, it } from "vitest";
import {
   ANNOUNCEMENT_KIND_META,
   ANNOUNCEMENT_FORMATS,
   getDefaultAnnouncementTemplate,
} from "./announcement-templates";
import {
   PREVIEW_USER_IDS,
   buildAnnouncementPreview,
   splitDiscordMarkup,
} from "./announcement-preview";

describe("announcement-preview", () => {
   it("renders every default template with sample variables resolved", () => {
      const formats = [
         null,
         ...ANNOUNCEMENT_FORMATS.map((format) => format.value),
      ];
      for (const { kind } of ANNOUNCEMENT_KIND_META) {
         for (const format of formats) {
            const template = getDefaultAnnouncementTemplate(
               kind,
               format as (typeof ANNOUNCEMENT_FORMATS)[number]["value"] | null
            );
            const preview = buildAnnouncementPreview({
               kind,
               format,
               title: template.title,
               body: template.body,
            });

            expect(preview.partCount).toBeGreaterThan(0);
            expect(preview.content).not.toMatch(/\{[A-Za-z0-9_]+\}/);
            expect(preview.title).not.toMatch(/\{[A-Za-z0-9_]+\}/);
            expect(preview.description).not.toMatch(/\{[A-Za-z0-9_]+\}/);
         }
      }
   });

   it("renders sample mentions and readable reminder users", () => {
      const preview = buildAnnouncementPreview({
         kind: "ENROLLMENT_REMINDER",
         format: "SOLOS",
         title: "{MISSING_USERS_LIST}",
         body: "Join at {CHALLENGE_URL}",
      });

      expect(preview.title).toBe(
         `<@${PREVIEW_USER_IDS.sam}> <@${PREVIEW_USER_IDS.priya}>`
      );
      expect(preview.content).toContain("https://holdmetoit.vercel.app");
   });

   it("splits long messages into ordered parts", () => {
      const preview = buildAnnouncementPreview({
         kind: "CHALLENGE_STARTED",
         format: null,
         title: "Long message",
         body: "A".repeat(2000),
      });

      expect(preview.partCount).toBeGreaterThan(1);
      expect(preview.parts).toHaveLength(preview.partCount);
   });

   it("converts Discord mention markup into readable segments", () => {
      const text = `Hi <@&${PREVIEW_USER_IDS.aarav}> <@${PREVIEW_USER_IDS.aarav}> <#1503063552603193403>`;
      const segments = splitDiscordMarkup(text, {
         [PREVIEW_USER_IDS.aarav]: "Aarav",
         "1503063552603193403": "accountability-chat",
      });

      expect(segments).toEqual([
         { type: "text", text: "Hi " },
         { type: "mention", text: "@Aarav" },
         { type: "text", text: " " },
         { type: "mention", text: "@Aarav" },
         { type: "text", text: " " },
         { type: "channel", text: "#accountability-chat" },
      ]);
   });
});
