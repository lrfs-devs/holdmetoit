import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const discord = vi.hoisted(() => ({
   fetchGuildRoles: vi.fn(),
   fetchGuildChannels: vi.fn(),
   fetchGuildEmojis: vi.fn(),
   formatDiscordError: vi.fn((error: unknown) =>
      error instanceof Error ? error.message : String(error)
   ),
}));

vi.mock("@holdmetoit/discord", () => ({
   fetchGuildRoles: discord.fetchGuildRoles,
   fetchGuildChannels: discord.fetchGuildChannels,
   fetchGuildEmojis: discord.fetchGuildEmojis,
   formatDiscordError: discord.formatDiscordError,
}));

import {
   getAnnouncementGuildOptions,
   toGuildChannelOptions,
   toGuildEmojiOptions,
   toGuildRoleOptions,
} from "./discord-guild-options";

describe("discord-guild-options", () => {
   const originalEnv = process.env;

   beforeEach(() => {
      vi.clearAllMocks();
      process.env = { ...originalEnv };
      process.env.DISCORD_BOT_TOKEN = "bot-token";
      process.env.DISCORD_GUILD_ID = "100000000000000001";
      discord.fetchGuildEmojis.mockResolvedValue([]);
   });

   afterEach(() => {
      process.env = originalEnv;
   });

   it("filters @everyone and sorts roles by position descending", () => {
      const roles = toGuildRoleOptions(
         [
            {
               id: "100000000000000001",
               name: "@everyone",
               color: 0,
               position: 0,
            },
            { id: "2", name: "Alpha", color: 1, position: 1 },
            { id: "3", name: "Beta", color: 2, position: 5 },
            { id: "4", name: "Aardvark", color: 3, position: 5 },
         ],
         "100000000000000001"
      );

      expect(roles.map((role) => role.id)).toEqual(["4", "3", "2"]);
   });

   it("keeps only text and announcement channels, grouped/sorted by category", () => {
      const channels = toGuildChannelOptions([
         { id: "cat-b", name: "General", type: 4, position: 2 },
         { id: "cat-a", name: "Announcements", type: 4, position: 1 },
         { id: "ch-b2", name: "chat", type: 0, parentId: "cat-b", position: 2 },
         {
            id: "ch-b1",
            name: "intro",
            type: 0,
            parentId: "cat-b",
            position: 1,
         },
         { id: "ch-a", name: "news", type: 5, parentId: "cat-a", position: 0 },
         { id: "voice", name: "VC", type: 2, parentId: "cat-b", position: 0 },
         {
            id: "forum",
            name: "Forum",
            type: 15,
            parentId: "cat-b",
            position: 3,
         },
         { id: "uncat", name: "random", type: 0, parentId: null, position: 0 },
      ]);

      expect(channels).toEqual([
         {
            id: "ch-a",
            name: "news",
            categoryId: "cat-a",
            categoryName: "Announcements",
         },
         {
            id: "ch-b1",
            name: "intro",
            categoryId: "cat-b",
            categoryName: "General",
         },
         {
            id: "ch-b2",
            name: "chat",
            categoryId: "cat-b",
            categoryName: "General",
         },
         {
            id: "uncat",
            name: "random",
            categoryId: null,
            categoryName: null,
         },
      ]);
   });

   it("returns unavailable with a reason when env is missing", async () => {
      delete process.env.DISCORD_GUILD_ID;

      const options = await getAnnouncementGuildOptions();

      expect(options.available).toBe(false);
      expect(options.reason).toContain("DISCORD_GUILD_ID");
      expect(discord.fetchGuildRoles).not.toHaveBeenCalled();
   });

   it("deduplicates, filters and sorts emoji options", () => {
      const emojis = toGuildEmojiOptions([
         { id: "1", name: "zeta", animated: false },
         { id: "2", name: "Alpha", animated: true },
         { id: "3", name: "alpha", animated: false },
         { id: "4", name: null },
         { id: "5", name: "  " },
      ]);

      expect(emojis).toEqual([
         { id: "2", name: "Alpha", animated: true },
         { id: "1", name: "zeta", animated: false },
      ]);
   });

   it("returns unavailable when Discord throws", async () => {
      discord.fetchGuildRoles.mockRejectedValue(new Error("Missing Access"));

      const options = await getAnnouncementGuildOptions();

      expect(options.available).toBe(false);
      expect(options.reason).toContain("Missing Access");
      expect(options.roles).toEqual([]);
      expect(options.channels).toEqual([]);
      expect(options.emojis).toEqual([]);
   });

   it("keeps roles/channels available when emojis fail to load", async () => {
      discord.fetchGuildRoles.mockResolvedValue([]);
      discord.fetchGuildChannels.mockResolvedValue([]);
      discord.fetchGuildEmojis.mockRejectedValue(new Error("Missing Access"));

      const options = await getAnnouncementGuildOptions();

      expect(options.available).toBe(true);
      expect(options.emojis).toEqual([]);
   });

   it("returns transformed roles, channels and emojis when the guild is available", async () => {
      discord.fetchGuildRoles.mockResolvedValue([
         { id: "100000000000000001", name: "@everyone", color: 0, position: 0 },
         { id: "role-1", name: "Members", color: 123, position: 1 },
      ]);
      discord.fetchGuildChannels.mockResolvedValue([
         {
            id: "ch-1",
            name: "announcements",
            type: 0,
            parentId: null,
            position: 0,
         },
      ]);
      discord.fetchGuildEmojis.mockResolvedValue([
         { id: "emoji-1", name: "party", animated: true },
      ]);

      const options = await getAnnouncementGuildOptions();

      expect(options.available).toBe(true);
      expect(options.roles).toEqual([
         { id: "role-1", name: "Members", color: 123 },
      ]);
      expect(options.channels).toEqual([
         {
            id: "ch-1",
            name: "announcements",
            categoryId: null,
            categoryName: null,
         },
      ]);
      expect(options.emojis).toEqual([
         { id: "emoji-1", name: "party", animated: true },
      ]);
      expect(discord.fetchGuildRoles).toHaveBeenCalledWith(
         "100000000000000001"
      );
   });
});
