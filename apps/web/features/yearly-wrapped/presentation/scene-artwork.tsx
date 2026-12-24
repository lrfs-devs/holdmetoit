"use client";
import type { Scene } from "../domain/scene.types";
import { Opening, Personality, Finale } from "./scenes/keepsakes";
import { Heatmap } from "./scenes/calendar";
import { Peak, Comeback, Growth } from "./scenes/charts";
import {
   Journey,
   Time,
   Tiles,
   Team,
   Teammates,
   Buddies,
   Together,
} from "./scenes/moments";
import { Text, Star, muted, dark, gold, progress } from "./scenes/primitives";

function renderV1(s: Scene, m: boolean, t: number) {
   const props = { m, t };
   switch (s.id) {
      case "opening":
         return <Opening s={s} {...props} />;
      case "time":
         return <Time s={s} {...props} />;
      case "journey":
         return <Journey s={s} {...props} />;
      case "heatmap":
         return <Heatmap s={s} {...props} />;
      case "peak":
         return <Peak s={s} {...props} />;
      case "records":
      case "commitments":
         return <Tiles s={s} {...props} />;
      case "comeback":
         return <Comeback s={s} {...props} />;
      case "teammates":
         return <Teammates s={s} {...props} />;
      case "buddies":
         return <Buddies s={s} {...props} />;
      case "team":
         return <Team s={s} {...props} />;
      case "growth":
         return <Growth s={s} {...props} />;
      case "personality":
         return <Personality s={s} {...props} />;
      case "together":
         return <Together s={s} {...props} />;
      case "finale":
         return <Finale s={s} {...props} />;
   }
}
const renderers = { 1: renderV1 };

// Omit elapsed for a complete still, independent of the player's current frame.
export function SceneArtwork({
   scene,
   mobile,
   elapsed,
}: {
   scene: Scene;
   mobile: boolean;
   elapsed?: number;
}) {
   const w = mobile ? 400 : 1200,
      h = mobile ? 500 : 675;
   const opacity =
      elapsed === undefined
         ? 1
         : Math.min(
              progress(elapsed, 0, 200),
              scene.duration ? progress(scene.duration - elapsed, 0, 200) : 1
           );
   return (
      <svg
         role="img"
         aria-label={scene.summary}
         data-scene={scene.id}
         viewBox={`0 0 ${w} ${h}`}
         width="100%"
         height="100%"
         fontFamily="var(--font-display), system-ui, sans-serif"
         style={{ fontVariantNumeric: "tabular-nums" }}
         xmlns="http://www.w3.org/2000/svg"
      >
         <SceneBackdrop
            mobile={mobile}
            year={scene.year}
            id={"wrapped-glow-" + scene.id}
         />
         <g opacity={opacity}>
            {renderers[scene.templateVersion](
               scene,
               mobile,
               elapsed ?? Infinity
            )}
         </g>
      </svg>
   );
}

export function SceneBackdrop({
   mobile,
   year,
   id,
}: {
   mobile: boolean;
   year: number;
   id: string;
}) {
   const w = mobile ? 400 : 1200,
      h = mobile ? 500 : 675;
   const x = mobile ? 25 : 54,
      y = mobile ? 30 : 54;
   return (
      <>
         <defs>
            <radialGradient id={id} cx="0" cy="0" r="1">
               <stop stopColor={gold} stopOpacity=".08" />
               <stop offset="1" stopColor={dark} stopOpacity="0" />
            </radialGradient>
         </defs>
         <rect width={w} height={h} fill={dark} />
         <rect width={w} height={h} fill={`url(#${id})`} />
         <Star x={x + 6} y={y} r={mobile ? 9 : 14} />
         <Text
            x={x + (mobile ? 22 : 32)}
            y={y}
            anchor="start"
            size={mobile ? 14 : 21}
         >
            HoldMeToIt
         </Text>
         <Text
            x={w - x}
            y={y}
            anchor="end"
            size={mobile ? 13 : 20}
            fill={muted}
         >
            {year + "   /   WRAPPED"}
         </Text>
      </>
   );
}
