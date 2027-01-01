import type { Scene } from "../../domain/scene.types";
import { Calendar } from "./calendar";
import {
   Text,
   Portrait,
   Star,
   muted,
   gold,
   line,
   dark,
   mint,
} from "./primitives";

export function StoryCard({ s }: { s: Scene<"finale"> }) {
   return (
      <svg
         data-story-card=""
         width="360"
         height="640"
         viewBox="0 0 360 640"
         aria-hidden="true"
         style={{
            position: "fixed",
            left: -1000,
            top: 0,
            pointerEvents: "none",
         }}
      >
         <rect width="360" height="640" fill={dark} />
         <rect
            x="13"
            y="13"
            width="334"
            height="614"
            rx="24"
            fill="none"
            stroke={line}
         />
         <Text x={180} y={61} size={15} fill={gold}>
            {"HOLDMETOIT   /   " + s.year + " WRAPPED"}
         </Text>
         <circle cx={180} cy={146} r={62} fill="none" stroke={line} />
         <Star x={118} y={142} r={8} />
         <Star x={237} y={120} r={6} />
         <Portrait s={s} x={180} y={146} w={88} />
         <Text x={180} y={233} max={296} size={25} weight={750}>
            {s.name || "My year"}
         </Text>
         <Text x={180} y={266} size={20} max={300} fill={gold}>
            {s.personality}
         </Text>
         <Text x={180} y={295} size={13} max={304} fill={mint}>
            {s.badges.join("   ·   ")}
         </Text>
         <path d="M48 319H312" stroke={line} />
         <Text x={180} y={352} size={14} fill={muted}>
            TOTAL STUDY TIME
         </Text>
         <Text
            x={180}
            y={396}
            size={Math.min(49, 460 / s.clock.length)}
            weight={800}
            fill={gold}
         >
            {s.clock}
         </Text>
         <Text x={180} y={442} max={300} size={15}>
            {s.active + " logged" + (s.streak ? "   ·   " + s.streak : "")}
         </Text>
         <Calendar
            mini
            x={180}
            y={514}
            w={294}
            h={102}
            months={s.months}
            t={Infinity}
         />
         <Text x={180} y={587} max={305} size={13} fill={muted}>
            {s.caption}
         </Text>
      </svg>
   );
}
