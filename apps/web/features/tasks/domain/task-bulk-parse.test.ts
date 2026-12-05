import { describe, expect, it } from "vitest";
import {
   MAX_BULK_ADD_TASKS,
   MAX_TASK_TITLE_LENGTH,
   parseBulkTaskInput,
   validateBulkTaskDrafts,
} from "./task-bulk-parse";

describe("task-bulk-parse", () => {
   describe("parseBulkTaskInput", () => {
      it("parses dash-bulleted multi-line paste into individual trimmed titles", () => {
         const input = [
            "- relogin button when session fails ",
            "- login screen redesign",
            "- themes ",
         ].join("\n");

         expect(parseBulkTaskInput(input)).toEqual({
            titles: [
               "relogin button when session fails",
               "login screen redesign",
               "themes",
            ],
            isBulk: true,
         });
      });

      it("handles mixed bullets, checkboxes, numbered lists, CRLF, and blank lines", () => {
         const input =
            "  - [ ] Fix 401 redirect\r\n\r\n* [x] Update Tailwind tokens\r\n• Review PR feedback\r\n1. Write Vitest specs\r\n2) Run typecheck\r\n";

         expect(parseBulkTaskInput(input)).toEqual({
            titles: [
               "Fix 401 redirect",
               "Update Tailwind tokens",
               "Review PR feedback",
               "Write Vitest specs",
               "Run typecheck",
            ],
            isBulk: true,
         });
      });

      it("ignores bare bullet lines while keeping real items", () => {
         const input = "-\n- [ ]\n1.\n- First real task\n- Second real task";

         expect(parseBulkTaskInput(input)).toEqual({
            titles: ["First real task", "Second real task"],
            isBulk: true,
         });
      });

      it("preserves single-line input verbatim without stripping hyphens", () => {
         expect(parseBulkTaskInput("Auth - fix relogin button")).toEqual({
            titles: ["Auth - fix relogin button"],
            isBulk: false,
         });

         expect(parseBulkTaskInput("- standalone note\n")).toEqual({
            titles: ["- standalone note"],
            isBulk: false,
         });
      });

      it("returns empty list for blank input", () => {
         expect(parseBulkTaskInput("   \n\t\r\n  ")).toEqual({
            titles: [],
            isBulk: false,
         });
      });

      it("strips prefix when a multi-line paste leaves only one valid item", () => {
         expect(parseBulkTaskInput("-\n- Only item")).toEqual({
            titles: ["Only item"],
            isBulk: false,
         });
      });
   });

   describe("validateBulkTaskDrafts", () => {
      it("filters out empty drafts and returns valid trimmed titles", () => {
         const result = validateBulkTaskDrafts([
            "  relogin button  ",
            "   ",
            "themes",
         ]);

         expect(result).toEqual({
            validTitles: ["relogin button", "themes"],
            errors: [],
            invalidIndices: [],
         });
      });

      it("flags drafts exceeding MAX_TASK_TITLE_LENGTH with 1-based task index", () => {
         const oversized = "a".repeat(MAX_TASK_TITLE_LENGTH + 5);
         const result = validateBulkTaskDrafts(["short task", oversized]);

         expect(result.validTitles).toEqual(["short task", oversized]);
         expect(result.invalidIndices).toEqual([1]);
         expect(result.errors).toEqual([
            `Task #2 exceeds ${MAX_TASK_TITLE_LENGTH} characters (${MAX_TASK_TITLE_LENGTH + 5}/${MAX_TASK_TITLE_LENGTH}).`,
         ]);
      });

      it("rejects batches exceeding MAX_BULK_ADD_TASKS", () => {
         const tooMany = Array.from(
            { length: MAX_BULK_ADD_TASKS + 1 },
            (_, idx) => `Task ${idx + 1}`
         );
         const result = validateBulkTaskDrafts(tooMany);

         expect(result.validTitles).toHaveLength(MAX_BULK_ADD_TASKS + 1);
         expect(result.errors[0]).toBe(
            `Too many tasks in one batch (${MAX_BULK_ADD_TASKS + 1}/${MAX_BULK_ADD_TASKS} max).`
         );
      });
   });
});
