import type { Prisma } from "@prisma/client";
import { prisma } from "@/core/db";
import { getEffectiveYptSettings } from "@/features/ypt-settings/data/ypt-settings.repository";
import {
   communitySchema,
   parseConfig,
   parseFacts,
} from "../api/edition.schemas";
import { attachPeerPortraits } from "./peer-portraits";
import { visibleCommunity } from "../domain/community-facts";
import {
   displayFacts,
   validPeerEvidence,
   type ReadResult,
   type StoryPayload,
   type YearEntry,
} from "../domain/replay";
import type { WrappedPromotionEntry } from "../domain/annual.types";

const metadata = {
   year: true,
   revision: true,
   coverageStart: true,
   through: true,
   releaseAt: true,
   homeUntil: true,
   zone: true,
   dailyCapSeconds: true,
   rulesVersion: true,
   templateVersion: true,
} satisfies Prisma.YearlyWrappedEditionSelect;
type Metadata = Prisma.YearlyWrappedEditionGetPayload<{
   select: typeof metadata;
}>;
function configOf(row: Metadata) {
   return parseConfig({
      year: row.year,
      zone: row.zone,
      coverageStart: row.coverageStart.toISOString().slice(0, 10),
      through: row.through.toISOString().slice(0, 10),
      releaseAt: row.releaseAt.toISOString(),
      homeUntilExclusive: row.homeUntil.toISOString(),
      dailyCapSeconds: row.dailyCapSeconds,
      rulesVersion: row.rulesVersion,
      templateVersion: row.templateVersion,
   });
}
const PUBLISHED_EDITION = {
   state: "PUBLISHED",
   rulesVersion: 1,
   templateVersion: 1,
} as const;

// Runtime admin override for the yearly Wrapped disclosure instant. A null
// value (or a settings lookup failure) falls back to the edition's own schedule.
async function readDisclosureOverride(): Promise<Date | null> {
   try {
      const { wrappedDisclosureAt } = await getEffectiveYptSettings();
      if (!wrappedDisclosureAt) return null;
      const at = new Date(wrappedDisclosureAt);
      return Number.isFinite(at.getTime()) ? at : null;
   } catch {
      return null;
   }
}

// hidden=true means a global disclosure override is set but still in the future.
// Otherwise `where` carries the edition state/time fragment to AND into the query.
async function releaseGate(
   now: Date
): Promise<
   | { hidden: true }
   | { hidden: false; where: Prisma.YearlyWrappedEditionWhereInput }
> {
   const override = await readDisclosureOverride();
   if (override) {
      if (now.getTime() < override.getTime()) return { hidden: true };
      // The override instant has arrived and is authoritative: do not constrain
      // the row-level releaseAt so an admin can also advance a reveal.
      return { hidden: false, where: { ...PUBLISHED_EDITION } };
   }
   return {
      hidden: false,
      where: { ...PUBLISHED_EDITION, releaseAt: { lte: now } },
   };
}

export async function listYears(
   userId: string,
   now: Date
): Promise<ReadResult<YearEntry[]>> {
   const gate = await releaseGate(now);
   if (gate.hidden) return { kind: "empty" };
   const rows = await prisma.yearlyWrappedEdition.findMany({
      where: { ...gate.where, snapshots: { some: { userId } } },
      select: metadata,
      orderBy: { year: "desc" },
   });
   const years = rows.flatMap((row) => {
      const config = configOf(row);
      return config
         ? [{ year: row.year, revision: row.revision, through: config.through }]
         : [];
   });
   return years.length ? { kind: "ready", data: years } : { kind: "empty" };
}

type Peer = { peerId: string | null; sharedEventKeys: string[] };
async function partnerCards(
   tx: Prisma.TransactionClient,
   userId: string,
   peers: Peer[]
) {
   const ids = peers.flatMap((p) => (p.peerId ? [p.peerId] : []));
   const rosters = ids.length
      ? await tx.challengeParticipant.findMany({
           where: {
              userId: { in: ids },
              isWithdrawn: false,
              challengeId: { in: peers.flatMap((p) => p.sharedEventKeys) },
              challenge: {
                 isDeleted: false,
                 resultsLockedAt: { not: null },
                 format: { not: "SOLOS" },
              },
              team: {
                 isDeleted: false,
              },
           },
           select: {
              challengeId: true,
              userId: true,
              team: {
                 select: {
                    challengeId: true,
                    participants: {
                       where: { userId, isWithdrawn: false },
                       select: { challengeId: true },
                    },
                 },
              },
              user: {
                 select: { displayName: true, username: true, image: true },
              },
           },
        })
      : [];
   const visible = new Map<
      string,
      Map<string, { name: string; avatar?: string }>
   >();
   for (const row of rosters) {
      const name = row.user.displayName?.trim() || row.user.username?.trim();
      if (
         !name ||
         row.team?.challengeId !== row.challengeId ||
         !row.team.participants.some((p) => p.challengeId === row.challengeId)
      )
         continue;
      const map = visible.get(row.userId) ?? new Map();
      map.set(row.challengeId, { name, avatar: row.user.image ?? undefined });
      visible.set(row.userId, map);
   }
   return peers.map(({ peerId, sharedEventKeys: keys }) => {
      const roster = peerId ? visible.get(peerId) : undefined;
      const profile =
         roster && keys.every((k) => roster.has(k))
            ? roster.get(keys[0])
            : undefined;
      return { sharedCount: keys.length, ...profile };
   });
}

