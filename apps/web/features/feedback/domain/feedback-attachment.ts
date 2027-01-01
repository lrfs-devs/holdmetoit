/**
 * Pure helpers for feedback image/video attachments (FEAT-FEED-01).
 * Zero framework / ORM / SDK imports (Law L7).
 */

export const FEEDBACK_ATTACHMENT_MAX_FILES = 3;
export const FEEDBACK_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const FEEDBACK_VIDEO_MAX_BYTES = 50 * 1024 * 1024;

export const FEEDBACK_ATTACHMENT_ACCEPT =
   "image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime";

export type FeedbackAttachmentKind = "image" | "video";

export type FeedbackAttachmentExt =
   "png" | "jpg" | "webp" | "gif" | "mp4" | "webm" | "mov";

export const FEEDBACK_ATTACHMENT_MIME_TO_EXT: Record<
   string,
   { ext: FeedbackAttachmentExt; kind: FeedbackAttachmentKind }
> = {
   "image/png": { ext: "png", kind: "image" },
   "image/jpeg": { ext: "jpg", kind: "image" },
   "image/webp": { ext: "webp", kind: "image" },
   "image/gif": { ext: "gif", kind: "image" },
   "video/mp4": { ext: "mp4", kind: "video" },
   "video/webm": { ext: "webm", kind: "video" },
   "video/quicktime": { ext: "mov", kind: "video" },
};

export const FEEDBACK_ATTACHMENT_EXT_TO_MIME: Record<
   FeedbackAttachmentExt,
   string
> = {
   png: "image/png",
   jpg: "image/jpeg",
   webp: "image/webp",
   gif: "image/gif",
   mp4: "video/mp4",
   webm: "video/webm",
   mov: "video/quicktime",
};

export const FEEDBACK_ATTACHMENT_EXT_TO_KIND: Record<
   FeedbackAttachmentExt,
   FeedbackAttachmentKind
> = {
   png: "image",
   jpg: "image",
   webp: "image",
   gif: "image",
   mp4: "video",
   webm: "video",
   mov: "video",
};

const EXT_FILE_PATTERN = /^[A-Za-z0-9_-]+\.(png|jpg|webp|gif|mp4|webm|mov)$/;

export interface FeedbackAttachmentUrlConfig {
   supabaseUrl: string;
   bucket: string;
   folder: string;
}

export type FeedbackAttachmentMetaValidation =
   | {
        ok: true;
        ext: FeedbackAttachmentExt;
        kind: FeedbackAttachmentKind;
        contentType: string;
     }
   | { ok: false; reason: string };

export function resolveFeedbackAttachmentKind(
   mimeType: string
): FeedbackAttachmentKind | null {
   return FEEDBACK_ATTACHMENT_MIME_TO_EXT[mimeType]?.kind ?? null;
}

export function maxBytesForKind(kind: FeedbackAttachmentKind): number {
   return kind === "image"
      ? FEEDBACK_IMAGE_MAX_BYTES
      : FEEDBACK_VIDEO_MAX_BYTES;
}

/** Normalizes a stored Content-Type value: lowercased, parameters stripped. */
export function normalizeContentType(
   value: string | null | undefined
): string | null {
   if (!value) return null;
   const base = value.split(";")[0]?.trim().toLowerCase();
   return base ? base : null;
}

/** Validates client-declared metadata. Contents are verified server-side after upload. */
export function validateFeedbackAttachmentMeta(file: {
   mimeType: string;
   sizeBytes: number;
}): FeedbackAttachmentMetaValidation {
   if (!file.sizeBytes || file.sizeBytes <= 0) {
      return { ok: false, reason: "The selected file is empty." };
   }

   const mapping = FEEDBACK_ATTACHMENT_MIME_TO_EXT[file.mimeType];
   if (!mapping) {
      return {
         ok: false,
         reason:
            "Only PNG, JPEG, WebP, GIF images or MP4, WebM, MOV videos are allowed.",
      };
   }

   if (file.sizeBytes > maxBytesForKind(mapping.kind)) {
      return {
         ok: false,
         reason:
            mapping.kind === "image"
               ? "Images must be 5 MB or smaller."
               : "Videos must be 50 MB or smaller.",
      };
   }

   return {
      ok: true,
      ext: mapping.ext,
      kind: mapping.kind,
      contentType: FEEDBACK_ATTACHMENT_EXT_TO_MIME[mapping.ext],
   };
}

