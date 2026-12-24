/** Canonical feature-flag keys. Never use bare string literals at call sites. */
export const FEATURE_FLAG_KEYS = {
   christmasHome: "christmas_home_v1",
   pokemon: "pokemon_system_v1",
   betting: "betting_system_v1",
   globalLeaderboard: "global_leaderboard_v1",
   logrocket: "logrocket_v1",
   platformForm: "platform_form",
   yearlyWrapped: "yearly_wrapped_v1",
   friends: "friends_system_v1",
   duels: "duels_v1",
} as const;

export type FeatureFlagKey =
   (typeof FEATURE_FLAG_KEYS)[keyof typeof FEATURE_FLAG_KEYS];
