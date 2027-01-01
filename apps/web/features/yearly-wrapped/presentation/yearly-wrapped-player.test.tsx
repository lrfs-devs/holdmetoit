// @vitest-environment jsdom
import { afterEach, beforeEach, it, expect, vi } from "vitest";
import {
   act,
   cleanup,
   fireEvent,
   render,
   screen,
   waitFor,
} from "@testing-library/react";
import { storyFixture } from "../test/edition-fixtures";
import { YearlyWrappedPlayer } from "./yearly-wrapped-player";
import { SceneArtwork } from "./scene-artwork";
import { composeStory } from "../domain/story";

const launch = () =>
   fireEvent.click(screen.getByText("Play your 2026 Wrapped"));
const art = () => document.querySelector("[data-scene]");
const session = async () => Date.now() + 60000;
beforeEach(() => {
   vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("reduce"),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
   }));
});
afterEach(() => {
   cleanup();
   vi.unstubAllGlobals();
});

it("discards a late response after exit and never shows stale names on reopen", async () => {
   const pending = Promise.withResolvers<ReturnType<typeof storyFixture>>();
   const load = vi
      .fn()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(storyFixture("unavailable"))
      .mockResolvedValueOnce(storyFixture("sparse"));
   render(
      <YearlyWrappedPlayer year={2026} load={load} checkSession={session} />
   );
   launch();
   expect(screen.getByText("Loading your story…")).toBeTruthy();
   fireEvent.click(screen.getByLabelText("Close Wrapped"));
   launch();
   await screen.findByText("This story is unavailable.");
   await act(async () => pending.resolve(storyFixture("full")));
   expect(art()).toBeNull();
   fireEvent.click(screen.getByText("Try again"));
   await screen.findByText("1 / 6");
   expect(art()?.closest("[data-private]")).toBeTruthy();
   expect(screen.getByText("Play")).toBeTruthy();
   fireEvent.click(screen.getByLabelText("Next scene"));
   expect(art()?.textContent).toContain("00:17:00");
   expect(screen.getByText("2 / 6")).toBeTruthy();
});
it("keeps long sessions open without overflowing the browser timer", async () => {
   const timers = vi.spyOn(window, "setTimeout");
   try {
      render(
         <YearlyWrappedPlayer
            year={2026}
            load={async () => storyFixture("sparse")}
            checkSession={async () => Date.now() + 32 * 86400000}
         />
      );
      launch();
      await screen.findByText("1 / 6");
      expect(timers.mock.calls.some(([, delay]) => delay === 2147483647)).toBe(
         true
      );
      expect(art()).toBeTruthy();
   } finally {
      timers.mockRestore();
   }
});
it("clears private content on session expiry, including the announcement", async () => {
   const checkSession = vi
      .fn()
      .mockImplementationOnce(session)
      .mockResolvedValue(null);
   render(
      <YearlyWrappedPlayer
         year={2026}
         load={async () => storyFixture("full")}
         checkSession={checkSession}
      />
   );
   launch();
   await waitFor(() => expect(art()).toBeTruthy());
   fireEvent.focus(window);
   await screen.findByText("This story is unavailable.");
   expect(art()).toBeNull();
   expect(document.body.textContent).not.toContain("दीया");
});
it("emits a milestone once across pause and resume and cancels callbacks on exit", async () => {
   vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
   }));
   // Radix and the story can both schedule frames. Advance the entire frame.
   const pending = new Map<number, FrameRequestCallback>();
   let id = 0;
   vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => {
      pending.set(++id, fn);
      return id;
   });
   function tick(now: number) {
      const callbacks = [...pending.values()];
      pending.clear();
      callbacks.forEach((cb) => cb(now));
   }
   const cancel = vi.fn((id: number) => pending.delete(id));
   vi.stubGlobal("cancelAnimationFrame", cancel);
   const guard = Promise.withResolvers<number>();
   const verify = vi
      .fn()
      .mockImplementationOnce(session)
      .mockReturnValue(guard.promise);
   const onEvent = vi.fn();
   render(
      <YearlyWrappedPlayer
         year={2026}
         load={async () => storyFixture("full")}
         checkSession={verify}
         onEvent={onEvent}
      />
   );
   launch();
   await screen.findByText("Pause");
   // The button can render before the playback effect schedules its first frame.
   await waitFor(() =>
      expect(onEvent).toHaveBeenCalledWith(
         expect.objectContaining({ type: "play", id: "opening" })
      )
   );
   fireEvent.focus(window);
   await screen.findByText("Checking access…");
   expect(onEvent).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: "pause", id: "opening" })
   );
   act(() => tick(performance.now() + 30000));
   expect(art()?.getAttribute("data-scene")).toBe("opening");
   await act(async () => guard.resolve(Date.now() + 60000));
   expect(onEvent).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: "play", id: "opening" })
   );
   act(() => tick(performance.now() + 900));
   fireEvent.click(screen.getByText("Pause"));
   expect(cancel).toHaveBeenCalled();
   fireEvent.click(screen.getByText("Play"));
   act(() => tick(performance.now() + 100));
   expect(
      onEvent.mock.calls.filter(([e]) => e.type === "milestone")
   ).toHaveLength(1);
   fireEvent.click(screen.getByLabelText("Close Wrapped"));
   expect(onEvent).toHaveBeenLastCalledWith({ type: "exit" });
   expect(art()).toBeNull();
});
it("settles anonymous and sparse artwork without player chrome, remote images or blink animations", () => {
   for (const variant of ["anonymous", "sparse"] as const) {
      const result = composeStory(storyFixture(variant));
      if (result.kind !== "ready") throw Error();
      for (const scene of result.data) {
         const rendered = render(<SceneArtwork scene={scene} mobile />);
         const svg = rendered.getByRole("img", { name: scene.summary });
         expect(
            svg.querySelector(
               "image, foreignObject, button, .animate-shy-blink"
            )
         ).toBeNull();
         expect(svg.textContent).not.toContain("Sky");
         if (scene.id === "teammates")
            expect(svg.textContent).toContain("with a teammate");
         if (scene.id === "finale")
            expect(svg.textContent).toContain(
               "Recorded on HoldMeToIt through Dec 11, 2026"
            );
         rendered.unmount();
      }
   }
});

it("shields a paused scene with accessible status and close until the owner is verified", async () => {
   const pending = Promise.withResolvers<number>();
   const checkSession = vi
      .fn()
      .mockImplementationOnce(session)
      .mockReturnValue(pending.promise);
   render(
      <YearlyWrappedPlayer
         year={2026}
         load={async () => storyFixture("full")}
         checkSession={checkSession}
      />
   );
   launch();
   await screen.findByText("Play");
   const controls = screen.getByRole("group", { name: "Story controls" });
   controls.focus();
   fireEvent.focus(window);
   await screen.findByText("Checking access…");
   expect(art()?.closest("[hidden]")).toBeTruthy();
   controls.blur();
   expect(screen.getByRole("button", { name: "Close Wrapped" })).toBeTruthy();
   await act(async () => pending.resolve(Date.now() + 60000));
   expect(art()?.closest("[hidden]")).toBeNull();
   expect(document.activeElement).toBe(controls);
   expect(screen.getByText("Play")).toBeTruthy();
});
