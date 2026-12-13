import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { Client } from "pg";

const webRoot = process.cwd();
const currentDir = path.join(webRoot, "e2e");
const repoRoot = path.resolve(webRoot, "../..");
const authDir = path.join(currentDir, ".auth");
const nextEnvPath = path.join(webRoot, "next-env.d.ts");
const nextEnvBackupPath = path.join(authDir, "next-env.backup");

const DEFAULT_DATABASE_URL =
   "postgresql://postgres:postgres@localhost:5433/holdmetoit_e2e";

const databaseUrl =
   process.env.E2E_DATABASE_URL?.trim() ||
   process.env.DATABASE_URL?.trim() ||
   DEFAULT_DATABASE_URL;
// The disposable database must be the same target for the guard and the
// schema reset. Never let a separate DIRECT_URL bypass the E2E check.
const directUrl = databaseUrl;

process.env.DATABASE_URL = databaseUrl;
process.env.DIRECT_URL = directUrl;

const baseUrl =
   process.env.E2E_BASE_URL?.trim() ||
   process.env.AUTH_URL?.trim() ||
   "http://127.0.0.1:3100";
const cookieDomain = new URL(baseUrl).hostname;

function databaseNameFromUrl(url: string): string {
   const parsed = new URL(url);
   const name = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
   if (!name) {
      throw new Error(`E2E database URL has no database name: ${url}`);
   }
   return name;
}

function assertE2eDatabase(): string {
   const name = databaseNameFromUrl(databaseUrl);
   if (!/e2e/i.test(name) && process.env.E2E_ALLOW_NON_EPHEMERAL !== "1") {
      throw new Error(
         `Refusing to reset database "${name}". Use a database name containing "e2e" or set E2E_ALLOW_NON_EPHEMERAL=1.`
      );
   }
   return name;
}

async function ensureDatabase(name: string): Promise<void> {
   const maintenanceDatabases = ["postgres", "template1", name];
   let lastError: unknown;

   for (const maintenanceDatabase of maintenanceDatabases) {
      const maintenanceUrl = new URL(databaseUrl);
      maintenanceUrl.pathname = `/${maintenanceDatabase}`;
      const client = new Client({
         connectionString: maintenanceUrl.toString(),
      });

      try {
         await client.connect();
         const existing = await client.query(
            "SELECT 1 FROM pg_database WHERE datname = $1",
            [name]
         );
         if (existing.rowCount === 0) {
            const quoted = `"${name.replace(/"/g, '""')}"`;
            await client.query(`CREATE DATABASE ${quoted}`);
            console.log(`[e2e] created database ${name}`);
         }
         await client.end();
         return;
      } catch (error) {
         lastError = error;
         await client.end().catch(() => undefined);
         if (
            typeof error === "object" &&
            error !== null &&
            "code" in error &&
            (error as { code?: string }).code === "3D000"
         ) {
            continue;
         }
         throw error;
      }
   }

   throw lastError;
}

function applySchema(): void {
   const databaseDir = path.join(repoRoot, "packages/database");
   const npx = process.platform === "win32" ? "npx.cmd" : "npx";

   // The database is force-reset below, so any Next data-cache entry from a
   // previous run references rows that no longer exist. `getUserCategorizedTasks`
   // is wrapped in `unstable_cache` (300s), so a stale entry would serve deleted
   // rows and silently invalidate task seeding assertions.
   // Next.js 16 dev server writes its cache under `.next-e2e/dev/cache`.
   for (const cacheDir of [
      path.join(webRoot, ".next-e2e", "cache"),
      path.join(webRoot, ".next-e2e", "dev", "cache"),
   ]) {
      fs.rmSync(cacheDir, {
         recursive: true,
         force: true,
      });
   }

   // The repository's migration history contains a legacy migration that
   // cannot run on a fresh database. The E2E database is disposable, so push
   // the current schema directly instead of replaying migrations.
   execFileSync(
      npx,
      ["prisma", "db", "push", "--force-reset", "--accept-data-loss"],
      {
         cwd: databaseDir,
         env: {
            ...process.env,
            DATABASE_URL: databaseUrl,
            DIRECT_URL: directUrl,
         },
         stdio: "inherit",
      }
   );
}

async function applyCheckConstraints(): Promise<void> {
   // CHECK constraints are not expressible in the Prisma schema.
   const client = new Client({ connectionString: databaseUrl });
   await client.connect();
   try {
      await client.query(`
         ALTER TABLE "PlatformFeedbackResponse"
         ADD CONSTRAINT "PlatformFeedbackResponse_submitted_clears_dismissed"
         CHECK ("submittedAt" IS NULL OR "dismissedAt" IS NULL);
      `);
      await client.query(`
         ALTER TABLE "PlatformFeedbackAnswer"
         ADD CONSTRAINT "PlatformFeedbackAnswer_value_xor_option"
         CHECK (("optionId" IS NULL) <> ("value" IS NULL));
      `);
      await client.query(`
         ALTER TABLE "PlatformFeedbackResponse"
         ADD CONSTRAINT "PlatformFeedbackResponse_scopeKey_check"
         CHECK (
            ("challengeId" IS NULL AND "scopeKey" = 'PLATFORM')
            OR ("challengeId" IS NOT NULL AND "scopeKey" = "challengeId")
         );
      `);
   } finally {
      await client.end();
   }
}

interface NextEnvBackup {
   exists: boolean;
   content: string | null;
}

