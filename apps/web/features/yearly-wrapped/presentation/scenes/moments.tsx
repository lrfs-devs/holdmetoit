import { UserRound } from "lucide-react";
import { formatSecondsToClock } from "@/features/study-logs/domain/duration";
import {
   type Frame,
   Heading,
   Text,
   Star,
   Mascot,
   gold,
   muted,
   line,
   mint,
   ink,
   dark,
   progress,
} from "./primitives";

export function Time({ s, m, t }: Frame<"time">) {
   const c = m ? 200 : 600;
   const value =
      t >= 2000
         ? s.clock
         : formatSecondsToClock(Math.floor(s.seconds * progress(t, 0, 2000)));
   return (
      <>
         <Star x={c} y={m ? 122 : 156} r={m ? 21 : 28} />
         <Text x={c} y={m ? 198 : 245} size={m ? 20 : 34}>
            {s.title}
         </Text>
         <Text
            x={c}
            y={m ? 272 : 372}
            size={Math.min(m ? 65 : 175, (m ? 531 : 1660) / s.clock.length)}
            weight={750}
            fill={gold}
         >
            {value}
         </Text>
         <Text x={c} y={m ? 347 : 514} size={m ? 16 : 24} fill={muted}>
            Hours · Minutes · Seconds
         </Text>
      </>
   );
}
export function Journey({ s, m, t }: Frame<"journey">) {
   const n = s.markers.length;
   return (
      <>
         <Heading m={m}>{s.title}</Heading>
         {s.markers.map(({ value, label }, i) => {
            const offset = i - (n - 1) / 2;
            return (
               <g
                  key={i}
                  transform={`translate(${m ? 55 : 600 + offset * 365} ${m ? 283 + offset * 106 : 330})`}
                  opacity={progress(t, i * 670, 570)}
               >
                  {i < n - 1 && (
                     <path
                        d={m ? "M0 0v106" : "M0 0h365"}
                        stroke={line}
                        strokeWidth={3}
                     />
                  )}
                  <circle r={10} fill={gold} />
                  <Text
                     x={m ? 40 : 0}
                     y={m ? -24 : -58}
                     anchor={m ? "start" : "middle"}
                     size={m ? 16 : 25}
                     fill={gold}
                  >
                     {label}
                  </Text>
                  <Text
                     x={m ? 40 : 0}
                     y={m ? 16 : 89}
                     max={m ? 276 : 328}
                     lines={2}
                     anchor={m ? "start" : "middle"}
                     size={m ? 21 : 32}
                  >
                     {value}
                  </Text>
               </g>
            );
         })}
      </>
   );
}
export function Tiles({ s, m, t }: Frame<"records" | "commitments">) {
   const check = s.id === "commitments";
   const c = m ? 200 : 600;
   return (
      <>
         <Heading m={m}>{s.title}</Heading>
         {check && (
            <path
               transform={`translate(${c} ${m ? 158 : 244})`}
               d="M-23 0l15 15 34 -34"
               fill="none"
               stroke={mint}
               strokeWidth={8}
               strokeLinecap="round"
               pathLength={1}
               strokeDasharray={1}
               strokeDashoffset={1 - progress(t, 100, 700)}
            />
         )}
         {s.tiles.map(({ value, label }, i) => {
            const offset = i - (s.tiles.length - 1) / 2;
            return (
               <g
                  key={i}
                  transform={`translate(${m ? 200 : 600 + offset * 527} ${(m ? 302 : 390) + (m ? offset * 125 : 0)})`}
                  opacity={progress(t, (check ? 850 : 0) + i * 400)}
               >
                  <rect
                     x={m ? -167 : -250}
                     y={m ? -54 : -107}
                     width={m ? 334 : 500}
                     height={m ? 110 : 225}
                     rx={24}
                     fill="var(--color-surface-elevated)"
                     stroke={line}
                  />
                  <Text
                     x={0}
                     y={m ? -13 : -21}
                     size={check ? (m ? 47 : 94) : m ? 32 : 53}
                     fill={check ? mint : gold}
                     max={m ? 306 : 465}
                  >
                     {value}
                  </Text>
                  <Text x={0} y={m ? 28 : 62} size={m ? 17 : 24}>
                     {label}
                  </Text>
               </g>
            );
         })}
      </>
   );
}
export function Teammates({ s, m, t }: Frame<"teammates">) {
   const c = m ? 200 : 600;
   return (
      <>
         {s.names.map((name, i) => {
            const offset = i - (s.names.length - 1) / 2;
            const r = m ? 39 : 75;
            return (
               <g
                  key={i}
                  transform={`translate(${c + offset * (m ? 108 : 260) * (2 - progress(t, 0, 1500))} ${m ? 150 : 218})`}
                  opacity={progress(t, 100, 600)}
               >
                  <circle r={r} fill={dark} stroke={gold} strokeWidth={3} />
                  {name ? (
                     <Text x={0} y={0} size={r} max={r * 1.6}>
                        {Array.from(name)[0]}
                     </Text>
                  ) : (
                     <UserRound x={-r / 2} y={-r / 2} size={r} color={muted} />
                  )}
                  {s.names.length > 1 && (
                     <Text
                        x={0}
                        y={r * 1.65}
                        size={m ? 15 : 24}
                        max={m ? 99 : 228}
                        lines={2}
                     >
                        {name || "Teammate"}
                     </Text>
                  )}
               </g>
            );
         })}
         <g opacity={progress(t, 1550, 450)}>
            <Text
               x={c}
               y={m ? 299 : 437}
               size={m ? 26 : 54}
               fill={gold}
               max={m ? 350 : 1070}
               lines={2}
            >
               {s.title}
            </Text>
            <Text
               x={c}
               y={m ? 377 : 524}
               max={m ? 341 : 1010}
               lines={2}
               size={m ? 22 : 33}
            >
               {s.caption}
            </Text>
         </g>
      </>
   );
}
export function Team({ s, m, t }: Frame<"team">) {
   const c = m ? 200 : 600;
   return (
      <>
         <g
            transform={`translate(${c} ${m ? 182 : 262}) scale(${(0.75 + 0.25 * progress(t, 650, 350)) * (m ? 0.68 : 1)})`}
            opacity={progress(t, 500)}
         >
            <circle
               r={125}
               fill="none"
               stroke={gold}
               strokeWidth={4}
               strokeDasharray="2 9"
            />
            <Star x={-112} y={-76} r={26} />
            <Text x={0} y={0} size={106} fill={gold}>
               1st
            </Text>
         </g>
         <Text
            x={c}
            y={m ? 318 : 466}
            size={m ? 24 : 51}
            max={m ? 360 : 1050}
            lines={2}
         >
            {s.title}
         </Text>
         <Text
            x={c}
            y={m ? 388 : 547}
            size={m ? 23 : 31}
            fill={muted}
            max={m ? 337 : 1000}
            lines={2}
         >
            {s.event}
         </Text>
      </>
   );
}
export function Roast({ s, m, t }: Frame<"roast">) {
   const c = m ? 200 : 600;
   const r = m ? 72 : 112;
   return (
      <>
         <circle
            cx={c}
            cy={m ? 170 : 242}
            r={r}
            fill="none"
            stroke={line}
            strokeWidth={5}
         />
         <g opacity={progress(t, 100, 400)}>
            <Mascot
               x={c + r * 0.24}
               y={(m ? 174 : 248) + r * (1 - progress(t, 100, 400))}
               w={r * 1.6}
               mood="shy"
               variant={s.mascot}
            />
         </g>
         <Text
            x={c}
            y={m ? 326 : 460}
            max={m ? 341 : 1090}
            lines={2}
            size={m ? 27 : 48}
         >
            {s.title}
         </Text>
         <Text x={c} y={m ? 408 : 554} size={m ? 20 : 32} fill={gold}>
            {s.count}
         </Text>
      </>
   );
}
export function Together({ s, m, t }: Frame<"together">) {
   const c = m ? 200 : 600;
   return (
      <>
         <Heading m={m}>{s.title}</Heading>
         {s.community && (
            <g
               transform={`translate(${c} ${m ? 184 : 270}) scale(${m ? 0.43 : 1})`}
            >
               {Array.from({ length: 155 }, (_, i) => (
                  <circle
                     key={i}
                     cx={((i % 31) - 15) * 24}
                     cy={(Math.floor(i / 31) - 2) * 24}
                     r={i === 77 ? 10 : 5}
                     fill={i === 77 && t >= 2000 ? gold : ink}
                     opacity={
                        0.1 + 0.9 * progress(t, ((i * 67) % 155) * 10, 420)
                     }
                  />
               ))}
            </g>
         )}
         {[
            ...(s.community
               ? [{ value: s.community.clock, label: s.community.members }]
               : []),
            { value: s.own, label: "Your part" },
         ].map(({ value, label }, i) => (
            <g
               key={label}
               transform={`translate(${m || !s.community ? c : 330 + i * 540} ${m ? (s.community ? 271 + 110 * i : 270) : 460})`}
            >
               <Text
                  x={0}
                  y={0}
                  size={Math.min(m ? 43 : 70, (m ? 532 : 805) / value.length)}
                  fill={label === "Your part" ? gold : ink}
               >
                  {value}
               </Text>
               <Text x={0} y={m ? 44 : 75} size={m ? 18 : 25} fill={muted}>
                  {label}
               </Text>
            </g>
         ))}
      </>
   );
}
