import { getDefaultAnnouncementTemplate } from "./announcement-templates";
import { normalizeAnnouncementFormat } from "./announcement-resolution";
import type { AnnouncementFormatValue } from "./announcement-templates";
import type {
   AnnouncementKindValue,
   AnnouncementTemplateView,
} from "./announcement.types";

export interface AnnouncementDraft {
   title: string;
   body: string;
   channelId: string;
}

export interface BaseDraftInfo {
   draft: AnnouncementDraft;
   formatNote: string;
   savedRow: AnnouncementTemplateView | null;
}

const FORMAT_LABELS: Record<
   Exclude<AnnouncementFormatValue, null | undefined>,
   string
> = {
   SOLOS: "Solos",
   DUOS: "Duos",
   TEAM_VS_TEAM: "Team vs Team",
};

export function draftKeyFor(
   kind: AnnouncementKindValue,
   format: AnnouncementFormatValue | null
): string {
   const normalized = normalizeAnnouncementFormat(kind, format ?? null);
   return `${kind}|${normalized ?? "ALL"}`;
}

export function effectiveFormatFor(
   kind: AnnouncementKindValue,
   format: AnnouncementFormatValue | null
): AnnouncementFormatValue | null {
   return normalizeAnnouncementFormat(kind, format ?? null);
}

export function findGlobalTemplate(
   templates: readonly AnnouncementTemplateView[],
   kind: AnnouncementKindValue,
   format: AnnouncementFormatValue | null
): AnnouncementTemplateView | null {
   const normalized = normalizeAnnouncementFormat(kind, format ?? null);
   return (
      templates.find(
         (row) =>
            row.kind === kind &&
            row.challengeId === null &&
            (row.format ?? null) === normalized
      ) ?? null
   );
}

function fromRow(row: AnnouncementTemplateView): AnnouncementDraft {
   return {
      title: row.title,
      body: row.body,
      channelId: row.channelId ?? "",
   };
}

function fromDefault(
   kind: AnnouncementKindValue,
   format: AnnouncementFormatValue | null
): AnnouncementDraft {
   const template = getDefaultAnnouncementTemplate(kind, format);
   return { title: template.title, body: template.body, channelId: "" };
}

/**
 * Resolves the working base for an (event, applies-to) pair using the same
 * precedence as delivery: saved format row → saved All formats row → built-in
 * default copy.
 */
export function getBaseDraft(
   kind: AnnouncementKindValue,
   format: AnnouncementFormatValue | null,
   templates: readonly AnnouncementTemplateView[]
): BaseDraftInfo {
   const normalized = normalizeAnnouncementFormat(kind, format ?? null);

   if (kind === "ENROLLMENT_REMINDER") {
      const row = findGlobalTemplate(templates, kind, null);
      return {
         draft: row ? fromRow(row) : fromDefault(kind, null),
         formatNote:
            "Applies to every format. Sent only to people who haven't enrolled yet.",
         savedRow: row,
      };
   }

   if (normalized === null) {
      const row = findGlobalTemplate(templates, kind, null);
      return {
         draft: row ? fromRow(row) : fromDefault(kind, null),
         formatNote:
            "Used for every challenge format unless a format-specific version exists.",
         savedRow: row,
      };
   }

   const formatLabel = FORMAT_LABELS[normalized];
   const formatRow = findGlobalTemplate(templates, kind, normalized);
   if (formatRow) {
      return {
         draft: fromRow(formatRow),
         formatNote: `Used only for ${formatLabel} challenges.`,
         savedRow: formatRow,
      };
   }

   const shared = findGlobalTemplate(templates, kind, null);
   if (shared) {
      return {
         draft: fromRow(shared),
         formatNote: `Starts from the All formats copy. Saving creates a ${formatLabel} version.`,
         savedRow: null,
      };
   }

   return {
      draft: fromDefault(kind, normalized),
      formatNote: `No ${formatLabel} version yet. Saving creates one for ${formatLabel} challenges.`,
      savedRow: null,
   };
}

export function draftsEqual(
   a: AnnouncementDraft,
   b: AnnouncementDraft
): boolean {
   return (
      a.title === b.title && a.body === b.body && a.channelId === b.channelId
   );
}

export function isKindGloballyEnabled(
   templates: readonly AnnouncementTemplateView[],
   kind: AnnouncementKindValue
): boolean {
   const rows = templates.filter(
      (row) => row.kind === kind && row.challengeId === null
   );
   return rows.length === 0 || rows.every((row) => row.enabled);
}
