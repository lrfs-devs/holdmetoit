import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createPrismaClient } from "@holdmetoit/database/client";
import {
   SYSTEM_FEATURE_FLAGS,
   upsertSystemFeatureFlag,
} from "../../../../../packages/database/prisma/seed-feature-flags";
import { FEATURE_FLAG_KEYS } from "@/features/feature-flags/domain/feature-flag-keys";
import { writeEdition, type WriteOptions } from "./edition-builder";
import { syntheticReport, storyFixture } from "../test/edition-fixtures";
import { ownerProfile } from "../test/fixtures";
import {
   getMyWrapped,
   refreshMyWrappedForExport,
   dismissMyWrappedPromotion,
   listMyWrappedYears,
} from "../api/edition.actions";
import { myWrappedPromotionYear } from "../api/access";
import type { PrismaClient } from "@prisma/client";

const { auth } = vi.hoisted(() => ({ auth: vi.fn() }));
vi.mock("@/core/auth", () => ({ auth }));
vi.mock("@/core/db", () => ({
   get prisma() {
      return db;
   },
}));
let db: PrismaClient;
const url = process.env.WRAPPED_TEST_URL;
const flag = SYSTEM_FEATURE_FLAGS.find(
   (f) => f.key === FEATURE_FLAG_KEYS.yearlyWrapped
)!;
const report = syntheticReport();
const options = {
   actorId: "operator",
   year: 2026,
   revision: 1,
   sourceRef: report.source.sourceId,
   expectedSeconds: report.community.totalSeconds,
   expectedCount: 3,
   batchSize: 1,
};
const run = (mode: WriteOptions["mode"], changes: Partial<WriteOptions> = {}) =>
   writeEdition(db, report, { ...options, mode, ...changes });
const unavailable = { kind: "unavailable" };
const signIn = (id: string, role = "PARTICIPANT") =>
   auth.mockResolvedValue({ user: { id, role } });
const launch = new Date("2026-12-24T00:00:00.000Z");
const expiry = new Date(report.config.homeUntilExclusive);
const published = { year: 2026, state: "PUBLISHED" } as const;
const first = { year_revision: { year: 2026, revision: 1 } };
let disposable = false;

