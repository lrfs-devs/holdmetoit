import { beforeEach, describe, expect, it, vi } from "vitest";

const { getServerEnv, sweepOrphanedFeedbackAttachments } = vi.hoisted(() => ({
   getServerEnv: vi.fn(),
   sweepOrphanedFeedbackAttachments: vi.fn(),
}));

vi.mock("@/core/env/server", () => ({ getServerEnv }));
vi.mock("@/features/feedback/data/feedback-attachment.storage", () => ({
   sweepOrphanedFeedbackAttachments,
}));

import { GET } from "./route";

function request(authorization?: string) {
   return new Request("http://localhost/api/cron/feedback-attachments", {
      headers: authorization ? { authorization } : {},
   });
}

beforeEach(() => {
   vi.clearAllMocks();
   getServerEnv.mockReturnValue({ CRON_SECRET: "s3cret" });
   sweepOrphanedFeedbackAttachments.mockResolvedValue({
      scanned: 3,
      candidates: 2,
      deleted: 1,
      failed: 0,
      nextOffset: 0,
      cursorSaved: true,
   });
});

describe("GET /api/cron/feedback-attachments", () => {
   it("refuses to run when CRON_SECRET is not configured", async () => {
      getServerEnv.mockReturnValue({});
      const response = await GET(request("Bearer anything"));
      expect(response.status).toBe(503);
      expect(sweepOrphanedFeedbackAttachments).not.toHaveBeenCalled();
   });

   it("rejects missing or wrong credentials", async () => {
      expect((await GET(request())).status).toBe(401);
      expect((await GET(request("Bearer nope"))).status).toBe(401);
      expect(sweepOrphanedFeedbackAttachments).not.toHaveBeenCalled();
   });

   it("runs the sweep for the correct bearer token", async () => {
      const response = await GET(request("Bearer s3cret"));
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({
         ok: true,
         scanned: 3,
         candidates: 2,
         deleted: 1,
         failed: 0,
         nextOffset: 0,
         cursorSaved: true,
      });
   });

   it("does not report success when the progress cursor could not be saved", async () => {
      sweepOrphanedFeedbackAttachments.mockResolvedValue({
         scanned: 3,
         candidates: 2,
         deleted: 1,
         failed: 0,
         nextOffset: 2000,
         cursorSaved: false,
      });
      const response = await GET(request("Bearer s3cret"));
      expect(response.status).toBe(500);
      await expect(response.json()).resolves.toMatchObject({
         ok: false,
         cursorSaved: false,
      });
   });

   it("returns 500 when the sweep throws", async () => {
      sweepOrphanedFeedbackAttachments.mockRejectedValue(new Error("boom"));
      const response = await GET(request("Bearer s3cret"));
      expect(response.status).toBe(500);
   });
});
