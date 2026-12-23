// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import {
   cleanup,
   fireEvent,
   render,
   screen,
   waitFor,
} from "@testing-library/react";
import { PreviewModeToggle } from "./preview-mode-toggle";

const { action, refresh, replace } = vi.hoisted(() => ({
   action: vi.fn(),
   refresh: vi.fn(),
   replace: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, replace }) }));
vi.mock("@/features/auth/api/preview-mode.actions", () => ({
   toggleParticipantPreviewAction: action,
}));

const shortcut = { ctrlKey: true, shiftKey: true, code: "KeyU" };
afterEach(() => {
   cleanup();
   vi.resetAllMocks();
   window.history.replaceState(null, "", "/");
});

it("offers neither control to participants", () => {
   render(<PreviewModeToggle isActualAdmin={false} isPreviewActive={false} />);
   expect(screen.queryByRole("button")).toBeNull();
   fireEvent.keyDown(window, shortcut);
   expect(action).not.toHaveBeenCalled();
});

it("enters preview from the header and leaves printing alone", async () => {
   action.mockResolvedValue({ ok: true });
   render(<PreviewModeToggle isActualAdmin isPreviewActive={false} />);
   expect(fireEvent.keyDown(window, { ctrlKey: true, code: "KeyP" })).toBe(
      true
   );
   fireEvent.keyDown(window, { ...shortcut, repeat: true });
   expect(action).not.toHaveBeenCalled();
   fireEvent.click(
      screen.getByRole("button", { name: /Switch to participant/ })
   );
   await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
   expect(action).toHaveBeenCalledWith(true);
});

it("exits URL preview by keyboard and keeps the tab and fragment", async () => {
   window.history.replaceState(null, "", "/?as=participant&tab=tasks#today");
   action.mockResolvedValue({ ok: true });
   render(<PreviewModeToggle isActualAdmin isPreviewActive />);
   expect(
      screen.getByRole("button", { name: /Exit participant/ })
   ).toBeTruthy();
   fireEvent.keyDown(window, shortcut);
   await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/?tab=tasks#today")
   );
   expect(action).toHaveBeenCalledWith(false);
});

it("offers a retry when the server rejects the change", async () => {
   action.mockResolvedValue({ ok: false });
   render(<PreviewModeToggle isActualAdmin isPreviewActive />);
   fireEvent.click(screen.getByRole("button"));
   expect(await screen.findByRole("alert")).toBeTruthy();
   expect(refresh).not.toHaveBeenCalled();
});
