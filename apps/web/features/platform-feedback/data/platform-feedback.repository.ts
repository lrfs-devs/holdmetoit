import {
   PlatformFeedbackStatus as PrismaPlatformFeedbackStatus,
   Prisma,
} from "@prisma/client";

import { prisma } from "@/core/db";
import type {
   AdminPlatformFeedbackQuestion,
   AdminPlatformFeedbackSummary,
   PendingPlatformFeedback,
   PlatformFeedbackPollResult,
   PlatformFeedbackQuestionDraft,
   PlatformFeedbackResponseRow,
   PlatformFeedbackResults,
   PlatformFeedbackStatusValue,
} from "../domain/platform-feedback.types";
import {
   calculatePollPercentage,
   normalizeQuestions,
   validateSubmission,
} from "../domain/platform-feedback.rules";

export type PlatformFeedbackErrorCode =
   | "FORM_NOT_FOUND"
   | "FORM_NOT_ACTIVE"
   | "ALREADY_SUBMITTED"
   | "STRICT_FEEDBACK"
   | "INVALID_ANSWERS"
   | "STRUCTURE_LOCKED";

export class PlatformFeedbackError extends Error {
   readonly code: PlatformFeedbackErrorCode;

   constructor(code: PlatformFeedbackErrorCode, message: string) {
      super(message);
      this.name = "PlatformFeedbackError";
      this.code = code;
   }
}

export interface CreatePlatformFeedbackParams {
   title: string;
   description?: string | null;
   isStrict: boolean;
   createdById: string | null;
   questions: PlatformFeedbackQuestionDraft[];
}

export interface UpdatePlatformFeedbackParams {
   id: string;
   title: string;
   description?: string | null;
   isStrict: boolean;
   /** Omit when the form already has responses (structure is locked). */
   questions?: PlatformFeedbackQuestionDraft[];
}

export interface SubmitPlatformFeedbackParams {
   formId: string;
   userId: string;
   answers: {
      questionId: string;
      value?: string;
      optionId?: string;
   }[];
}

function isUniqueConstraintError(error: unknown): boolean {
   return (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: unknown }).code === "P2002"
   );
}

function isSubmissionInvariantViolation(error: unknown): boolean {
   return (
      error instanceof Error &&
      error.message.includes(
         "PlatformFeedbackResponse_submitted_clears_dismissed"
      )
   );
}

/** Allows a whole transaction to be retried after a unique-constraint conflict. */
async function withUniqueRetry<T>(
   operation: () => Promise<T>,
   attempts = 3
): Promise<T> {
   for (let attempt = 0; ; attempt += 1) {
      try {
         return await operation();
      } catch (error) {
         if (attempt + 1 >= attempts || !isUniqueConstraintError(error)) {
            throw error;
         }
      }
   }
}

/**
 * Serializes structure edits and submissions on the same form row.
 * This closes the check-then-delete race between an admin edit and a submission.
 */
async function lockPlatformFeedbackForm(
   tx: Prisma.TransactionClient,
   formId: string
): Promise<void> {
   await tx.$queryRaw`SELECT "id" FROM "PlatformFeedbackForm" WHERE "id" = ${formId} FOR UPDATE`;
}

export async function createPlatformFeedback(
   params: CreatePlatformFeedbackParams
) {
   const questions = normalizeQuestions(params.questions);

   return prisma.platformFeedbackForm.create({
      data: {
         title: params.title,
         description: params.description?.trim() || null,
         isStrict: params.isStrict,
         status: PrismaPlatformFeedbackStatus.DRAFT,
         createdById: params.createdById,
         questions: {
            create: questions.map((question) => ({
               prompt: question.prompt,
               type: question.type,
               isRequired: question.isRequired,
               sortOrder: question.sortOrder,
               options: {
                  create: question.options.map((option) => ({
                     label: option.label,
                     sortOrder: option.sortOrder,
                  })),
               },
            })),
         },
      },
   });
}

