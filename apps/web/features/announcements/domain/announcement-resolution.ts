/**
 * Announcement resolution policy lives in `@holdmetoit/discord` so the web
 * app, the ypt-bot and the Tasker bot share one implementation. This module
 * re-exports it for the web feature and its unit tests.
 *
 * Imported from the `./announcement` subpath (not the package root) because the
 * root entry also exports the discord.js REST helpers, and this module is
 * consumed by a client component.
 */
export {
   isAnnouncementEnabled,
   normalizeAnnouncementFormat,
   pickAnnouncementTemplate,
} from "@holdmetoit/discord/announcement";
export type { AnnouncementTemplateLike as AnnouncementTemplateKey } from "@holdmetoit/discord/announcement";
