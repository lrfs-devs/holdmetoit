import { describe, expect, it } from "vitest";
import type { AnnouncementGuildEmojiOption } from "./announcement.types";
import {
   filterGuildEmojis,
   getEmojiQuery,
   insertEmojiAtQuery,
   toDiscordEmojiMarkup,
} from "./emoji-autocomplete";

const emojis: AnnouncementGuildEmojiOption[] = [
   { id: "1", name: "smile", animated: false },
   { id: "2", name: "smirk", animated: false },
   { id: "3", name: "happy_smile", animated: true },
   { id: "4", name: "cat", animated: false },
];

describe("getEmojiQuery", () => {
   it("detects an empty query right after typing a colon at the start", () => {
      expect(getEmojiQuery(":", 1)).toEqual({ start: 0, end: 1, query: "" });
   });

   it("detects a query after whitespace", () => {
      expect(getEmojiQuery("hello :sm", 9)).toEqual({
         start: 6,
         end: 9,
         query: "sm",
      });
   });

   it("detects a query mid-text before the caret and ignores the suffix", () => {
      expect(getEmojiQuery("hello :sm world", 9)).toEqual({
         start: 6,
         end: 9,
         query: "sm",
      });
   });

   it("allows empty query after a space", () => {
      expect(getEmojiQuery("hello :", 7)).toEqual({
         start: 6,
         end: 7,
         query: "",
      });
   });

   it("does not trigger inside URLs, timestamps, markup or word chars", () => {
      expect(getEmojiQuery("https://example.com", 19)).toBeNull();
      expect(getEmojiQuery(" <t:1735689600>", 14)).toBeNull();
      expect(getEmojiQuery(" <:smile:123456789012345678>", 29)).toBeNull();
      expect(getEmojiQuery("word:sm", 7)).toBeNull();
   });
});

describe("filterGuildEmojis", () => {
   it("returns all emojis sorted alphabetically for an empty query", () => {
      expect(filterGuildEmojis(emojis, "").map((emoji) => emoji.name)).toEqual([
         "cat",
         "happy_smile",
         "smile",
         "smirk",
      ]);
   });

   it("matches case-insensitively with prefix matches first", () => {
      expect(
         filterGuildEmojis(emojis, "SM").map((emoji) => emoji.name)
      ).toEqual(["smile", "smirk", "happy_smile"]);
   });

   it("returns an empty array when nothing matches", () => {
      expect(filterGuildEmojis(emojis, "zzz")).toEqual([]);
   });
});

describe("toDiscordEmojiMarkup", () => {
   it("builds static and animated custom emoji markup", () => {
      expect(toDiscordEmojiMarkup(emojis[0]!)).toBe("<:smile:1>");
      expect(toDiscordEmojiMarkup(emojis[2]!)).toBe("<a:happy_smile:3>");
   });
});

describe("insertEmojiAtQuery", () => {
   it("replaces the partial query and preserves text after the caret", () => {
      const result = insertEmojiAtQuery("hello :sm world", 9, emojis[0]!);

      expect(result).toEqual({
         value: "hello <:smile:1> world",
         caret: 16,
      });
   });

   it("adds a trailing space when inserting at the end of the text", () => {
      const result = insertEmojiAtQuery("hello :sm", 9, emojis[2]!);

      expect(result).toEqual({
         value: "hello <a:happy_smile:3> ",
         caret: 24,
      });
   });

   it("adds a trailing space when the suffix doesn't start with whitespace", () => {
      const result = insertEmojiAtQuery("hi :smthere", 6, emojis[0]!);

      expect(result).toEqual({
         value: "hi <:smile:1> there",
         caret: 14,
      });
   });
});
