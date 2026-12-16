// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
   getFriendshipStateAction,
   sendFriendRequestAction,
} from "../api/friendship.actions";
import { FriendButton } from "./friend-button";
import { FriendsView } from "./friends-view";

const refresh = vi.fn();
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
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const empty = { friends: [], incoming: [], outgoing: [], blocked: [] };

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
