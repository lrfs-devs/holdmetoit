"use client";
import { useEffect, useReducer, useEffectEvent } from "react";
import type { Cue, Scene, SceneId } from "../domain/scene.types";

export type PlayerEvent =
   | {
        type: "play" | "entry" | "settled" | "seek" | "pause" | "resume";
        id: SceneId;
        elapsed: number;
     }
   | { type: "milestone"; id: SceneId; cue: Cue }
   | { type: "exit" };
type State = {
   index: number;
   elapsed: number;
   paused: boolean;
   still: boolean;
   visit: number;
};
type Action =
   | { type: "frame"; visit: number; delta: number }
   | { type: "seek"; by: 1 | -1 }
   | { type: "pause" | "toggle" | "replay" | "manual" };
export function start(manual: boolean): State {
   return { index: 0, elapsed: 0, visit: 0, paused: manual, still: manual };
}

export function transition(s: State, a: Action, scenes: Scene[]): State {
   const scene = scenes[s.index];
   const enter = (index: number) => ({
      ...s,
      index,
      elapsed: 0,
      still: s.paused,
      visit: s.visit + 1,
   });
   switch (a.type) {
      case "manual":
         return { ...s, paused: true, still: true };
      case "pause":
         return { ...s, paused: true };
      case "toggle":
         return { ...s, paused: !s.paused, still: false };
      case "seek": {
         const index = s.index + a.by;
         return index < 0 || index >= scenes.length ? s : enter(index);
      }
      case "replay":
         return enter(0);
      case "frame": {
         if (a.visit !== s.visit || s.paused || s.still) return s;
         const elapsed = s.elapsed + a.delta;
         if (!scene.duration && elapsed >= 2000)
            return { ...s, elapsed: 2000, still: true };
         if (scene.duration && elapsed >= scene.duration)
            return enter(s.index + 1);
         return { ...s, elapsed };
      }
   }
}

export function useStoryPlayer(
   scenes: Scene[],
   reduced: boolean,
   onEvent?: (event: PlayerEvent) => void,
   shield = false
) {
   const [state, dispatch] = useReducer(
      (s: State, a: Action) => transition(s, a, scenes),
      reduced || document.hidden,
      start
   );
   const { index, visit, elapsed, paused, still } = state;
   const scene = scenes[index];
   const emit = useEffectEvent((event: PlayerEvent) => onEvent?.(event));
   const finished = scene.id === "finale";
   useEffect(() => {
      const hide = () => {
         if (document.hidden) dispatch({ type: "pause" });
      };
      document.addEventListener("visibilitychange", hide);
      return () => {
         document.removeEventListener("visibilitychange", hide);
         emit({ type: "exit" });
      };
   }, []);
   useEffect(() => {
      if (reduced) dispatch({ type: "manual" });
   }, [reduced]);

   useEffect(() => {
      if (visit) emit({ type: "seek", id: scene.id, elapsed: 0 });
      emit({ type: "entry", id: scene.id, elapsed: 0 });
   }, [visit, scene]);
   useEffect(() => {
      if (still || reduced)
         emit({
            type: "settled",
            id: scene.id,
            elapsed: scene.duration || 2000,
         });
   }, [scene, still, visit, reduced]);
   const position = useEffectEvent(() => elapsed);
   useEffect(() => {
      if (paused || shield) {
         emit({ type: "pause", id: scene.id, elapsed: position() });
         return;
      }
      if (still) return;
      let cursor = position();
      emit({ type: cursor ? "resume" : "play", id: scene.id, elapsed: cursor });
      let previous = performance.now(),
         handle: number;
      function tick(now: number) {
         if (document.hidden) return;
         const delta = Math.max(0, now - previous);
         previous = now;
         if (!reduced)
            for (const cue of scene.cues) {
               if (cue.at > cursor && cue.at <= cursor + delta)
                  emit({ type: "milestone", id: scene.id, cue });
            }
         cursor += delta;
         dispatch({ type: "frame", visit, delta });
         if (cursor < (scene.duration || 2000))
            handle = requestAnimationFrame(tick);
      }
      handle = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(handle);
   }, [scene, visit, paused, still, reduced, shield]);
   return {
      scene,
      visit,
      index,
      paused,
      finished,
      dispatch,
      elapsed: still || reduced ? undefined : elapsed,
      progress: still || finished ? 1 : elapsed / scene.duration,
   };
}
