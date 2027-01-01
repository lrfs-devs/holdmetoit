import { DiscordAPIError, HTTPError, REST, Routes } from "discord.js";
import type {
   APIEmbed,
   APIEmbedField,
   RESTPostAPIChannelMessageJSONBody,
} from "discord.js";

export const DISCORD_API_VERSION = "10";
export const DISCORD_TOKEN_ENV = "DISCORD_BOT_TOKEN";
/** Discord JSON error code "Unknown Member" (the user is not in the guild). */
export const DISCORD_UNKNOWN_MEMBER_CODE = 10007;
export const MISSING_TOKEN_ERROR =
   "DISCORD_BOT_TOKEN is not configured in environment.";

export type DiscordEmbed = APIEmbed;
export type DiscordEmbedField = APIEmbedField;
export type DiscordMessagePayload = RESTPostAPIChannelMessageJSONBody;

export interface DiscordSendResult {
   success: boolean;
   messageId?: string;
   channelId?: string;
   error?: string;
}

export interface DiscordUser {
   id: string;
   username: string;
   global_name?: string | null;
   avatar?: string | null;
   discriminator?: string;
}

export interface DiscordGuildMember {
   roles?: string[];
   nick?: string | null;
   user?: DiscordUser;
}

export type DiscordAuthMode = "bot" | "bearer" | "none";
export type DiscordRequestMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface RequestDiscordOptions {
   method?: DiscordRequestMethod;
   body?: unknown;
   auth?: DiscordAuthMode;
   token?: string;
   passThroughBody?: boolean;
}

let sharedRest: REST | null = null;

export { DiscordAPIError, HTTPError } from "discord.js";

export function getDiscordToken(): string | null {
   return process.env[DISCORD_TOKEN_ENV]?.trim() || null;
}

export function createDiscordRest(token: string): REST {
   return new REST({ version: DISCORD_API_VERSION }).setToken(token);
}

/**
 * Lazily builds the process-wide REST client from `DISCORD_BOT_TOKEN`.
 * Rate limiting, retries and 429 `Retry-After` handling come from discord.js.
 */
export function getDiscordRest(): REST {
   if (!sharedRest) {
      const token = getDiscordToken();
      if (!token) throw new Error(MISSING_TOKEN_ERROR);
      sharedRest = createDiscordRest(token);
   }
   return sharedRest;
}

export function resetDiscordRest(): void {
   sharedRest = null;
}

export function formatDiscordError(error: unknown): string {
   if (error instanceof DiscordAPIError) {
      return `Discord API error (${error.status}): ${error.message}`;
   }
   if (error instanceof HTTPError) {
      return `Discord API error (${error.status}): ${error.message}`;
   }
   if (error instanceof Error) {
      return `Network exception dispatching to Discord: ${error.message}`;
   }
   return `Network exception dispatching to Discord: ${String(error)}`;
}

/**
 * Low-level escape hatch for endpoints without a dedicated helper (OAuth token
 * exchange, `@me`, etc.). Throws on failure so callers can subclass behaviour.
 */
export async function requestDiscord<T>(
   route: `/${string}`,
   options: RequestDiscordOptions = {}
): Promise<T> {
   const {
      method = "GET",
      body,
      auth = "bot",
      token,
      passThroughBody,
   } = options;

   const authMode: DiscordAuthMode = auth;
   const bearerToken =
      authMode === "bearer" ? token : (token ?? getDiscordToken() ?? undefined);

   if (authMode !== "none" && !bearerToken) {
      throw new Error(MISSING_TOKEN_ERROR);
   }

   const rest =
      token !== undefined
         ? createDiscordRest(token)
         : authMode === "bearer"
           ? createDiscordRest(bearerToken!)
           : authMode === "none"
             ? createDiscordRest(bearerToken ?? "no-auth")
             : getDiscordRest();

   const requestOptions = {
      body: body as any,
      passThroughBody,
      auth: authMode !== "none",
      authPrefix:
         authMode === "bearer" ? ("Bearer" as const) : ("Bot" as const),
   };

   switch (method) {
      case "GET":
         return (await rest.get(route, requestOptions)) as T;
      case "POST":
         return (await rest.post(route, requestOptions)) as T;
      case "PUT":
         return (await rest.put(route, requestOptions)) as T;
      case "PATCH":
         return (await rest.patch(route, requestOptions)) as T;
      case "DELETE":
         return (await rest.delete(route, requestOptions)) as T;
   }
}

export type DiscordAllowedMentions = DiscordMessagePayload["allowed_mentions"];

/**
 * Suppresses every @everyone, @here, role, and user ping unless opted in.
 */
const NO_MENTIONS: DiscordAllowedMentions = { parse: [] };

export interface ChannelMessageBodyInput {
   embeds?: DiscordEmbed[];
   content?: string;
   components?: DiscordMessagePayload["components"];
   allowedMentions?: DiscordAllowedMentions;
}

/**
 * Builds the JSON body for sending or editing a channel message. Mentions are
 * blocked by default so user-supplied text can never notify anyone.
 */
export function buildChannelMessageBody(
   input: ChannelMessageBodyInput
): DiscordMessagePayload {
   const body: DiscordMessagePayload = {
      allowed_mentions: input.allowedMentions ?? NO_MENTIONS,
   };
   if (input.content !== undefined) body.content = input.content;
   if (input.embeds !== undefined) body.embeds = input.embeds;
   if (input.components !== undefined) body.components = input.components;
   return body;
}

export interface SendChannelMessageInput extends ChannelMessageBodyInput {
   channelId: string;
}

