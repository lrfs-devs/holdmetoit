export type PlatformFeedbackKindValue = "PLATFORM" | "CHALLENGE";

export type PlatformFeedbackStatusValue = "DRAFT" | "ACTIVE" | "CLOSED";

export type PlatformFeedbackQuestionType = "TEXT" | "CHOICE" | "RATING";

export interface PlatformFeedbackChallengeContext {
   id: string;
   title: string;
}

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
}

export interface PendingPlatformFeedbackQuestion {
   id: string;
   prompt: string;
   isRequired: boolean;
   type: PlatformFeedbackQuestionType;
   options: PlatformFeedbackQuestionOption[];
}

export interface PendingPlatformFeedback {
   id: string;
   title: string;
   description: string | null;
   kind: PlatformFeedbackKindValue;
   isStrict: boolean;
   questions: PendingPlatformFeedbackQuestion[];
   challengeContext?: PlatformFeedbackChallengeContext;
}

export interface AdminPlatformFeedbackQuestion {
   id: string;
   prompt: string;
   isRequired: boolean;
   type: PlatformFeedbackQuestionType;
   options: PlatformFeedbackQuestionOption[];
}

export interface AdminPlatformFeedbackSummary {
   id: string;
   title: string;
   description: string | null;
   kind: PlatformFeedbackKindValue;
   status: PlatformFeedbackStatusValue;
   isStrict: boolean;
   questions: AdminPlatformFeedbackQuestion[];
   hasResponses: boolean;
   /** Number of submitted responses (dismissals excluded). */
   responseCount: number;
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
   challengeId?: string | null;
   challengeTitle?: string | null;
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

export interface PlatformFeedbackRatingBreakdown {
   score: number;
   count: number;
   percentage: number;
}

export interface PlatformFeedbackRatingResult {
   questionId: string;
   prompt: string;
   answeredCount: number;
   submittedCount: number;
   averageRating: number;
   distribution: PlatformFeedbackRatingBreakdown[];
}

export interface PlatformFeedbackChallengeFilterOption {
   id: string;
   title: string;
}

export interface PlatformFeedbackResults {
   submittedCount: number;
   textResponses: PlatformFeedbackResponseRow[];
   pollResults: PlatformFeedbackPollResult[];
   ratingResults: PlatformFeedbackRatingResult[];
   challenges?: PlatformFeedbackChallengeFilterOption[];
}
