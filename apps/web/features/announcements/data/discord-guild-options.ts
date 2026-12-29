import {
   fetchGuildChannels,
   fetchGuildEmojis,
   fetchGuildRoles,
   formatDiscordError,
   type DiscordGuildChannel,
   type DiscordGuildEmoji,
   type DiscordGuildRole,
} from "@holdmetoit/discord";
import { getServerEnv } from "@/core/env/server";
import type {
   AnnouncementGuildChannelOption,
   AnnouncementGuildEmojiOption,
   AnnouncementGuildOptions,
   AnnouncementGuildRoleOption,
} from "../domain/announcement.types";

const GUILD_TEXT_CHANNEL_TYPE = 0;
const GUILD_CATEGORY_CHANNEL_TYPE = 4;
const GUILD_ANNOUNCEMENT_CHANNEL_TYPE = 5;
const POSTABLE_CHANNEL_TYPES = new Set([
   GUILD_TEXT_CHANNEL_TYPE,
   GUILD_ANNOUNCEMENT_CHANNEL_TYPE,
]);

function unavailable(reason: string): AnnouncementGuildOptions {
   return { available: false, reason, roles: [], channels: [], emojis: [] };
}

export function toGuildRoleOptions(
   roles: readonly DiscordGuildRole[],
   guildId: string
): AnnouncementGuildRoleOption[] {
   return [...roles]
      .filter((role) => role.id !== guildId)
      .sort(
         (a, b) =>
            (b.position ?? 0) - (a.position ?? 0) ||
            a.name.localeCompare(b.name)
      )
      .map((role) => ({
         id: role.id,
         name: role.name,
         color: role.color ?? 0,
      }));
}

export function toGuildChannelOptions(
   channels: readonly DiscordGuildChannel[]
): AnnouncementGuildChannelOption[] {
   const categories = new Map(
      channels
         .filter((channel) => channel.type === GUILD_CATEGORY_CHANNEL_TYPE)
         .map((channel) => [channel.id, channel])
   );

   return channels
      .filter((channel) => POSTABLE_CHANNEL_TYPES.has(channel.type))
      .map((channel) => {
         const category = channel.parentId
            ? categories.get(channel.parentId)
            : undefined;
         return {
            option: {
               id: channel.id,
               name: channel.name,
               categoryId: category?.id ?? null,
               categoryName: category?.name ?? null,
            },
            categoryPosition: category?.position ?? Number.MAX_SAFE_INTEGER,
            channelPosition: channel.position ?? 0,
         };
      })
      .sort(
         (a, b) =>
            a.categoryPosition - b.categoryPosition ||
            (a.option.categoryName ?? "").localeCompare(
               b.option.categoryName ?? ""
            ) ||
            a.channelPosition - b.channelPosition ||
            a.option.name.localeCompare(b.option.name)
      )
      .map((entry) => entry.option);
}

export function toGuildEmojiOptions(
   emojis: readonly DiscordGuildEmoji[]
): AnnouncementGuildEmojiOption[] {
   const seen = new Set<string>();
   const options: AnnouncementGuildEmojiOption[] = [];

   for (const emoji of emojis) {
      const name = emoji.name?.trim();
      if (!name) continue;

      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);

      options.push({
         id: emoji.id,
         name,
         animated: Boolean(emoji.animated),
      });
   }

   return options.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Loads Discord roles and postable channels for the announcements admin UI.
 * Emojis are best-effort so a missing emoji permission does not disable the
 * role/channel pickers. Never throws: returns `available: false` with a reason
 * so the admin panel can fall back to manual ID inputs.
 */
export async function getAnnouncementGuildOptions(): Promise<AnnouncementGuildOptions> {
   const env = getServerEnv();

   if (!env.DISCORD_BOT_TOKEN) {
      return unavailable(
         "DISCORD_BOT_TOKEN is not configured on the web app. Enter channel and role IDs manually."
      );
   }

   if (!env.DISCORD_GUILD_ID) {
      return unavailable(
         "DISCORD_GUILD_ID is not configured on the web app. Enter channel and role IDs manually."
      );
   }

   try {
      const [roles, channels, emojis] = await Promise.all([
         fetchGuildRoles(env.DISCORD_GUILD_ID),
         fetchGuildChannels(env.DISCORD_GUILD_ID),
         fetchGuildEmojis(env.DISCORD_GUILD_ID).catch(
            () => [] as DiscordGuildEmoji[]
         ),
      ]);

      return {
         available: true,
         reason: null,
         roles: toGuildRoleOptions(roles, env.DISCORD_GUILD_ID),
         channels: toGuildChannelOptions(channels),
         emojis: toGuildEmojiOptions(emojis),
      };
   } catch (error) {
      return unavailable(
         `Could not load Discord roles and channels: ${formatDiscordError(error)}`
      );
   }
}
