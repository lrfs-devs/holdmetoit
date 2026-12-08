import { beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "@/core/db";

import {
   dismissPlatformFeedback,
   getActiveChallengeFeedbackForm,
   getPendingChallengeFeedbackForUser,
   getPendingPlatformFeedbackForUser,
   getPlatformFeedbackPollResults,
   getPlatformFeedbackRatingResults,
   listPlatformFeedbackForAdmin,
   listPlatformFeedbackTextResponses,
   PlatformFeedbackError,
   setPlatformFeedbackStatus,
   submitPlatformFeedbackResponse,
} from "./platform-feedback.repository";

vi.mock("@/core/db", () => {
   const prismaMock = {
      platformFeedbackForm: {
         findFirst: vi.fn(),
         findMany: vi.fn(),
         findUnique: vi.fn(),
         findUniqueOrThrow: vi.fn(),
         update: vi.fn(),
         updateMany: vi.fn(),
      },
      platformFeedbackResponse: {
         count: vi.fn(),
         create: vi.fn(),
         findFirst: vi.fn(),
         findMany: vi.fn(),
         findUnique: vi.fn(),
         findUniqueOrThrow: vi.fn(),
         updateMany: vi.fn(),
      },
      platformFeedbackQuestion: {
         findMany: vi.fn(),
      },
      platformFeedbackAnswer: {
         deleteMany: vi.fn(),
         createMany: vi.fn(),
         groupBy: vi.fn(),
      },
      challengeParticipant: {
         findFirst: vi.fn(),
         findMany: vi.fn(),
         updateMany: vi.fn(),
      },
      $transaction: vi.fn(),
      $queryRaw: vi.fn(),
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
   title: "Study routine",
   kind: "PLATFORM",
   status: "ACTIVE",
   questions: [
      {
         id: "question-1",
         prompt: "How do you study?",
         isRequired: true,
         type: "TEXT",
         options: [],
      },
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
         kind: "PLATFORM",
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

describe("getActiveChallengeFeedbackForm", () => {
   it("does not return a form after the current challenge scope was submitted", async () => {
      vi.mocked(prisma.platformFeedbackForm.findFirst).mockResolvedValue({
         id: FORM_ID,
         title: "Challenge Feedback",
         description: null,
         kind: "CHALLENGE",
         isStrict: false,
         questions: [],
      } as never);
      vi.mocked(prisma.platformFeedbackResponse.findUnique).mockResolvedValue({
         submittedAt: new Date(),
      } as never);

      const result = await getActiveChallengeFeedbackForm({
         userId: USER_ID,
         challengeId: "challenge-1",
      });

      expect(result).toBeNull();
      expect(prisma.platformFeedbackResponse.findUnique).toHaveBeenCalledWith({
         where: {
            formId_userId_scopeKey: {
               formId: FORM_ID,
               userId: USER_ID,
               scopeKey: "challenge-1",
            },
         },
         select: { submittedAt: true },
      });
   });
});

describe("setPlatformFeedbackStatus", () => {
   it("serializes Challenge publishes and closes the previously active version", async () => {
      vi.mocked(prisma.platformFeedbackForm.findFirst)
         .mockResolvedValueOnce({ id: "old-form" } as never)
         .mockResolvedValueOnce({ id: "old-form" } as never);
      vi.mocked(
         prisma.platformFeedbackForm.findUniqueOrThrow
      ).mockResolvedValue({ id: "new-form", kind: "CHALLENGE" } as never);
      vi.mocked(prisma.platformFeedbackForm.updateMany).mockResolvedValue({
         count: 1,
      } as never);
      vi.mocked(prisma.platformFeedbackForm.update).mockResolvedValue({
         id: "new-form",
         status: "ACTIVE",
      } as never);

      await setPlatformFeedbackStatus("new-form", "ACTIVE");

      expect(prisma.$queryRaw).toHaveBeenCalled();
      expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
         isolationLevel: "Serializable",
      });
      expect(prisma.platformFeedbackForm.updateMany).toHaveBeenCalledWith({
         where: {
            kind: "CHALLENGE",
            status: "ACTIVE",
            id: { not: "new-form" },
         },
         data: { status: "CLOSED" },
      });
   });

   it("returns a clear conflict when another publish changed the active form", async () => {
      vi.mocked(prisma.platformFeedbackForm.findFirst)
         .mockResolvedValueOnce(null as never)
         .mockResolvedValueOnce({ id: "winner-form" } as never);
      vi.mocked(
         prisma.platformFeedbackForm.findUniqueOrThrow
      ).mockResolvedValue({ id: "loser-form", kind: "CHALLENGE" } as never);

      await expect(
         setPlatformFeedbackStatus("loser-form", "ACTIVE")
      ).rejects.toMatchObject({
         code: "ACTIVE_CHALLENGE_FORM_CONFLICT",
         message: expect.stringContaining("Refresh and try again"),
      });
      expect(prisma.platformFeedbackForm.update).not.toHaveBeenCalled();
   });
});

describe("listPlatformFeedbackForAdmin", () => {
   it("counts only submitted responses", async () => {
      vi.mocked(prisma.platformFeedbackForm.findMany).mockResolvedValue([
         {
            id: FORM_ID,
            title: "Study routine",
            description: null,
            kind: "PLATFORM",
            status: "ACTIVE",
            isStrict: false,
            questions: [
               {
                  id: "question-1",
                  prompt: "How?",
                  isRequired: true,
                  sortOrder: 0,
                  type: "TEXT",
                  options: [],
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

describe("getPendingChallengeFeedbackForUser", () => {
   const challengeForm = {
      id: FORM_ID,
      title: "Challenge Feedback",
      description: null,
      kind: "CHALLENGE",
      isStrict: false,
      questions: [],
   };

   it("applies submitted and non-strict dismissal exclusions before take", async () => {
      vi.mocked(prisma.platformFeedbackForm.findFirst).mockResolvedValue(
         challengeForm as never
      );
      vi.mocked(prisma.platformFeedbackResponse.findMany).mockResolvedValue([
         { challengeId: "submitted-challenge" },
      ] as never);
      vi.mocked(prisma.challengeParticipant.findMany).mockResolvedValue([
         {
            challenge: {
               id: "eligible-challenge",
               title: "Eligible Challenge",
               resultsLockedAt: new Date(),
               endAt: new Date(),
            },
         },
      ] as never);

      const result = await getPendingChallengeFeedbackForUser(USER_ID, {
         now: new Date("2026-12-08T00:00:00.000Z"),
         excludeChallengeDismissals: [
            { formId: FORM_ID, challengeId: "dismissed-challenge" },
         ],
      });

      expect(result?.challengeContext?.id).toBe("eligible-challenge");
      expect(prisma.challengeParticipant.findMany).toHaveBeenCalledWith(
         expect.objectContaining({
            where: expect.objectContaining({
               challenge: expect.objectContaining({
                  id: {
                     notIn: ["submitted-challenge", "dismissed-challenge"],
                  },
               }),
            }),
            take: 5,
         })
      );
   });

   it("does not apply dismissal exclusions to strict forms", async () => {
      vi.mocked(prisma.platformFeedbackForm.findFirst).mockResolvedValue({
         ...challengeForm,
         isStrict: true,
      } as never);
      vi.mocked(prisma.platformFeedbackResponse.findMany).mockResolvedValue(
         [] as never
      );
      vi.mocked(prisma.challengeParticipant.findMany).mockResolvedValue(
         [] as never
      );

      await getPendingChallengeFeedbackForUser(USER_ID, {
         excludeChallengeDismissals: [
            { formId: FORM_ID, challengeId: "dismissed-challenge" },
         ],
      });

      const query = vi.mocked(prisma.challengeParticipant.findMany).mock
         .calls[0][0];
      expect(query?.where?.challenge).not.toHaveProperty("id");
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
         where: {
            formId: FORM_ID,
            userId: USER_ID,
            scopeKey: "PLATFORM",
            submittedAt: null,
         },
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
               optionId: null,
            },
         ],
      });
   });

   it("stores poll selections as option ids and skips blank optional polls", async () => {
      vi.mocked(prisma.platformFeedbackForm.findUnique).mockResolvedValue({
         ...activeForm,
         questions: [
            {
               id: "q-text",
               prompt: "Why?",
               isRequired: true,
               type: "TEXT",
               options: [],
            },
            {
               id: "q-choice",
               prompt: "Pick one",
               isRequired: true,
               type: "CHOICE",
               options: [
                  { id: "option-1", label: "One", sortOrder: 0 },
                  { id: "option-2", label: "Two", sortOrder: 1 },
               ],
            },
            {
               id: "q-optional",
               prompt: "Optional poll",
               isRequired: false,
               type: "CHOICE",
               options: [{ id: "option-3", label: "Three", sortOrder: 0 }],
            },
         ],
      } as never);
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
         count: 2,
      } as never);

      await submitPlatformFeedbackResponse({
         formId: FORM_ID,
         userId: USER_ID,
         answers: [
            { questionId: "q-text", value: "  Because  " },
            { questionId: "q-choice", optionId: "option-2" },
         ],
      });

      expect(prisma.platformFeedbackAnswer.createMany).toHaveBeenCalledWith({
         data: [
            {
               responseId: "response-1",
               questionId: "q-text",
               value: "Because",
               optionId: null,
            },
            {
               responseId: "response-1",
               questionId: "q-choice",
               value: null,
               optionId: "option-2",
            },
         ],
      });
   });

   it("rejects an option id that does not belong to the question", async () => {
      vi.mocked(prisma.platformFeedbackForm.findUnique).mockResolvedValue({
         ...activeForm,
         questions: [
            {
               id: "q-choice",
               prompt: "Pick one",
               isRequired: true,
               type: "CHOICE",
               options: [{ id: "option-1", label: "One", sortOrder: 0 }],
            },
         ],
      } as never);

      await expect(
         submitPlatformFeedbackResponse({
            formId: FORM_ID,
            userId: USER_ID,
            answers: [{ questionId: "q-choice", optionId: "option-9" }],
         })
      ).rejects.toMatchObject({ code: "INVALID_ANSWERS" });

      expect(prisma.platformFeedbackAnswer.createMany).not.toHaveBeenCalled();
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
   it("requires an active participation row for Challenge dismissal", async () => {
      vi.mocked(prisma.platformFeedbackForm.findUnique).mockResolvedValue({
         id: FORM_ID,
         kind: "CHALLENGE",
         isStrict: false,
         status: "ACTIVE",
      } as never);
      vi.mocked(prisma.challengeParticipant.findFirst).mockResolvedValue(
         null as never
      );

      await expect(
         dismissPlatformFeedback({
            formId: FORM_ID,
            userId: USER_ID,
            challengeId: "challenge-1",
         })
      ).rejects.toMatchObject({ code: "INVALID_SCOPE" });

      expect(prisma.challengeParticipant.findFirst).toHaveBeenCalledWith({
         where: {
            challengeId: "challenge-1",
            userId: USER_ID,
            isWithdrawn: false,
         },
         select: { id: true },
      });
      expect(prisma.platformFeedbackResponse.updateMany).not.toHaveBeenCalled();
   });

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
         where: {
            formId: FORM_ID,
            userId: USER_ID,
            scopeKey: "PLATFORM",
            submittedAt: null,
         },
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

describe("getPlatformFeedbackPollResults", () => {
   it("aggregates submitted poll answers into percentages only", async () => {
      vi.mocked(prisma.platformFeedbackQuestion.findMany).mockResolvedValue([
         {
            id: "q-choice",
            prompt: "Pick one",
            options: [
               { id: "option-1", label: "One", sortOrder: 0 },
               { id: "option-2", label: "Two", sortOrder: 1 },
            ],
         },
      ] as never);
      vi.mocked(prisma.platformFeedbackAnswer.groupBy).mockResolvedValue([
         { questionId: "q-choice", optionId: "option-1", _count: { _all: 2 } },
         { questionId: "q-choice", optionId: "option-2", _count: { _all: 1 } },
      ] as never);
      vi.mocked(prisma.platformFeedbackResponse.count).mockResolvedValue(4);

      const [result] = await getPlatformFeedbackPollResults(FORM_ID);

      expect(result).toEqual({
         questionId: "q-choice",
         prompt: "Pick one",
         answeredCount: 3,
         submittedCount: 4,
         options: [
            { optionId: "option-1", label: "One", percentage: 66.7 },
            { optionId: "option-2", label: "Two", percentage: 33.3 },
         ],
      });
      expect(result).not.toHaveProperty("userId");
      expect(prisma.platformFeedbackAnswer.groupBy).toHaveBeenCalledWith(
         expect.objectContaining({
            by: ["questionId", "optionId"],
            where: expect.objectContaining({
               optionId: { not: null },
               response: { submittedAt: { not: null } },
            }),
         })
      );
   });
});

describe("listPlatformFeedbackTextResponses", () => {
   it("returns text answers only and drops responses with no written value", async () => {
      vi.mocked(prisma.platformFeedbackResponse.findMany).mockResolvedValue([
         {
            id: "response-1",
            userId: USER_ID,
            submittedAt: new Date("2026-12-03T10:00:00Z"),
            createdAt: new Date("2026-12-03T10:00:00Z"),
            user: {
               id: USER_ID,
               username: "afnan",
               displayName: "Afnan",
               image: null,
            },
            answers: [
               {
                  questionId: "q-text",
                  value: "Deep work",
                  question: { prompt: "How?", sortOrder: 0 },
               },
            ],
         },
         {
            id: "response-2",
            userId: "user-2",
            submittedAt: new Date("2026-12-03T11:00:00Z"),
            createdAt: new Date("2026-12-03T11:00:00Z"),
            user: {
               id: "user-2",
               username: "poll-only",
               displayName: null,
               image: null,
            },
            answers: [],
         },
      ] as never);

      const responses = await listPlatformFeedbackTextResponses(FORM_ID);

      expect(responses).toHaveLength(1);
      expect(responses[0].answers).toEqual([
         { questionId: "q-text", prompt: "How?", value: "Deep work" },
      ]);
      expect(prisma.platformFeedbackResponse.findMany).toHaveBeenCalledWith(
         expect.objectContaining({
            where: { formId: FORM_ID, submittedAt: { not: null } },
         })
      );
   });
});

describe("getPlatformFeedbackRatingResults", () => {
   it("applies the challenge scope to answer aggregation and submitted count", async () => {
      vi.mocked(prisma.platformFeedbackQuestion.findMany).mockResolvedValue([
         { id: "q-rate", prompt: "Fairness?" },
      ] as never);
      vi.mocked(prisma.platformFeedbackAnswer.groupBy).mockResolvedValue([
         { questionId: "q-rate", value: "5", _count: { _all: 2 } },
      ] as never);
      vi.mocked(prisma.platformFeedbackResponse.count).mockResolvedValue(2);

      const [result] = await getPlatformFeedbackRatingResults(
         FORM_ID,
         undefined,
         prisma,
         "challenge-1"
      );

      expect(result.submittedCount).toBe(2);
      expect(prisma.platformFeedbackAnswer.groupBy).toHaveBeenCalledWith(
         expect.objectContaining({
            where: expect.objectContaining({
               response: {
                  submittedAt: { not: null },
                  challengeId: "challenge-1",
               },
            }),
         })
      );
      expect(prisma.platformFeedbackResponse.count).toHaveBeenCalledWith({
         where: {
            formId: FORM_ID,
            submittedAt: { not: null },
            challengeId: "challenge-1",
         },
      });
   });

   it("aggregates 1-5 rating questions into average and distribution", async () => {
      vi.mocked(prisma.platformFeedbackQuestion.findMany).mockResolvedValue([
         { id: "q-rate", prompt: "Fairness?" },
      ] as never);
      vi.mocked(prisma.platformFeedbackAnswer.groupBy).mockResolvedValue([
         { questionId: "q-rate", value: "5", _count: { _all: 2 } },
         { questionId: "q-rate", value: "3", _count: { _all: 1 } },
      ] as never);
      vi.mocked(prisma.platformFeedbackResponse.count).mockResolvedValue(3);

      const [result] = await getPlatformFeedbackRatingResults(FORM_ID);

      expect(result.averageRating).toBe(4.3);
      expect(result.answeredCount).toBe(3);
      expect(result.distribution.find((b) => b.score === 5)).toEqual({
         score: 5,
         count: 2,
         percentage: 66.7,
      });
   });
});
