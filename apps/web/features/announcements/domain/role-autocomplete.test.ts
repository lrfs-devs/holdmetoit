import { describe, expect, it } from "vitest";
import {
   filterGuildRoles,
   getRoleQuery,
   insertRoleAtQuery,
   roleColorHex,
   toRoleMentionMarkup,
} from "./role-autocomplete";
import type { AnnouncementGuildRoleOption } from "./announcement.types";

const roles: AnnouncementGuildRoleOption[] = [
   { id: "1", name: "Winter Grind Participants", color: 0 },
   { id: "2", name: "Study Moderators", color: 0xf59e0b },
   { id: "3", name: "Grind Crew", color: 0 },
];

describe("role-autocomplete", () => {
   it("triggers after the start or whitespace and captures the query", () => {
      expect(getRoleQuery("@win", 4)).toEqual({
         start: 0,
         end: 4,
         query: "win",
      });
      expect(getRoleQuery("Hello @mod", 10)).toEqual({
         start: 6,
         end: 10,
         query: "mod",
      });
      expect(getRoleQuery("Hello @", 7)).toEqual({
         start: 6,
         end: 7,
         query: "",
      });
   });

   it("ignores emails, mid-word @, and existing role mention markup", () => {
      expect(getRoleQuery("host@example.com", 16)).toBeNull();
      expect(getRoleQuery("hello <@&123456789012345678>", 27)).toBeNull();
      expect(getRoleQuery("foo@bar", 7)).toBeNull();
      expect(getRoleQuery("hello world", 11)).toBeNull();
   });

   it("filters roles with prefix matches first", () => {
      expect(filterGuildRoles(roles, "grind").map((role) => role.id)).toEqual([
         "3",
         "1",
      ]);
      expect(filterGuildRoles(roles, "study").map((role) => role.id)).toEqual([
         "2",
      ]);
      expect(filterGuildRoles(roles, "").map((role) => role.id)).toEqual([
         "1",
         "2",
         "3",
      ]);
   });

   it("builds role mention markup and converts colors", () => {
      expect(toRoleMentionMarkup(roles[0]!)).toBe("<@&1>");
      expect(roleColorHex(0)).toBeNull();
      expect(roleColorHex(0xf59e0b)).toBe("#f59e0b");
   });

   it("replaces the @query at the caret and preserves surrounding text", () => {
      const result = insertRoleAtQuery("Hello @mod team!", 10, roles[1]!);
      expect(result.value).toBe("Hello <@&2> team!");
      expect(result.caret).toBe(11);
   });

   it("inserts at the caret when no query is active", () => {
      const result = insertRoleAtQuery("Hello world", 5, roles[0]!);
      expect(result.value).toBe("Hello<@&1> world");
      expect(result.caret).toBe("Hello<@&1>".length);
   });
});
