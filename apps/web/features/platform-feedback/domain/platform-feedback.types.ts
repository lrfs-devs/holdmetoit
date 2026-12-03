export type PlatformFeedbackStatusValue = "DRAFT" | "ACTIVE" | "CLOSED";

export type PlatformFeedbackQuestionType = "TEXT" | "CHOICE";

export interface PlatformFeedbackQuestionOptionDraft {
   label: string;
}

export interface PlatformFeedbackQuestionDraft {
   prompt: string;
   isRequired: boolean;
   type: PlatformFeedbackQuestionType;
   options: PlatformFeedbackQuestionOptionDraft[];
}

export interface PlatformFeedbackQuestionOption {
   id: string;
   label: string;
   sortOrder: number;
}

export interface PendingPlatformFeedbackQuestion {
   id: string;
   prompt: string;
   isRequired: boolean;
   sortOrder: number;
   type: PlatformFeedbackQuestionType;
   options: PlatformFeedbackQuestionOption[];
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
   type: PlatformFeedbackQuestionType;
   options: PlatformFeedbackQuestionOption[];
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

export interface PlatformFeedbackPollOptionResult {
   optionId: string;
   label: string;
   percentage: number;
}

export interface PlatformFeedbackPollResult {
   questionId: string;
   prompt: string;
   answeredCount: number;
   submittedCount: number;
   options: PlatformFeedbackPollOptionResult[];
}

export interface PlatformFeedbackResults {
   submittedCount: number;
   textResponses: PlatformFeedbackResponseRow[];
   pollResults: PlatformFeedbackPollResult[];
}
