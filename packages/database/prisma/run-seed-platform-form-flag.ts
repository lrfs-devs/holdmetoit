import { createPrismaClient, getDatabaseEnv } from "../src/index.js";

import {
   SYSTEM_FEATURE_FLAGS,
   upsertSystemFeatureFlag,
} from "./seed-feature-flags";

const FLAG_KEY = "platform_form";

const env = getDatabaseEnv();
const seedUrl = env.DIRECT_URL ?? env.DATABASE_URL;

if (!seedUrl) {
   throw new Error(
      "Cannot seed the platform_form flag: neither DIRECT_URL nor DATABASE_URL is set."
   );
}

const flag = SYSTEM_FEATURE_FLAGS.find(
   (candidate) => candidate.key === FLAG_KEY
);

if (!flag) {
   throw new Error(`System feature flag "${FLAG_KEY}" is not defined.`);
}

const prisma = createPrismaClient(seedUrl);

async function main() {
   const seeded = await upsertSystemFeatureFlag(prisma, flag);

   console.log(`- ${seeded.key}: ${seeded.rolloutMode}`);
}

main()
   .catch((error) => {
      console.error("platform_form feature flag seed failed:", error);
      process.exit(1);
   })
   .finally(async () => {
      await prisma.$disconnect();
   });