export async function sendChannelMessage(
   input: SendChannelMessageInput
): Promise<DiscordSendResult> {
   const { channelId } = input;

   if (!getDiscordToken()) {
      return { success: false, error: MISSING_TOKEN_ERROR };
   }

   const body = buildChannelMessageBody(input);

   try {
      const message = await requestDiscord<{ id: string }>(
         Routes.channelMessages(channelId) as `/${string}`,
         { method: "POST", body }
      );
      return { success: true, messageId: message.id, channelId };
   } catch (error) {
      return { success: false, channelId, error: formatDiscordError(error) };
   }
}

export type DirectMessageChannelResult =
   { success: true; channelId: string } | { success: false; error: string };

/**
 * Opens (or reuses) the bot's DM channel with a Discord user.
 */
export async function openDirectMessageChannel(
   userId: string
): Promise<DirectMessageChannelResult> {
   if (!getDiscordToken()) {
      return { success: false, error: MISSING_TOKEN_ERROR };
   }

   try {
      const channel = await requestDiscord<{ id: string }>(
         "/users/@me/channels",
         {
            method: "POST",
            body: { recipient_id: userId },
         }
      );
      return { success: true, channelId: channel.id };
   } catch (error) {
      return { success: false, error: formatDiscordError(error) };
   }
}

export interface SendDirectMessageInput extends ChannelMessageBodyInput {
   userId: string;
}

/**
 * Sends a message to a user's Discord DMs. Mention behavior matches channel
 * messages (blocked unless explicitly allowed via `allowedMentions`).
 */
export async function sendDirectMessage(
   input: SendDirectMessageInput
): Promise<DiscordSendResult> {
   const opened = await openDirectMessageChannel(input.userId);
   if (!opened.success) {
      return { success: false, error: opened.error };
   }

   const { userId: _userId, ...message } = input;
   return sendChannelMessage({
      ...message,
      channelId: opened.channelId,
   });
}

export interface EditChannelMessageInput extends ChannelMessageBodyInput {
   channelId: string;
   messageId: string;
}

export async function editChannelMessage(
   input: EditChannelMessageInput
): Promise<DiscordSendResult> {
   const { channelId, messageId } = input;

   if (!getDiscordToken()) {
      return { success: false, error: MISSING_TOKEN_ERROR };
   }

   const body = buildChannelMessageBody(input);

   try {
      await requestDiscord(
         Routes.channelMessage(channelId, messageId) as `/${string}`,
         { method: "PATCH", body }
      );
      return { success: true, messageId, channelId };
   } catch (error) {
      return { success: false, channelId, error: formatDiscordError(error) };
   }
}

export async function fetchDiscordUser(
   userId: string
): Promise<DiscordUser | null> {
   if (!getDiscordToken()) return null;

   try {
      return await requestDiscord<DiscordUser>(
         Routes.user(userId) as `/${string}`
      );
   } catch {
      return null;
   }
}

export interface FetchGuildMemberInput {
   guildId: string;
   userId: string;
}

export async function fetchGuildMember(
   input: FetchGuildMemberInput
): Promise<DiscordGuildMember | null> {
   if (!getDiscordToken()) return null;

   try {
      return await requestDiscord<DiscordGuildMember>(
         Routes.guildMember(input.guildId, input.userId) as `/${string}`
      );
   } catch {
      return null;
   }
}

export interface DiscordGuildRole {
   id: string;
   name: string;
   color: number;
   position: number;
   managed?: boolean;
   mentionable?: boolean;
}

export interface DiscordGuildChannel {
   id: string;
   name: string;
   type: number;
   parentId?: string | null;
   position?: number;
}

export interface DiscordGuildEmoji {
   id: string;
   name: string | null;
   animated?: boolean;
}

export async function fetchGuildRoles(
   guildId: string
): Promise<DiscordGuildRole[]> {
   const roles = await requestDiscord<DiscordGuildRole[]>(
      Routes.guildRoles(guildId) as `/${string}`
   );
   return Array.isArray(roles) ? roles : [];
}

export async function fetchGuildChannels(
   guildId: string
): Promise<DiscordGuildChannel[]> {
   const channels = await requestDiscord<DiscordGuildChannel[]>(
      Routes.guildChannels(guildId) as `/${string}`
   );
   return Array.isArray(channels) ? channels : [];
}

export async function fetchGuildEmojis(
   guildId: string
): Promise<DiscordGuildEmoji[]> {
   const emojis = await requestDiscord<DiscordGuildEmoji[]>(
      `/guilds/${guildId}/emojis`
   );
   return Array.isArray(emojis) ? emojis : [];
}

export type GuildMemberLookup =
   | { status: "found"; member: DiscordGuildMember }
   | { status: "not_found" }
   | { status: "unavailable" };

/**
 * Like {@link fetchGuildMember}, but distinguishes "the user is not in the
 * guild" (HTTP 404 with the Unknown Member code) from "Discord could not be reached or refused the call".
 * Security-sensitive callers (role revalidation) must not treat an outage as a
 * missing member, nor a missing member as an outage.
 */
export async function lookupGuildMember(
   input: FetchGuildMemberInput
): Promise<GuildMemberLookup> {
   if (!getDiscordToken()) return { status: "unavailable" };

   try {
      const member = await requestDiscord<DiscordGuildMember>(
         Routes.guildMember(input.guildId, input.userId) as `/${string}`
      );
      return { status: "found", member };
   } catch (error) {
      // Only "Unknown Member" means the user left the guild. Other 404s (for
      // example an unknown guild, code 10004, from a wrong DISCORD_GUILD_ID)
      // are configuration problems and must not read as "not a member".
      if (
         error instanceof DiscordAPIError &&
         error.status === 404 &&
         error.code === DISCORD_UNKNOWN_MEMBER_CODE
      ) {
         return { status: "not_found" };
      }
      return { status: "unavailable" };
   }
}
