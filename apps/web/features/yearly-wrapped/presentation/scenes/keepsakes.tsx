import { BookOpen, Flame, Compass, Users, Target, Zap } from "lucide-react";
import { Calendar } from "./calendar";
import {
   type Frame,
   Text,
   Star,
   Mascot,
   gold,
   muted,
   mint,
   blue,
   ink,
   line,
   progress,
   dark,
} from "./primitives";

export function Opening({ s, m, t }: Frame<"opening">) {
   const center = m ? 200 : 850;
   return (
      <>
         <g
            transform={`translate(${m ? 200 : 313} ${m ? 139 : 340}) scale(${m ? 0.57 : 1})`}
         >
            <ellipse
               rx={285}
               ry={172}
               transform="rotate(-24)"
               stroke={line}
               strokeWidth={2}
               fill="none"
            />
            <Star x={m ? 255 : 201} y={m ? -130 : -188} r={24} />
            <Star x={-217} y={168} r={16} />
            <Text x={0} y={0} size={188} weight={800} fill={gold}>
               {String(s.year)}
            </Text>
         </g>
         <Mascot
            x={center}
            y={m ? 231 : 188}
            w={m ? 89 : 146}
            variant={s.mascot}
            mood="shy"
         />
         <Text
            x={center}
            y={m ? 313 : 321}
            max={m ? 342 : 532}
            lines={2}
            size={m ? 26 : 42}
         >
            {s.name || "Your " + s.year + " Wrapped"}
         </Text>
         <Text x={center} y={m ? 372 : 425} size={m ? 17 : 26} fill={muted}>
            {s.name
               ? "Here’s what we recorded together."
               : "Here’s your time on HoldMeToIt."}
         </Text>
         <Text x={center} y={m ? 400 : 466} size={m ? 16 : 23} fill={muted}>
            {"Starting in " + s.month}
         </Text>
         <Footer m={m} t={t} caption={s.caption} />
      </>
   );
}
function Footer({ m, t, caption }: { m: boolean; t: number; caption: string }) {
   const c = m ? 200 : 600;
   return (
      <>
         <Text x={c} y={m ? 454 : 603} size={m ? 14 : 21} fill={muted}>
            {caption}
         </Text>
         <path
            d={`M${m ? 47 : 371} ${m ? 472 : 630} h${(m ? 306 : 458) * progress(t, 800, 700)}`}
            stroke={gold}
            strokeWidth={2}
         />
      </>
   );
}

const badges = {
   "First Chapter": [BookOpen, blue],
   "Comeback Kid": [Zap, gold],
   "Steady Spark": [Flame, "var(--color-feedback-warning-text)"],
   "Goal Getter": [Target, mint],
   "Study Buddy": [Users, "var(--color-accent-text)"],
   Pathfinder: [Compass, ink],
} as const;
export function Personality({ s, m, t }: Frame<"personality">) {
   const { badge } = s;
   const [Icon, color] = badges[badge.title];
   const x = m ? 200 : 794;
   const reveal = progress(t, 1700, 300);
   return (
      <>
         <g
            transform={`translate(${m ? 200 : 303} ${m ? 171 : 340}) scale(${m ? 0.57 : 1})`}
            opacity={progress(t, 300, 300)}
         >
            <circle
               r={185}
               stroke={color}
               strokeWidth={2}
               strokeDasharray="3 10"
               fill="none"
            />
            <circle r={162} fill={color} fillOpacity={0.13} />
            <g opacity={0.08 + 0.92 * reveal}>
               <Mascot
                  variant={s.mascot}
                  mood={badge.mood}
                  x={0}
                  y={-15}
                  w={202}
               />
               <Star x={-154} y={-89} r={22} color={color} />
               <Star x={130} y={-140} r={12} color={color} />
               <circle cy={145} r={47} fill={color} />
               <Icon x={-26} y={119} size={52} color={dark} />
            </g>
         </g>
         <g opacity={reveal}>
            <Text
               x={x}
               y={m ? 319 : 283}
               size={m ? 37 : 68}
               fill={color}
               max={m ? 355 : 646}
               weight={750}
            >
               {badge.title}
            </Text>
            <Text x={x} y={m ? 365 : 359} size={m ? 18 : 29}>
               {badge.line}
            </Text>
         </g>
         <g opacity={progress(t, 2700, 300)}>
            <Text
               x={x}
               y={m ? 420 : 435}
               size={m ? 16 : 24}
               fill={muted}
               max={m ? 354 : 650}
               lines={2}
            >
               {badge.reason}
            </Text>
         </g>
      </>
   );
}

export function Finale({ s, m, t }: Frame<"finale">) {
   const c = m ? 200 : 366,
      r = m ? 200 : 926;
   return (
      <>
         <Text
            x={m ? 200 : 600}
            y={m ? 92 : 142}
            max={m ? 343 : 1010}
            size={m ? 24 : 44}
            lines={2}
         >
            {s.name || "Your year"}
         </Text>
         <g opacity={progress(t, 150, 550)}>
            <Text
               x={c}
               y={m ? 166 : 298}
               size={Math.min(m ? 51 : 106, (m ? 535 : 1000) / s.clock.length)}
               weight={750}
               fill={gold}
            >
               {s.clock}
            </Text>
            <Calendar
               mini
               x={c}
               y={m ? 248 : 450}
               w={m ? 332 : 551}
               h={m ? 91 : 153}
               months={s.months}
               t={Infinity}
            />
         </g>
         <g opacity={progress(t, 850, 900)}>
            <Star x={r} y={m ? 314 : 240} r={m ? 11 : 24} />
            <Text x={r} y={m ? 348 : 318} size={m ? 30 : 49}>
               {s.personality}
            </Text>
            <Text x={r} y={m ? 387 : 396} size={m ? 18 : 30}>
               {s.active + " logged"}
            </Text>
            <Text x={r} y={m ? 414 : 445} size={m ? 17 : 27} fill={muted}>
               {s.highlight}
            </Text>
         </g>
         <Footer m={m} caption={s.caption} t={t} />
      </>
   );
}
