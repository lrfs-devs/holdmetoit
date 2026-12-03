import {
   PlatformFeedbackStatus as PrismaPlatformFeedbackStatus,
   type Prisma,
} from "@prisma/client";

import { prisma } from "@/core/db";
import type {
   AdminPlatformFeedbackQuestion,
   AdminPlatformFeedbackSummary,
   PendingPlatformFeedback,
   PlatformFeedbackQuestionDraft,
   PlatformFeedbackResponseRow,
   PlatformFeedbackStatusValue,
} from "../domain/platform-feedback.types";
import {
   normalizeQuestions,
   validateSubmission,
} from "../domain/platform-feedback.rules";

export type PlatformFeedbackErrorCode =
   | "FORM_NOT_FOUND"
   | "FORM_NOT_ACTIVE"
   | "ALREADY_SUBMITTED"
   | "STRICT_FEEDBACK"
   | "INVALID_ANSWERS";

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
   status?: PlatformFeedbackStatusValue;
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
   answers: { questionId: string; value: string }[];
}

function iso(value: Date | null): string | null {
   return value ? value.toISOString() : null;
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

export async function createPlatformFeedback(
   params: CreatePlatformFeedbackParams
) {
   const questions = normalizeQuestions(params.questions);

   return prisma.platformFeedbackForm.create({
      data: {
         title: params.title,
         description: params.description?.trim() || null,
         isStrict: params.isStrict,
         status:
            params.status === "ACTIVE"
               ? PrismaPlatformFeedbackStatus.ACTIVE
               : params.status === "CLOSED"
                 ? PrismaPlatformFeedbackStatus.CLOSED
                 : PrismaPlatformFeedbackStatus.DRAFT,
         createdById: params.createdById,
         questions: {
            create: questions.map((question) => ({
               prompt: question.prompt,
               isRequired: question.isRequired,
               sortOrder: question.sortOrder,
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
         await tx.platformFeedbackQuestion.createMany({
            data: questions.map((question) => ({
               formId: params.id,
               prompt: question.prompt,
               isRequired: question.isRequired,
               sortOrder: question.sortOrder,
            })),
         });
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
         questions: { orderBy: { sortOrder: "asc" } },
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
            sortOrder: question.sortOrder,
         })
      ),
      hasResponses: form._count.responses > 0,
      responseCount: form._count.responses,
      createdAt: form.createdAt.toISOString(),
      updatedAt: form.updatedAt.toISOString(),
   }));
}

export async function listPlatformFeedbackResponses(
   formId: string
): Promise<PlatformFeedbackResponseRow[]> {
   const responses = await prisma.platformFeedbackResponse.findMany({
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
            include: {
               question: { select: { prompt: true, sortOrder: true } },
            },
         },
      },
   });

   return responses.map((response) => ({
      id: response.id,
      userId: response.userId,
      username: response.user.username,
      displayName: response.user.displayName,
      image: response.user.image,
      submittedAt:
         iso(response.submittedAt) ?? response.createdAt.toISOString(),
      answers: response.answers
         .sort((a, b) => a.question.sortOrder - b.question.sortOrder)
         .map((answer) => ({
            questionId: answer.questionId,
            prompt: answer.question.prompt,
            value: answer.value,
         })),
   }));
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
         questions: { orderBy: { sortOrder: "asc" } },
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
         sortOrder: question.sortOrder,
      })),
   };
}

export async function submitPlatformFeedbackResponse(
   params: SubmitPlatformFeedbackParams
) {
   try {
      return await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
         const form = await tx.platformFeedbackForm.findUnique({
            where: { id: params.formId },
            include: { questions: true },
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

         const answerMap = new Map(
            params.answers.map((answer) => [answer.questionId, answer.value])
         );
         const knownQuestionIds = new Set(
            form.questions.map((question) => question.id)
         );
         const filtered: Record<string, string> = {};

         for (const [questionId, value] of answerMap.entries()) {
            if (knownQuestionIds.has(questionId)) {
               filtered[questionId] = value.trim();
            }
         }

         const validation = validateSubmission(form.questions, filtered);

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

            if (!existing) {
               try {
                  await tx.platformFeedbackResponse.create({
                     data: {
                        ...identity,
                        submittedAt,
                        dismissedAt: null,
                     },
                  });
               } catch (error) {
                  if (!isUniqueConstraintError(error)) {
                     throw error;
                  }

                  const raced = await tx.platformFeedbackResponse.findUnique({
                     where: { formId_userId: identity },
                     select: { submittedAt: true },
                  });

                  if (raced?.submittedAt) {
                     throw new PlatformFeedbackError(
                        "ALREADY_SUBMITTED",
                        "You have already submitted this feedback."
                     );
                  }

                  const retry = await tx.platformFeedbackResponse.updateMany({
                     where: { ...identity, submittedAt: null },
                     data: { submittedAt, dismissedAt: null },
                  });

                  if (retry.count === 0) {
                     throw new PlatformFeedbackError(
                        "ALREADY_SUBMITTED",
                        "You have already submitted this feedback."
                     );
                  }
               }
            }
         }

         const response = await tx.platformFeedbackResponse.findUniqueOrThrow({
            where: { formId_userId: identity },
            select: { id: true },
         });

         // Only the transaction that won the claim reaches this point, so
         // answer replacement has a single writer.
         await tx.platformFeedbackAnswer.deleteMany({
            where: { responseId: response.id },
         });

         await tx.platformFeedbackAnswer.createMany({
            data: form.questions.map((question) => ({
               responseId: response.id,
               questionId: question.id,
               value: filtered[question.id] ?? "",
            })),
         });

         return response;
      });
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
      return await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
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

         try {
            return await tx.platformFeedbackResponse.create({
               data: { ...identity, dismissedAt },
               select: { id: true },
            });
         } catch (error) {
            if (!isUniqueConstraintError(error)) {
               throw error;
            }

            const raced = await tx.platformFeedbackResponse.findUnique({
               where: { formId_userId: identity },
               select: { submittedAt: true },
            });

            if (raced?.submittedAt) {
               return null;
            }

            const retry = await tx.platformFeedbackResponse.updateMany({
               where: { ...identity, submittedAt: null },
               data: { dismissedAt },
            });

            if (retry.count === 0) {
               return null;
            }

            return tx.platformFeedbackResponse.findUnique({
               where: { formId_userId: identity },
               select: { id: true },
            });
         }
      });
   } catch (error) {
      if (isSubmissionInvariantViolation(error)) {
         return null;
      }

      throw error;
   }
}
