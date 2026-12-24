// @vitest-environment jsdom
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import {
   cleanup,
   render,
   screen,
   fireEvent,
   act,
} from "@testing-library/react";
import { WrappedHomeCard } from "./wrapped-home-card";
import { WrappedArchive } from "./wrapped-archive";
import {
   getMyWrappedSession,
   dismissMyWrappedPromotion,
   listMyWrappedYears,
   getMyWrapped,
} from "../api/edition.actions";
const { refreshMock, routerMock } = vi.hoisted(() => {
   const refresh = vi.fn();
   return { refreshMock: refresh, routerMock: { refresh } };
});
vi.mock("../api/edition.actions", () => ({
   dismissMyWrappedPromotion: vi.fn(),
   listMyWrappedYears: vi.fn(),
   getMyWrapped: vi.fn(),
   getMyWrappedSession: vi.fn(),
   refreshMyWrappedForExport: vi.fn(),
}));
vi.mock("next/navigation", () => ({
   useRouter: () => routerMock,
}));
beforeEach(() => {
   vi.mocked(getMyWrappedSession).mockResolvedValue({
      kind: "ready",
      data: { id: "A", expiresAt: Date.now() + 60000 },
   });
});
afterEach(() => {
   vi.useRealTimers();
   cleanup();
   vi.resetAllMocks();
});
it("undoes a failed optimistic dismissal and retries without loading a story", async () => {
   vi.mocked(dismissMyWrappedPromotion)
      .mockRejectedValueOnce(new Error())
      .mockResolvedValueOnce({ kind: "ready", data: true });
   render(<WrappedHomeCard owner="A" year={2026} />);
   fireEvent.click(screen.getByLabelText("Dismiss Yearly Wrapped"));
   expect(screen.queryByText(/Play your/)).toBeNull();
   fireEvent.click(await screen.findByText("Try again"));
   await vi.waitFor(() =>
      expect(dismissMyWrappedPromotion).toHaveBeenCalledTimes(2)
   );
   expect(dismissMyWrappedPromotion).toHaveBeenLastCalledWith(2026, "A");
   expect(getMyWrapped).not.toHaveBeenCalled();
   expect(screen.queryByText(/Play your/)).toBeNull();
});
it("does not fetch years for a previous session", async () => {
   vi.mocked(getMyWrappedSession).mockResolvedValue({
      kind: "ready",
      data: { id: "B", expiresAt: Date.now() + 60000 },
   });
   render(<WrappedArchive owner="A" />);
   await screen.findByRole("alert");
   expect(listMyWrappedYears).not.toHaveBeenCalled();
});
it("shows archive loading, retry and empty states", async () => {
   vi.mocked(listMyWrappedYears)
      .mockResolvedValueOnce({ kind: "retry" })
      .mockResolvedValueOnce({ kind: "empty" });
   render(<WrappedArchive owner="A" />);
   expect(screen.getByRole("status")).toBeTruthy();
   fireEvent.click(await screen.findByText("Try again"));
   await screen.findByText("Go to Home");
   expect(getMyWrapped).not.toHaveBeenCalled();
});
it("renders coverage without requesting player data", async () => {
   vi.mocked(listMyWrappedYears).mockResolvedValue({
      kind: "ready",
      data: [{ year: 2026, through: "2026-12-11", revision: 1 }],
   });
   render(<WrappedArchive owner="A" />);
   await screen.findByText("Through December 11, 2026 UTC");
   expect(getMyWrapped).not.toHaveBeenCalled();
});

it("reloads the archive after a transient focus check failure", async () => {
   vi.mocked(listMyWrappedYears)
      .mockResolvedValueOnce({
         kind: "ready",
         data: [{ year: 2026, revision: 1, through: "2026-12-11" }],
      })
      .mockResolvedValueOnce({ kind: "empty" });
   render(<WrappedArchive owner="A" />);
   await screen.findByText("2026 Wrapped");
   vi.mocked(getMyWrappedSession).mockResolvedValueOnce({ kind: "retry" });
   fireEvent.focus(window);
   fireEvent.click(await screen.findByText("Try again"));
   expect(screen.queryByText("2026 Wrapped")).toBeNull();
   await screen.findByText("Go to Home");
   expect(listMyWrappedYears).toHaveBeenCalledTimes(2);
});
it("keeps an expired invitation hidden", async () => {
   vi.mocked(dismissMyWrappedPromotion).mockResolvedValue({
      kind: "unavailable",
   });
   render(<WrappedHomeCard owner="A" year={2026} />);
   fireEvent.click(screen.getByLabelText("Dismiss Yearly Wrapped"));
   await vi.waitFor(() =>
      expect(dismissMyWrappedPromotion).toHaveBeenCalledWith(2026, "A")
   );
   expect(screen.queryByRole("alert")).toBeNull();
   expect(screen.queryByLabelText("Yearly Wrapped")).toBeNull();
});

