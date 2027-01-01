import { memo } from "react";
import type { Month } from "../../domain/scene.types";
import {
   type Frame,
   Text,
   muted,
   line,
   gold,
   ink,
   progress,
} from "./primitives";

const Cell = memo(function Cell({
   x,
   y,
   size,
   cell,
   lit,
   focus,
}: {
   x: number;
   y: number;
   size: number;
   cell: Month["cells"][number];
   lit: boolean;
   focus: boolean;
}) {
   const level = cell.level;
   const color = typeof level === "number" && level ? gold : line;
   return (
      <g transform={`translate(${x} ${y})`}>
         <title>{cell.description}</title>
         <rect
            width={size}
            height={size}
            rx={size * 0.2}
            fill={color}
            fillOpacity={
               level === "outside"
                  ? 0.32
                  : typeof level === "number" && level > 0
                    ? lit
                       ? level * 0.22 + 0.12
                       : 0.06
                    : 1
            }
            stroke={focus ? ink : "none"}
            strokeWidth={Math.min(size * 0.25, 2)}
         />
      </g>
   );
});

export function Calendar({
   months,
   t,
   x,
   y,
   w,
   h,
   mini = false,
}: {
   months: Month[];
   t: number;
   x: number;
   y: number;
   w: number;
   h: number;
   mini?: boolean;
}) {
   const cols = Math.min(months.length, 6);
   const rows = Math.ceil(months.length / cols);
   const label = mini ? 0 : w < 400 ? 13 : 21;
   const step = Math.min(
      w / cols / 7,
      (h / rows - label * 1.6) / 8,
      mini ? 10 : 24
   );
   const lastWeek = months.at(-1)!.cells.at(-1)!.week || 1;
   return (
      <g
         transform={`translate(${x - cols * 3.5 * step} ${y - (rows * (8 * step + label * 1.6)) / 2})`}
      >
         {months.map(({ label: name, cells }, i) => (
            <g
               key={name}
               transform={`translate(${(i % cols) * 7 * step + step * 0.6} ${Math.floor(i / cols) * (step * 8 + label * 1.6)})`}
            >
               {!mini && (
                  <Text
                     x={0}
                     y={label / 2}
                     size={label}
                     anchor="start"
                     fill={muted}
                  >
                     {name}
                  </Text>
               )}
               {cells.map((cell) => (
                  <Cell
                     key={cell.day}
                     cell={cell}
                     x={cell.column * step}
                     y={label * 1.6 + cell.row * step}
                     size={step * 0.81}
                     lit={mini || t >= 400 + (2600 * cell.week) / lastWeek}
                     focus={cell.best && t >= 3500}
                  />
               ))}
            </g>
         ))}
      </g>
   );
}

export function Heatmap({ s, m, t }: Frame<"heatmap">) {
   const center = m ? 200 : 385,
      side = m ? 200 : 934;
   return (
      <>
         <Text
            x={side}
            y={m ? 77 : 226}
            size={m ? 39 : 72}
            weight={750}
            fill={gold}
         >
            {s.active}
         </Text>
         <Text x={side} y={m ? 111 : 288} size={m ? 17 : 25}>
            with study time recorded
         </Text>
         <g opacity={progress(t, 3400, 350)}>
            <Text x={side} y={m ? 139 : 377} size={m ? 16 : 25} fill={muted}>
               {(s.active === "1 day" ? "Logged" : "Best day") +
                  " · " +
                  s.spotlight}
            </Text>
         </g>
         {s.run && (
            <g opacity={progress(t, 4050)}>
               <Text x={side} y={m ? 164 : 422} size={m ? 16 : 25}>
                  {s.run}
               </Text>
            </g>
         )}
         <Calendar
            months={s.months}
            t={t}
            x={center}
            y={m && s.rhythm ? 261 : m ? 300 : 316}
            w={m ? 352 : 652}
            h={m && s.rhythm ? 174 : m ? 250 : 350}
         />
         <g
            transform={`translate(${center + (m ? 45 : 70)} ${m ? (s.rhythm ? 358 : 448) : 535}) scale(${m ? 0.64 : 1})`}
         >
            <Text x={-212} y={0} size={21}>
               Less
            </Text>
            {[1, 2, 3, 4].map((i) => (
               <rect
                  key={i}
                  x={-203 + i * 23}
                  y={-9}
                  width={18}
                  height={18}
                  rx={4}
                  fill={gold}
                  fillOpacity={0.12 + i * 0.22}
               />
            ))}
            <Text x={-57} y={0} size={21}>
               More
            </Text>
            <rect x={3} y={-9} width={18} height={18} rx={4} fill={line} />
            <Text x={62} y={0} size={21}>
               No log
            </Text>
         </g>
         <Text
            x={center}
            y={m ? (s.rhythm ? 378 : 474) : 575}
            size={m ? 13 : 18}
            fill={muted}
         >
            Dimmed days fall outside coverage
         </Text>
         {s.rhythm && (
            <g
               transform={`translate(${side} ${m ? 459 : 586})`}
               opacity={progress(t, 4450, 400)}
            >
               <Text x={0} y={m ? -56 : -102} size={m ? 16 : 25} fill={gold}>
                  {s.rhythm.caption}
               </Text>
               {s.rhythm.bars.map(({ label, count, ratio }, i) => {
                  const height =
                     ratio * (m ? 20 : 48) * progress(t, 4500 + i * 75, 550);
                  return (
                     <g
                        key={label}
                        transform={`translate(${(i - 3) * (m ? 46 : 56)} 0)`}
                     >
                        <rect
                           x={-12}
                           y={-height}
                           width={24}
                           height={height}
                           rx={3}
                           fill={ratio === 1 ? gold : muted}
                        />
                        <Text
                           x={0}
                           y={-height - (m ? 10 : 15)}
                           size={m ? 13 : 19}
                        >
                           {String(count)}
                        </Text>
                        <Text
                           x={0}
                           y={m ? 16 : 23}
                           size={m ? 13 : 18}
                           fill={muted}
                        >
                           {label}
                        </Text>
                     </g>
                  );
               })}
            </g>
         )}
      </>
   );
}
