import styles from "./christmas-trim.module.css";

function Sprig() {
   return (
      <svg width="96" height="24" viewBox="0 0 96 24" fill="none">
         <g strokeLinecap="round" strokeWidth="2">
            <path
               stroke="var(--color-feedback-success)"
               d="M3 5Q33 20 78 10M13 9l10-5M27 13l12-8M42 14l12-7M58 13l11-6"
            />
            <path
               stroke="var(--color-feedback-success-text)"
               d="M9 8l7 8M20 11l9 9M34 13l11 8M50 14l11 5M65 12l10 3"
            />
         </g>
         <circle cx="24" cy="12" r="3" fill="var(--color-feedback-error)" />
         <path d="M68 12v6" stroke="var(--color-feedback-warning-text)" />
         <circle
            cx="68"
            cy="20"
            r="3.5"
            fill="var(--color-feedback-error-text)"
         />
         <circle
            cx="67"
            cy="19"
            r="1"
            fill="var(--color-feedback-warning-text)"
         />
         <circle
            cx="30"
            cy="9"
            r="2.5"
            fill="var(--color-feedback-error-text)"
         />
         <path
            fill="var(--color-feedback-warning-text)"
            d="M86 4l1.6 5.4L93 11l-5.4 1.6L86 18l-1.6-5.4L79 11l5.4-1.6z"
         />
      </svg>
   );
}

function Ornaments() {
   return (
      <svg width="80" height="142" viewBox="0 0 80 142" fill="none">
         <g stroke="var(--color-feedback-warning-text)" opacity=".65">
            <path d="M16 0v52M44 0v104M68 0v70" />
            <path d="M13 52h6M40 104h8" strokeWidth="4" />
         </g>
         <circle cx="16" cy="63" r="10" fill="var(--color-feedback-success)" />
         <circle cx="44" cy="119" r="14" fill="var(--color-feedback-error)" />
         <g
            stroke="var(--color-feedback-warning-text)"
            strokeLinecap="round"
            strokeWidth="2"
         >
            <path d="M7 64q9 6 18 0M31 117l5 4 4-4 4 4 4-4 4 4 5-4" />
            <path d="M10 60q1-3 4-3M35 114q2-4 6-5" />
         </g>
         <path
            fill="var(--color-feedback-warning-text)"
            d="M68 67l3 7 8 1-6 5 2 8-7-4-7 4 2-8-6-5 8-1z"
         />
      </svg>
   );
}

export function ChristmasTrim() {
   return (
      <div aria-hidden="true" className={styles.trim}>
         <Sprig />
         <svg className={styles.lights} viewBox="0 0 240 28" fill="none">
            <path
               d="M0 2Q120 30 240 2"
               stroke="var(--color-feedback-success)"
               strokeWidth="1.5"
            />
            {[
               [15, 5, "warning"],
               [50, 11, "error"],
               [85, 15, "success"],
               [120, 16, "warning"],
               [155, 15, "error"],
               [190, 11, "success"],
               [225, 5, "warning"],
            ].map(([x, y, color]) => (
               <g key={x} transform={`translate(${x} ${y})`}>
                  <circle
                     r="7"
                     cy="5"
                     fill={`var(--color-feedback-${color})`}
                     opacity=".15"
                  />
                  <ellipse
                     rx="2.6"
                     ry="4"
                     cy="5"
                     fill={`var(--color-feedback-${color}-text)`}
                  />
               </g>
            ))}
         </svg>
         <Sprig />
         <div className={styles.ornaments}>
            <Ornaments />
            <Ornaments />
         </div>
         <div className={styles.snow} />
      </div>
   );
}
