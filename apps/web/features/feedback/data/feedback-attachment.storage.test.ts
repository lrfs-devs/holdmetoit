import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
   getStorageObjectInfo,
   getStoragePublicUrl,
   deleteStorageObject,
   listStorageObjects,
   isFeedbackAttachmentReferenced,
   findReferencedFeedbackAttachmentPaths,
} = vi.hoisted(() => ({
   getStorageObjectInfo: vi.fn(),
   getStoragePublicUrl: vi.fn(),
   deleteStorageObject: vi.fn(),
   listStorageObjects: vi.fn(),
   isFeedbackAttachmentReferenced: vi.fn(),
   findReferencedFeedbackAttachmentPaths: vi.fn(),
}));

vi.mock("@/core/storage/supabase-storage", () => ({
   getFeedbackAttachmentsUrlConfig: () => ({
      supabaseUrl: "https://abc.supabase.co",
      bucket: "holdmetoit-bucket",
      folder: "feedback-attachments",
   }),
   getStorageObjectInfo,
   getStoragePublicUrl,
   deleteStorageObject,
   listStorageObjects,
}));

vi.mock("@/features/feedback/data/feedback-attachment.repository", () => ({
   isFeedbackAttachmentReferenced,
   findReferencedFeedbackAttachmentPaths,
}));

import {
   discardFeedbackAttachment,
   sweepOrphanedFeedbackAttachments,
   verifyFeedbackAttachment,
} from "./feedback-attachment.storage";

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
const fetchMock = vi.fn();

function rangeResponse(status: number, bytes: Uint8Array) {
   return {
      status,
      arrayBuffer: async () =>
         bytes.buffer.slice(
            bytes.byteOffset,
            bytes.byteOffset + bytes.byteLength
         ),
      body: { cancel: vi.fn().mockResolvedValue(undefined) },
   };
}

beforeEach(() => {
   vi.clearAllMocks();
   vi.stubGlobal("fetch", fetchMock);
   getStorageObjectInfo.mockResolvedValue({
      sizeBytes: 1024,
      contentType: "image/png",
   });
   getStoragePublicUrl.mockReturnValue(
      "https://abc.supabase.co/storage/v1/object/public/holdmetoit-bucket/feedback-attachments/abc.png"
   );
   deleteStorageObject.mockResolvedValue(undefined);
   isFeedbackAttachmentReferenced.mockResolvedValue(false);
   listStorageObjects.mockResolvedValue([]);
   findReferencedFeedbackAttachmentPaths.mockResolvedValue(new Set());
});

afterEach(() => {
   vi.unstubAllGlobals();
});

describe("verifyFeedbackAttachment", () => {
   it("returns verified metadata for a matching image", async () => {
      fetchMock.mockResolvedValue(rangeResponse(206, png));

      await expect(
         verifyFeedbackAttachment("feedback-attachments/abc.png")
      ).resolves.toEqual({
         path: "feedback-attachments/abc.png",
         url: "https://abc.supabase.co/storage/v1/object/public/holdmetoit-bucket/feedback-attachments/abc.png",
         kind: "image",
         mimeType: "image/png",
         sizeBytes: 1024,
      });
      expect(fetchMock).toHaveBeenCalledWith(
         expect.stringContaining("feedback-attachments/abc.png"),
         expect.objectContaining({
            headers: { Range: "bytes=0-31" },
         })
      );
   });

   it("rejects unknown paths without touching storage", async () => {
      await expect(
         verifyFeedbackAttachment("other/abc.png")
      ).resolves.toBeNull();
      expect(getStorageObjectInfo).not.toHaveBeenCalled();
   });

   it("rejects missing, empty or oversized objects", async () => {
      getStorageObjectInfo.mockResolvedValueOnce(null);
      await expect(
         verifyFeedbackAttachment("feedback-attachments/abc.png")
      ).resolves.toBeNull();

      getStorageObjectInfo.mockResolvedValueOnce({
         sizeBytes: 0,
         contentType: "image/png",
      });
      await expect(
         verifyFeedbackAttachment("feedback-attachments/abc.png")
      ).resolves.toBeNull();

      getStorageObjectInfo.mockResolvedValueOnce({
         sizeBytes: 50 * 1024 * 1024 + 1,
         contentType: "video/mp4",
      });
      await expect(
         verifyFeedbackAttachment("feedback-attachments/abc.mp4")
      ).resolves.toBeNull();
   });

   it("rejects magic-byte mismatches", async () => {
      fetchMock.mockResolvedValue(rangeResponse(206, jpg));
      await expect(
         verifyFeedbackAttachment("feedback-attachments/abc.png")
      ).resolves.toBeNull();
   });

   it("rejects objects whose stored content type mismatches the extension", async () => {
      getStorageObjectInfo.mockResolvedValueOnce({
         sizeBytes: 1024,
         contentType: "text/html",
      });
      fetchMock.mockResolvedValue(rangeResponse(206, png));

      await expect(
         verifyFeedbackAttachment("feedback-attachments/abc.png")
      ).resolves.toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
   });

   it("rejects objects with no stored content type", async () => {
      getStorageObjectInfo.mockResolvedValueOnce({
         sizeBytes: 1024,
         contentType: null,
      });
      await expect(
         verifyFeedbackAttachment("feedback-attachments/abc.png")
      ).resolves.toBeNull();
   });

   it("accepts a stored content type with different casing or parameters", async () => {
      getStorageObjectInfo.mockResolvedValueOnce({
         sizeBytes: 1024,
         contentType: "Image/PNG; charset=binary",
      });
      fetchMock.mockResolvedValue(rangeResponse(206, png));

      await expect(
         verifyFeedbackAttachment("feedback-attachments/abc.png")
      ).resolves.toMatchObject({ mimeType: "image/png" });
   });

   it("rejects responses that are not partial content", async () => {
      const cancel = vi.fn().mockResolvedValue(undefined);
      fetchMock.mockResolvedValue({
         status: 200,
         body: { cancel },
         arrayBuffer: vi.fn(),
      });

      await expect(
         verifyFeedbackAttachment("feedback-attachments/abc.png")
      ).resolves.toBeNull();
      expect(cancel).toHaveBeenCalled();
   });

   it("swallows network failures", async () => {
      fetchMock.mockRejectedValue(new Error("network"));
      await expect(
         verifyFeedbackAttachment("feedback-attachments/abc.png")
      ).resolves.toBeNull();
   });
});

