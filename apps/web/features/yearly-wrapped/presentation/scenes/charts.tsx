import {
   type Frame,
   Text,
   Heading,
   gold,
   muted,
   line,
   ink,
   progress,
   mint,
} from "./primitives";

export function Comeback({ s, m, t }: Frame<"comeback">) {
   const width = m ? 316 : 925,
      height = m ? 137 : 200,
      x = m ? 42 : 138,
      y = m ? 226 : 270,
      c = m ? 200 : 600;
   const points = [{ x: 0, credit: 0, pace: 0 }, ...s.points];
   const gap = s.points[s.gapIndex];
   const fraction =
      gap.x * progress(t, 0, 2000) + (1 - gap.x) * progress(t, 3000, 2000);
   function path(key: "pace" | "credit", limit: number) {
      return points
         .map((p, i) => {
            const prev = points[i - 1];
            if (prev && prev.x >= limit) return "";
            const value =
               p.x <= limit
                  ? p[key]
                  : prev[key] +
                    ((p[key] - prev[key]) * (limit - prev.x)) / (p.x - prev.x);
            return (
               (i ? "L" : "M") +
               width * Math.min(p.x, limit) +
               " " +
               height * (1 - value)
            );
         })
         .join(" ");
   }
   return (
      <>
         <Text x={c} y={m ? 77 : 113} size={m ? 30 : 51}>
            {s.title}
         </Text>
         <Text
            x={c}
            y={m ? 125 : 176}
            max={m ? 345 : 1040}
            lines={2}
            size={m ? 18 : 27}
            fill={muted}
         >
            {s.event}
         </Text>
         <g opacity={progress(t, 1750, 250)}>
            <Text x={c} y={m ? 184 : 234} size={m ? 18 : 26} fill={gold}>
               {s.gap}
            </Text>
         </g>
         <g
            transform={`translate(${x} ${y})`}
            fill="none"
            strokeWidth={m ? 3 : 5}
            strokeLinecap="round"
         >
            {[0, 0.5, 1].map((n) => (
               <path
                  key={n}
                  d={`M0 ${height * n}h${width}`}
                  stroke={line}
                  strokeWidth={1}
               />
            ))}
            <path d={path("pace", 1)} stroke={muted} strokeDasharray="9 11" />
            <path d={path("credit", fraction)} stroke={gold} />
            <g opacity={progress(t, 1800, 200)}>
               <line
                  x1={gap.x * width}
                  x2={gap.x * width}
                  y1={height * (1 - gap.pace)}
                  y2={height * (1 - gap.credit)}
                  stroke={ink}
                  strokeDasharray="2 6"
               />
               <circle
                  cx={gap.x * width}
                  cy={height * (1 - gap.credit)}
                  r={m ? 5 : 8}
                  fill={gold}
               />
            </g>
         </g>
         <g
            transform={`translate(${c} ${m ? 389 : 518}) scale(${m ? 0.74 : 1})`}
         >
            <path d="M-138 0h46" stroke={gold} strokeWidth={5} />
            <Text x={-40} y={0} size={21}>
               Credit
            </Text>
            <path
               d="M26 0h46"
               stroke={muted}
               strokeWidth={4}
               strokeDasharray="8 6"
            />
            <Text x={111} y={0} size={21}>
               Pace
            </Text>
         </g>
         <g opacity={progress(t, 4750, 350)}>
            <Text
               x={m ? 200 : 380}
               y={m ? 428 : 587}
               size={m ? 17 : 26}
               fill={muted}
            >
               {s.target}
            </Text>
            <Text
               x={m ? 200 : 790}
               y={m ? 456 : 587}
               size={m ? 18 : 26}
               fill={mint}
            >
               {s.finish}
            </Text>
         </g>
      </>
   );
}
export function Peak({ s, m, t }: Frame<"peak">) {
   const x = m ? 200 : 319;
   const step = m ? 45 : 72;
   return (
      <>
         <Heading m={m}>{s.title}</Heading>
         <g opacity={progress(t, 1650, 350)}>
            <Text x={x} y={m ? 171 : 333} size={m ? 50 : 87} fill={gold}>
               {s.clock}
            </Text>
         </g>
         <Text x={x} y={m ? 224 : 418} size={m ? 20 : 32}>
            {s.range}
         </Text>
         {s.bars.map((b, i) => {
            const height =
               b.ratio * (m ? 140 : 230) * progress(t, i * 80, 1020);
            return (
               <g
                  key={i}
                  transform={`translate(${(m ? 200 : 864) + (i - 3) * step} ${m ? 406 : 480})`}
               >
                  <title>{b.clock}</title>
                  <rect
                     x={-step * 0.32}
                     y={-Math.max(2, height)}
                     width={step * 0.64}
                     height={Math.max(2, height)}
                     rx={6}
                     fill={b.ratio === 1 ? gold : muted}
                  />
                  <Text x={0} y={m ? 25 : 38} size={m ? 15 : 22}>
                     {b.day}
                  </Text>
               </g>
            );
         })}
      </>
   );
}
export function Growth({ s, m, t }: Frame<"growth">) {
   const w = m ? 316 : 860;
   return (
      <>
         <Heading m={m}>{s.title}</Heading>
         {[s.first, s.latest].map((value, i) => (
            <g
               key={i}
               transform={`translate(${m ? 42 : 170} ${(m ? 183 : 274) + i * (m ? 126 : 150)})`}
            >
               <Text x={0} anchor="start" y={0} size={m ? 16 : 28}>
                  {i ? "Latest three" : "First three"}
               </Text>
               <Text x={w} anchor="end" y={0} size={m ? 23 : 38}>
                  {value}
               </Text>
               <rect
                  y={m ? 27 : 42}
                  width={w * (i ? 1 : s.ratio) * progress(t, i * 500, 900)}
                  height={m ? 27 : 44}
                  rx={9}
                  fill={i ? gold : muted}
               />
            </g>
         ))}
         <Text
            x={m ? 200 : 600}
            y={m ? 437 : 575}
            size={m ? 15 : 23}
            fill={muted}
         >
            Daily average across comparable challenges
         </Text>
      </>
   );
}
