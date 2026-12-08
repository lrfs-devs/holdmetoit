import {
   PlatformFeedbackKind as PrismaPlatformFeedbackKind,
   PlatformFeedbackStatus as PrismaPlatformFeedbackStatus,
   Prisma,
} from "@prisma/client";

import { prisma } from "@/core/db";
import type {
   AdminPlatformFeedbackQuestion,
   AdminPlatformFeedbackSummary,
   PendingPlatformFeedback,
   PlatformFeedbackChallengeFilterOption,
   PlatformFeedbackKindValue,
   PlatformFeedbackPollResult,
   PlatformFeedbackQuestionDraft,
   PlatformFeedbackRatingResult,
   PlatformFeedbackResponseRow,
   PlatformFeedbackResults,
   PlatformFeedbackStatusValue,
} from "../domain/platform-feedback.types";
import type { DismissedChallengeTarget } from "../domain/platform-feedback-cookies";
import {
   buildRatingDistribution,
   calculateAverageRating,
   calculatePollPercentage,
   normalizeQuestions,
   RATING_SCORES,
   validateSubmission,
} from "../domain/platform-feedback.rules";

export type PlatformFeedbackErrorCode =
   | "FORM_NOT_FOUND"
   | "FORM_NOT_ACTIVE"
   | "ALREADY_SUBMITTED"
   | "STRICT_FEEDBACK"
   | "INVALID_ANSWERS"
   | "INVALID_SCOPE"
   | "STRUCTURE_LOCKED"
   | "ACTIVE_CHALLENGE_FORM_CONFLICT";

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
   kind?: PlatformFeedbackKindValue;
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
   challengeId?: string | null;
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