export async function readStory(
   userId: string,
   year: number,
   now: Date
): Promise<ReadResult<StoryPayload>> {
   const gate = await releaseGate(now);
   if (gate.hidden) return { kind: "unavailable" } as const;
   const result = await prisma.$transaction(
      async (tx) => {
         const row = await tx.yearlyWrappedSnapshot.findFirst({
            where: { userId, edition: { year, ...gate.where } },
            select: {
               facts: true,
               edition: {
                  select: { ...metadata, community: true, expectedCount: true },
               },
               user: {
                  select: {
                     displayName: true,
                     username: true,
                     name: true,
                     image: true,
                  },
               },
               peers: {
                  orderBy: { position: "asc" },
                  select: {
                     position: true,
                     peerId: true,
                     sharedEventKeys: true,
                  },
               },
            },
         });
         if (!row) return { kind: "unavailable" } as const;
         const edition = configOf(row.edition);
         const community = communitySchema.safeParse(row.edition.community);
         const facts = edition && parseFacts(row.facts, edition);
         if (
            !edition ||
            !facts ||
            !community.success ||
            community.data.activeMembers !== row.edition.expectedCount ||
            (facts.badge &&
               (community.data.activeMembers < 3
                  ? facts.badge.recipients !== null
                  : !facts.badge.recipients ||
                    facts.badge.recipients > community.data.activeMembers)) ||
            community.data.totalSeconds < facts.totalSeconds ||
            row.peers.some(({ peerId }) => peerId === userId) ||
            !validPeerEvidence(facts, row.peers)
         )
            return { kind: "unavailable" } as const;
         const partners = await partnerCards(tx, userId, row.peers);
         return {
            kind: "ready",
            data: {
               edition,
               revision: row.edition.revision,
               community: visibleCommunity(community.data),
               ownerName:
                  row.user.displayName ||
                  row.user.name ||
                  row.user.username ||
                  "Scholar",
               ownerImage: row.user.image,
               facts: displayFacts(facts, partners),
            },
         } as const;
      },
      { isolationLevel: "RepeatableRead" }
   );
   if (result.kind === "ready")
      await attachPeerPortraits(result.data.facts.partners);
   return result;
}

async function promotionStatus(
   client: Prisma.TransactionClient,
   userId: string,
   now: Date,
   year?: number
): Promise<WrappedPromotionEntry | null> {
   const override = await readDisclosureOverride();
   const rows = await client.yearlyWrappedEdition.findMany({
      where: {
         ...PUBLISHED_EDITION,
         year,
         homeUntil: { gt: now },
         snapshots: { some: { userId } },
      },
      select: metadata,
      orderBy: { year: "desc" },
   });
   for (const row of rows) {
      if (!configOf(row)) continue;
      // Home promotion (no explicit year) skips years the owner dismissed.
      // The dismiss action passes a year and intentionally bypasses this.
      if (year === undefined) {
         const dismissed = await client.yearlyWrappedDismissal.findUnique({
            where: { userId_year: { userId, year: row.year } },
            select: { year: true },
         });
         if (dismissed) continue;
      }
      const effective = override ?? row.releaseAt;
      const unlocksAt = effective.toISOString();
      const locked = now.getTime() < effective.getTime();
      return { year: row.year, locked, unlocksAt };
   }
   return null;
}

// Released-only year for the existing promotion contract and lifecycle tests.
export function promotionYear(userId: string, now: Date) {
   return promotionStatus(prisma, userId, now).then((status) =>
      status && !status.locked ? status.year : null
   );
}

// Full home entry (includes the locked countdown state) for the UI.
export function promotionEntry(userId: string, now: Date) {
   return promotionStatus(prisma, userId, now);
}
export function dismissPromotion(
   userId: string,
   year: number,
   now: Date
): Promise<ReadResult<true>> {
   return prisma.$transaction(async (tx) => {
      const status = await promotionStatus(tx, userId, now, year);
      if (!status || status.locked) return { kind: "unavailable" } as const;
      await tx.yearlyWrappedDismissal.upsert({
         where: { userId_year: { userId, year } },
         create: { userId, year, dismissedAt: now },
         update: {},
      });
      return { kind: "ready", data: true } as const;
   });
}
