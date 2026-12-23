import type { PrismaClient } from "@prisma/client";
import { createPrismaClient } from "./client.js";
import { getDatabaseEnv } from "./env.js";
export * from "./client.js";

const globalForPrisma = globalThis as unknown as {
   prisma: PrismaClient | undefined;
};

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (getDatabaseEnv().NODE_ENV !== "production") {
   globalForPrisma.prisma = prisma;
}

export type { PrismaClient };
export { getDatabaseEnv } from "./env.js";
export { buildCategoryTombstoneName } from "./category-tombstone.js";
