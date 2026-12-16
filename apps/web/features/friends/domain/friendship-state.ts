import { getCooldownEndsAt } from "./friendship";
import type { FriendshipRecord } from "./friendship.types";

/**
 * What the viewer should see for another user's profile / friend button.
 * Pure (Law L7). A block placed BY the other person is deliberately reported
 * as NONE so it is never revealed in the UI.
 */
export type RelationshipState =
   | { state: "SELF" }
   | { state: "NONE" }
   | { state: "FRIENDS" }
   | { state: "REQUEST_SENT" }
   | { state: "REQUEST_RECEIVED" }
   | { state: "BLOCKED_BY_ME" }
   | { state: "COOLDOWN"; availableAt: Date };

export function getRelationshipState({
   viewerId,
   targetId,
   existing,
   now,
}: {
   viewerId: string;
   targetId: string;
   existing: FriendshipRecord | null;
   now: Date;
}): RelationshipState {
   if (viewerId === targetId) return { state: "SELF" };
   if (!existing) return { state: "NONE" };

   switch (existing.status) {
      case "ACCEPTED":
         return { state: "FRIENDS" };

      case "PENDING":
         return existing.senderId === viewerId
            ? { state: "REQUEST_SENT" }
            : { state: "REQUEST_RECEIVED" };

      case "BLOCKED":
         return existing.senderId === viewerId
            ? { state: "BLOCKED_BY_ME" }
            : { state: "NONE" };

      case "DECLINED": {
         if (existing.senderId === viewerId && existing.declinedAt) {
            const availableAt = getCooldownEndsAt(existing.declinedAt);
            if (now.getTime() < availableAt.getTime()) {
               return { state: "COOLDOWN", availableAt };
            }
         }
         return { state: "NONE" };
      }

      default: {
         const unreachable: never = existing.status;
         return unreachable;
      }
   }
}
