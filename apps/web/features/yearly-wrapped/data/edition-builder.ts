import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { Prisma, PrismaClient } from "@prisma/client";
import type { AuditEventType } from "@/features/audit/domain/audit-log";
import {
   parseConfig,
   parseFacts,
   peerSchema,
   communitySchema,
} from "../api/edition.schemas";
import { communityFacts } from "../domain/community-facts";
import { assignBadges } from "../domain/achievements";
import {
   byKey,
   CUTOFF_EXCLUSIVE,
   instant,
   requireInteger,
} from "../domain/edition";
import {
   BACKUP_OBJECT,
   type readAnnualSource,
} from "./annual-source.repository";

type Source = Awaited<ReturnType<typeof readAnnualSource>>;
type Tx = Prisma.TransactionClient;
export type WriteOptions = {
   mode: "generate" | "validate" | "publish";
   actorId: string;
   year: number;
   revision: number;
   sourceRef: string;
   reason?: string;
   expectedCount: number;
   expectedSeconds: number;
   batchSize?: number;
};

function check(valid: unknown): asserts valid {
   if (!valid) throw new Error("Edition verification failed");
}

function prepare(report: Source) {
   const { source, config, members, community } = report;
   check(
      parseConfig(config) &&
         config.year === 2026 &&
         source.editionId === "2026-v1" &&
         source.sourceId === BACKUP_OBJECT &&
         source.asOfExclusive === CUTOFF_EXCLUSIVE &&
         instant(source.backupStartedAt) >= instant(CUTOFF_EXCLUSIVE)
   );
   check(
      communitySchema.safeParse(community).success &&
         isDeepStrictEqual(communityFacts(members), community)
   );
   const entries = Array.from(members).sort(([a], [b]) => byKey(a, b));
   const assignments = assignBadges(members, config.dailyCapSeconds);
   const owners = entries
      .filter(([, f]) => f.totalSeconds > 0)
      .map(([userId, member]) => {
         const { partners, ...raw } = member;
         const badge = assignments.get(userId);
         check(badge);
         const facts = parseFacts({ ...raw, badge }, config);
         check(
            userId &&
               facts &&
               new Set(partners.map((p) => p.memberRef)).size ===
                  partners.length
         );
         const peers = partners.map((p, position) => {
            const { memberRef, sharedEventKeys } = peerSchema.parse(p);
            check(
               memberRef !== userId &&
                  members.has(memberRef) &&
                  new Set(sharedEventKeys).size === sharedEventKeys.length &&
                  sharedEventKeys.every((k) =>
                     facts.events.some(
                        (e) => e.key === k && e.result === "locked"
                     )
                  )
            );
            return { position, peerId: memberRef, sharedEventKeys };
         });
         return { userId, facts, peers };
      });
   check(owners.length === community.activeMembers);
   const { year, zone, rulesVersion, templateVersion, dailyCapSeconds } =
      config;
   const metadata = {
      year,
      zone,
      rulesVersion,
      templateVersion,
      dailyCapSeconds,
      community,
      expectedCount: owners.length,
      coverageStart: new Date(config.coverageStart),
      through: new Date(config.through),
      releaseAt: new Date(config.releaseAt),
      homeUntil: new Date(config.homeUntilExclusive),
      sourceRef: source.sourceId,
      sourceAsOf: new Date(source.backupStartedAt),
      sourceDigest: createHash("sha256")
         .update(JSON.stringify([source, config, entries]))
         .digest("hex"),
   };
   return { metadata, owners };
}

export function dryRun(report: Source) {
   const { metadata } = prepare(report);
   return { year: metadata.year, ...metadata.community };
}

type Prepared = ReturnType<typeof prepare>;
async function verifyRows(tx: Tx, editionId: string, prepared: Prepared) {
   const rows = await tx.yearlyWrappedSnapshot.findMany({
      where: { editionId },
      select: {
         userId: true,
         facts: true,
         peers: {
            orderBy: { position: "asc" },
            select: { position: true, peerId: true, sharedEventKeys: true },
         },
      },
   });
   // Compare the entire validated evidence including exact owner keys, not row counts alone.
   rows.sort((a, b) => byKey(a.userId, b.userId));
   check(isDeepStrictEqual(rows, prepared.owners));
}

