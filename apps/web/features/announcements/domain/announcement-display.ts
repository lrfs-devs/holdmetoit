import type {
   AnnouncementGuildChannelOption,
   AnnouncementKindValue,
   AnnouncementStatusValue,
} from "./announcement.types";
import { formatLeadHoursLabel } from "./schedule-format";

export interface AnnouncementEventDisplay {
   label: string;
   timing: string;
}

const EVENT_DISPLAY_BASE: Record<
   AnnouncementKindValue,
   Omit<AnnouncementEventDisplay, "timing"> & { timing: string }
> = {
   CHALLENGE_CREATED: {
      label: "Challenge created",
      timing: "When a host creates a challenge",
   },
   TEAM_FORMATION_DONE: {
      label: "Teams formed",
      timing: "When rosters are finalized",
   },
   CHALLENGE_STARTED: {
      label: "Challenge starts",
      timing: "When the challenge starts",
   },
   CHALLENGE_ENDED: {
      label: "Challenge ends",
      timing: "When the challenge ends",
   },
   ENROLLMENT_REMINDER: {
      label: "Enrollment reminder",
      timing: "Before start, only for people who haven't enrolled",
   },
};

export function getAnnouncementEventDisplay(
   kind: AnnouncementKindValue,
   reminderLeadHours = 12
): AnnouncementEventDisplay {
   const base = EVENT_DISPLAY_BASE[kind];
   if (kind !== "ENROLLMENT_REMINDER") return base;
   return {
      label: base.label,
      timing: `${formatLeadHoursLabel(reminderLeadHours)} before start, only for unenrolled members`,
   };
}

export interface AnnouncementStatusDisplay {
   label: string;
   tone: "success" | "neutral" | "attention";
   icon: "check" | "clock" | "alert";
}

export const ANNOUNCEMENT_STATUS_DISPLAY: Record<
   AnnouncementStatusValue,
   AnnouncementStatusDisplay
> = {
   SENT: { label: "Sent", tone: "success", icon: "check" },
   PENDING: { label: "Scheduled", tone: "neutral", icon: "clock" },
   FAILED: { label: "Needs attention", tone: "attention", icon: "alert" },
   SKIPPED: { label: "Needs attention", tone: "attention", icon: "alert" },
};

export function getAnnouncementStatusDisplay(
   status: AnnouncementStatusValue
): AnnouncementStatusDisplay {
   return ANNOUNCEMENT_STATUS_DISPLAY[status];
}

export function friendlyDeliveryError(
   status: AnnouncementStatusValue,
   lastError: string | null
): string | null {
   if (status === "SENT" || status === "PENDING") return null;

   const normalized = (lastError ?? "").toLowerCase();
   if (normalized.includes("channel not found")) {
      return "The destination channel could not be found in Discord.";
   }
   if (
      normalized.includes("failed to deliver") ||
      normalized.includes("rejected") ||
      normalized.includes("temporarily")
   ) {
      return "Discord temporarily rejected the message. Try again.";
   }
   if (
      normalized.includes("payload") ||
      normalized.includes("empty") ||
      normalized.includes("invalid")
   ) {
      return "The message could not be prepared. Try again, or ask a developer to check it if the problem continues.";
   }
   if (normalized.includes("access") || normalized.includes("permission")) {
      return "The bot may not have permission to post in that channel.";
   }
   return "Delivery did not finish. Try again, or check that the bot can post in this channel.";
}

export function channelDisplayName(
   channelId: string,
   channels: readonly AnnouncementGuildChannelOption[]
): string {
   const match = channels.find((channel) => channel.id === channelId);
   return match ? `#${match.name}` : "unknown channel";
}

export function formatDeliveryTime(iso: string): string {
   const date = new Date(iso);
   if (Number.isNaN(date.getTime())) return "Unknown time";
   return date.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
   });
}
