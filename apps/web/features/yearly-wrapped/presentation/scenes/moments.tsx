import { UserRound } from "lucide-react";
import { formatSecondsToClock } from "@/features/study-logs/domain/duration";
import {
   type Frame,
   Heading,
   Portrait,
   Text,
   Star,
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
         <Text
            x={c}
            y={s.milestones.length ? (m ? 324 : 455) : m ? 347 : 514}
            size={m ? 16 : 24}
            fill={muted}
         >
            Hours · Minutes · Seconds
         </Text>
         {s.milestones.map(({ value, label }, i) => {
            const step = m ? 116 : 300;
            const x = c + (i - (s.milestones.length - 1) / 2) * step;
            return (
               <g
                  key={label}
                  transform={`translate(${x} ${m ? 406 : 555})`}
                  opacity={progress(t, 1950 + i * 390, 390)}
               >
                  {i > 0 && (
                     <path d={`M-${step} 0H0`} stroke={gold} strokeWidth={2} />
                  )}
                  <circle r={m ? 5 : 8} fill={gold} />
                  <Text x={0} y={m ? -25 : -35} size={m ? 17 : 29} fill={gold}>
                     {value}
                  </Text>
                  <Text x={0} y={m ? 26 : 38} size={m ? 15 : 23} fill={muted}>
                     {label}
                  </Text>
               </g>
            );
         })}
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
         <Text
            x={c}
            y={m ? 72 : 106}
            fill={muted}
            size={m ? 16 : 24}
            max={m ? 350 : 1060}
         >
            {s.roster}
         </Text>
         {s.names.map((name, i) => {
            const offset = i - (s.names.length - 1) / 2;
            const r = m ? 39 : 75;
            return (
               <g
                  key={i}
                  transform={`translate(${c + offset * (m ? 108 : 260) * (1 + (m ? 0.27 : 0.7) * (1 - progress(t, 0, 1500)))} ${m ? 158 : 231})`}
                  opacity={progress(t, 100, 600)}
               >
                  <circle r={r} fill={dark} stroke={gold} strokeWidth={3} />
                  {name && s.portraits[i] ? (
                     <Portrait
                        x={0}
                        y={0}
                        w={r * 1.9}
                        s={{ name, portrait: s.portraits[i] }}
                     />
                  ) : name ? (
                     <Text x={0} y={0} size={r} max={r * 1.6}>
                        {new Intl.Segmenter()
                           .segment(name)
                           [Symbol.iterator]()
                           .next().value?.segment ?? "?"}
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
export function Buddies({ s, m, t }: Frame<"buddies">) {
   const c = m ? 200 : 600;
   const meet = progress(t, 50, 900);
   const size = s.faces.length === 4 ? 84 : s.faces.length === 3 ? 98 : 118;
   const spacing = size * (1.42 - 0.28 * meet);
   const edge = s.faces.length > 2 ? 215 : 155;
   return (
      <>
         <Heading m={m}>{s.title}</Heading>
         <g
            transform={`translate(${c} ${m ? 181 : 282}) scale(${m ? 0.65 : 1})`}
         >
            {s.faces.length ? (
               <g opacity={meet}>
                  {s.faces.map((face, i) => (
                     <Portrait
                        key={i}
                        s={face}
                        x={(i - (s.faces.length - 1) / 2) * spacing}
                        y={0}
                        w={size}
                     />
                  ))}
               </g>
            ) : (
               [-1, 1].map((side) => {
                  const color = side === 1 ? mint : gold;
                  return (
                     <g
                        key={side}
                        opacity={meet}
                        transform={`translate(${side * (115 - 66 * meet)} 0) rotate(${side * 10})`}
                        stroke={color}
                        strokeWidth={4}
                        strokeLinecap="round"
                     >
                        <rect
                           x={-54}
                           y={-50}
                           width={108}
                           height={106}
                           rx={16}
                           fill={dark}
                        />
                        <path d="M-53 -21H53 M-27 -60v20 M27 -60v20" />
                        <path
                           d="M-20 15l14 14 28 -28"
                           fill="none"
                           strokeWidth={8}
                           strokeLinejoin="round"
                           pathLength={1}
                           strokeDasharray={1}
                           strokeDashoffset={
                              1 - progress(t, 780 + side * 140, 350)
                           }
                        />
                     </g>
                  );
               })
            )}
            <g opacity={progress(t, 1000, 300)}>
               <Star x={-edge} y={-32} r={15} color={mint} />
               <Star x={edge} y={32} r={18} />
               <Star x={edge + 22} y={-5} r={7} />
            </g>
         </g>
         <g opacity={progress(t, 800, 450)}>
            <Text
               x={c}
               y={m ? 264 : 393}
               size={m ? 26 : 42}
               max={m ? 350 : 1050}
               lines={2}
            >
               {s.names}
            </Text>
            <Text
               x={c}
               y={m ? 339 : 486}
               size={m ? 54 : 83}
               weight={750}
               fill={gold}
            >
               {s.days}
            </Text>
            <Text
               x={c}
               y={m ? 404 : 563}
               size={m ? 19 : 29}
               max={m ? 340 : 1050}
               lines={2}
            >
               {s.caption}
            </Text>
            <Text x={c} y={m ? 462 : 621} size={m ? 15 : 22} fill={muted}>
               Same team · Same challenge · Same date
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
export function Together({ s, m, t }: Frame<"together">) {
   const c = m ? 200 : 600;
   return (
      <>
         <Heading m={m}>{s.title}</Heading>
         {s.community && (
            <g>
               <Text
                  x={c}
                  y={m ? 159 : 246}
                  size={m ? 17 : 34}
                  max={m ? 355 : 1060}
                  lines={2}
                  fill={gold}
               >
                  {s.community.share}
               </Text>
               <rect
                  x={m ? 40 : 200}
                  y={m ? 198 : 302}
                  width={m ? 320 : 800}
                  height={m ? 12 : 20}
                  fill={ink}
                  opacity={0.16}
               />
               <rect
                  x={m ? 40 : 200}
                  y={m ? 198 : 302}
                  width={
                     (m ? 320 : 800) *
                     s.community.ratio *
                     progress(t, 300, 1500)
                  }
                  height={m ? 12 : 20}
                  fill={gold}
               />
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
