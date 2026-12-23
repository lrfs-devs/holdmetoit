import { memo, useLayoutEffect, useRef, useState } from "react";

import type { Scene, SceneId } from "../../domain/scene.types";

export const ink = "var(--color-text-primary)",
   muted = "var(--color-text-secondary)",
   gold = "var(--color-action-brand-hover)",
   dark = "var(--color-surface-primary)",
   line = "var(--color-border-strong)",
   mint = "var(--color-feedback-success-text)",
   blue = "var(--color-feedback-info-text)";
export type Frame<K extends SceneId> = { s: Scene<K>; m: boolean; t: number };
export const progress = (t: number, start: number, length = 500) =>
   Math.min(1, Math.max(0, (t - start) / length));
type TextProps = {
   x: number;
   y: number;
   size: number;
   children: string;
   fill?: string;
   weight?: number;
   max?: number;
   lines?: 1 | 2;
   anchor?: "middle" | "start" | "end";
};
// Measure native SVG text after font loading. Keep grapheme clusters intact.
export const Text = memo(function Text({
   x,
   y,
   size,
   children,
   fill = ink,
   weight = 600,
   max,
   lines = 1,
   anchor = "middle",
}: TextProps) {
   const probe = useRef<SVGTextElement>(null);
   const [rows, setRows] = useState([children]);
   useLayoutEffect(() => {
      const node = probe.current;
      if (!max || !node?.getComputedTextLength) return;
      let live = true;
      const width = max;
      function fit() {
         if (!live || !node) return;
         const parts = Array.from(
            new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(
               children
            ),
            (p) => p.segment
         );
         const result: string[] = [];
         for (let i = 0; i < lines; i++) {
            const rest = parts.join("");
            node.textContent = rest;
            if (node.getComputedTextLength() <= width) {
               result.push(rest);
               break;
            }
            const suffix = i === lines - 1 ? "…" : "";
            let lo = 0,
               hi = parts.length;
            while (lo < hi) {
               const mid = Math.ceil((lo + hi) / 2);
               node.textContent = parts.slice(0, mid).join("") + suffix;
               if (node.getComputedTextLength() <= width) lo = mid;
               else hi = mid - 1;
            }
            const space = parts.lastIndexOf(" ", lo);
            if (!suffix && space > lo * 0.6) lo = space + 1;
            result.push(parts.splice(0, lo).join("").trim() + suffix);
         }
         node.textContent = "";
         setRows(result);
      }
      fit();
      void document.fonts?.ready.then(fit);
      return () => {
         live = false;
      };
   }, [children, max, lines, size, weight]);
   return (
      <g fontSize={size} fontWeight={weight} fill={fill} textAnchor={anchor}>
         {max && <text ref={probe} visibility="hidden" />}
         {(max ? rows : [children]).map((row, i) => (
            <text
               key={i}
               x={x}
               y={y + (i - (rows.length - 1) / 2) * size * 1.16}
               dominantBaseline="central"
            >
               {row}
            </text>
         ))}
      </g>
   );
});
export function Star({
   x,
   y,
   r = 12,
   color = gold,
}: {
   x: number;
   y: number;
   r?: number;
   color?: string;
}) {
   return (
      <path
         transform={`translate(${x} ${y}) scale(${r / 10})`}
         d="M0 -10 Q1 -1 10 0 Q1 1 0 10 Q-1 1 -10 0 Q-1 -1 0 -10"
         fill={color}
      />
   );
}
export function Portrait({
   s,
   x,
   y,
   w,
}: {
   s: { name: string; portrait?: string };
   x: number;
   y: number;
   w: number;
}) {
   const initial =
      new Intl.Segmenter().segment(s.name.trim())[Symbol.iterator]().next()
         .value?.segment ?? "Y";
   return (
      <g>
         <circle cx={x} cy={y} r={w * 0.59} fill={gold} fillOpacity={0.1} />
         <circle
            cx={x}
            cy={y}
            r={w * 0.53}
            fill={dark}
            stroke={gold}
            strokeWidth={w * 0.021}
         />
         {s.portrait ? (
            <image
               href={s.portrait}
               x={x - w / 2}
               y={y - w / 2}
               width={w}
               height={w}
               style={{
                  clipPath: "circle(50% at center)",
                  transformBox: "fill-box",
               }}
            />
         ) : (
            <Text x={x} y={y} size={w * 0.47} fill={gold}>
               {initial}
            </Text>
         )}
      </g>
   );
}
export function Heading({ children, m }: { children: string; m: boolean }) {
   return (
      <Text
         x={m ? 200 : 600}
         y={m ? 88 : 151}
         max={m ? 354 : 1080}
         size={m ? 27 : 52}
         lines={2}
         weight={700}
      >
         {children}
      </Text>
   );
}