export async function updatePlatformFeedback(
   params: UpdatePlatformFeedbackParams
) {
   const questions = params.questions
      ? normalizeQuestions(params.questions)
      : undefined;

   return prisma.$transaction(async (tx) => {
      await lockPlatformFeedbackForm(tx, params.id);

      if (questions) {
         const submittedCount = await tx.platformFeedbackResponse.count({
            where: { formId: params.id, submittedAt: { not: null } },
         });
         if (submittedCount > 0) {
            throw new PlatformFeedbackError(
               "STRUCTURE_LOCKED",
               "Questions cannot be changed after the first response."
            );
         }
      }

      await tx.platformFeedbackForm.update({
         where: { id: params.id },
         data: {
            title: params.title,
            description: params.description?.trim() || null,
            isStrict: params.isStrict,
         },
      });

      if (questions) {
         await tx.platformFeedbackQuestion.deleteMany({
            where: { formId: params.id },
         });
         for (const question of questions) {
            await tx.platformFeedbackQuestion.create({
               data: {
                  formId: params.id,
                  prompt: question.prompt,
                  type: question.type,
                  isRequired: question.isRequired,
                  sortOrder: question.sortOrder,
                  options: {
                     create: question.options.map((option) => ({
                        label: option.label,
                        sortOrder: option.sortOrder,
                     })),
                  },
               },
            });
         }
      }

      return tx.platformFeedbackForm.findUniqueOrThrow({
         where: { id: params.id },
      });
   });
}

export async function deletePlatformFeedback(id: string) {
   return prisma.platformFeedbackForm.delete({ where: { id } });
}

export async function setPlatformFeedbackStatus(
   id: string,
   status: PlatformFeedbackStatusValue
) {
   return prisma.platformFeedbackForm.update({
      where: { id },
      data: {
         status:
            status === "ACTIVE"
               ? PrismaPlatformFeedbackStatus.ACTIVE
               : status === "CLOSED"
                 ? PrismaPlatformFeedbackStatus.CLOSED
                 : PrismaPlatformFeedbackStatus.DRAFT,
      },
   });
}

export async function countPlatformFeedbackResponses(
   formId: string
): Promise<number> {
   return prisma.platformFeedbackResponse.count({
      where: { formId, submittedAt: { not: null } },
   });
}

export async function getPlatformFeedbackStatus(
   id: string
): Promise<PlatformFeedbackStatusValue | null> {
   const form = await prisma.platformFeedbackForm.findUnique({
      where: { id },
      select: { status: true },
   });

   return (form?.status as PlatformFeedbackStatusValue | undefined) ?? null;
}

export async function listPlatformFeedbackForAdmin(): Promise<
   AdminPlatformFeedbackSummary[]
> {
   const forms = await prisma.platformFeedbackForm.findMany({
      orderBy: { createdAt: "desc" },
      include: {
         questions: {
            orderBy: { sortOrder: "asc" },
            include: { options: { orderBy: { sortOrder: "asc" } } },
         },
         _count: {
            select: {
               responses: { where: { submittedAt: { not: null } } },
            },
         },
      },
   });

   return forms.map((form) => ({
      id: form.id,
      title: form.title,
      description: form.description,
      status: form.status as PlatformFeedbackStatusValue,
      isStrict: form.isStrict,
      questions: form.questions.map<AdminPlatformFeedbackQuestion>(
         (question) => ({
            id: question.id,
            prompt: question.prompt,
            isRequired: question.isRequired,
            type: question.type as AdminPlatformFeedbackQuestion["type"],
            options: question.options.map((option) => ({
               id: option.id,
               label: option.label,
            })),
         })
      ),
      hasResponses: form._count.responses > 0,
      responseCount: form._count.responses,
      updatedAt: form.updatedAt.toISOString(),
   }));
}

