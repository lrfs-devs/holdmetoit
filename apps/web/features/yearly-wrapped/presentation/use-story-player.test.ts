import { it, expect } from "vitest";
import { composeStory } from "../domain/story";
import { storyFixture } from "../test/edition-fixtures";
import { start, transition } from "./use-story-player";

const story = composeStory(storyFixture("sparse"));
if (story.kind !== "ready") throw Error();
const scenes = story.data;
it("keeps the exact paused frame and ignores stale callbacks on rapid direction changes", () => {
   const first = start(false);
   const frame = { type: "frame", visit: 0, delta: 1220 } as const;
   const paused = transition(
      transition(first, frame, scenes),
      { type: "pause" },
      scenes
   );
   expect(transition(paused, frame, scenes)).toMatchObject({
      paused: true,
      elapsed: 1220,
      still: false,
   });
   const resumed = transition(paused, { type: "toggle" }, scenes);
   expect(transition(resumed, frame, scenes).elapsed).toBe(2440);
   const next = transition(paused, { type: "seek", by: 1 }, scenes);
   expect(next).toMatchObject({
      paused: true,
      still: true,
      index: 1,
      elapsed: 0,
   });
   const back = transition(next, { type: "seek", by: -1 }, scenes);
   expect(transition(back, { type: "seek", by: -1 }, scenes)).toBe(back);
   const playing = transition(back, { type: "toggle" }, scenes);
   expect(transition(playing, frame, scenes)).toBe(playing);
});
it("advances once at each emitted boundary and holds the finale until replay", () => {
   let state = start(false);
   for (const [index, scene] of scenes.entries()) {
      expect(state.index).toBe(index);
      state = transition(
         state,
         { type: "frame", visit: state.visit, delta: scene.duration || 2000 },
         scenes
      );
   }
   expect(state).toMatchObject({ still: true, index: 5, elapsed: 2000 });
   expect(transition(state, { type: "seek", by: 1 }, scenes)).toBe(state);
   expect(
      transition(
         state,
         { type: "frame", visit: state.visit, delta: 1e6 },
         scenes
      )
   ).toBe(state);
   expect(transition(state, { type: "replay" }, scenes)).toMatchObject({
      index: 0,
      elapsed: 0,
      still: false,
   });
});

it("settles for export without advancing the clock and invalidates the old visit on seek", () => {
   const motion = transition(
      start(false),
      { type: "frame", visit: 0, delta: 799 },
      scenes
   );
   const still = transition(motion, { type: "manual" }, scenes);
   expect(still).toMatchObject({ paused: true, still: true, elapsed: 799 });
   const late = { type: "frame", visit: 0, delta: 2 } as const;
   expect(transition(still, late, scenes)).toBe(still);
   const next = transition(still, { type: "seek", by: 1 }, scenes);
   const resumed = transition(next, { type: "toggle" }, scenes);
   expect(transition(resumed, late, scenes)).toBe(resumed);
});