it("shows the disclosure countdown and hides Play while locked", () => {
   render(
      <WrappedHomeCard
         owner="A"
         year={2026}
         locked
         unlocksAt="2999-12-24T00:00:00.000Z"
      />
   );
   expect(screen.getByRole("timer")).toBeTruthy();
   expect(screen.getByText(/keeping count/i)).toBeTruthy();
   expect(screen.getByText(/Unwrapping in/i)).toBeTruthy();
   expect(screen.queryByText("Your 2026 in study")).toBeNull();
   expect(screen.queryByText(/Play your/)).toBeNull();
   expect(screen.queryByLabelText("Dismiss Yearly Wrapped")).toBeNull();
});

it("retries locked refreshes at a bounded spaced interval and stops at the bound", () => {
   vi.useFakeTimers();
   vi.setSystemTime(new Date("2026-12-24T00:00:10.000Z"));
   render(
      <WrappedHomeCard
         owner="A"
         year={2026}
         locked
         unlocksAt="2026-12-24T00:00:00.000Z"
      />
   );
   expect(refreshMock).toHaveBeenCalledTimes(1);

   act(() => {
      vi.advanceTimersByTime(4_000);
   });
   expect(refreshMock).toHaveBeenCalledTimes(1);

   act(() => {
      vi.advanceTimersByTime(1_000);
   });
   expect(refreshMock).toHaveBeenCalledTimes(2);

   act(() => {
      vi.advanceTimersByTime(5_000);
   });
   expect(refreshMock).toHaveBeenCalledTimes(3);

   act(() => {
      vi.advanceTimersByTime(30_000);
   });
   expect(refreshMock).toHaveBeenCalledTimes(3);
});

it("stops retrying locked refreshes once the card unlocks", () => {
   vi.useFakeTimers();
   vi.setSystemTime(new Date("2026-12-24T00:00:10.000Z"));
   const { rerender } = render(
      <WrappedHomeCard
         owner="A"
         year={2026}
         locked
         unlocksAt="2026-12-24T00:00:00.000Z"
      />
   );
   expect(refreshMock).toHaveBeenCalledTimes(1);

   rerender(
      <WrappedHomeCard
         owner="A"
         year={2026}
         locked={false}
         unlocksAt="2026-12-24T00:00:00.000Z"
      />
   );
   act(() => {
      vi.advanceTimersByTime(30_000);
   });
   expect(refreshMock).toHaveBeenCalledTimes(1);
});

it("refreshes on tab resume even before unlocksAt and coalesces adjacent events", () => {
   vi.useFakeTimers();
   vi.setSystemTime(new Date("2026-12-24T00:00:00.000Z"));
   render(
      <WrappedHomeCard
         owner="A"
         year={2026}
         locked
         unlocksAt="2999-12-24T00:00:00.000Z"
      />
   );
   expect(refreshMock).toHaveBeenCalledTimes(0);

   act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
      fireEvent.focus(window);
   });
   expect(refreshMock).toHaveBeenCalledTimes(1);

   act(() => {
      vi.advanceTimersByTime(1_000);
      fireEvent.focus(window);
   });
   expect(refreshMock).toHaveBeenCalledTimes(2);
});

it("refreshes on tab resume when locked without unlocksAt", () => {
   vi.useFakeTimers();
   vi.setSystemTime(new Date("2026-12-24T00:00:00.000Z"));
   render(<WrappedHomeCard owner="A" year={2026} locked unlocksAt={null} />);
   expect(refreshMock).toHaveBeenCalledTimes(0);

   act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
      fireEvent.focus(window);
   });
   expect(refreshMock).toHaveBeenCalledTimes(1);
});
