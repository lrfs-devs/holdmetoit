import { z } from "zod";

export const platformFeedbackKindSchema = z.enum(["PLATFORM", "CHALLENGE"]);

export const platformFeedbackStatusSchema = z.enum([
   "DRAFT",
   "ACTIVE",
   "CLOSED",
]);

export const platformFeedbackQuestionTypeSchema = z.enum([
   "TEXT",
   "CHOICE",
   "RATING",
]);

export const optionDraftSchema = z.object({
   label: z
      .string()
      .trim()
      .min(1, "Option label is required.")
      .max(120, "Option label must be 120 characters or fewer."),
});

export const questionDraftSchema = z
   .object({
      prompt: z
         .string()
         .trim()
         .min(1, "Question prompt is required.")
         .max(500, "Question prompt must be 500 characters or fewer."),
      isRequired: z.boolean(),
      type: platformFeedbackQuestionTypeSchema.default("TEXT"),
      options: z.array(optionDraftSchema).max(10).default([]),
   })
   .superRefine((question, context) => {
      if (question.type === "TEXT" || question.type === "RATING") {
         if (question.options.length > 0) {
            context.addIssue({
               code: "custom",
               message:
                  question.type === "RATING"
                     ? "Rating questions cannot define options."
                     : "Text questions cannot define options.",
               path: ["options"],
            });
         }
         return;
      }

      if (question.options.length < 2) {
         context.addIssue({
            code: "custom",
            message: "A poll question needs at least two options.",
            path: ["options"],
         });
         return;
      }

      const labels = question.options.map((option) =>
         option.label.trim().toLowerCase()
      );
      if (new Set(labels).size !== labels.length) {
         context.addIssue({
            code: "custom",
            message: "Poll option labels must be unique.",
            path: ["options"],
         });
      }
   });

export const createPlatformFeedbackSchema = z.object({
   title: z
      .string()
      .trim()
      .min(1, "Title is required.")
      .max(120, "Title must be 120 characters or fewer."),
   description: z
      .string()
      .trim()
      .max(2000, "Description must be 2000 characters or fewer.")
      .optional(),
   kind: platformFeedbackKindSchema.default("PLATFORM"),
   isStrict: z.boolean(),
   questions: z
      .array(questionDraftSchema)
      .min(1, "At least one question is required.")
      .max(20, "A form can contain at most 20 questions."),
});

export const updatePlatformFeedbackSchema = createPlatformFeedbackSchema
   .omit({ kind: true })
   .extend({
      id: z.string().min(1),
      questions: z
         .array(questionDraftSchema)
         .min(1, "At least one question is required.")
         .max(20, "A form can contain at most 20 questions.")
         .optional(),
   });

export const submitPlatformFeedbackSchema = z.object({
   formId: z.string().min(1),
   challengeId: z.string().min(1).optional(),
   answers: z
      .array(
         z.union([
            z.object({
               questionId: z.string().min(1),
               value: z
                  .string()
                  .max(4000, "An answer must be 4000 characters or fewer."),
            }),
            z.object({
               questionId: z.string().min(1),
               optionId: z.string().min(1),
            }),
         ])
      )
      .max(50),
});

export const platformFeedbackIdSchema = z.object({
   id: z.string().min(1),
});

export const dismissPlatformFeedbackSchema = z.object({
   id: z.string().min(1),
   challengeId: z.string().min(1).optional(),
});

export const getPlatformFeedbackResponsesSchema = z.object({
   id: z.string().min(1),
   challengeId: z.string().min(1).optional(),
});

export const setPlatformFeedbackStatusSchema = z.object({
   id: z.string().min(1),
   status: platformFeedbackStatusSchema,
});
