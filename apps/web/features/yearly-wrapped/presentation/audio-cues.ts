import type { Cue, SceneId } from "../domain/scene.types";

// MIDI pitches, delay between voices, release length in seconds.
type Sound = [number[], number, number];
const rise: Sound = [[66, 69, 74], 0.105, 0.35];
export const cues: Partial<Record<Cue["name"], Sound>> = {
   underline: [[69, 76], 0.09, 0.38],
   land: [[62, 69], 0.05, 0.35],
   page: [[71], 0, 0.12],
   tick: [[81], 0, 0.085],
   spotlight: [[74, 78], 0.09, 0.34],
   check: [[69], 0, 0.23],
   finish: rise,
   pair: rise,
   stamp: rise,
   badge: [[62, 69, 73, 78], 0.04, 0.85],
};
export function mix(scene: SceneId) {
   switch (scene) {
      case "comeback":
      case "teammates":
      case "team":
         return [0, 1];
      case "roast":
      case "growth":
         return [0.35, 0];
      case "finale":
         return [0, 0];
      default:
         return [1, 0];
   }
}
