import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { redirect } from "next/navigation";
import FriendsPage from "./page";
import { auth } from "@/core/auth";
import { isFeatureEnabled } from "@/features/feature-flags/api/server";
import { FEATURE_FLAG_KEYS } from "@/features/feature-flags/domain/feature-flag-keys";
import { getFriendsOverviewAction } from "@/features/friends/api/friendship.actions";

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/core/auth", () => ({ auth: vi.fn() }));
vi.mock("@/features/feature-flags/api/server", () => ({
   isFeatureEnabled: vi.fn(),
}));
vi.mock("@/features/friends/api/friendship.actions", () => ({
   getFriendsOverviewAction: vi.fn(),
}));
vi.mock("@/features/friends/presentation/friends-view", () => ({
   FriendsView: (props: { errorMessage?: string }) =>
      createElement(
         "div",
         { "data-testid": "friends-view" },
         props.errorMessage ?? "Friends View"
      ),
}));

const EMPTY_PAGE = { items: [], nextCursor: null };
const overview = {
   friends: EMPTY_PAGE,
   incoming: EMPTY_PAGE,
   outgoing: EMPTY_PAGE,
   blocked: EMPTY_PAGE,
};

describe("FriendsPage (/friends)", () => {
   beforeEach(() => {
      vi.clearAllMocks();
      vi.mocked(isFeatureEnabled).mockResolvedValue(true);
      vi.mocked(auth).mockResolvedValue({ user: { id: "usr_1" } } as never);
      vi.mocked(getFriendsOverviewAction).mockResolvedValue({
         ok: true,
         data: overview,
      });
   });

   it("renders the locked state and loads nothing when the flag is off", async () => {
      vi.mocked(isFeatureEnabled).mockResolvedValue(false);

      const html = renderToStaticMarkup((await FriendsPage()) as never);

      expect(isFeatureEnabled).toHaveBeenCalledWith(FEATURE_FLAG_KEYS.friends);
      expect(html).toContain("Friends are currently unavailable");
      expect(html).not.toContain('data-testid="friends-view"');
      expect(getFriendsOverviewAction).not.toHaveBeenCalled();
      expect(auth).not.toHaveBeenCalled();
   });

   it("does not leak the locked state into a redirect for signed-out visitors", async () => {
      vi.mocked(isFeatureEnabled).mockResolvedValue(false);
      vi.mocked(auth).mockResolvedValue(null as never);

      await FriendsPage();

      expect(redirect).not.toHaveBeenCalled();
   });

   it("redirects signed-out visitors home when the flag is on", async () => {
      vi.mocked(auth).mockResolvedValue(null as never);

      await FriendsPage();

      expect(redirect).toHaveBeenCalledWith("/");
      expect(getFriendsOverviewAction).not.toHaveBeenCalled();
   });

   it("loads and renders the friends list when the flag is on", async () => {
      const html = renderToStaticMarkup((await FriendsPage()) as never);

      expect(getFriendsOverviewAction).toHaveBeenCalledTimes(1);
      expect(html).toContain("Friends");
      expect(html).toContain('data-testid="friends-view"');
   });
});
