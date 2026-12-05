/**
 * Pure domain parser and validator for multi-task paste input.
 * Law L7: Pure domain isolation (zero React, Next.js, or Prisma dependencies).
 */

export const MAX_TASK_TITLE_LENGTH = 255;
export const MAX_BULK_ADD_TASKS = 50;

export interface BulkTaskParseResult {
   titles: string[];
   isBulk: boolean;
}

export interface BulkTaskValidationResult {
   validTitles: string[];
   errors: string[];
   invalidIndices: number[];
}

const BARE_MARKER_PATTERN = /^(?:[-*+•◦▪▫–—]|[-*+]?\s*\[[ xX]?\]|\d+[.)])$/;

function stripListPrefix(line: string): string {
   return line
      .replace(/^[-*+]\s+\[[ xX]\]\s+/, "")
      .replace(/^\[[ xX]\]\s+/, "")
      .replace(/^(?:[-*+•◦▪▫–—])\s+/, "")
      .replace(/^\d+[.)]\s+/, "")
      .trim();
}

/**
 * Parses raw todo input into individual task titles when multiple non-empty lines
 * are provided. Single-line input is preserved verbatim so internal or leading
 * hyphens on a single task are never accidentally stripped.
 */
export function parseBulkTaskInput(raw: string): BulkTaskParseResult {
   const normalized = raw.replace(/\r\n?/g, "\n");
   const nonEmptyLines = normalized
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

   if (nonEmptyLines.length === 0) {
      return { titles: [], isBulk: false };
   }

   if (nonEmptyLines.length === 1) {
      return { titles: [nonEmptyLines[0]], isBulk: false };
   }

   const titles: string[] = [];
   for (const line of nonEmptyLines) {
      if (BARE_MARKER_PATTERN.test(line)) {
         continue;
      }
      const cleaned = stripListPrefix(line);
      if (cleaned.length > 0 && !BARE_MARKER_PATTERN.test(cleaned)) {
         titles.push(cleaned);
      }
   }

   return {
      titles,
      isBulk: titles.length > 1,
   };
}

/**
 * Validates an array of task draft strings against per-title length and batch size limits.
 */
export function validateBulkTaskDrafts(
   drafts: readonly string[]
): BulkTaskValidationResult {
   const validTitles: string[] = [];
   const errors: string[] = [];
   const invalidIndices: number[] = [];

   drafts.forEach((raw, index) => {
      const trimmed = raw.trim();
      if (trimmed.length === 0) {
         return;
      }
      validTitles.push(trimmed);
      if (trimmed.length > MAX_TASK_TITLE_LENGTH) {
         invalidIndices.push(index);
         errors.push(
            `Task #${index + 1} exceeds ${MAX_TASK_TITLE_LENGTH} characters (${trimmed.length}/${MAX_TASK_TITLE_LENGTH}).`
         );
      }
   });

   if (validTitles.length > MAX_BULK_ADD_TASKS) {
      errors.unshift(
         `Too many tasks in one batch (${validTitles.length}/${MAX_BULK_ADD_TASKS} max).`
      );
   }

   return {
      validTitles,
      errors,
      invalidIndices,
   };
}