function backupNextEnv(): void {
   fs.mkdirSync(authDir, { recursive: true });
   const backup: NextEnvBackup = fs.existsSync(nextEnvPath)
      ? {
           exists: true,
           // Next rewrites the generated imports to the active distDir. If a
           // previous run left `.next-e2e` in place, backing that up verbatim
           // would make every teardown restore the polluted file. Normalize
           // back to the checked-in `.next` reference instead.
           content: fs
              .readFileSync(nextEnvPath, "utf8")
              .replaceAll(".next-e2e/dev/types/", ".next/types/"),
        }
      : { exists: false, content: null };
   fs.writeFileSync(nextEnvBackupPath, JSON.stringify(backup, null, 2));
}

interface SeedUser {
   id: string;
   role: "DEV" | "ADMIN" | "PARTICIPANT";
   username: string;
   displayName: string;
}

const seedUsers: SeedUser[] = [
   {
      id: "e2e-admin",
      role: "ADMIN",
      username: "e2e_host",
      displayName: "E2E Host",
   },
   {
      id: "e2e-dev",
      role: "DEV",
      username: "e2e_dev",
      displayName: "E2E Developer",
   },
   {
      id: "e2e-participant-1",
      role: "PARTICIPANT",
      username: "e2e_one",
      displayName: "E2E Participant One",
   },
   {
      id: "e2e-participant-2",
      role: "PARTICIPANT",
      username: "e2e_two",
      displayName: "E2E Participant Two",
   },
   {
      id: "e2e-participant-3",
      role: "PARTICIPANT",
      username: "e2e_three",
      displayName: "E2E Participant Three",
   },
   {
      // Reserved for specs that seed tasks: `getUserCategorizedTasks` is
      // `unstable_cache`d per user for 300s, so a participant loaded by another
      // spec would serve that stale list instead of the freshly seeded rows.
      id: "e2e-participant-4",
      role: "PARTICIPANT",
      username: "e2e_four",
      displayName: "E2E Participant Four",
   },
];

interface SessionSeed {
   token: string;
   expires: Date;
}

function storageState(session: SessionSeed) {
   return {
      cookies: [
         {
            name: "authjs.session-token",
            value: session.token,
            domain: cookieDomain,
            path: "/",
            expires: Math.floor(session.expires.getTime() / 1000),
            httpOnly: true,
            secure: false,
            sameSite: "Lax" as const,
         },
      ],
      origins: [],
   };
}

async function seed(): Promise<void> {
   const { prisma } = await import("@holdmetoit/database");

   try {
      const admin = await prisma.user.upsert({
         where: { id: "e2e-admin" },
         update: {
            role: "ADMIN",
            username: "e2e_host",
            displayName: "E2E Host",
            discordId: null,
         },
         create: {
            id: "e2e-admin",
            role: "ADMIN",
            username: "e2e_host",
            displayName: "E2E Host",
            discordId: null,
         },
      });

      for (const user of seedUsers.slice(1)) {
         await prisma.user.upsert({
            where: { id: user.id },
            update: {
               role: user.role,
               username: user.username,
               displayName: user.displayName,
               discordId: null,
            },
            create: {
               id: user.id,
               role: user.role,
               username: user.username,
               displayName: user.displayName,
               discordId: null,
            },
         });
      }

      await prisma.platformFeedbackForm.deleteMany({});
      await prisma.featureFlag.upsert({
         where: { key: "platform_form" },
         update: {
            rolloutMode: "GLOBAL",
            isDeleted: false,
            deletedAt: null,
            createdBy: admin.id,
         },
         create: {
            key: "platform_form",
            name: "Platform Feedback Forms",
            description:
               "Gates the admin feedback builder, the user feedback popup, and response collection.",
            rolloutMode: "GLOBAL",
            createdBy: admin.id,
         },
      });
      await prisma.featureFlag.upsert({
         where: { key: "study_logs_v2" },
         update: {
            rolloutMode: "DISABLED",
            isDeleted: false,
            deletedAt: null,
            createdBy: admin.id,
         },
         create: {
            key: "study_logs_v2",
            name: "Study Logs V2 (Session Anchor)",
            description:
               "Experimental DB-efficient session-anchor study tracking into DailyStudyLogV2 alongside legacy DailyStudyLog ingestion (GH #312).",
            rolloutMode: "DISABLED",
            createdBy: admin.id,
         },
      });

      const userIds = seedUsers.map((user) => user.id);
      await prisma.session.deleteMany({
         where: { userId: { in: userIds } },
      });

      const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      const sessions: SessionSeed[] = [];
      for (const user of seedUsers) {
         const session = await prisma.session.create({
            data: {
               userId: user.id,
               sessionToken: `e2e-${randomUUID()}`,
               expires,
            },
         });
         sessions.push({
            token: session.sessionToken,
            expires: session.expires,
         });
      }

      fs.mkdirSync(authDir, { recursive: true });
      const stateFiles: Array<[string, number]> = [
         ["admin.json", 0],
         ["dev.json", 1],
         ["participant-1.json", 2],
         ["participant-2.json", 3],
         ["participant-3.json", 4],
         ["participant-4.json", 5],
      ];
      for (const [fileName, index] of stateFiles) {
         fs.writeFileSync(
            path.join(authDir, fileName),
            JSON.stringify(storageState(sessions[index]), null, 2)
         );
      }

      console.log(
         `[e2e] seeded ${seedUsers.length} users and ${sessions.length} sessions`
      );
   } finally {
      await prisma.$disconnect();
   }
}

async function main(): Promise<void> {
   const name = assertE2eDatabase();
   backupNextEnv();
   await ensureDatabase(name);
   applySchema();
   await applyCheckConstraints();
   await seed();
}

main().catch((error) => {
   console.error("[e2e] prepare failed:", error);
   process.exitCode = 1;
});