type PlatformFeedbackDbClient = Prisma.TransactionClient | typeof prisma;

export async function listPlatformFeedbackTextResponses(
   formId: string,
   client: PlatformFeedbackDbClient = prisma
): Promise<PlatformFeedbackResponseRow[]> {
   const responses = await client.platformFeedbackResponse.findMany({
      where: { formId, submittedAt: { not: null } },
      orderBy: { submittedAt: "desc" },
      include: {
         user: {
            select: {
               id: true,
               username: true,
               displayName: true,
               image: true,
            },
         },
         answers: {
            where: { question: { type: "TEXT" } },
            include: {
               question: { select: { prompt: true, sortOrder: true } },
            },
         },
      },
   });

   return responses
      .filter((response) =>
         response.answers.some(
            (answer) => (answer.value ?? "").trim().length > 0
         )
      )
      .map((response) => ({
         id: response.id,
         userId: response.userId,
         username: response.user.username,
         displayName: response.user.displayName,
         image: response.user.image,
         submittedAt:
            response.submittedAt?.toISOString() ??
            response.createdAt.toISOString(),
         answers: response.answers
            .sort((a, b) => a.question.sortOrder - b.question.sortOrder)
            .map((answer) => ({
               questionId: answer.questionId,
               prompt: answer.question.prompt,
               value: answer.value ?? "",
            })),
      }));
}

export async function getPlatformFeedbackPollResults(
   formId: string,
   submittedCount?: number,
   client: PlatformFeedbackDbClient = prisma
): Promise<PlatformFeedbackPollResult[]> {
   const [questions, counts, totalSubmitted] = await Promise.all([
      client.platformFeedbackQuestion.findMany({
         where: { formId, type: "CHOICE" },
         orderBy: { sortOrder: "asc" },
         include: { options: { orderBy: { sortOrder: "asc" } } },
      }),
      client.platformFeedbackAnswer.groupBy({
         by: ["questionId", "optionId"],
         where: {
            optionId: { not: null },
            question: { formId, type: "CHOICE" },
            response: { submittedAt: { not: null } },
         },
         _count: { _all: true },
      }),
      submittedCount === undefined
         ? client.platformFeedbackResponse.count({
              where: { formId, submittedAt: { not: null } },
           })
         : Promise.resolve(submittedCount),
   ]);

   const countsByKey = new Map<string, number>();
   for (const row of counts) {
      if (!row.optionId) continue;
      countsByKey.set(`${row.questionId}:${row.optionId}`, row._count._all);
   }

   return questions.map((question) => {
      const optionCounts = question.options.map((option) => ({
         option,
         count: countsByKey.get(`${question.id}:${option.id}`) ?? 0,
      }));
      const answeredCount = optionCounts.reduce(
         (total, item) => total + item.count,
         0
      );

      return {
         questionId: question.id,
         prompt: question.prompt,
         answeredCount,
         submittedCount: totalSubmitted,
         options: optionCounts.map(({ option, count }) => ({
            optionId: option.id,
            label: option.label,
            percentage: calculatePollPercentage(count, answeredCount),
         })),
      };
   });
}

export async function getPlatformFeedbackResults(
   formId: string
): Promise<PlatformFeedbackResults> {
   return prisma.$transaction(
      async (tx) => {
         const submittedCount = await tx.platformFeedbackResponse.count({
            where: { formId, submittedAt: { not: null } },
         });

         const [textResponses, pollResults] = await Promise.all([
            listPlatformFeedbackTextResponses(formId, tx),
            getPlatformFeedbackPollResults(formId, submittedCount, tx),
         ]);

         return { submittedCount, textResponses, pollResults };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }
   );
}

/**
 * Returns the oldest ACTIVE form the user has neither submitted nor dismissed.
 * A single indexed query; the popup gate calls this once per request.
 */
