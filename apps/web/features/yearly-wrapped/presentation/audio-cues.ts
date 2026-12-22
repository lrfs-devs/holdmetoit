import type { Cue, SceneId } from "../domain/scene.types";

// MIDI pitches, delay between voices, release length in seconds.
type Sound = [number[], number, number];
const rise: Sound = [[66, 69, 74], 0.105, 0.35];
export const cues: Partial<Record<Cue["name"], Sound>> = {
   underline: [[69, 76], 0.09, 0.38],
   land: [[62, 69], 0.05, 0.35],
   page: [[71], 0, 0.12],
   tick: [[74], 0, 0.17],
   tap: [[78], 0, 0.19],
   resolve: [[62, 69, 78, 74], 0.105, 1.38],
   gap: [[59, 62, 66], 0.14, 0.4],
   spotlight: [[74, 78], 0.09, 0.34],
   check: [[69], 0, 0.23],
   finish: rise,
   pair: rise,
   stamp: rise,
   badge: [[69, 74, 78, 81, 86], 0.085, 0.78],
};
export function mix(scene: SceneId) {
   switch (scene) {
      case "peak":
      case "records":
      case "commitments":
         return [1, 0.58];
      case "together":
         return [0.95, 0.3];
      case "comeback":
      case "teammates":
      case "buddies":
      case "team":
         return [0.6, 1];
      case "personality":
      case "growth":
         return [0.35, 0];
      case "finale":
         return [0, 0];
      default:
         return [1, 0];
   }
}
