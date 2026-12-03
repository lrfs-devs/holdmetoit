import { beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "@/core/db";

import {
   dismissPlatformFeedback,
   getPendingPlatformFeedbackForUser,
   listPlatformFeedbackForAdmin,
   PlatformFeedbackError,
   submitPlatformFeedbackResponse,
} from "./platform-feedback.repository";

vi.mock("@/core/db", () => {
   const prismaMock = {
      platformFeedbackForm: {
         findFirst: vi.fn(),
         findMany: vi.fn(),
         findUnique: vi.fn(),
      },
      platformFeedbackResponse: {
         count: vi.fn(),
         create: vi.fn(),
         findUnique: vi.fn(),
         findUniqueOrThrow: vi.fn(),
         updateMany: vi.fn(),
      },
      platformFeedbackAnswer: {
         deleteMany: vi.fn(),
         createMany: vi.fn(),
      },
      $transaction: vi.fn(),
   };

   prismaMock.$transaction.mockImplementation(
      async (callback: (tx: typeof prismaMock) => unknown) =>
         callback(prismaMock)
   );

   return { prisma: prismaMock };
});

const FORM_ID = "clx1234567890abcdefghij";
const USER_ID = "clx0987654321zyxwvutsrq";

const activeForm = {
   id: FORM_ID,
   status: "ACTIVE",
   questions: [
      { id: "question-1", prompt: "How do you study?", isRequired: true },
   ],
};

function uniqueConstraintError() {
   return Object.assign(new Error("Unique constraint failed"), {
      code: "P2002",
   });
}

beforeEach(() => {
   vi.clearAllMocks();
});

describe("getPendingPlatformFeedbackForUser", () => {
   it("excludes only submitted responses when no cookies are present", async () => {
      vi.mocked(prisma.platformFeedbackForm.findFirst).mockResolvedValue(null);

      await getPendingPlatformFeedbackForUser(USER_ID);

      const query = vi.mocked(prisma.platformFeedbackForm.findFirst).mock
         .calls[0][0];

      expect(query?.where).toEqual({
         status: "ACTIVE",
         responses: {
            none: {
               userId: USER_ID,
               submittedAt: { not: null },
            },
         },
      });
      expect(query?.where).not.toHaveProperty("OR");
      expect(query?.orderBy).toEqual({ createdAt: "asc" });
   });

   it("never lets dismissal cookies suppress strict forms", async () => {
      vi.mocked(prisma.platformFeedbackForm.findFirst).mockResolvedValue(null);

      await getPendingPlatformFeedbackForUser(USER_ID, {
         excludeFormIds: ["form-a", "form-b"],
      });

      const query = vi.mocked(prisma.platformFeedbackForm.findFirst).mock
         .calls[0][0];

      expect(query?.where?.OR).toEqual([
         { isStrict: true },
         { id: { notIn: ["form-a", "form-b"] } },
      ]);
      expect(query?.where?.responses).toEqual({
         none: {
            userId: USER_ID,
            submittedAt: { not: null },
         },
      });
   });
});

describe("listPlatformFeedbackForAdmin", () => {
   it("counts only submitted responses", async () => {
      vi.mocked(prisma.platformFeedbackForm.findMany).mockResolvedValue([
         {
            id: FORM_ID,
            title: "Study routine",
            description: null,
            status: "ACTIVE",
            isStrict: false,
            questions: [
               {
                  id: "question-1",
                  prompt: "How?",
                  isRequired: true,
                  sortOrder: 0,
               },
            ],
            _count: { responses: 4 },
            createdAt: new Date("2026-12-01T00:00:00Z"),
            updatedAt: new Date("2026-12-02T00:00:00Z"),
         } as never,
      ]);

      const [form] = await listPlatformFeedbackForAdmin();
      const query = vi.mocked(prisma.platformFeedbackForm.findMany).mock
         .calls[0][0];

      expect(query?.include?._count).toEqual({
         select: {
            responses: { where: { submittedAt: { not: null } } },
         },
      });
      expect(form.responseCount).toBe(4);
      expect(form.hasResponses).toBe(true);
   });
});

describe("submitPlatformFeedbackResponse", () => {
   it("claims the row atomically, then replaces answers", async () => {
      vi.mocked(prisma.platformFeedbackForm.findUnique).mockResolvedValue(
         activeForm as never
      );
      vi.mocked(prisma.platformFeedbackResponse.updateMany).mockResolvedValue({
         count: 1,
      } as never);
      vi.mocked(
         prisma.platformFeedbackResponse.findUniqueOrThrow
      ).mockResolvedValue({ id: "response-1" } as never);
      vi.mocked(prisma.platformFeedbackAnswer.deleteMany).mockResolvedValue({
         count: 0,
      } as never);
      vi.mocked(prisma.platformFeedbackAnswer.createMany).mockResolvedValue({
         count: 1,
      } as never);

      await submitPlatformFeedbackResponse({
         formId: FORM_ID,
         userId: USER_ID,
         answers: [{ questionId: "question-1", value: "  Deep work  " }],
      });

      expect(prisma.platformFeedbackResponse.updateMany).toHaveBeenCalledWith({
         where: { formId: FORM_ID, userId: USER_ID, submittedAt: null },
         data: { submittedAt: expect.any(Date), dismissedAt: null },
      });
      expect(prisma.platformFeedbackAnswer.deleteMany).toHaveBeenCalledWith({
         where: { responseId: "response-1" },
      });
      expect(prisma.platformFeedbackAnswer.createMany).toHaveBeenCalledWith({
         data: [
            {
               responseId: "response-1",
               questionId: "question-1",
               value: "Deep work",
            },
         ],
      });
   });

   it("rejects a second submission without touching the first answers", async () => {
      vi.mocked(prisma.platformFeedbackForm.findUnique).mockResolvedValue(
         activeForm as never
      );
      vi.mocked(prisma.platformFeedbackResponse.updateMany).mockResolvedValue({
         count: 0,
      } as never);
      vi.mocked(prisma.platformFeedbackResponse.findUnique).mockResolvedValue({
         submittedAt: new Date(),
      } as never);

      await expect(
         submitPlatformFeedbackResponse({
            formId: FORM_ID,
            userId: USER_ID,
            answers: [{ questionId: "question-1", value: "second" }],
         })
      ).rejects.toMatchObject({
         code: "ALREADY_SUBMITTED",
         name: "PlatformFeedbackError",
      });

      expect(prisma.platformFeedbackAnswer.deleteMany).not.toHaveBeenCalled();
      expect(prisma.platformFeedbackAnswer.createMany).not.toHaveBeenCalled();
   });

   it("recovers from a create race when another request submits first", async () => {
      vi.mocked(prisma.platformFeedbackForm.findUnique).mockResolvedValue(
         activeForm as never
      );
      vi.mocked(prisma.platformFeedbackResponse.updateMany).mockResolvedValue({
         count: 0,
      } as never);
      vi.mocked(prisma.platformFeedbackResponse.findUnique)
         .mockResolvedValueOnce(null as never)
         .mockResolvedValueOnce({ submittedAt: new Date() } as never);
      vi.mocked(prisma.platformFeedbackResponse.create).mockRejectedValue(
         uniqueConstraintError()
      );

      await expect(
         submitPlatformFeedbackResponse({
            formId: FORM_ID,
            userId: USER_ID,
            answers: [{ questionId: "question-1", value: "answer" }],
         })
      ).rejects.toBeInstanceOf(PlatformFeedbackError);

      expect(prisma.platformFeedbackAnswer.deleteMany).not.toHaveBeenCalled();
   });
});

describe("dismissPlatformFeedback", () => {
   it("writes dismissedAt only while the row is not submitted", async () => {
      vi.mocked(prisma.platformFeedbackForm.findUnique).mockResolvedValue({
         id: FORM_ID,
         isStrict: false,
         status: "ACTIVE",
      } as never);
      vi.mocked(prisma.platformFeedbackResponse.updateMany).mockResolvedValue({
         count: 1,
      } as never);
      vi.mocked(prisma.platformFeedbackResponse.findUnique).mockResolvedValue({
         id: "response-1",
      } as never);

      const result = await dismissPlatformFeedback({
         formId: FORM_ID,
         userId: USER_ID,
      });

      expect(result).toEqual({ id: "response-1" });
      expect(prisma.platformFeedbackResponse.updateMany).toHaveBeenCalledWith({
         where: { formId: FORM_ID, userId: USER_ID, submittedAt: null },
         data: { dismissedAt: expect.any(Date) },
      });
      expect(prisma.platformFeedbackResponse.create).not.toHaveBeenCalled();
   });

   it("submission wins when a dismissal arrives after submit", async () => {
      vi.mocked(prisma.platformFeedbackForm.findUnique).mockResolvedValue({
         id: FORM_ID,
         isStrict: false,
         status: "ACTIVE",
      } as never);
      vi.mocked(prisma.platformFeedbackResponse.updateMany).mockResolvedValue({
         count: 0,
      } as never);
      vi.mocked(prisma.platformFeedbackResponse.findUnique).mockResolvedValue({
         id: "response-1",
         submittedAt: new Date(),
      } as never);

      const result = await dismissPlatformFeedback({
         formId: FORM_ID,
         userId: USER_ID,
      });

      expect(result).toBeNull();
      expect(prisma.platformFeedbackResponse.create).not.toHaveBeenCalled();
   });

   it("returns null when a create race is won by a submission", async () => {
      vi.mocked(prisma.platformFeedbackForm.findUnique).mockResolvedValue({
         id: FORM_ID,
         isStrict: false,
         status: "ACTIVE",
      } as never);
      vi.mocked(prisma.platformFeedbackResponse.updateMany).mockResolvedValue({
         count: 0,
      } as never);
      vi.mocked(prisma.platformFeedbackResponse.findUnique)
         .mockResolvedValueOnce(null as never)
         .mockResolvedValueOnce({ submittedAt: new Date() } as never);
      vi.mocked(prisma.platformFeedbackResponse.create).mockRejectedValue(
         uniqueConstraintError()
      );

      const result = await dismissPlatformFeedback({
         formId: FORM_ID,
         userId: USER_ID,
      });

      expect(result).toBeNull();
   });
});

describe("submission invariant recovery", () => {
   it("maps a database CHECK violation to ALREADY_SUBMITTED", async () => {
      vi.mocked(prisma.platformFeedbackForm.findUnique).mockResolvedValue(
         activeForm as never
      );
      vi.mocked(prisma.platformFeedbackResponse.updateMany).mockRejectedValue(
         new Error(
            'new row violates check constraint "PlatformFeedbackResponse_submitted_clears_dismissed"'
         )
      );

      await expect(
         submitPlatformFeedbackResponse({
            formId: FORM_ID,
            userId: USER_ID,
            answers: [{ questionId: "question-1", value: "answer" }],
         })
      ).rejects.toMatchObject({ code: "ALREADY_SUBMITTED" });
   });
});
