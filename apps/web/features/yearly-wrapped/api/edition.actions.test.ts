import { beforeEach, describe, expect, it, vi } from "vitest";
import {
   listMyWrappedYears,
   getMyWrapped,
   getMyWrappedSession,
   refreshMyWrappedForExport,
   dismissMyWrappedPromotion,
} from "./edition.actions";
import { myWrappedPromotionYear } from "./access";
import { storyFixture } from "../test/edition-fixtures";
import { FEATURE_FLAG_KEYS } from "@/features/feature-flags/domain/feature-flag-keys";

const { auth, flag, readStory, listYears, promotionYear, dismissPromotion } =
   vi.hoisted(() => ({
      auth: vi.fn(),
      flag: vi.fn(),
      readStory: vi.fn(),
      listYears: vi.fn(),
      promotionYear: vi.fn(),
      dismissPromotion: vi.fn(),
   }));
vi.mock("@/core/auth", () => ({ auth }));
vi.mock("@/features/feature-flags/data/feature-flags.repository", () => ({
   getFlagWithTargetsByKey: flag,
}));
vi.mock("../data/edition.repository", () => ({
   readStory,
   listYears,
   promotionYear,
   dismissPromotion,
}));
const avatar = vi.hoisted(() => vi.fn());
vi.mock("@/features/auth/data/discord-avatar.service", () => ({
   fetchDiscordUserAvatarViaOAuth: avatar,
}));
const denied = { kind: "unavailable" };

