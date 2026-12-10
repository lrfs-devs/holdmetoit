import {
   deleteStorageObject,
   getFeedbackAttachmentsUrlConfig,
   getStorageObjectInfo,
   getStoragePublicUrl,
   listStorageObjects,
   readStorageText,
   writeStorageText,
} from "@/core/storage/supabase-storage";
import {
   maxBytesForKind,
   normalizeContentType,
   parseFeedbackAttachmentPath,
   selectOrphanCandidates,
   sniffFeedbackAttachmentExt,
   FEEDBACK_ORPHAN_MIN_AGE_MINUTES,
   FEEDBACK_SWEEP_CURSOR_FILE,
   isWithinFeedbackAttachmentLinkWindow,
   nextSweepOffset,
   parseSweepCursor,
   serializeSweepCursor,
} from "@/features/feedback/domain/feedback-attachment";
import type { VerifiedFeedbackAttachment } from "@/features/feedback/domain/feedback.types";
import {
   findReferencedFeedbackAttachmentPaths,
   isFeedbackAttachmentReferenced,
} from "@/features/feedback/data/feedback-attachment.repository";

const SNIFF_BYTES = 32;

/**
 * Verifies an uploaded object exists, respects the per-kind size cap, and its
 * magic bytes match the claimed extension. Returns `null` for anything invalid.
 */
export async function verifyFeedbackAttachment(
   path: string
): Promise<VerifiedFeedbackAttachment | null> {
   try {
      const { folder } = getFeedbackAttachmentsUrlConfig();
      const parsed = parseFeedbackAttachmentPath(path, folder);
      if (!parsed) return null;

      const info = await getStorageObjectInfo(path);
      if (!info || info.sizeBytes <= 0) return null;
      if (info.sizeBytes > maxBytesForKind(parsed.kind)) return null;

      // Linking is only allowed while the upload is young. The orphan sweep
      // only touches uploads older than FEEDBACK_ORPHAN_MIN_AGE_MINUTES, so a
      // verified upload can never be deleted before its submission persists.
      if (!isWithinFeedbackAttachmentLinkWindow(info.createdAt, new Date())) {
         return null;
      }

      // The stored Content-Type is chosen by the uploading client. It must agree
      // with what the path extension claims, or a polyglot could be served as HTML.
      if (normalizeContentType(info.contentType) !== parsed.mimeType) {
         return null;
      }

      const url = getStoragePublicUrl(path);
      const response = await fetch(url, {
         headers: { Range: `bytes=0-${SNIFF_BYTES - 1}` },
         cache: "no-store",
      });

      if (response.status !== 206) {
         await response.body?.cancel().catch(() => {});
         return null;
      }

      const header = new Uint8Array(await response.arrayBuffer());
      if (sniffFeedbackAttachmentExt(header) !== parsed.ext) return null;

      return {
         path,
         url,
         kind: parsed.kind,
         mimeType: parsed.mimeType,
         sizeBytes: info.sizeBytes,
      };
   } catch {
      return null;
   }
}

/**
 * Deletes an uploaded-but-unreferenced attachment. Persisted attachment rows
 * always win, so a leaked path can never remove submitted feedback media.
 */
export async function discardFeedbackAttachment(path: string): Promise<void> {
   try {
      const { folder } = getFeedbackAttachmentsUrlConfig();
      if (!parseFeedbackAttachmentPath(path, folder)) return;
      if (await isFeedbackAttachmentReferenced(path)) return;
      await deleteStorageObject(path);
   } catch {
      // Cleanup is best-effort.
   }
}

export interface OrphanSweepResult {
   scanned: number;
   candidates: number;
   /** Objects whose removal storage confirmed. */
   deleted: number;
   /** Orphans whose removal failed; they are retried on a later cycle. */
   failed: number;
   /** Offset the next run resumes from (0 after reaching the end). */
   nextOffset: number;
   /** False when the resume offset could not be saved (progress is stuck). */
   cursorSaved: boolean;
}

/**
 * Deletes uploads in the feedback folder that are older than `minAgeMinutes`
 * and not linked to any feedback row.
 *
 * Each run examines one bounded window of the folder and persists where it
 * stopped, so retained (referenced) uploads at the start of the folder cannot
 * hide older orphans further in. Racing a submission is impossible by
 * construction: only uploads younger than
 * `FEEDBACK_ATTACHMENT_LINK_MAX_AGE_MINUTES` can be linked, and only uploads
 * older than `minAgeMinutes` (a larger value) are deleted. The reference
 * re-check before each deletion is an extra guard, not the safety argument.
 */
export async function sweepOrphanedFeedbackAttachments(
   options: { minAgeMinutes?: number; now?: Date } = {}
): Promise<OrphanSweepResult> {
   const { folder } = getFeedbackAttachmentsUrlConfig();
   const cursorPath = `${folder.replace(/^\/+|\/+$/g, "")}/${FEEDBACK_SWEEP_CURSOR_FILE}`;

   let startOffset = parseSweepCursor(await readStorageText(cursorPath));
   let window = await listStorageObjects(folder, { offset: startOffset });
   if (window.entriesRead === 0 && startOffset > 0) {
      // The folder shrank below the saved offset: start over from the top.
      startOffset = 0;
      window = await listStorageObjects(folder, { offset: 0 });
   }

   const candidates = selectOrphanCandidates(
      window.objects,
      folder,
      options.now ?? new Date(),
      options.minAgeMinutes ?? FEEDBACK_ORPHAN_MIN_AGE_MINUTES
   );

   const referenced = await findReferencedFeedbackAttachmentPaths(candidates);
   const orphans = candidates.filter((path) => !referenced.has(path));

   let deleted = 0;
   let failed = 0;
   for (const path of orphans) {
      if (await isFeedbackAttachmentReferenced(path)) continue;
      if (await deleteStorageObject(path)) {
         deleted += 1;
      } else {
         failed += 1;
      }
   }

   const nextOffset = nextSweepOffset({
      startOffset,
      entriesRead: window.entriesRead,
      deleted,
      reachedEnd: window.reachedEnd,
   });
   const cursorSaved = await writeStorageText(
      cursorPath,
      serializeSweepCursor(nextOffset),
      "application/json"
   );

   return {
      scanned: window.objects.length,
      candidates: candidates.length,
      deleted,
      failed,
      nextOffset,
      cursorSaved,
   };
}
