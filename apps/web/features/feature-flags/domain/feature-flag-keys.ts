/** Canonical feature-flag keys. Never use bare string literals at call sites. */
export const FEATURE_FLAG_KEYS = {
   pokemon: "pokemon_system_v1",
   betting: "betting_system_v1",
   globalLeaderboard: "global_leaderboard_v1",
   withdrawal: "challenge_withdrawal_v1",
   logrocket: "logrocket_v1",
   platformUsername: "platform_username",
   mandatoryFeedback: "mandatory_feedback_v1",
   platformForm: "platform_form",
} as const;

export type FeatureFlagKey =
   (typeof FEATURE_FLAG_KEYS)[keyof typeof FEATURE_FLAG_KEYS];
