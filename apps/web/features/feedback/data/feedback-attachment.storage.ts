import {
   deleteStorageObject,
   getFeedbackAttachmentsUrlConfig,
   getStorageObjectInfo,
   getStoragePublicUrl,
   listStorageObjects,
} from "@/core/storage/supabase-storage";
import {
   maxBytesForKind,
   normalizeContentType,
   parseFeedbackAttachmentPath,
   selectOrphanCandidates,
   sniffFeedbackAttachmentExt,
   FEEDBACK_ORPHAN_MIN_AGE_MINUTES,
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
   deleted: number;
}

/**
 * Deletes uploads in the feedback folder that are older than `minAgeMinutes`
 * and not linked to any feedback row. Each deletion goes through
 * `discardFeedbackAttachment`, which re-checks the reference first, so a
 * submission landing mid-sweep is never broken.
 */
export async function sweepOrphanedFeedbackAttachments(
   options: { minAgeMinutes?: number; now?: Date } = {}
): Promise<OrphanSweepResult> {
   const { folder } = getFeedbackAttachmentsUrlConfig();
   const objects = await listStorageObjects(folder);
   const candidates = selectOrphanCandidates(
      objects,
      folder,
      options.now ?? new Date(),
      options.minAgeMinutes ?? FEEDBACK_ORPHAN_MIN_AGE_MINUTES
   );

   const referenced = await findReferencedFeedbackAttachmentPaths(candidates);
   const orphans = candidates.filter((path) => !referenced.has(path));

   let deleted = 0;
   for (const path of orphans) {
      if (await isFeedbackAttachmentReferenced(path)) continue;
      await deleteStorageObject(path);
      deleted += 1;
   }

   return { scanned: objects.length, candidates: candidates.length, deleted };
}
