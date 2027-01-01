import { prisma } from "@/core/db";

/**
 * Checks if two users have an accepted mutual friendship (#145).
 * Direction does not matter: either user may have sent the original request.
 */
export async function checkAreAcceptedFriends(
   userId1?: string | null,
   userId2?: string | null
): Promise<boolean> {
   if (!userId1 || !userId2 || userId1 === userId2) {
      return false;
   }

   const friendship = await prisma.friendship.findFirst({
      where: {
         status: "ACCEPTED",
         OR: [
            { senderId: userId1, receiverId: userId2 },
            { senderId: userId2, receiverId: userId1 },
         ],
      },
      select: { id: true },
   });

   return friendship !== null;
}
