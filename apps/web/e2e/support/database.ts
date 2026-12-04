export const E2E_PARTICIPANT_1_ID = "e2e-participant-1";
export const E2E_PARTICIPANT_2_ID = "e2e-participant-2";
export const E2E_PARTICIPANT_4_ID = "e2e-participant-4";

export type RolloutMode = "GLOBAL" | "DISABLED" | "TARGETED";
import type { Prisma } from "@prisma/client";

export type SeedQuestionType = "TEXT" | "CHOICE";
export type SeedFormStatus = "DRAFT" | "ACTIVE" | "CLOSED";

export interface SeedQuestion {
   prompt: string;
   type: SeedQuestionType;
   isRequired?: boolean;
   options?: string[];
}

export interface SeedFormOptions {
   title: string;
   description?: string | null;
   isStrict?: boolean;
   status?: SeedFormStatus;
   questions: SeedQuestion[];
}

type DatabaseModule = typeof import("@holdmetoit/database");

export type SeededPlatformForm = Prisma.PlatformFeedbackFormGetPayload<{
   include: { questions: { include: { options: true } } };
}>;

let cachedPrisma: DatabaseModule["prisma"] | undefined;

function currentDatabaseName(): string {
   const url = process.env.DATABASE_URL;
   if (!url) {
      throw new Error("DATABASE_URL is not set for the E2E test process.");
   }

   const name = decodeURIComponent(new URL(url).pathname.replace(/^\//, ""));
   if (!name) {
      throw new Error(`DATABASE_URL has no database name: ${url}`);
   }
   return name;
}

/** Refuses destructive E2E work against a non-E2E database. */
export function assertE2eDatabase(): void {
   const name = currentDatabaseName();
   if (!/e2e/i.test(name) && process.env.E2E_ALLOW_NON_EPHEMERAL !== "1") {
      throw new Error(
         `Refusing to modify database "${name}" from E2E tests. Use a database name containing "e2e".`
      );
   }
}

export async function getPrisma(): Promise<DatabaseModule["prisma"]> {
   assertE2eDatabase();
   if (!cachedPrisma) {
      const databaseModule = await import("@holdmetoit/database");
      cachedPrisma = databaseModule.prisma;
   }
   return cachedPrisma;
}

export async function resetPlatformFeedback(): Promise<void> {
   assertE2eDatabase();
   const prisma = await getPrisma();
   await prisma.platformFeedbackForm.deleteMany({});
}

export async function setPlatformFormRollout(mode: RolloutMode): Promise<void> {
   assertE2eDatabase();
   const prisma = await getPrisma();
   await prisma.featureFlag.update({
      where: { key: "platform_form" },
      data: { rolloutMode: mode, isDeleted: false, deletedAt: null },
   });
}

export async function seedPlatformForm(
   options: SeedFormOptions
): Promise<SeededPlatformForm> {
   assertE2eDatabase();
   const prisma = await getPrisma();

   return prisma.platformFeedbackForm.create({
      data: {
         title: options.title,
         description: options.description ?? null,
         isStrict: options.isStrict ?? false,
         status: options.status ?? "ACTIVE",
         questions: {
            create: options.questions.map((question, index) => ({
               prompt: question.prompt,
               type: question.type,
               isRequired: question.isRequired ?? true,
               sortOrder: index,
               options:
                  question.type === "CHOICE"
                     ? {
                          create: (question.options ?? []).map(
                             (label, optionIndex) => ({
                                label,
                                sortOrder: optionIndex,
                             })
                          ),
                       }
                     : undefined,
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
}

/** Today's UTC date key, e.g. "2026-12-04". */
function currentWeekDateKey(): string {
   return new Date().toISOString().slice(0, 10);
}

export interface SeededLockedWeeklyTask {
   challengeId: string;
   categoryId: string;
   todoTaskId: string;
   doneTaskId: string;
   categoryName: string;
}

/**
 * Seeds a weekly category whose tasks belong to a results-locked challenge, so
 * the cockpit renders them read-only in the current calendar week.
 */
export async function seedLockedWeeklyTask(
   userId: string = E2E_PARTICIPANT_1_ID
): Promise<SeededLockedWeeklyTask> {
   assertE2eDatabase();
   const prisma = await getPrisma();

   const now = new Date();
   const threeDaysAgo = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);

   const challenge = await prisma.challenge.create({
      data: {
         title: "E2E locked challenge",
         format: "SOLOS",
         startAt: threeDaysAgo,
         endAt: now,
         resultsLockedAt: now,
      },
   });

   const categoryName = `E2E Locked Weekly ${Date.now()}`;
   const category = await prisma.category.create({
      data: {
         userId,
         name: categoryName,
         taskType: "WEEKLY",
      },
   });

   const createdAt = new Date(`${currentWeekDateKey()}T10:00:00Z`);

   const todoTask = await prisma.task.create({
      data: {
         userId,
         categoryId: category.id,
         challengeId: challenge.id,
         title: "E2E Locked Weekly Open Goal",
         taskType: "WEEKLY",
         status: "TODO",
         createdAt,
      },
   });

   const doneTask = await prisma.task.create({
      data: {
         userId,
         categoryId: category.id,
         challengeId: challenge.id,
         title: "E2E Locked Weekly Done Goal",
         taskType: "WEEKLY",
         status: "COMPLETED",
         isComplete: true,
         completedAt: now,
         createdAt,
      },
   });

   return {
      challengeId: challenge.id,
      categoryId: category.id,
      todoTaskId: todoTask.id,
      doneTaskId: doneTask.id,
      categoryName,
   };
}

/** Removes the challenge/category seeded by seedLockedWeeklyTask (tasks cascade). */
export async function resetSeededTasks(
   seeded?: SeededLockedWeeklyTask
): Promise<void> {
   assertE2eDatabase();
   const prisma = await getPrisma();

   if (seeded) {
      await prisma.task.deleteMany({
         where: { categoryId: seeded.categoryId },
      });
      await prisma.category.deleteMany({ where: { id: seeded.categoryId } });
      await prisma.challenge.deleteMany({ where: { id: seeded.challengeId } });
      return;
   }

   const categories = await prisma.category.findMany({
      where: { name: { startsWith: "E2E Locked Weekly" } },
      select: { id: true },
   });
   if (categories.length > 0) {
      const ids = categories.map((category) => category.id);
      await prisma.task.deleteMany({ where: { categoryId: { in: ids } } });
      await prisma.category.deleteMany({ where: { id: { in: ids } } });
   }
   await prisma.challenge.deleteMany({
      where: { title: "E2E locked challenge" },
   });
}

export async function seedSubmittedResponse(input: {
   formId: string;
   userId: string;
   answers?: Array<{
      questionId: string;
      value?: string | null;
      optionId?: string | null;
   }>;
}): Promise<void> {
   assertE2eDatabase();
   const prisma = await getPrisma();
   await prisma.platformFeedbackResponse.create({
      data: {
         formId: input.formId,
         userId: input.userId,
         submittedAt: new Date(),
         answers:
            input.answers && input.answers.length > 0
               ? {
                    create: input.answers.map((answer) => ({
                       questionId: answer.questionId,
                       value: answer.value ?? null,
                       optionId: answer.optionId ?? null,
                    })),
                 }
               : undefined,
      },
   });
}
