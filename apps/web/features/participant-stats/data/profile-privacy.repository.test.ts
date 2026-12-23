import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/core/db";
import { checkAreAcceptedFriends } from "./profile-privacy.repository";

vi.mock("@/core/db", () => ({
   prisma: {
      friendship: {
         findFirst: vi.fn(),
      },
   },
}));

describe("checkAreAcceptedFriends", () => {
   beforeEach(() => {
      vi.clearAllMocks();
   });

   it("returns false without querying for missing or identical ids", async () => {
      expect(await checkAreAcceptedFriends(undefined, "b")).toBe(false);
      expect(await checkAreAcceptedFriends("a", null)).toBe(false);
      expect(await checkAreAcceptedFriends("a", "a")).toBe(false);
      expect(prisma.friendship.findFirst).not.toHaveBeenCalled();
   });

   it("returns true when an ACCEPTED friendship exists", async () => {
      vi.mocked(prisma.friendship.findFirst).mockResolvedValue({
         id: "fr_1",
      } as never);

      expect(await checkAreAcceptedFriends("a", "b")).toBe(true);
   });

   it("returns false when there is no accepted friendship", async () => {
      vi.mocked(prisma.friendship.findFirst).mockResolvedValue(null);

      expect(await checkAreAcceptedFriends("a", "b")).toBe(false);
   });

   it("checks ACCEPTED rows in both directions", async () => {
      vi.mocked(prisma.friendship.findFirst).mockResolvedValue(null);

      await checkAreAcceptedFriends("a", "b");

      expect(prisma.friendship.findFirst).toHaveBeenCalledWith({
         where: {
            status: "ACCEPTED",
            OR: [
               { senderId: "a", receiverId: "b" },
               { senderId: "b", receiverId: "a" },
            ],
         },
         select: { id: true },
      });
   });
});
