import {
   Sun,
   CalendarDays,
   Copy,
   BookOpen,
   Flame,
   Compass,
   Users,
   Target,
   Zap,
   Mountain,
   TrendingUp,
   AudioLines,
   Route,
   Dumbbell,
   BatteryCharging,
   Anchor,
   Rocket,
   Bird,
} from "lucide-react";
import { Calendar } from "./calendar";
import {
   type Frame,
   Text,
   Star,
   Portrait,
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
         <Portrait s={s} x={center} y={m ? 231 : 188} w={m ? 78 : 138} />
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
   Unstoppable: [Mountain, gold],
   "Rising Star": [TrendingUp, mint],
   Metronome: [AudioLines, "#c0acff"],
   Marathoner: [Route, "#91dbed"],
   "Heavy Hitter": [Dumbbell, "#ffa698"],
   Powerhouse: [BatteryCharging, "#e0e982"],
   Mainstay: [Anchor, blue],
   "Limit Breaker": [Rocket, "#faaad7"],
   Phoenix: [Bird, "#ff936e"],
   "Weekend Warrior": [Sun, "#ffb278"],
   "Double Take": [Copy, "#ec9ac2"],
   "Three-Month Regular": [CalendarDays, "#bdb1ff"],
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
   const tags = badge.secondary ?? [];
   const extra = tags.length > 0;
   const detailed = Boolean(tags.length || badge.share);
   const [titleY, lineY, reasonY, shareY] = m
      ? extra
         ? [190, 227, 259, 299]
         : detailed
           ? [267, 308, 346, 396]
           : [319, 365, 420, 0]
      : extra
        ? [157, 228, 295, 362]
        : detailed
          ? [222, 296, 360, 431]
          : [283, 359, 435, 0];
   const x = m ? 200 : 794;
   const reveal = progress(t, 1700, 300);
   return (
      <>
         <g
            transform={`translate(${m ? 200 : 303} ${extra && m ? 106 : m ? (detailed ? 145 : 171) : 340}) scale(${extra && m ? 0.3 : m ? (detailed ? 0.48 : 0.57) : 1})`}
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
               <Portrait s={s} x={0} y={-15} w={196} />
               <Star x={-154} y={-89} r={22} color={color} />
               <Star x={130} y={-140} r={12} color={color} />
               <circle cy={145} r={47} fill={color} />
               <Icon x={-26} y={119} size={52} color={dark} />
            </g>
         </g>
         <g opacity={reveal}>
            <Text
               x={x}
               y={titleY}
               size={
                  badge.title === "Three-Month Regular"
                     ? m
                        ? 28
                        : 51
                     : m
                       ? 37
                       : 68
               }
               fill={color}
               max={m ? 355 : 646}
               weight={750}
            >
               {badge.title}
            </Text>
            <Text x={x} y={lineY} size={m ? 18 : 29} max={m ? 360 : 650}>
               {badge.line}
            </Text>
         </g>
         <g opacity={progress(t, 2700, 300)}>
            <Text
               x={x}
               y={reasonY}
               size={m ? 16 : 24}
               fill={muted}
               max={m ? 354 : 650}
               lines={2}
            >
               {badge.reason}
            </Text>
            {badge.share && (
               <Text
                  x={x}
                  y={shareY}
                  size={m ? 15 : 23}
                  max={m ? 358 : 650}
                  fill={color}
               >
                  {badge.share}
               </Text>
            )}
         </g>
         <g opacity={progress(t, 3200, 350)}>
            {tags.map(({ title, line, reason }, i) => {
               const [SecondaryIcon, accent] = badges[title];
               const width = m ? 364 : 654;
               return (
                  <g
                     key={title}
                     transform={`translate(${x} ${(m ? 361 : 466) + i * (m ? 87 : 111)})`}
                  >
                     <rect
                        x={-width / 2}
                        y={m ? -40 : -52}
                        width={width}
                        height={m ? 80 : 104}
                        rx={16}
                        fill={accent}
                        fillOpacity={0.11}
                     />
                     <SecondaryIcon
                        x={-width / 2 + (m ? 12 : 20)}
                        y={m ? -14 : -20}
                        size={m ? 28 : 40}
                        color={accent}
                     />
                     <Text
                        x={m ? 18 : 29}
                        y={m ? -23 : -31}
                        size={m ? 17 : 24}
                        fill={accent}
                        max={width - 75}
                     >
                        {title}
                     </Text>
                     <Text
                        x={m ? 18 : 29}
                        y={m ? -3 : -5}
                        size={m ? 14 : 21}
                        max={width - 75}
                     >
                        {line}
                     </Text>
                     <Text
                        x={m ? 18 : 29}
                        y={m ? 19 : 24}
                        size={m ? 13 : 18}
                        lines={2}
                        fill={muted}
                        max={width - (m ? 62 : 110)}
                     >
                        {reason}
                     </Text>
                  </g>
               );
            })}
         </g>
      </>
   );
}

export function Finale({ s, m, t }: Frame<"finale">) {
   const c = m ? 200 : 600;
   const sweep = progress(t, 650, 1050);
   const label = m ? 245 : 690;
   return (
      <>
         <Portrait s={s} x={m ? 67 : 320} y={m ? 109 : 168} w={m ? 71 : 135} />
         <Text
            x={label}
            y={m ? 92 : 139}
            max={m ? 250 : 555}
            size={m ? 23 : 42}
            weight={750}
         >
            {s.name || "Your year"}
         </Text>
         <Text x={label} y={m ? 127 : 199} size={m ? 18 : 32} fill={gold}>
            {s.personality}
         </Text>
         <g opacity={progress(t, 100, 450)}>
            <Text
               x={c}
               y={m ? 198 : 311}
               size={Math.min(m ? 52 : 90, (m ? 535 : 1080) / s.clock.length)}
               fill={gold}
               weight={800}
            >
               {s.clock}
            </Text>
            {s.streak && (
               <Text x={c} y={m ? 254 : 398} size={m ? 17 : 29}>
                  {s.active + " logged   ·   " + s.streak}
               </Text>
            )}
            <Text
               x={c}
               y={m ? (s.streak ? 288 : 265) : s.streak ? 444 : 414}
               size={m ? 17 : 27}
               fill={muted}
            >
               {s.highlight}
            </Text>
         </g>
         <g opacity={progress(t, 450, 470)}>
            <Calendar
               mini
               x={c}
               y={m ? 350 : 503}
               w={m ? 332 : 590}
               h={m ? 85 : 85}
               months={s.months}
               t={Infinity}
            />
         </g>
         <g opacity={progress(t, 1100, 600)}>
            <Text
               x={c}
               y={m ? 418 : 559}
               max={m ? 352 : 1040}
               lines={2}
               size={m ? 16 : 26}
               fill={gold}
            >
               {s.closing}
            </Text>
         </g>
         {sweep > 0 && sweep < 1 && (
            <g opacity={0.12 * Math.sin(Math.PI * sweep)}>
               <path
                  d={
                     "M" +
                     (sweep * c * 2.6 - c * 0.3) +
                     " 0 l-160 680 h65 l160 -680Z"
                  }
                  fill={gold}
               />
            </g>
         )}
         <Footer m={m} caption={s.caption} t={t} />
      </>
   );
}
