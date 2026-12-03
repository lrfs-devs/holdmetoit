import { z } from "zod";

export const platformFeedbackStatusSchema = z.enum([
   "DRAFT",
   "ACTIVE",
   "CLOSED",
]);

export const questionDraftSchema = z.object({
   prompt: z
      .string()
      .trim()
      .min(1, "Question prompt is required.")
      .max(500, "Question prompt must be 500 characters or fewer."),
   isRequired: z.boolean(),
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
   isStrict: z.boolean(),
   questions: z
      .array(questionDraftSchema)
      .min(1, "At least one question is required.")
      .max(20, "A form can contain at most 20 questions."),
});

export const updatePlatformFeedbackSchema = createPlatformFeedbackSchema.extend(
   {
      id: z.string().min(1),
      questions: z
         .array(questionDraftSchema)
         .min(1, "At least one question is required.")
         .max(20, "A form can contain at most 20 questions.")
         .optional(),
   }
);

export const submitPlatformFeedbackSchema = z.object({
   formId: z.string().min(1),
   answers: z
      .array(
         z.object({
            questionId: z.string().min(1),
            value: z
               .string()
               .max(4000, "An answer must be 4000 characters or fewer."),
         })
      )
      .min(1)
      .max(50),
});

export const platformFeedbackIdSchema = z.object({
   id: z.string().min(1),
});

export const setPlatformFeedbackStatusSchema = z.object({
   id: z.string().min(1),
   status: platformFeedbackStatusSchema,
});
