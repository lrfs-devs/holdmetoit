import { RolloutMode, UserRole, type PrismaClient } from "@prisma/client";

/**
 * Canonical system-level feature flags. They are seeded **DISABLED** so the
 * gated surfaces stay locked out until an operator enables them in the DevBoard.
 *
 * Re-running the seed never overwrites an operator's rollout changes:
 * the upsert uses an empty `update`.
 */
export const SYSTEM_FEATURE_FLAGS = [
   {
      key: "pokemon_system_v1",
      name: "Pokémon System",
      description:
         "Gates /pokemon, the header Pokédex link, and Pokémon summoning.",
   },
   {
      key: "betting_system_v1",
      name: "Betting System",
      description: "Gates the challenge betting card and new wager placements.",
   },
   {
      key: "global_leaderboard_v1",
      name: "Global Leaderboard",
      description:
         "Gates /leaderboard, trophy awards, and admin trophy adjustments.",
   },
   {
      key: "challenge_withdrawal_v1",
      name: "Challenge Withdrawal",
      description:
         "Gates participant self-withdrawal, the overview withdraw button, and exclusion from standings.",
   },
   {
      key: "logrocket_v1",
      name: "LogRocket Session Replay",
      description:
         "Master switch for LogRocket initialization, session replay, event tracking, and feedback session URLs.",
   },
   {
      key: "platform_username",
      name: "Platform Usernames",
      description:
         "Gates custom platform username claims, availability checks, and handle-based identity.",
   },
   {
      key: "mandatory_feedback_v1",
      name: "Mandatory Challenge Feedback",
      description:
         "Enforces mandatory post-challenge feedback: auto-opens survey until completed, hides bypass and dismissal controls.",
   },
   {
      key: "platform_form",
      name: "Platform Feedback Forms",
      description:
         "Gates the admin feedback builder, the user feedback popup, and response collection.",
   },
] as const;

export type SystemFeatureFlag = (typeof SYSTEM_FEATURE_FLAGS)[number];

/**
 * Resolves the audit creator for seeded flags. FeatureFlag.createdBy is a
 * required FK (onDelete: Restrict); prefer an existing DEV/ADMIN, then any
 * user, and only create a seed user on an empty database.
 */
async function resolveSystemSeedCreator(prisma: PrismaClient) {
   return (
      (await prisma.user.findFirst({
         where: { role: { in: [UserRole.DEV, UserRole.ADMIN] } },
         orderBy: { createdAt: "asc" },
      })) ??
      (await prisma.user.findFirst({ orderBy: { createdAt: "asc" } })) ??
      (await prisma.user.create({
         data: {
            id: "seed-system-user",
            displayName: "System Seed",
            username: "system-seed",
            role: UserRole.DEV,
         },
      }))
   );
}

/**
 * Idempotently provisions one system feature flag. The empty `update` clause
 * preserves any rollout mode an operator has already configured.
 */
export async function upsertSystemFeatureFlag(
   prisma: PrismaClient,
   flag: SystemFeatureFlag,
   createdById?: string
) {
   const creatorId = createdById ?? (await resolveSystemSeedCreator(prisma)).id;

   return prisma.featureFlag.upsert({
      where: { key: flag.key },
      create: {
         key: flag.key,
         name: flag.name,
         description: flag.description,
         rolloutMode: RolloutMode.DISABLED,
         createdBy: creatorId,
      },
      update: {},
   });
}

export async function seedSystemFeatureFlags(prisma: PrismaClient) {
   const creator = await resolveSystemSeedCreator(prisma);
   const flags = [];

   for (const flag of SYSTEM_FEATURE_FLAGS) {
      flags.push(await upsertSystemFeatureFlag(prisma, flag, creator.id));
   }

   return flags;
}