export async function getPendingPlatformFeedbackForUser(
   userId: string,
   options: { excludeFormIds?: string[] } = {}
): Promise<PendingPlatformFeedback | null> {
   const excluded = (options.excludeFormIds ?? []).filter(Boolean);

   const form = await prisma.platformFeedbackForm.findFirst({
      where: {
         status: PrismaPlatformFeedbackStatus.ACTIVE,
         responses: {
            none: {
               userId,
               submittedAt: { not: null },
            },
         },
         // Dismissal cookies are presentation hints, never enforcement state.
         // Strict forms are always eligible unless already submitted.
         ...(excluded.length > 0
            ? {
                 OR: [{ isStrict: true }, { id: { notIn: excluded } }],
              }
            : {}),
      },
      orderBy: { createdAt: "asc" },
      include: {
         questions: {
            orderBy: { sortOrder: "asc" },
            include: { options: { orderBy: { sortOrder: "asc" } } },
         },
      },
   });

   if (!form) {
      return null;
   }

   return {
      id: form.id,
      title: form.title,
      description: form.description,
      isStrict: form.isStrict,
      questions: form.questions.map((question) => ({
         id: question.id,
         prompt: question.prompt,
         isRequired: question.isRequired,
         type: question.type as PendingPlatformFeedback["questions"][number]["type"],
         options: question.options.map((option) => ({
            id: option.id,
            label: option.label,
         })),
      })),
   };
}

export async function submitPlatformFeedbackResponse(
   params: SubmitPlatformFeedbackParams
) {
   try {
      return await withUniqueRetry(() =>
         prisma.$transaction(async (tx: Prisma.TransactionClient) => {
            await lockPlatformFeedbackForm(tx, params.formId);

            const form = await tx.platformFeedbackForm.findUnique({
               where: { id: params.formId },
               include: {
                  questions: { include: { options: true } },
               },
            });

            if (!form) {
               throw new PlatformFeedbackError(
                  "FORM_NOT_FOUND",
                  "This feedback form no longer exists."
               );
            }

            if (form.status !== PrismaPlatformFeedbackStatus.ACTIVE) {
               throw new PlatformFeedbackError(
                  "FORM_NOT_ACTIVE",
                  "This feedback form is not accepting responses."
               );
            }

            const answerByQuestion = new Map(
               params.answers.map((answer) => [answer.questionId, answer])
            );
            const answerValues: Record<string, string> = {};

            for (const question of form.questions) {
               const answer = answerByQuestion.get(question.id);
               const value =
                  question.type === "CHOICE"
                     ? (answer?.optionId ?? answer?.value ?? "")
                     : (answer?.value ?? "");
               answerValues[question.id] = value.trim();
            }

            const validation = validateSubmission(form.questions, answerValues);

            if (!validation.valid) {
               throw new PlatformFeedbackError(
                  "INVALID_ANSWERS",
                  "Please answer all required questions."
               );
            }

            const submittedAt = new Date();
            const identity = {
               formId: params.formId,
               userId: params.userId,
            };

            // Atomic claim: only one transaction can flip submittedAt from NULL.
            const claimed = await tx.platformFeedbackResponse.updateMany({
               where: {
                  ...identity,
                  submittedAt: null,
               },
               data: { submittedAt, dismissedAt: null },
            });

            if (claimed.count === 0) {
               const existing = await tx.platformFeedbackResponse.findUnique({
                  where: { formId_userId: identity },
                  select: { submittedAt: true },
               });

               if (existing?.submittedAt) {
                  throw new PlatformFeedbackError(
                     "ALREADY_SUBMITTED",
                     "You have already submitted this feedback."
                  );
               }

               if (existing) {
                  // The row appeared between our claim and read. Claim it
                  // explicitly before writing answers.
                  const reclaimed =
                     await tx.platformFeedbackResponse.updateMany({
                        where: { ...identity, submittedAt: null },
                        data: { submittedAt, dismissedAt: null },
                     });

                  if (reclaimed.count === 0) {
                     throw new PlatformFeedbackError(
                        "ALREADY_SUBMITTED",
                        "You have already submitted this feedback."
                     );
                  }
               } else {
                  // A unique conflict here aborts the transaction. The retry
                  // wrapper reruns the whole transaction outside this failure.
                  await tx.platformFeedbackResponse.create({
                     data: {
                        ...identity,
                        submittedAt,
                        dismissedAt: null,
                     },
                  });
               }
            }

            const response =
               await tx.platformFeedbackResponse.findUniqueOrThrow({
                  where: { formId_userId: identity },
                  select: { id: true },
               });

            // Only the transaction that won the claim reaches this point, so
            // answer replacement has a single writer.
            await tx.platformFeedbackAnswer.deleteMany({
               where: { responseId: response.id },
            });

            await tx.platformFeedbackAnswer.createMany({
               data: form.questions.flatMap<{
                  responseId: string;
                  questionId: string;
                  value: string | null;
                  optionId: string | null;
               }>((question) => {
                  if (question.type === "CHOICE") {
                     const optionId = answerValues[question.id];
                     return optionId
                        ? [
                             {
                                responseId: response.id,
                                questionId: question.id,
                                value: null,
                                optionId,
                             },
                          ]
                        : [];
                  }

                  return [
                     {
                        responseId: response.id,
                        questionId: question.id,
                        value: answerValues[question.id] ?? "",
                        optionId: null,
                     },
                  ];
               }),
            });

            return response;
         })
      );
   } catch (error) {
      if (isSubmissionInvariantViolation(error)) {
         throw new PlatformFeedbackError(
            "ALREADY_SUBMITTED",
            "You have already submitted this feedback."
         );
      }

      throw error;
   }
}

