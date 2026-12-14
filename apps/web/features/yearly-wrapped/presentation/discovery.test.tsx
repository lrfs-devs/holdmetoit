// @vitest-environment jsdom
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { WrappedHomeCard } from "./wrapped-home-card";
import { WrappedArchive } from "./wrapped-archive";
import {
   getMyWrappedSession,
   dismissMyWrappedPromotion,
   listMyWrappedYears,
   getMyWrapped,
} from "../api/edition.actions";
vi.mock("../api/edition.actions", () => ({
   dismissMyWrappedPromotion: vi.fn(),
   listMyWrappedYears: vi.fn(),
   getMyWrapped: vi.fn(),
   getMyWrappedSession: vi.fn(),
   refreshMyWrappedForExport: vi.fn(),
}));
beforeEach(() => {
   vi.mocked(getMyWrappedSession).mockResolvedValue({
      kind: "ready",
      data: { id: "A", expiresAt: Date.now() + 60000 },
   });
});
afterEach(() => {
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
   expect(dismissMyWrappedPromotion).toHaveBeenLastCalledWith(2026);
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
