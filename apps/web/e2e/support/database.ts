export const E2E_ADMIN_ID = "e2e-admin";
export const E2E_PARTICIPANT_1_ID = "e2e-participant-1";
export const E2E_PARTICIPANT_2_ID = "e2e-participant-2";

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
