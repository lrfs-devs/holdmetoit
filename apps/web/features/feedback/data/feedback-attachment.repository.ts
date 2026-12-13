import { prisma } from "@/core/db";

export async function isFeedbackAttachmentReferenced(
   path: string
): Promise<boolean> {
   const count = await prisma.feedbackAttachment.count({ where: { path } });
   return count > 0;
}

/** Returns which of the given storage paths are linked to submitted feedback. */
export async function findReferencedFeedbackAttachmentPaths(
   paths: readonly string[]
): Promise<Set<string>> {
   if (paths.length === 0) return new Set();
   const rows = await prisma.feedbackAttachment.findMany({
      where: { path: { in: [...paths] } },
      select: { path: true },
   });
   return new Set(rows.map((row) => row.path));
}