function ascii(
   bytes: Uint8Array,
   start: number,
   length: number
): string | null {
   if (bytes.length < start + length) return null;
   let value = "";
   for (let index = start; index < start + length; index += 1) {
      value += String.fromCharCode(bytes[index]);
   }
   return value;
}

/** Derives the true extension from magic bytes, never from client claims. */
export function sniffFeedbackAttachmentExt(
   header: Uint8Array
): FeedbackAttachmentExt | null {
   if (
      header.length >= 4 &&
      header[0] === 0x89 &&
      header[1] === 0x50 &&
      header[2] === 0x4e &&
      header[3] === 0x47
   ) {
      return "png";
   }
   if (
      header.length >= 3 &&
      header[0] === 0xff &&
      header[1] === 0xd8 &&
      header[2] === 0xff
   ) {
      return "jpg";
   }
   if (
      header.length >= 12 &&
      header[0] === 0x52 && // R
      header[1] === 0x49 && // I
      header[2] === 0x46 && // F
      header[3] === 0x46 && // F
      header[8] === 0x57 && // W
      header[9] === 0x45 && // E
      header[10] === 0x42 && // B
      header[11] === 0x50 // P
   ) {
      return "webp";
   }

   const gifSignature = ascii(header, 0, 6);
   if (gifSignature === "GIF87a" || gifSignature === "GIF89a") {
      return "gif";
   }

   if (
      header.length >= 4 &&
      header[0] === 0x1a &&
      header[1] === 0x45 &&
      header[2] === 0xdf &&
      header[3] === 0xa3
   ) {
      return "webm";
   }

   if (header.length >= 12 && ascii(header, 4, 4) === "ftyp") {
      return ascii(header, 8, 4) === "qt  " ? "mov" : "mp4";
   }

   return null;
}

export function buildFeedbackAttachmentObjectPath(
   folder: string,
   id: string,
   ext: FeedbackAttachmentExt
): string {
   const cleanFolder = folder.replace(/^\/+|\/+$/g, "");
   return `${cleanFolder}/${id}.${ext}`;
}

export interface ParsedFeedbackAttachmentPath {
   ext: FeedbackAttachmentExt;
   kind: FeedbackAttachmentKind;
   mimeType: string;
}

/**
 * Validates a stored object path and returns its metadata. Rejects nesting,
 * traversal, query/fragment suffixes, and unknown extensions.
 */
export function parseFeedbackAttachmentPath(
   path: string,
   folder: string
): ParsedFeedbackAttachmentPath | null {
   if (typeof path !== "string") return null;

   const cleanFolder = folder.replace(/^\/+|\/+$/g, "");
   const prefix = `${cleanFolder}/`;
   if (!path.startsWith(prefix)) return null;

   const fileName = path.slice(prefix.length);
   const match = EXT_FILE_PATTERN.exec(fileName);
   if (!match) return null;

   const ext = match[1] as FeedbackAttachmentExt;
   return {
      ext,
      kind: FEEDBACK_ATTACHMENT_EXT_TO_KIND[ext],
      mimeType: FEEDBACK_ATTACHMENT_EXT_TO_MIME[ext],
   };
}

function publicPrefix(config: FeedbackAttachmentUrlConfig): string {
   const base = config.supabaseUrl.replace(/\/+$/, "");
   const folder = config.folder.replace(/^\/+|\/+$/g, "");
   return `${base}/storage/v1/object/public/${config.bucket}/${folder}/`;
}

