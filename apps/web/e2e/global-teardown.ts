import fs from "node:fs";
import path from "node:path";

const webRoot = path.resolve(__dirname, "..");
const nextEnvPath = path.join(webRoot, "next-env.d.ts");
const nextEnvBackupPath = path.join(__dirname, ".auth", "next-env.backup");

/**
 * Next rewrites next-env.d.ts to reference the active distDir. Restore the
 * pre-run file so an E2E run does not leave a generated-file diff.
 */
export default async function globalTeardown() {
   if (!fs.existsSync(nextEnvBackupPath)) {
      return;
   }

   fs.copyFileSync(nextEnvBackupPath, nextEnvPath);
}