describe("yearly edition session boundary", () => {
   beforeEach(() => {
      vi.resetAllMocks();
      auth.mockResolvedValue({ user: { id: "A", role: "PARTICIPANT" } });
      flag.mockResolvedValue({ rolloutMode: "GLOBAL" });
      readStory.mockResolvedValue(storyFixture("full"));
   });
   it("refreshes only the signed-in owner's portrait on each replay", async () => {
      const original = storyFixture("full");
      readStory.mockResolvedValue(original);
      for (const hash of ["abc", "def"]) {
         const avatarUrl = `https://cdn.discordapp.com/avatars/123/${hash}.png`;
         avatar.mockResolvedValueOnce({ success: true, avatarUrl });
         expect(await getMyWrapped(2026, "A")).toMatchObject({
            kind: "ready",
            data: { ownerImage: avatarUrl },
         });
         expect(avatar).toHaveBeenLastCalledWith("A");
      }
      expect(original).toEqual(storyFixture("full"));
      await refreshMyWrappedForExport(2026, "A");
      await getMyWrapped(2026, "B");
      readStory.mockResolvedValue(denied);
      await getMyWrapped(2026, "A");
      expect(avatar).toHaveBeenCalledTimes(2);
   });
   it("keeps the saved profile on Discord failure or timeout", async () => {
      avatar.mockRejectedValueOnce(new Error("offline"));
      expect(await getMyWrapped(2026)).toEqual(storyFixture("full"));
      vi.useFakeTimers();
      try {
         avatar.mockReturnValueOnce(new Promise(() => {}));
         const story = getMyWrapped(2026);
         await vi.advanceTimersByTimeAsync(1500);
         expect(await story).toEqual(storyFixture("full"));
      } finally {
         vi.useRealTimers();
      }
   });
   it.each(["signed out", "disabled", "missing", "not targeted"])(
      "denies all operations when %s",
      async (scenario) => {
         if (scenario === "signed out") auth.mockResolvedValue(null);
         if (scenario === "disabled")
            flag.mockResolvedValue({ rolloutMode: "DISABLED" });
         if (scenario === "missing") flag.mockResolvedValue(null);
         if (scenario === "not targeted")
            flag.mockResolvedValue({
               rolloutMode: "TARGETED",
               targets: [{ userId: "B" }],
            });
         expect(await listMyWrappedYears()).toEqual(denied);
         expect(await getMyWrappedSession()).toEqual(denied);
         expect(await getMyWrapped(2026)).toEqual(denied);
         expect(await refreshMyWrappedForExport(2026)).toEqual(denied);
         expect(await dismissMyWrappedPromotion(2026)).toEqual(denied);
         expect(await myWrappedPromotionYear()).toBeNull();
         for (const fn of [
            readStory,
            listYears,
            dismissPromotion,
            promotionYear,
         ])
            expect(fn).not.toHaveBeenCalled();
      }
   );
   it.each(["PARTICIPANT", "ADMIN", "DEV"])(
      "rejects forged owners for %s",
      async (role) => {
         auth.mockResolvedValue({ user: { id: "B", role } });
         for (const fn of [
            getMyWrapped,
            refreshMyWrappedForExport,
            dismissMyWrappedPromotion,
         ]) {
            for (const year of [
               "2026",
               2026.2,
               0,
               { year: 2026, userId: "A" },
            ]) {
               expect(await fn(year as number)).toEqual(denied);
            }
            expect(await fn(2026, "A" as never)).toEqual(denied);
         }
         expect(await listMyWrappedYears("A" as never)).toEqual(denied);
         expect(readStory).not.toHaveBeenCalled();
         await getMyWrapped(2026);
         expect(readStory).toHaveBeenCalledWith("B", 2026, expect.any(Date));
      }
   );
   it("only returns a current owner and expiry for the playback guard", async () => {
      const expiresAt = Date.now() + 32 * 86400000;
      auth.mockResolvedValue({
         user: { id: "A", role: "PARTICIPANT" },
         sessionToken: "private",
         expires: new Date(expiresAt).toISOString(),
      });
      expect(await getMyWrappedSession()).toEqual({
         kind: "ready",
         data: { id: "A", expiresAt },
      });
      expect(await getMyWrappedSession("B" as never)).toEqual(denied);
      auth.mockResolvedValue({
         user: { id: "A" },
         expires: "2000-01-01T00:00:00Z",
      });
      expect(await getMyWrappedSession()).toEqual(denied);
      expect(readStory).not.toHaveBeenCalled();
   });
   it("binds each read and dismissal to the account that opened the launcher", async () => {
      auth.mockResolvedValue({ user: { id: "B" } });
      expect(await getMyWrapped(2026, "A")).toEqual(denied);
      expect(await refreshMyWrappedForExport(2026, "A")).toEqual(denied);
      expect(await listMyWrappedYears("A")).toEqual(denied);
      expect(await dismissMyWrappedPromotion(2026, "A")).toEqual(denied);
      for (const f of [readStory, listYears, dismissPromotion])
         expect(f).not.toHaveBeenCalled();
      auth.mockResolvedValue({ user: { id: "A" } });
      await getMyWrapped(2026, "A");
      expect(readStory).toHaveBeenCalledWith("A", 2026, expect.any(Date));
   });
   it("rechecks targeted rollout and session before export", async () => {
      flag.mockResolvedValue({
         rolloutMode: "TARGETED",
         targets: [{ userId: "A" }],
      });
      expect(await getMyWrapped(2026)).toEqual(storyFixture("full"));
      expect(flag).toHaveBeenCalledWith(FEATURE_FLAG_KEYS.yearlyWrapped);
      auth.mockResolvedValue({ user: { id: "B" } });
      expect(await refreshMyWrappedForExport(2026)).toEqual(denied);
      auth.mockResolvedValue(null);
      expect(await refreshMyWrappedForExport(2026)).toEqual(denied);
      expect(readStory).toHaveBeenCalledTimes(1);
   });
   it("contains storage and flag timeouts without leaking stale facts", async () => {
      readStory.mockRejectedValue(new Error("private data"));
      expect(await getMyWrapped(2026)).toEqual({ kind: "retry" });
      flag.mockRejectedValue(new Error("timeout"));
      expect(await listMyWrappedYears()).toEqual(denied);
      expect(await refreshMyWrappedForExport(2026)).toEqual(denied);
      expect(await dismissMyWrappedPromotion(2026)).toEqual(denied);
      expect(await myWrappedPromotionYear()).toBeNull();
   });
});
