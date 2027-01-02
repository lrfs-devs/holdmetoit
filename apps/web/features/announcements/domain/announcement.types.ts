export type AnnouncementKindValue =
   | "CHALLENGE_CREATED"
   | "TEAM_FORMATION_DONE"
   | "CHALLENGE_STARTED"
   | "CHALLENGE_ENDED";

export type AnnouncementStatusValue = "PENDING" | "SENT" | "FAILED" | "SKIPPED";

export const TEAM_FORMATION_ACCEPTANCE_COOLDOWN_SECONDS = 60;

/** Marker stored on a skipped team-formation row after an admin declines it. */
export const TEAM_FORMATION_DECLINED_REASON = "Declined by admin";

export interface AnnouncementTemplateView {
   id: string;
   kind: AnnouncementKindValue;
   /** null = shared fallback for every challenge format. */
   format: "SOLOS" | "DUOS" | "TEAM_VS_TEAM" | null;
   challengeId: string | null;
   enabled: boolean;
   channelId: string | null;
   title: string;
   body: string;
   color: string | null;
   updatedAt: string | null;
   updatedBy: {
      id: string;
      username: string | null;
      displayName: string | null;
   } | null;
}

export interface AnnouncementScheduleView {
   enabled: boolean;
   createdLeadSec: number | null;
   teamFormationSec: number | null;
   startedOffsetSec: number | null;
   endedOffsetSec: number | null;
   updatedAt: string | null;
}

export interface AnnouncementOutboxRowView {
   id: string;
   kind: AnnouncementKindValue;
   challengeId: string | null;
   challengeTitle: string | null;
   channelId: string;
   status: AnnouncementStatusValue;
   attempts: number;
   lastError: string | null;
   dedupeKey: string;
   sentAt: string | null;
   messageId: string | null;
   createdAt: string;
   acceptReadyAt: string | null;
}

export interface AnnouncementSettingsView {
   channelId: string | null;
   enabled: boolean;
}

export interface AnnouncementGuildRoleOption {
   id: string;
   name: string;
   color: number;
}

export interface AnnouncementGuildChannelOption {
   id: string;
   name: string;
   categoryId: string | null;
   categoryName: string | null;
}

export interface AnnouncementGuildEmojiOption {
   id: string;
   name: string;
   animated: boolean;
}

export interface AnnouncementGuildOptions {
   available: boolean;
   reason: string | null;
   roles: AnnouncementGuildRoleOption[];
   channels: AnnouncementGuildChannelOption[];
   emojis: AnnouncementGuildEmojiOption[];
}

export interface AnnouncementAdminView {
   templates: AnnouncementTemplateView[];
   schedule: AnnouncementScheduleView;
   outbox: AnnouncementOutboxRowView[];
   settings: AnnouncementSettingsView;
}

export type AnnouncementActionResult<T> =
   { ok: true; data: T } | { ok: false; code: string; message: string };

export interface AnnouncementPreview {
   title: string;
   description: string;
   /** Full composed message (title line + body), as it will be sent. */
   content: string;
   /** Split messages in the order they will be posted. */
   parts: string[];
   partCount: number;
   /** Discord mention ID → readable label used in the admin preview. */
   mentionLabels: Record<string, string>;
}