export async function dismissPlatformFeedback(params: {
   formId: string;
   userId: string;
}): Promise<{ id: string } | null> {
   try {
      return await withUniqueRetry(() =>
         prisma.$transaction(async (tx: Prisma.TransactionClient) => {
            const form = await tx.platformFeedbackForm.findUnique({
               where: { id: params.formId },
               select: { id: true, isStrict: true, status: true },
            });

            if (!form) {
               throw new PlatformFeedbackError(
                  "FORM_NOT_FOUND",
                  "This feedback form no longer exists."
               );
            }

            if (form.isStrict) {
               throw new PlatformFeedbackError(
                  "STRICT_FEEDBACK",
                  "This feedback form must be completed before it can be closed."
               );
            }

            if (form.status !== PrismaPlatformFeedbackStatus.ACTIVE) {
               throw new PlatformFeedbackError(
                  "FORM_NOT_ACTIVE",
                  "This feedback form is not accepting responses."
               );
            }

            const dismissedAt = new Date();
            const identity = {
               formId: params.formId,
               userId: params.userId,
            };

            // A dismissal may only land while the response is not submitted.
            const updated = await tx.platformFeedbackResponse.updateMany({
               where: { ...identity, submittedAt: null },
               data: { dismissedAt },
            });

            if (updated.count > 0) {
               return tx.platformFeedbackResponse.findUnique({
                  where: { formId_userId: identity },
                  select: { id: true },
               });
            }

            const existing = await tx.platformFeedbackResponse.findUnique({
               where: { formId_userId: identity },
               select: { id: true, submittedAt: true },
            });

            // Submission always wins; never write dismissedAt on a submitted row.
            if (existing?.submittedAt) {
               return null;
            }

            if (existing) {
               return { id: existing.id };
            }

            // A unique conflict here aborts the transaction. The retry wrapper
            // reruns the whole transaction outside this failure.
            return tx.platformFeedbackResponse.create({
               data: { ...identity, dismissedAt },
               select: { id: true },
            });
         })
      );
   } catch (error) {
      if (isSubmissionInvariantViolation(error)) {
         return null;
      }

      throw error;
   }
}