export async function writeEdition(
   db: PrismaClient,
   report: Source,
   options: WriteOptions
) {
   const { year, revision, sourceRef, mode, actorId } = options;
   const batchSize = requireInteger(options.batchSize ?? 50, 1, 250);
   requireInteger(revision, 1, 2147483647);
   const actor = await db.user.findUnique({
      where: { id: actorId },
      select: { role: true, username: true, displayName: true, image: true },
   });
   check(actor?.role === "DEV");
   const where = { year_revision: { year, revision } };
   const actionTypes = {
      generate: "YEARLY_WRAPPED_GENERATE",
      validate: "YEARLY_WRAPPED_VALIDATE",
      publish: "YEARLY_WRAPPED_PUBLISH",
   } as const;
   async function audit(tx: Tx, result: "success" | "failed", count: number) {
      // Use only the operator-selected transaction. No app singleton or logger.
      await tx.auditLog.create({
         data: {
            actorDisplayName: actor?.displayName,
            actorImage: actor?.image,
            actorId,
            actorUsername: actor?.username || "DEV",
            actionType: actionTypes[mode] satisfies AuditEventType,
            targetEntityType: "YEARLY_WRAPPED_EDITION",
            targetEntityId: year + "-r" + revision,
            auditReason: options.reason?.trim() || null,
            newValue: { year, revision, count, result },
         },
      });
   }
   try {
      const prepared = prepare(report);
      const { metadata, owners } = prepared;
      check(
         year === metadata.year &&
            sourceRef === metadata.sourceRef &&
            options.expectedCount === owners.length &&
            options.expectedSeconds === metadata.community.totalSeconds
      );
      // Serialize writers for this year, including draft creation. Readers never wait on this lock.
      async function lockedEdition(tx: Tx) {
         await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(101, ${year}::int)`;
         const row = await tx.yearlyWrappedEdition.findUnique({ where });
         if (!row) {
            check(mode === "generate");
            return tx.yearlyWrappedEdition.create({
               data: { ...metadata, revision },
            });
         }
         const {
            id,
            revision: storedRevision,
            state,
            createdAt,
            publishedAt,
            ...stored
         } = row;
         check(isDeepStrictEqual(stored, metadata));
         return row;
      }
      if (mode === "generate") {
         for (let start = 0; start < owners.length; start += batchSize) {
            await db.$transaction(
               async (tx) => {
                  const edition = await lockedEdition(tx);
                  check(edition.state === "DRAFT");
                  for (const { userId, facts, peers } of owners.slice(
                     start,
                     start + batchSize
                  )) {
                     const editionId = edition.id;
                     await tx.yearlyWrappedSnapshot.upsert({
                        where: { editionId_userId: { userId, editionId } },
                        create: {
                           editionId,
                           userId,
                           facts,
                           peers: { create: peers },
                        },
                        update: {
                           facts,
                           peers: { deleteMany: {}, create: peers },
                        },
                     });
                  }
                  if (start + batchSize >= owners.length)
                     await audit(tx, "success", owners.length);
               },
               { timeout: 60000 }
            );
         }
         return;
      }
      await db.$transaction(
         async (tx) => {
            const edition = await lockedEdition(tx);
            check(
               edition.state === (mode === "validate" ? "DRAFT" : "VALIDATED")
            );
            await verifyRows(tx, edition.id, prepared);
            if (mode === "validate") {
               await tx.yearlyWrappedEdition.update({
                  where,
                  data: { state: "VALIDATED" },
               });
            } else {
               check(mode === "publish");
               const current = await tx.yearlyWrappedEdition.findFirst({
                  where: { year, state: "PUBLISHED" },
               });
               if (current) {
                  check(current.revision < revision && options.reason?.trim());
                  await tx.yearlyWrappedEdition.update({
                     where: { id: current.id },
                     data: { state: "SUPERSEDED" },
                  });
               }
               await tx.yearlyWrappedEdition.update({
                  where,
                  data: { state: "PUBLISHED", publishedAt: new Date() },
               });
            }
            await audit(tx, "success", owners.length);
         },
         { timeout: 60000 }
      );
   } catch (error) {
      // Failed mutations roll back with their audit. Log failure separately, without evidence or errors.
      try {
         await db.$transaction(async (tx) => {
            const count = await tx.yearlyWrappedSnapshot.count({
               where: { edition: { year, revision } },
            });
            await audit(tx, "failed", count);
         });
      } catch {
         // Never mask the write error or log private operator details.
      }
      throw error;
   }
}
