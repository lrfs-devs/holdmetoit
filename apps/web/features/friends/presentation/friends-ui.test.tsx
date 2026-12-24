// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
   getFriendshipStateAction,
   loadMoreFriendsAction,
   sendFriendRequestAction,
} from "../api/friendship.actions";
import type { FriendsOverview } from "../api/friendship.actions";
import { FriendButton } from "./friend-button";
import { FriendsView } from "./friends-view";
import { RelationshipActions } from "./relationship-actions";

const refresh = vi.fn();
vi.mock("@/features/duels/api/duel.actions", () => ({
   sendDuelInviteAction: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("../api/friendship.actions", () => ({
   getFriendshipStateAction: vi.fn(),
   sendFriendRequestAction: vi.fn(),
   acceptFriendRequestAction: vi.fn(),
   blockUserAction: vi.fn(),
   cancelFriendRequestAction: vi.fn(),
   declineFriendRequestAction: vi.fn(),
   removeFriendAction: vi.fn(),
   unblockUserAction: vi.fn(),
   loadMoreFriendsAction: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const emptyPage = { items: [], nextCursor: null };
const empty: FriendsOverview = {
   friends: emptyPage,
   incoming: emptyPage,
   outgoing: emptyPage,
   blocked: emptyPage,
};

const friendItem = (n: number) => ({
   friendshipId: `fr_${n}`,
   updatedAt: new Date("2026-12-16T12:00:00.000Z"),
   user: {
      id: `user_${n}`,
      username: `friend${n}`,
      displayName: `Friend ${n}`,
      image: null,
   },
});

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("FriendButton", () => {
   it("sends a request, then reloads and refreshes", async () => {
      vi.mocked(getFriendshipStateAction)
         .mockResolvedValueOnce({ ok: true, data: { state: "NONE" } })
         .mockResolvedValue({ ok: true, data: { state: "REQUEST_SENT" } });
      vi.mocked(sendFriendRequestAction).mockResolvedValue({
         ok: true,
         outcome: "REQUEST_SENT",
      });
      render(<FriendButton userId="u2" name="Bo" />);

      await userEvent.click(
         await screen.findByRole("button", { name: "Add Friend" })
      );

      expect(sendFriendRequestAction).toHaveBeenCalledWith({ userId: "u2" });
      expect(
         await screen.findByRole("button", { name: "Cancel request" })
      ).toBeTruthy();
      expect(refresh).toHaveBeenCalled();
   });

   it("offers a retry when the state can't load", async () => {
      vi.mocked(getFriendshipStateAction)
         .mockRejectedValueOnce(new Error("offline"))
         .mockResolvedValue({ ok: true, data: { state: "NONE" } });
      render(<FriendButton userId="u2" name="Bo" />);

      await userEvent.click(
         await screen.findByRole("button", { name: "Try again" })
      );

      expect(
         await screen.findByRole("button", { name: "Add Friend" })
      ).toBeTruthy();
   });
});

describe("FriendsView", () => {
   it("shows a call to action when there is nothing yet", () => {
      render(<FriendsView overview={empty} />);
      expect(screen.getByText("Explore Challenges")).toBeTruthy();
   });

   it("shows an error with a retry", async () => {
      render(<FriendsView overview={empty} errorMessage="Nope" />);
      await userEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(refresh).toHaveBeenCalled();
   });
});

describe("FriendsView pagination", () => {
   it("shows a Load more button when a list has more rows, and appends the next page", async () => {
      const overview: FriendsOverview = {
         ...empty,
         friends: { items: [friendItem(1)], nextCursor: "cursor_1" },
      };
      vi.mocked(loadMoreFriendsAction).mockResolvedValue({
         ok: true,
         data: {
            // fr_1 repeats (it shifted between pages) and must not show twice.
            items: [friendItem(1), friendItem(2)],
            nextCursor: null,
         },
      });
      render(<FriendsView overview={overview} />);

      expect(screen.getByText("Your friends (1+)")).toBeTruthy();
      await userEvent.click(
         screen.getByRole("button", { name: "Show more your friends" })
      );

      expect(loadMoreFriendsAction).toHaveBeenCalledWith({
         list: "friends",
         cursor: "cursor_1",
      });
      expect(await screen.findByText("Friend 2")).toBeTruthy();
      expect(screen.getAllByText("Friend 1")).toHaveLength(1);
      expect(screen.getByText("Your friends (2)")).toBeTruthy();
      expect(screen.queryByRole("button", { name: /Show more/ })).toBeNull();
   });

   it("hides Load more when everything fits on one page", () => {
      render(
         <FriendsView
            overview={{
               ...empty,
               friends: { items: [friendItem(1)], nextCursor: null },
            }}
         />
      );
      expect(screen.queryByRole("button", { name: /Show more/ })).toBeNull();
   });
});

describe("RelationshipActions", () => {
   const renderState = (
      relationship: Parameters<typeof RelationshipActions>[0]["relationship"]
   ) =>
      render(
         <RelationshipActions
            userId="u2"
            name="Bo"
            relationship={relationship}
            onChanged={() => undefined}
         />
      );

   it("offers Cancel and Block for a request you sent", () => {
      renderState({ state: "REQUEST_SENT" });
      expect(
         screen.getByRole("button", { name: "Cancel request" })
      ).toBeTruthy();
      expect(screen.getByRole("button", { name: "Block" })).toBeTruthy();
   });

   it("offers Block (but no Add Friend) during a decline cooldown", () => {
      renderState({
         state: "COOLDOWN",
         availableAt: new Date("2026-12-23T12:00:00.000Z"),
      });
      expect(screen.getByRole("button", { name: "Block" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Add Friend" })).toBeNull();
      expect(screen.getByText(/send another request after/)).toBeTruthy();
   });
});
