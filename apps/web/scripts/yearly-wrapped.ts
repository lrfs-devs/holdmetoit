import { parseArgs } from "node:util";
import { createPrismaClient } from "@holdmetoit/database/client";
import {
   BACKUP_OBJECT,
   readAnnualSource,
} from "../features/yearly-wrapped/data/annual-source.repository";
import {
   dryRun,
   writeEdition,
} from "../features/yearly-wrapped/data/edition-builder";
import { CUTOFF_EXCLUSIVE } from "../features/yearly-wrapped/domain/edition";

async function run() {
   const { values } = parseArgs({
      options: {
         mode: { type: "string", default: "dry-run" },
         year: { type: "string" },
         revision: { type: "string" },
         source: { type: "string" },
         reason: { type: "string" },
         synthetic: { type: "boolean" },
      },
   });
   const { mode, source, reason } = values;
   const env = process.env;
   if (values.synthetic) {
      if (mode !== "dry-run") throw new Error();
      const { syntheticReport } =
         await import("../features/yearly-wrapped/test/edition-fixtures");
      return dryRun(syntheticReport());
   }
   if (
      mode !== "dry-run" &&
      mode !== "generate" &&
      mode !== "validate" &&
      mode !== "publish"
   )
      throw new Error();
   const year = Number(values.year),
      revision = Number(values.revision);
   const target = env.WRAPPED_TARGET_URL,
      actorId = env.WRAPPED_OPERATOR_ID;
   if (mode !== "dry-run") {
      if (
         year !== 2026 ||
         !Number.isSafeInteger(revision) ||
         revision < 1 ||
         source !== BACKUP_OBJECT ||
         !actorId ||
         !target ||
         target === env.WRAPPED_SNAPSHOT_URL ||
         env.NODE_ENV === "test" ||
         env.VITEST ||
         env.WRAPPED_TEST_URL ||
         env.WRAPPED_VERIFIED_CUTOFF !== CUTOFF_EXCLUSIVE
      )
         throw new Error();
      const url = new URL(target);
      if (
         !["postgres:", "postgresql:"].includes(url.protocol) ||
         !url.hostname ||
         url.pathname.length < 2 ||
         env.WRAPPED_CONFIRM_TARGET !== url.host + url.pathname
      )
         throw new Error();
   }
   const report = await readAnnualSource(env.WRAPPED_SNAPSHOT_URL ?? "", {
      sourceId: BACKUP_OBJECT,
      asOfExclusive: CUTOFF_EXCLUSIVE,
      backupStartedAt: env.WRAPPED_BACKUP_STARTED_AT ?? "",
      coverageStart: env.WRAPPED_COVERAGE_START ?? "",
      dailyCapSeconds: Number(env.WRAPPED_DAILY_CAP_SECONDS),
      weeklyTaskHistoryComplete: env.WRAPPED_VERIFIED_TASKS === "true",
   });
   if (mode === "dry-run") return dryRun(report);
   const db = createPrismaClient(target!, { silent: true });
   try {
      await writeEdition(db, report, {
         mode,
         year,
         revision,
         sourceRef: source!,
         actorId: actorId!,
         reason,
         expectedCount: Number(env.WRAPPED_EXPECTED_COUNT),
         expectedSeconds: Number(env.WRAPPED_EXPECTED_SECONDS),
      });
      return { mode, year, revision, owners: report.community.activeMembers };
   } finally {
      await db.$disconnect();
   }
}

run()
   .then((result) => console.log(JSON.stringify(result)))
   .catch(() => {
      console.error(
         "Yearly Wrapped operation failed. Check the mode, source evidence, target, operator, totals and revision state."
      );
      process.exitCode = 1;
   });
