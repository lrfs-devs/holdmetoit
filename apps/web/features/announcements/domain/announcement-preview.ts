import {
   ANNOUNCEMENT_ACCOUNTABILITY_CHANNEL_ID,
   ANNOUNCEMENT_DAILY_TODO_CHANNEL_ID,
   ANNOUNCEMENT_WEEKLY_TODO_CHANNEL_ID,
   buildAnnouncementContent,
   buildAnnouncementMessages,
   buildAnnouncementVars,
   normalizeAnnouncementFormat,
   renderAnnouncementTemplate,
   type AnnouncementKind,
   type AnnouncementVarFormat,
   type AnnouncementVarParticipant,
   type AnnouncementVarTeam,
} from "@holdmetoit/discord/announcement";
import type { AnnouncementPreview } from "./announcement.types";

export const PREVIEW_TEAM_ROLE_IDS = {
   team1: "111111111111111111",
   team2: "222222222222222222",
} as const;

export const PREVIEW_USER_IDS = {
   aarav: "100000000000000001",
   meera: "100000000000000002",
   rohan: "100000000000000003",
   isha: "100000000000000004",
   sam: "100000000000000010",
   priya: "100000000000000011",
} as const;

export const PREVIEW_MENTION_LABELS: Record<string, string> = {
   [PREVIEW_TEAM_ROLE_IDS.team1]: "Team Elves",
   [PREVIEW_TEAM_ROLE_IDS.team2]: "Team Reindeers",
   [ANNOUNCEMENT_ACCOUNTABILITY_CHANNEL_ID]: "accountability-chat",
   [ANNOUNCEMENT_WEEKLY_TODO_CHANNEL_ID]: "weekly-todo",
   [ANNOUNCEMENT_DAILY_TODO_CHANNEL_ID]: "daily-todo",
   [PREVIEW_USER_IDS.aarav]: "Aarav",
   [PREVIEW_USER_IDS.meera]: "Meera",
   [PREVIEW_USER_IDS.rohan]: "Rohan",
   [PREVIEW_USER_IDS.isha]: "Isha",
   [PREVIEW_USER_IDS.sam]: "Sam",
   [PREVIEW_USER_IDS.priya]: "Priya",
};

const PREVIEW_TEAMS: AnnouncementVarTeam[] = [
   {
      id: "preview-team-1",
      name: "Team Elves",
      iconEmoji: "🎄",
      discordRoleId: PREVIEW_TEAM_ROLE_IDS.team1,
      sortOrder: 0,
   },
   {
      id: "preview-team-2",
      name: "Team Reindeers",
      iconEmoji: "🦌",
      discordRoleId: PREVIEW_TEAM_ROLE_IDS.team2,
      sortOrder: 1,
   },
];

const PREVIEW_PARTICIPANTS: AnnouncementVarParticipant[] = [
   {
      userId: "preview-u1",
      discordId: PREVIEW_USER_IDS.aarav,
      displayName: "Aarav",
      teamId: "preview-team-1",
      targetSeconds: 35 * 3600,
      scoredSeconds: 38 * 3600,
      status: "NORMAL",
   },
   {
      userId: "preview-u2",
      discordId: PREVIEW_USER_IDS.meera,
      displayName: "Meera",
      teamId: "preview-team-1",
      targetSeconds: 35 * 3600,
      scoredSeconds: 35 * 3600,
      status: "NORMAL",
   },
   {
      userId: "preview-u3",
      discordId: PREVIEW_USER_IDS.rohan,
      displayName: "Rohan",
      teamId: "preview-team-1",
      targetSeconds: 35 * 3600,
      scoredSeconds: 32 * 3600,
      status: "NORMAL",
   },
   {
      userId: "preview-u4",
      discordId: PREVIEW_USER_IDS.isha,
      displayName: "Isha",
      teamId: "preview-team-2",
      targetSeconds: 35 * 3600,
      scoredSeconds: 34 * 3600,
      status: "PUNISHED",
   },
];

export function buildAnnouncementPreview(input: {
   kind: AnnouncementKind;
   format?: AnnouncementVarFormat | null;
   title: string;
   body: string;
}): AnnouncementPreview {
   const format = normalizeAnnouncementFormat(input.kind, input.format ?? null);

   const vars = buildAnnouncementVars({
      kind: input.kind,
      challenge: {
         id: "preview-challenge",
         title: "Winter Grind",
         format,
         startAt: new Date("2026-11-16T05:00:00.000Z"),
         endAt: new Date("2026-11-22T05:00:00.000Z"),
         hostId: "preview-host",
         resultsLockedAt: null,
      },
      teams: PREVIEW_TEAMS,
      participants: PREVIEW_PARTICIPANTS,
      settings: {
         maxSessionHours: 4,
         maxDailyHours: 14,
         minWeeklyHours: 21,
      },
      missingUsers: [
         { discordId: PREVIEW_USER_IDS.sam, displayName: "Sam" },
         { discordId: PREVIEW_USER_IDS.priya, displayName: "Priya" },
      ],
   });

   const title = renderAnnouncementTemplate(input.title, vars);
   const description = renderAnnouncementTemplate(input.body, vars);

   const payload = {
      version: 1 as const,
      kind: input.kind,
      title,
      description,
   };
   const content = buildAnnouncementContent(payload);
   const parts = buildAnnouncementMessages(payload);

   return {
      title,
      description,
      content,
      parts,
      partCount: parts.length,
      mentionLabels: PREVIEW_MENTION_LABELS,
   };
}

export type DiscordMarkupSegment = {
   type: "text" | "mention" | "channel";
   text: string;
};

const DISCORD_MARKUP_PATTERN =
   /<@&!?(\d{17,20})>|<@!?(\d{17,20})>|<#(\d{17,20})>/g;

/**
 * Splits rendered Discord text into plain and mention/channel segments so the
 * client can render styled spans without injecting HTML.
 */
export function splitDiscordMarkup(
   text: string,
   labels: Record<string, string> = PREVIEW_MENTION_LABELS
): DiscordMarkupSegment[] {
   const segments: DiscordMarkupSegment[] = [];
   let lastIndex = 0;

   for (const match of text.matchAll(DISCORD_MARKUP_PATTERN)) {
      const index = match.index ?? 0;
      if (index > lastIndex) {
         segments.push({ type: "text", text: text.slice(lastIndex, index) });
      }

      const roleId = match[1];
      const userId = match[2];
      const channelId = match[3];
      const id = roleId ?? userId ?? channelId ?? "";
      const isChannel = Boolean(channelId);
      const label = labels[id] ?? id;
      segments.push({
         type: isChannel ? "channel" : "mention",
         text: `${isChannel ? "#" : "@"}${label}`,
      });
      lastIndex = index + match[0].length;
   }

   if (lastIndex < text.length) {
      segments.push({ type: "text", text: text.slice(lastIndex) });
   }

   return segments;
}