// Only an explicitly selected, empty loopback test database is accepted.
// The steps exercise one edition lifecycle in order, including real transaction failures.
describe.skipIf(!url)("PostgreSQL yearly edition lifecycle", () => {
   beforeAll(async () => {
      const target = new URL(url!);
      if (
         !["127.0.0.1", "localhost"].includes(target.hostname) ||
         target.pathname !== "/wrapped_phase2_test" ||
         target.search ||
         target.hash
      )
         throw new Error("Expected isolated wrapped_phase2_test database");
      db = createPrismaClient(url, { silent: true });
      if (
         (await db.user.count()) ||
         (await db.yearlyWrappedEdition.count()) ||
         (await db.challenge.count()) ||
         (await db.auditLog.count())
      )
         throw new Error("Expected empty test database");
      disposable = true;
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(launch);
      signIn("A");
      await db.user.createMany({
         data: [
            { id: "operator", role: "DEV", username: "operator" },
            { id: "host", role: "ADMIN" },
            { id: "A", ...ownerProfile },
            { id: "B", displayName: "Sky" },
            { id: "D" },
         ],
      });
      for (const id of ["one", "two"]) {
         await db.challenge.create({
            data: {
               id,
               hostId: "host",
               format: "TEAM_VS_TEAM",
               title: "Live",
               startAt: new Date("2026-12-08"),
               endAt: new Date("2026-12-11"),
               resultsLockedAt: new Date("2026-12-11T16:00Z"),
               teams: { create: { id: "team-" + id, name: "team" } },
            },
         });
         await db.challengeParticipant.createMany({
            data: ["A", "B"].map((userId) => ({
               challengeId: id,
               teamId: "team-" + id,
               userId,
            })),
         });
      }
   });
   afterAll(async () => {
      vi.useRealTimers();
      if (disposable) {
         await db.yearlyWrappedEdition.deleteMany({
            where: { year: { in: [2026, 2027] } },
         });
         await db.featureFlag.deleteMany({ where: { key: flag.key } });
         await db.challenge.deleteMany({
            where: { id: { in: ["one", "two"] } },
         });
         await db.auditLog.deleteMany({
            where: { targetEntityType: "YEARLY_WRAPPED_EDITION" },
         });
         await db.user.deleteMany({
            where: { id: { in: ["A", "B", "C", "D", "host", "operator"] } },
         });
      }
      await db?.$disconnect();
   });
   it("seeds disabled and preserves operator rollout", async () => {
      expect(
         (await upsertSystemFeatureFlag(db, flag, "operator")).rolloutMode
      ).toBe("DISABLED");
      expect(await listMyWrappedYears()).toEqual(unavailable);
      await db.featureFlag.update({
         where: { key: flag.key },
         data: { rolloutMode: "GLOBAL" },
      });
      expect(
         (await upsertSystemFeatureFlag(db, flag, "operator")).rolloutMode
      ).toBe("GLOBAL");
   });
   it("keeps committed batches invisible on a missing owner and retries idempotently", async () => {
      await expect(run("generate", { actorId: "host" })).rejects.toThrow();
      await expect(run("generate", { expectedSeconds: 1 })).rejects.toThrow();
      await expect(run("generate")).rejects.toThrow();
      expect(await db.yearlyWrappedSnapshot.count()).toBe(2);
      expect(await getMyWrapped(2026)).toEqual(unavailable);
      expect(await listMyWrappedYears()).toEqual({ kind: "empty" });
      await expect(run("validate")).rejects.toThrow();
      await db.user.create({ data: { id: "C" } });
      await run("generate");
      await run("generate", { batchSize: 3 });
      expect(
         await db.yearlyWrappedEdition.findUniqueOrThrow({
            where: first,
            select: { releaseAt: true, state: true },
         })
      ).toEqual({ releaseAt: launch, state: "DRAFT" });
      expect(await db.yearlyWrappedSnapshot.count()).toBe(3);
      expect(await db.yearlyWrappedPeer.count()).toBe(2);
      await expect(run("publish")).rejects.toThrow();
      await expect(
         run("generate", { sourceRef: "replacement" })
      ).rejects.toThrow();
      const changed = syntheticReport();
      changed.members.get("A")!.events[0].title = "changed source";
      await expect(
         writeEdition(db, changed, { ...options, mode: "generate" })
      ).rejects.toThrow();
   });
   it("compares exact keys and payloads, including on final publish", async () => {
      await db.yearlyWrappedSnapshot.updateMany({
         where: { userId: "C" },
         data: { userId: "D" },
      });
      await expect(run("validate")).rejects.toThrow();
      await db.yearlyWrappedSnapshot.updateMany({
         where: { userId: "D" },
         data: { userId: "C" },
      });
      await run("validate");
      expect(await getMyWrapped(2026)).toEqual(unavailable);
      const row = await db.yearlyWrappedSnapshot.findFirstOrThrow({
         where: { userId: "A" },
      });
      await db.yearlyWrappedSnapshot.updateMany({
         where: { userId: "A" },
         data: { facts: {} },
      });
      await expect(run("publish")).rejects.toThrow();
      await db.yearlyWrappedSnapshot.updateMany({
         where: { userId: "A" },
         data: { facts: row.facts! },
      });
      const attempts = await Promise.allSettled([
         run("publish"),
         run("publish"),
      ]);
      expect(attempts.filter((a) => a.status === "fulfilled")).toHaveLength(1);
      expect(await db.yearlyWrappedEdition.count({ where: published })).toBe(1);
   });
   it("gates release, owner, export, host and administrative access", async () => {
      for (const instant of [
         new Date("2026-12-23T18:30:00Z"),
         new Date("2026-12-23T23:59:59Z"),
         new Date(launch.getTime() - 1),
      ]) {
         vi.setSystemTime(instant);
         expect(await listMyWrappedYears()).toEqual({ kind: "empty" });
         expect(await getMyWrapped(2026)).toEqual(unavailable);
         expect(await refreshMyWrappedForExport(2026)).toEqual(unavailable);
         expect(await myWrappedPromotionYear()).toBeNull();
         expect(await dismissMyWrappedPromotion(2026)).toEqual(unavailable);
      }
      vi.setSystemTime(launch);
      expect(await getMyWrapped(2026)).toEqual(storyFixture("full"));
      expect(await refreshMyWrappedForExport(2026)).toEqual(
         storyFixture("full")
      );
      const image = "https://cdn.discordapp.com/avatars/123/abc.png";
      await db.user.update({ where: { id: "A" }, data: { image } });
      try {
         const replay = await getMyWrapped(2026);
         expect(replay).toMatchObject({
            kind: "ready",
            data: { ownerImage: image },
         });
         const row = await db.yearlyWrappedSnapshot.findFirstOrThrow({
            where: { userId: "A" },
         });
         expect(JSON.stringify(row.facts)).not.toContain(image);
      } finally {
         await db.user.update({ where: { id: "A" }, data: { image: null } });
      }
      for (const [id, role] of [
         ["host", "ADMIN"],
         ["operator", "DEV"],
         ["D", "PARTICIPANT"],
      ]) {
         signIn(id, role);
         expect(await getMyWrapped(2026)).toEqual(unavailable);
         expect(await listMyWrappedYears()).toEqual({ kind: "empty" });
         expect(await dismissMyWrappedPromotion(2026)).toEqual(unavailable);
      }
      signIn("B");
      expect(await listMyWrappedYears("A")).toEqual(unavailable);
      expect(await getMyWrapped(2026, "A")).toEqual(unavailable);
      expect(await refreshMyWrappedForExport(2026, "A")).toEqual(unavailable);
      expect(await dismissMyWrappedPromotion(2026, "A")).toEqual(unavailable);
      const other = await getMyWrapped(2026);
      expect(other).toMatchObject({
         kind: "ready",
         data: {
            ownerName: "Sky",
            facts: {
               totalSeconds: 14400,
               badge: {
                  version: 2,
                  primary: "Pathfinder",
                  secondary: [],
                  recipients: 1,
               },
            },
         },
      });
      signIn("A");
      expect(await myWrappedPromotionYear()).toBe(2026);
      for (let i = 0; i < 2; i++)
         expect(await dismissMyWrappedPromotion(2026)).toEqual({
            kind: "ready",
            data: true,
         });
      expect(await myWrappedPromotionYear()).toBeNull();
      expect(await db.yearlyWrappedDismissal.count()).toBe(1);
   });
   it("enforces expiry and rechecks each shared roster on read and export", async () => {
      signIn("B");
      vi.setSystemTime(expiry.getTime() - 1);
      expect(await myWrappedPromotionYear()).toBe(2026);
      vi.setSystemTime(expiry);
      expect(await myWrappedPromotionYear()).toBeNull();
      expect(await dismissMyWrappedPromotion(2026)).toEqual(unavailable);
      signIn("A");
      const where = { challengeId_userId: { challengeId: "one", userId: "B" } };
      await db.challengeParticipant.update({
         where,
         data: { isWithdrawn: true },
      });
      expect(await refreshMyWrappedForExport(2026)).toEqual(
         storyFixture("anonymous")
      );
      await db.challengeParticipant.update({
         where,
         data: { isWithdrawn: false },
      });
      await db.team.update({
         where: { id: "team-one" },
         data: { isDeleted: true },
      });
      expect(await getMyWrapped(2026)).toEqual(storyFixture("anonymous"));
      await db.team.update({
         where: { id: "team-one" },
         data: { isDeleted: false },
      });
      expect(await getMyWrapped(2026)).toEqual(storyFixture("full"));
   });
   it("keeps the prior release on rollback, requires a reason, and switches atomically", async () => {
      vi.setSystemTime(launch);
      const correction = { revision: 2, reason: "Correct verified evidence" };
      await run("generate", correction);
      await run("validate", correction);
      await expect(run("publish", { revision: 2 })).rejects.toThrow();
      await expect(
         db.yearlyWrappedEdition.update({
            where: { year_revision: { year: 2026, revision: 2 } },
            data: { state: "PUBLISHED", publishedAt: launch },
         })
      ).rejects.toMatchObject({ code: "P2002" });
      // Force a database failure after retiring revision 1, before publication commits.
      await db.$executeRaw`ALTER TABLE "YearlyWrappedEdition" ADD CONSTRAINT "test_rollback" CHECK ("revision" <> 2 OR "state" <> 'PUBLISHED')`;
      try {
         await expect(run("publish", correction)).rejects.toThrow();
         expect(await getMyWrapped(2026)).toEqual(storyFixture("full"));
      } finally {
         await db.$executeRaw`ALTER TABLE "YearlyWrappedEdition" DROP CONSTRAINT "test_rollback"`;
      }
      const [, ...reads] = await Promise.all([
         run("publish", correction),
         ...Array.from({ length: 6 }, () => getMyWrapped(2026)),
      ]);
      for (const r of reads) expect(r.kind).toBe("ready");
      expect(await myWrappedPromotionYear()).toBeNull();
      expect(await refreshMyWrappedForExport(2026)).toMatchObject({
         kind: "ready",
         data: { revision: 2 },
      });
      expect(
         (await db.yearlyWrappedEdition.findUniqueOrThrow({ where: first }))
            .state
      ).toBe("SUPERSEDED");
      expect(
         await db.auditLog.count({
            where: {
               actionType: "YEARLY_WRAPPED_PUBLISH",
               auditReason: correction.reason,
            },
         })
      ).toBe(2);
      expect(await db.yearlyWrappedEdition.count({ where: published })).toBe(1);
   });
   it("refuses unknown templates and malformed stored payloads", async () => {
      const where = { year_revision: { year: 2026, revision: 2 } };
      const edition = await db.yearlyWrappedEdition.update({
         where,
         data: { templateVersion: 2 },
      });
      expect(await getMyWrapped(2026)).toEqual(unavailable);
      expect(await listMyWrappedYears()).toEqual({ kind: "empty" });
      await db.yearlyWrappedEdition.update({
         where,
         data: { templateVersion: 1 },
      });
      const key = { editionId_userId: { editionId: edition.id, userId: "A" } };
      const row = await db.yearlyWrappedSnapshot.findUniqueOrThrow({
         where: key,
      });
      await db.yearlyWrappedSnapshot.update({
         where: key,
         data: { facts: { secret: "bad" } },
      });
      expect(await getMyWrapped(2026)).toEqual(unavailable);
      await db.yearlyWrappedSnapshot.update({
         where: key,
         data: { facts: row.facts! },
      });
   });
   it("preserves 2026 after later live logs, a new year and account deletion", async () => {
      const participant = await db.challengeParticipant.findFirstOrThrow({
         where: { userId: "A" },
      });
      await db.dailyStudyLog.create({
         data: {
            participantId: participant.id,
            logDate: new Date("2026-12-08"),
            durationSeconds: 1,
         },
      });
      const short = storyFixture("sparse");
      if (short.kind !== "ready") throw new Error();
      const { partners, ...sparse } = short.data.facts;
      expect(partners).toEqual([]);
      const facts = JSON.parse(
         JSON.stringify(sparse).replaceAll("2026-", "2027-")
      );
      await db.yearlyWrappedEdition.create({
         data: {
            year: 2027,
            revision: 1,
            state: "PUBLISHED",
            publishedAt: new Date("2027-12-23"),
            sourceRef: "test",
            sourceDigest: "test",
            sourceAsOf: new Date("2027-12-12"),
            coverageStart: new Date("2027-01-01"),
            through: new Date("2027-12-11"),
            zone: "UTC",
            releaseAt: new Date("2027-12-24"),
            homeUntil: new Date("2028-01-07"),
            dailyCapSeconds: 50400,
            rulesVersion: 1,
            templateVersion: 1,
            community: { totalSeconds: 1020, activeMembers: 1 },
            expectedCount: 1,
            snapshots: { create: { userId: "A", facts } },
         },
      });
      vi.setSystemTime(new Date("2027-12-24"));
      expect(await listMyWrappedYears()).toEqual({
         kind: "ready",
         data: [
            { year: 2027, revision: 1, through: "2027-12-11" },
            { year: 2026, revision: 2, through: "2026-12-11" },
         ],
      });
      expect(await myWrappedPromotionYear()).toBe(2027);
      expect(await getMyWrapped(2027)).toMatchObject({
         kind: "ready",
         data: { community: null, facts: { totalSeconds: 1020 } },
      });
      expect(await getMyWrapped(2026)).toMatchObject({
         kind: "ready",
         data: {
            revision: 2,
            facts: { totalSeconds: report.members.get("A")!.totalSeconds },
         },
      });
      await db.user.delete({ where: { id: "B" } });
      expect(await db.yearlyWrappedPeer.count({ where: { peerId: "B" } })).toBe(
         0
      );
      expect(
         await db.yearlyWrappedSnapshot.count({ where: { userId: "B" } })
      ).toBe(0);
      expect(await getMyWrapped(2026)).toMatchObject({
         data: { facts: { partners: [{ sharedCount: 2, buddyDays: 3 }] } },
      });
      expect(
         await db.challengeParticipant.count({
            where: {
               OR: [{ isWrappedSeen: true }, { isFeedbackFilled: true }],
            },
         })
      ).toBe(0);
      await db.user.delete({ where: { id: "A" } });
      expect(await getMyWrapped(2026)).toEqual(unavailable);
      expect(await db.yearlyWrappedDismissal.count()).toBe(0);
   });
});