/** Returns the storage object path when the URL points inside our managed folder. */
export function extractFeedbackAttachmentObjectPath(
   url: string | null | undefined,
   config: FeedbackAttachmentUrlConfig
): string | null {
   if (!url) return null;

   const prefix = publicPrefix(config);
   if (!url.startsWith(prefix)) return null;

   const fileName = url.slice(prefix.length);
   if (!EXT_FILE_PATTERN.test(fileName)) return null;

   const folder = config.folder.replace(/^\/+|\/+$/g, "");
   return `${folder}/${fileName}`;
}

/** Unreferenced uploads younger than this are left alone (dialog may still be open). */
export const FEEDBACK_ORPHAN_MIN_AGE_MINUTES = 120;

export interface StoredFeedbackAttachmentObject {
   /** File name inside the managed folder (no folder prefix). */
   name: string;
   /** ISO timestamp from storage; `null` when unknown. */
   createdAt: string | null;
}

/**
 * Picks object paths old enough to be orphan-sweep candidates. Only managed
 * file names qualify, and objects with an unknown or future creation time are
 * never selected. Reference checks happen later, against the database.
 */
export function selectOrphanCandidates(
   objects: readonly StoredFeedbackAttachmentObject[],
   folder: string,
   now: Date,
   minAgeMinutes: number = FEEDBACK_ORPHAN_MIN_AGE_MINUTES
): string[] {
   const cleanFolder = folder.replace(/^\/+|\/+$/g, "");
   const cutoff = now.getTime() - minAgeMinutes * 60_000;

   return objects
      .filter((object) => {
         if (!EXT_FILE_PATTERN.test(object.name)) return false;
         if (!object.createdAt) return false;
         const created = Date.parse(object.createdAt);
         return Number.isFinite(created) && created <= cutoff;
      })
      .map((object) => `${cleanFolder}/${object.name}`);
}

/**
 * Unreferenced uploads can only be linked to feedback while younger than this.
 * It must stay well below `FEEDBACK_ORPHAN_MIN_AGE_MINUTES`: submission and the
 * orphan sweep then never act on the same object, so a sweep cannot delete
 * media that a concurrent submission is about to link.
 */
export const FEEDBACK_ATTACHMENT_LINK_MAX_AGE_MINUTES = 60;

/** True when an upload is still young enough to be linked to feedback. */
export function isWithinFeedbackAttachmentLinkWindow(
   createdAt: string | null | undefined,
   now: Date,
   maxAgeMinutes: number = FEEDBACK_ATTACHMENT_LINK_MAX_AGE_MINUTES
): boolean {
   if (!createdAt) return false;
   const created = Date.parse(createdAt);
   if (!Number.isFinite(created)) return false;
   return now.getTime() - created <= maxAgeMinutes * 60_000;
}

/** Name of the sweep's progress marker inside the managed folder (not a managed file name). */
export const FEEDBACK_SWEEP_CURSOR_FILE = "_sweep-cursor.json";

/** Parses a stored sweep offset; anything invalid restarts from 0. */
export function parseSweepCursor(raw: string | null | undefined): number {
   if (!raw) return 0;
   try {
      const value: unknown = JSON.parse(raw);
      const offset =
         value && typeof value === "object"
            ? (value as { offset?: unknown }).offset
            : undefined;
      return typeof offset === "number" &&
         Number.isInteger(offset) &&
         offset >= 0
         ? offset
         : 0;
   } catch {
      return 0;
   }
}

export function serializeSweepCursor(offset: number): string {
   return JSON.stringify({ offset: Math.max(0, Math.floor(offset)) });
}

/**
 * Where the next sweep resumes. Reaching the end of the folder wraps to 0.
 * Otherwise the window start advances by the entries read, minus the objects
 * deleted from it (deletions shift later entries down), so every object is
 * eventually visited even when the oldest ones are all retained.
 */
export function nextSweepOffset(input: {
   startOffset: number;
   entriesRead: number;
   deleted: number;
   reachedEnd: boolean;
}): number {
   if (input.reachedEnd) return 0;
   return Math.max(0, input.startOffset + input.entriesRead - input.deleted);
}
