export type PlatformFeedbackStatusValue = "DRAFT" | "ACTIVE" | "CLOSED";

export interface PlatformFeedbackQuestionDraft {
   prompt: string;
   isRequired: boolean;
}

export interface PendingPlatformFeedbackQuestion {
   id: string;
   prompt: string;
   isRequired: boolean;
   sortOrder: number;
}

export interface PendingPlatformFeedback {
   id: string;
   title: string;
   description: string | null;
   isStrict: boolean;
   questions: PendingPlatformFeedbackQuestion[];
}

export interface AdminPlatformFeedbackQuestion {
   id: string;
   prompt: string;
   isRequired: boolean;
   sortOrder: number;
}

export interface AdminPlatformFeedbackSummary {
   id: string;
   title: string;
   description: string | null;
   status: PlatformFeedbackStatusValue;
   isStrict: boolean;
   questions: AdminPlatformFeedbackQuestion[];
   hasResponses: boolean;
   /** Number of submitted responses (dismissals excluded). */
   responseCount: number;
   createdAt: string;
   updatedAt: string;
}

export interface PlatformFeedbackAnswerRow {
   questionId: string;
   prompt: string;
   value: string;
}

export interface PlatformFeedbackResponseRow {
   id: string;
   userId: string;
   username: string | null;
   displayName: string | null;
   image: string | null;
   submittedAt: string;
   answers: PlatformFeedbackAnswerRow[];
}