function isSerializationConflict(error: unknown): boolean {
   return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2034"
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
   const kind =
      params.kind === "CHALLENGE"
         ? PrismaPlatformFeedbackKind.CHALLENGE
         : PrismaPlatformFeedbackKind.PLATFORM;

   return prisma.platformFeedbackForm.create({
      data: {
         title: params.title,
         description: params.description?.trim() || null,
         kind,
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

/**
 * Clones an existing CHALLENGE feedback form into a new DRAFT version and
 * closes any active CHALLENGE form so historical responses remain intact while
 * hosts can edit questions for future challenges.
 */
export async function createChallengeFeedbackVersion(params: {
   sourceFormId: string;
   createdById: string | null;
}) {
   return prisma.$transaction(async (tx) => {
      await lockPlatformFeedbackForm(tx, params.sourceFormId);

      const source = await tx.platformFeedbackForm.findUnique({
         where: { id: params.sourceFormId },
         include: {
            questions: {
               orderBy: { sortOrder: "asc" },
               include: { options: { orderBy: { sortOrder: "asc" } } },
            },
         },
      });

      if (!source || source.kind !== PrismaPlatformFeedbackKind.CHALLENGE) {
         throw new PlatformFeedbackError(
            "FORM_NOT_FOUND",
            "Challenge feedback form no longer exists."
         );
      }

      await tx.platformFeedbackForm.updateMany({
         where: {
            kind: PrismaPlatformFeedbackKind.CHALLENGE,
            status: PrismaPlatformFeedbackStatus.ACTIVE,
         },
         data: { status: PrismaPlatformFeedbackStatus.CLOSED },
      });

      return tx.platformFeedbackForm.create({
         data: {
            title: source.title,
            description: source.description,
            kind: PrismaPlatformFeedbackKind.CHALLENGE,
            isStrict: source.isStrict,
            status: PrismaPlatformFeedbackStatus.DRAFT,
            createdById: params.createdById,
            questions: {
               create: source.questions.map((question) => ({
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
         include: {
            questions: {
               orderBy: { sortOrder: "asc" },
               include: { options: { orderBy: { sortOrder: "asc" } } },
            },
         },
      });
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
   const nextStatus =
      status === "ACTIVE"
         ? PrismaPlatformFeedbackStatus.ACTIVE
         : status === "CLOSED"
           ? PrismaPlatformFeedbackStatus.CLOSED
           : PrismaPlatformFeedbackStatus.DRAFT;
   const targetBeforeUpdate =
      await prisma.platformFeedbackForm.findUniqueOrThrow({
         where: { id },
         select: { id: true, kind: true },
      });
   const isChallengePublish =
      targetBeforeUpdate.kind === PrismaPlatformFeedbackKind.CHALLENGE &&
      nextStatus === PrismaPlatformFeedbackStatus.ACTIVE;
   const activeChallengeFormBeforePublish = isChallengePublish
      ? await prisma.platformFeedbackForm.findFirst({
           where: {
              kind: PrismaPlatformFeedbackKind.CHALLENGE,
              status: PrismaPlatformFeedbackStatus.ACTIVE,
           },
           orderBy: [{ createdAt: "desc" }, { id: "asc" }],
           select: { id: true },
        })
      : null;

   for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
         const updateStatus = async (tx: Prisma.TransactionClient) => {
            const target = await tx.platformFeedbackForm.findUniqueOrThrow({
               where: { id },
               select: { id: true, kind: true },
            });

            if (
               isChallengePublish &&
               target.kind === PrismaPlatformFeedbackKind.CHALLENGE
            ) {
               // Serialize publications, including the no-active-row case.
               await tx.$queryRaw`SELECT pg_advisory_xact_lock(724512340, 1)`;
               const activeChallengeForm =
                  await tx.platformFeedbackForm.findFirst({
                     where: {
                        kind: PrismaPlatformFeedbackKind.CHALLENGE,
                        status: PrismaPlatformFeedbackStatus.ACTIVE,
                     },
                     orderBy: [{ createdAt: "desc" }, { id: "asc" }],
                     select: { id: true },
                  });

               if (
                  (activeChallengeForm?.id ?? null) !==
                  (activeChallengeFormBeforePublish?.id ?? null)
               ) {
                  throw new PlatformFeedbackError(
                     "ACTIVE_CHALLENGE_FORM_CONFLICT",
                     "Another Challenge feedback form was published while this request was in progress. Refresh and try again."
                  );
               }

               await tx.platformFeedbackForm.updateMany({
                  where: {
                     kind: PrismaPlatformFeedbackKind.CHALLENGE,
                     status: PrismaPlatformFeedbackStatus.ACTIVE,
                     id: { not: id },
                  },
                  data: { status: PrismaPlatformFeedbackStatus.CLOSED },
               });
            }

            return tx.platformFeedbackForm.update({
               where: { id },
               data: { status: nextStatus },
            });
         };

         return isChallengePublish
            ? await prisma.$transaction(updateStatus, {
                 isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
              })
            : await prisma.$transaction(updateStatus);
      } catch (error) {
         if (!isSerializationConflict(error)) {
            throw error;
         }

         if (attempt === 2) {
            if (isChallengePublish) {
               throw new PlatformFeedbackError(
                  "ACTIVE_CHALLENGE_FORM_CONFLICT",
                  "Another Challenge feedback form was published while this request was in progress. Refresh and try again."
               );
            }
            throw error;
         }
      }
   }

   throw new Error("Could not update feedback form status.");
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
      kind: form.kind as PlatformFeedbackKindValue,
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
   client: PlatformFeedbackDbClient = prisma,
   challengeId?: string
): Promise<PlatformFeedbackResponseRow[]> {
   const responses = await client.platformFeedbackResponse.findMany({
      where: {
         formId,
         submittedAt: { not: null },
         ...(challengeId ? { challengeId } : {}),
      },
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
         challenge: {
            select: {
               id: true,
               title: true,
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
         challengeId: response.challenge?.id ?? response.challengeId ?? null,
         challengeTitle: response.challenge?.title ?? null,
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
   client: PlatformFeedbackDbClient = prisma,
   challengeId?: string
): Promise<PlatformFeedbackPollResult[]> {
   const responseWhere = {
      submittedAt: { not: null },
      ...(challengeId ? { challengeId } : {}),
   };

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
            response: responseWhere,
         },
         _count: { _all: true },
      }),
      submittedCount === undefined
         ? client.platformFeedbackResponse.count({
              where: { formId, ...responseWhere },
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

export async function getPlatformFeedbackRatingResults(
   formId: string,
   submittedCount?: number,
   client: PlatformFeedbackDbClient = prisma,
   challengeId?: string
): Promise<PlatformFeedbackRatingResult[]> {
   const responseWhere = {
      submittedAt: { not: null },
      ...(challengeId ? { challengeId } : {}),
   };

   const [questions, counts, totalSubmitted] = await Promise.all([
      client.platformFeedbackQuestion.findMany({
         where: { formId, type: "RATING" },
         orderBy: { sortOrder: "asc" },
      }),
      client.platformFeedbackAnswer.groupBy({
         by: ["questionId", "value"],
         where: {
            value: { in: ["1", "2", "3", "4", "5"] },
            question: { formId, type: "RATING" },
            response: responseWhere,
         },
         _count: { _all: true },
      }),
      submittedCount === undefined
         ? client.platformFeedbackResponse.count({
              where: { formId, ...responseWhere },
           })
         : Promise.resolve(submittedCount),
   ]);

   const countsByQuestion = new Map<string, Record<number, number>>();
   for (const row of counts) {
      const score = Number(row.value);
      if (!Number.isInteger(score) || score < 1 || score > 5) continue;
      const existing = countsByQuestion.get(row.questionId) ?? {};
      existing[score] = row._count._all;
      countsByQuestion.set(row.questionId, existing);
   }

   return questions.map((question) => {
      const countsByScore = countsByQuestion.get(question.id) ?? {};
      const answeredCount = RATING_SCORES.reduce(
         (total, score) => total + (countsByScore[score] ?? 0),
         0
      );

      return {
         questionId: question.id,
         prompt: question.prompt,
         answeredCount,
         submittedCount: totalSubmitted,
         averageRating: calculateAverageRating(countsByScore),
         distribution: buildRatingDistribution(countsByScore, answeredCount),
      };
   });
}

export async function getPlatformFeedbackResults(
   formId: string,
   options: { challengeId?: string } = {}
): Promise<PlatformFeedbackResults> {
   const challengeId = options.challengeId;

   return prisma.$transaction(
      async (tx) => {
         const submittedCount = await tx.platformFeedbackResponse.count({
            where: {
               formId,
               submittedAt: { not: null },
               ...(challengeId ? { challengeId } : {}),
            },
         });

         const [textResponses, pollResults, ratingResults, challengeRows] =
            await Promise.all([
               listPlatformFeedbackTextResponses(formId, tx, challengeId),
               getPlatformFeedbackPollResults(
                  formId,
                  submittedCount,
                  tx,
                  challengeId
               ),
               getPlatformFeedbackRatingResults(
                  formId,
                  submittedCount,
                  tx,
                  challengeId
               ),
               tx.platformFeedbackResponse.findMany({
                  where: {
                     formId,
                     submittedAt: { not: null },
                     challengeId: { not: null },
                  },
                  distinct: ["challengeId"],
                  select: {
                     challenge: {
                        select: { id: true, title: true },
                     },
                  },
               }),
            ]);

         const challenges: PlatformFeedbackChallengeFilterOption[] =
            challengeRows
               .map((row) => row.challenge)
               .filter(
                  (
                     challenge
                  ): challenge is PlatformFeedbackChallengeFilterOption =>
                     Boolean(challenge)
               );

         return {
            submittedCount,
            textResponses,
            pollResults,
            ratingResults,
            ...(challenges.length > 0 ? { challenges } : {}),
         };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }
   );
}

/**
 * Returns the oldest ACTIVE PLATFORM form the user has neither submitted nor dismissed.
 * A single indexed query; the popup gate calls this once per request.
 */
export async function getPendingPlatformFeedbackForUser(
   userId: string,
   options: { excludeFormIds?: string[] } = {}
): Promise<PendingPlatformFeedback | null> {
   const excluded = (options.excludeFormIds ?? []).filter(Boolean);

   const form = await prisma.platformFeedbackForm.findFirst({
      where: {
         kind: PrismaPlatformFeedbackKind.PLATFORM,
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
      kind: "PLATFORM",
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

/**
 * Returns the current ACTIVE CHALLENGE feedback form template, if one exists.
 */
export async function getActiveChallengeFeedbackForm(options?: {
   userId?: string;
   challengeId?: string;
}): Promise<PendingPlatformFeedback | null> {
   const form = await prisma.platformFeedbackForm.findFirst({
      where: {
         kind: PrismaPlatformFeedbackKind.CHALLENGE,
         status: PrismaPlatformFeedbackStatus.ACTIVE,
      },
      orderBy: { createdAt: "desc" },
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

   if (options?.userId && options.challengeId) {
      const response = await prisma.platformFeedbackResponse.findUnique({
         where: {
            formId_userId_scopeKey: {
               formId: form.id,
               userId: options.userId,
               scopeKey: options.challengeId,
            },
         },
         select: { submittedAt: true },
      });
      if (response?.submittedAt) {
         return null;
      }
   }

   return {
      id: form.id,
      title: form.title,
      description: form.description,
      kind: "CHALLENGE",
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

const CHALLENGE_WRAPPED_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Returns a pending CHALLENGE feedback popup for a user who has already seen
 * their Wrapped story (`isWrappedSeen: true`), has not filled feedback yet,
 * and is within the 3-day post-completion window.
 */
export async function getPendingChallengeFeedbackForUser(
   userId: string,
   options: {
      excludeChallengeDismissals?: DismissedChallengeTarget[];
      now?: Date;
   } = {}
): Promise<PendingPlatformFeedback | null> {
   const form = await getActiveChallengeFeedbackForm();
   if (!form) {
      return null;
   }

   const now = options.now ?? new Date();
   const threeDaysAgo = new Date(now.getTime() - CHALLENGE_WRAPPED_WINDOW_MS);

   const submittedResponses = await prisma.platformFeedbackResponse.findMany({
      where: {
         formId: form.id,
         userId,
         challengeId: { not: null },
         submittedAt: { not: null },
      },
      select: { challengeId: true },
   });
   const dismissedChallengeIds = new Set(
      !form.isStrict
         ? (options.excludeChallengeDismissals ?? [])
              .filter((entry) => entry.formId === form.id)
              .map((entry) => entry.challengeId)
         : []
   );
   const excludedChallengeIds = [
      ...new Set([
         ...submittedResponses.flatMap((response) =>
            response.challengeId ? [response.challengeId] : []
         ),
         ...dismissedChallengeIds,
      ]),
   ];

   const participations = await prisma.challengeParticipant.findMany({
      where: {
         userId,
         isWithdrawn: false,
         isWrappedSeen: true,
         isFeedbackFilled: false,
         challenge: {
            isDeleted: false,
            ...(excludedChallengeIds.length > 0
               ? { id: { notIn: excludedChallengeIds } }
               : {}),
            OR: [
               { resultsLockedAt: { not: null, gte: threeDaysAgo } },
               {
                  resultsLockedAt: null,
                  endAt: { lte: now, gte: threeDaysAgo },
               },
            ],
         },
      },
      select: {
         challenge: {
            select: {
               id: true,
               title: true,
               resultsLockedAt: true,
               endAt: true,
            },
         },
      },
      orderBy: [
         { challenge: { resultsLockedAt: "desc" } },
         { challenge: { endAt: "desc" } },
      ],
      take: 5,
   });

   if (participations.length === 0) {
      return null;
   }

   for (const { challenge } of participations) {
      return {
         ...form,
         challengeContext: {
            id: challenge.id,
            title: challenge.title,
         },
      };
   }

   return null;
}

export interface SubmitPlatformFeedbackResult {
   id: string;
   formTitle: string;
   kind: PlatformFeedbackKindValue;
   submittedAnswers: {
      prompt: string;
      type: "TEXT" | "CHOICE" | "RATING";
      answerText: string;
      ratingValue?: number;
   }[];
}

export async function submitPlatformFeedbackResponse(
   params: SubmitPlatformFeedbackParams
): Promise<SubmitPlatformFeedbackResult> {
   try {
      return await withUniqueRetry(() =>
         prisma.$transaction(async (tx: Prisma.TransactionClient) => {
            await lockPlatformFeedbackForm(tx, params.formId);

            const form = await tx.platformFeedbackForm.findUnique({
               where: { id: params.formId },
               include: {
                  questions: {
                     orderBy: { sortOrder: "asc" },
                     include: { options: true },
                  },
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

            const isChallengeForm =
               form.kind === PrismaPlatformFeedbackKind.CHALLENGE;
            const challengeId = params.challengeId ?? null;

            if (isChallengeForm && !challengeId) {
               throw new PlatformFeedbackError(
                  "INVALID_SCOPE",
                  "Challenge ID is required for challenge feedback."
               );
            }
            if (!isChallengeForm && challengeId) {
               throw new PlatformFeedbackError(
                  "INVALID_SCOPE",
                  "Platform feedback cannot be scoped to a challenge."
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
            const scopeKey = challengeId ?? "PLATFORM";
            const identity = {
               formId: params.formId,
               userId: params.userId,
               scopeKey,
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
                  where: { formId_userId_scopeKey: identity },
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
                        challengeId,
                        submittedAt,
                        dismissedAt: null,
                     },
                  });
               }
            }

            const response =
               await tx.platformFeedbackResponse.findUniqueOrThrow({
                  where: { formId_userId_scopeKey: identity },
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

                  if (question.type === "RATING") {
                     const rating = answerValues[question.id];
                     return rating
                        ? [
                             {
                                responseId: response.id,
                                questionId: question.id,
                                value: rating,
                                optionId: null,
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

            if (isChallengeForm && challengeId) {
               await tx.challengeParticipant.updateMany({
                  where: {
                     challengeId,
                     userId: params.userId,
                     isWithdrawn: false,
                  },
                  data: { isFeedbackFilled: true },
               });
            }

            const submittedAnswers = form.questions.map((question) => {
               const rawValue = answerValues[question.id] ?? "";
               if (question.type === "CHOICE") {
                  const selectedOption = question.options.find(
                     (option) => option.id === rawValue
                  );
                  return {
                     prompt: question.prompt,
                     type: "CHOICE" as const,
                     answerText: selectedOption?.label ?? "",
                  };
               }
               if (question.type === "RATING") {
                  const ratingValue = rawValue ? Number(rawValue) : undefined;
                  return {
                     prompt: question.prompt,
                     type: "RATING" as const,
                     answerText: rawValue,
                     ratingValue,
                  };
               }
               return {
                  prompt: question.prompt,
                  type: "TEXT" as const,
                  answerText: rawValue,
               };
            });

            return {
               id: response.id,
               formTitle: form.title,
               kind: form.kind as PlatformFeedbackKindValue,
               submittedAnswers,
            };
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
   challengeId?: string | null;
}): Promise<{ id: string } | null> {
   try {
      return await withUniqueRetry(() =>
         prisma.$transaction(async (tx: Prisma.TransactionClient) => {
            const form = await tx.platformFeedbackForm.findUnique({
               where: { id: params.formId },
               select: { id: true, kind: true, isStrict: true, status: true },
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

            const isChallengeForm =
               form.kind === PrismaPlatformFeedbackKind.CHALLENGE;
            const challengeId = params.challengeId ?? null;

            if (isChallengeForm && !challengeId) {
               throw new PlatformFeedbackError(
                  "INVALID_SCOPE",
                  "Challenge ID is required for challenge feedback."
               );
            }
            if (!isChallengeForm && challengeId) {
               throw new PlatformFeedbackError(
                  "INVALID_SCOPE",
                  "Platform feedback cannot be scoped to a challenge."
               );
            }
            if (isChallengeForm && challengeId) {
               const participation = await tx.challengeParticipant.findFirst({
                  where: {
                     challengeId,
                     userId: params.userId,
                     isWithdrawn: false,
                  },
                  select: { id: true },
               });
               if (!participation) {
                  throw new PlatformFeedbackError(
                     "INVALID_SCOPE",
                     "Only an active participant can dismiss Challenge feedback."
                  );
               }
            }

            const dismissedAt = new Date();
            const scopeKey = challengeId ?? "PLATFORM";
            const identity = {
               formId: params.formId,
               userId: params.userId,
               scopeKey,
            };

            // A dismissal may only land while the response is not submitted.
            const updated = await tx.platformFeedbackResponse.updateMany({
               where: { ...identity, submittedAt: null },
               data: { dismissedAt },
            });

            if (updated.count > 0) {
               return tx.platformFeedbackResponse.findUnique({
                  where: { formId_userId_scopeKey: identity },
                  select: { id: true },
               });
            }

            const existing = await tx.platformFeedbackResponse.findUnique({
               where: { formId_userId_scopeKey: identity },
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
               data: {
                  ...identity,
                  challengeId,
                  dismissedAt,
               },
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