describe("discardFeedbackAttachment", () => {
   it("deletes unreferenced objects", async () => {
      await discardFeedbackAttachment("feedback-attachments/abc.png");
      expect(deleteStorageObject).toHaveBeenCalledWith(
         "feedback-attachments/abc.png"
      );
   });

   it("never deletes persisted or unmanaged paths", async () => {
      isFeedbackAttachmentReferenced.mockResolvedValue(true);
      await discardFeedbackAttachment("feedback-attachments/abc.png");
      expect(deleteStorageObject).not.toHaveBeenCalled();

      isFeedbackAttachmentReferenced.mockResolvedValue(false);
      await discardFeedbackAttachment("../secret.png");
      expect(deleteStorageObject).not.toHaveBeenCalled();
   });

   it("swallows repository failures", async () => {
      isFeedbackAttachmentReferenced.mockRejectedValue(new Error("db down"));
      await expect(
         discardFeedbackAttachment("feedback-attachments/abc.png")
      ).resolves.toBeUndefined();
      expect(deleteStorageObject).not.toHaveBeenCalled();
   });
});

describe("sweepOrphanedFeedbackAttachments", () => {
   const now = new Date("2026-12-09T12:00:00.000Z");
   const old = "2026-12-09T08:00:00.000Z";
   const fresh = "2026-12-09T11:55:00.000Z";

   it("deletes only old, unreferenced uploads", async () => {
      listStorageObjects.mockResolvedValue([
         { name: "orphan.png", createdAt: old },
         { name: "kept.png", createdAt: old },
         { name: "fresh.png", createdAt: fresh },
         { name: "readme.txt", createdAt: old },
      ]);
      findReferencedFeedbackAttachmentPaths.mockResolvedValue(
         new Set(["feedback-attachments/kept.png"])
      );

      const result = await sweepOrphanedFeedbackAttachments({
         now,
         minAgeMinutes: 120,
      });

      expect(result).toEqual({ scanned: 4, candidates: 2, deleted: 1 });
      expect(deleteStorageObject).toHaveBeenCalledTimes(1);
      expect(deleteStorageObject).toHaveBeenCalledWith(
         "feedback-attachments/orphan.png"
      );
   });

   it("re-checks references before each deletion", async () => {
      listStorageObjects.mockResolvedValue([
         { name: "raced.png", createdAt: old },
      ]);
      isFeedbackAttachmentReferenced.mockResolvedValue(true);

      const result = await sweepOrphanedFeedbackAttachments({ now });

      expect(result.deleted).toBe(0);
      expect(deleteStorageObject).not.toHaveBeenCalled();
   });

   it("does nothing when the folder is empty", async () => {
      await expect(sweepOrphanedFeedbackAttachments({ now })).resolves.toEqual({
         scanned: 0,
         candidates: 0,
         deleted: 0,
      });
      expect(deleteStorageObject).not.toHaveBeenCalled();
   });
});
