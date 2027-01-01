"use client";

import {
   useLayoutEffect,
   useRef,
   useState,
   type CSSProperties,
   type RefObject,
} from "react";
import player from "./player.module.css";
import { SceneBackdrop } from "./scene-artwork";
import { Star, gold } from "./scenes/primitives";
import styles from "./closing.module.css";

// Wait through the two-second finale animation and leave time to read it.
// Nothing is fetched during playback, and going Back cancels the reveal.
export function useClosing(
   read: (() => Promise<string | null>) | undefined,
   visit: number,
   check: () => Promise<number | null>
) {
   const [message, setMessage] = useState<string | null>(null);
   const [returnedFrom, setReturnedFrom] = useState<number>();
   const [openedAt, setOpenedAt] = useState<number>();
   const scroll = useRef(0);
   const delay = useRef(8500);
   const returned = returnedFrom === visit;
   // Only non-sensitive reading progress survives an access check.
   useLayoutEffect(() => {
      delay.current = 8500;
      scroll.current = 0;
   }, [visit]);
   useLayoutEffect(() => {
      if (!read || returned) return;
      const load = read;
      let active = true;
      let timer: number;
      let deadline: number;
      function clear() {
         active = false;
         window.clearTimeout(timer);
         window.clearTimeout(deadline);
         setMessage(null);
      }
      // A missed broadcast or stalled session request must not leave text
      // visible indefinitely. Never keep it past the verified session expiry.
      async function verify(text?: string) {
         try {
            const expires = await check();
            if (!active) return;
            const remaining = (expires ?? 0) - Date.now();
            if (!(remaining > 0) || document.hidden) return clear();
            if (text) setMessage(text);
            window.clearTimeout(deadline);
            deadline = window.setTimeout(clear, Math.min(remaining, 20000));
            timer = window.setTimeout(() => void verify(), 15000);
         } catch {
            if (active) clear();
         }
      }
      async function reveal() {
         try {
            const text = await load();
            if (active && text && !document.hidden) await verify(text);
         } catch {
            // Keep the regular finale.
         }
      }
      const due = performance.now() + delay.current;
      timer = window.setTimeout(reveal, delay.current);
      return () => {
         delay.current = Math.max(0, due - performance.now());
         clear();
      };
   }, [visit, read, check, returned]);
   return {
      message: read && !returned ? message : null,
      returned,
      opened: openedAt === visit,
      open: () => setOpenedAt(visit),
      scroll,
      back: () => {
         setReturnedFrom(visit);
         setOpenedAt(undefined);
         scroll.current = 0;
      },
      reopen: () => setReturnedFrom(undefined),
   };
}

export function Closing({
   message,
   opened,
   open,
   scroll,
   mobile,
   year,
}: {
   message: string;
   opened: boolean;
   open: () => void;
   scroll: RefObject<number>;
   mobile: boolean;
   year: number;
}) {
   const article = useRef<HTMLElement>(null);
   useLayoutEffect(() => {
      if (!article.current) return;
      article.current.scrollTop = scroll.current;
      focus(article.current);
   }, [opened, scroll]);
   const [heading, ...paragraphs] = message.trimEnd().split(/\n+/);
   const signature = paragraphs.pop();
   const signoff = paragraphs.at(-1)?.endsWith(",") ? paragraphs.pop() : null;
   return (
      <section className={player.art + " " + styles.paper} data-private="true">
         <svg
            aria-hidden="true"
            className={styles.backdrop}
            viewBox={mobile ? "0 0 400 500" : "0 0 1200 675"}
         >
            <SceneBackdrop mobile={mobile} year={year} id="closing-glow" />
            <Lights mobile={mobile} />
         </svg>
         <div aria-hidden="true" className={styles.snow}>
            {Array.from({ length: mobile ? 46 : 104 }, (_, i) => (
               <i
                  key={i}
                  style={
                     {
                        left: ((i * 37 + 7) % 101) + "%",
                        "--rest": ((i * i * 13 + i * 31 + 5) % 101) + "%",
                        animationDuration: 7 + ((i * 7) % 9) + "s",
                        animationDelay: -i * 1.37 + "s",
                     } as CSSProperties
                  }
               />
            ))}
         </div>
         {!opened ? (
            <div className={styles.invite}>
               <button
                  ref={focus}
                  className={styles.envelope}
                  onClick={open}
                  aria-label="Open letter"
                  aria-describedby="letter-hint"
               >
                  <svg aria-hidden="true" viewBox="0 0 112 62">
                     <Star x={9} y={22} r={5} />
                     <Star x={99} y={41} r={6} />
                     <Star x={91} y={8} r={3} />
                     <g
                        transform="translate(56 32) rotate(-7)"
                        shapeRendering="crispEdges"
                     >
                        <path
                           fill={gold}
                           d="M-34 -19h2v-2h64v2h2v38h-2v2h-64v-2h-2z"
                        />
                        <path
                           fill="var(--color-cream)"
                           d="M-32 17l24-19H8l24 19v2h-64z"
                        />
                        <path fill="var(--color-stripe)" d="M-32 -17H32L0 9Z" />
                        <path
                           fill="var(--color-cream)"
                           d="M-32 -19H32v2L0 5l-32-22z"
                        />
                        <path
                           fill="var(--color-crimson)"
                           d="M-10 0h20v6h-2v2H6v2H4v2H2v2h-4v-2h-2v-2h-2V8h-2V6h-2z"
                        />
                        <path
                           fill="var(--color-berry)"
                           d="M-10 -2h2v-2h6v2h4v-2h6v2h2v6H8v2H6v2H4v2H2v2h-4v-2h-2V8h-2V6h-2V4h-2z"
                        />
                        <path fill="var(--color-cream)" d="M-7 -1h3v2h-3z" />
                     </g>
                  </svg>
                  <span id="letter-hint">Psst… this one’s just for you.</span>
                  <strong>Open letter</strong>
               </button>
            </div>
         ) : (
            <article
               tabIndex={0}
               ref={article}
               className={styles.scroll}
               onScroll={(event) => {
                  scroll.current = event.currentTarget.scrollTop;
               }}
            >
               <div className={styles.letter}>
                  <header>
                     <Companions />
                     <h2>{heading}</h2>
                  </header>
                  <div className={styles.note}>
                     {paragraphs.map((line, i) => (
                        <p key={i}>{line}</p>
                     ))}
                     <footer className={styles.signature}>
                        {signoff && <span>{signoff}</span>}
                        {signature}
                     </footer>
                  </div>
               </div>
            </article>
         )}
      </section>
   );
}
function focus(node: HTMLElement | null) {
   node?.focus({ preventScroll: true });
}

function Lights({ mobile }: { mobile: boolean }) {
   return (
      <g
         transform={mobile ? "translate(200 0) scale(.51)" : "translate(600 0)"}
      >
         <path
            d="M-160 -8 Q0 71 160 -8"
            stroke={gold}
            opacity=".55"
            strokeWidth="2"
            fill="none"
         />
         {[-3, -2, -1, 0, 1, 2, 3].map((i) => (
            <g
               key={i}
               transform={`translate(${i * 40} ${31.5 - i * i * 2.47})`}
            >
               <path d="M0 0v10" stroke={gold} strokeWidth="2" />
               {i === 0 ? (
                  <Star x={0} y={21} r={15} />
               ) : (
                  <>
                     <circle
                        cy="16"
                        r="8"
                        fill={Math.abs(i) === 2 ? gold : "var(--color-berry)"}
                     />
                     <circle
                        cx="-2"
                        cy="13"
                        r="2"
                        fill="var(--color-cream)"
                        opacity=".75"
                     />
                  </>
               )}
            </g>
         ))}
      </g>
   );
}

// Draw on a one-unit pixel grid so the two avatars share an outline.
function Companions() {
   return (
      <svg
         aria-hidden="true"
         viewBox="0 0 76 46"
         className={styles.cats}
         shapeRendering="crispEdges"
      >
         <path
            fill={gold}
            d="M4 14h1v2h2v1H5v2H4v-2H2v-1h2zM70 19h1v2h2v1h-2v2h-1v-2h-2v-1h2zM19 4h2v2h-2zM64 9h1v1h-1z"
         />
         <path
            fill="var(--color-berry)"
            d="M26 3h3v1h1V3h3v1h1v3h-1v1h-1v1h-1v1h-1v1h-1v-1h-1v-1h-1v-1h-1V7h-1V4h1z"
         />
         <path
            fill="var(--color-cream)"
            d="M28 6h2v1h-2zM6 40h64v1H6zM13 41h49v1H13z"
         />
         {/* Curled tails */}
         <path
            fill="var(--color-rim)"
            d="M16 40H6v-1H4v-2H2v-3H1v-6h1v-2h4v2h1v5h2v1h7z"
         />
         <path
            fill="var(--color-coal)"
            d="M16 40H7v-2H5v-2H3v-3H2v-5h1v-1h2v1h1v6h2v1h8z"
         />
         <path
            fill="var(--color-ginger)"
            d="M55 40h11v-1h3v-2h2v-2h1v-3h1v-5h-1v-1h-4v1h-1v5h-2v2H55z"
         />
         <path fill="var(--color-stripe)" d="M67 30h6v2h-6zM64 34h2v4h-2z" />
         {/* Ginger tabby */}
         <path
            fill="var(--color-ginger)"
            d="M35 27v-8h1V9h2v1h2v2h2v2h13v-2h2v-2h2V9h2v12h1v2h1v6h-1v2h-2v2h-2v1h2v3h1v3H34z"
         />
         <path
            fill="var(--color-cream)"
            d="M37 29h3v-2h3v-1h6v1h3v2h2v3h-2v2h-2v4h-9v-5h-4zM52 38h1v-1h4v1h1v2h-6zM37 38h1v-1h4v1h1v2h-6z"
         />
         <path
            fill="var(--color-stripe)"
            d="M42 15h2v5h-2zM46 15h2v6h-2zM50 15h2v4h-2zM58 23h5v2h-5zM59 27h4v2h-4zM38 13h1v1h1v1h1v1h-3zM59 13h-1v1h-1v1h-1v1h3z"
         />
         <path
            fill="var(--color-ink)"
            d="M39 24h1v-1h3v1h1v1h-1v-1h-3v1h-1zM50 24h1v-1h3v1h1v1h-1v-1h-3v1h-1zM45 27h3v1h-1v1h2v-1h1v1h-1v1h-2v-1h-1v1h-2v-1h-1v-1h1v1h2v-1h-1z"
         />
         <path fill="var(--color-blush)" d="M38 27h3v1h-3zM53 27h3v1h-3z" />
         {/* Hat */}
         <path
            fill="var(--color-berry)"
            d="M40 13v-3h2V8h2V6h2V4h3V3h3V2h7v1h3v1h2v2h2v2h1v3h1v4h-4v-3h-2v-2h-3v4z"
         />
         <path
            fill="var(--color-crimson)"
            d="M56 7h3v1h2v1h1v1h-3v3h-6v-2h2V9h1z"
         />
         <path
            fill="var(--color-cream)"
            d="M39 13h2v-1h14v1h3v1h1v3h-1v1h-3v-1H41v1h-2v-1h-1v-3h1zM64 13h4v1h1v4h-1v1h-4v-1h-1v-4h1z"
         />
         {/* Black cat */}
         <path
            fill="var(--color-rim)"
            d="M10 23v-9h1v-2h3v1h2v2h2v1h9v-1h2v-2h2v-1h3v2h1v9h1v2h1v5h-1v2h-2v2h-1v1h1v5H10v-5h2v-2h-2v-2H8v-6h1v-2z"
         />
         <path
            fill="var(--color-coal)"
            d="M11 24v-9h1v-2h2v1h1v2h2v1h11v-1h2v-2h2v-1h1v2h1v9h1v2h1v4h-1v1h-2v2h-2v1h1v2h1v4H11v-4h2v-3h-1v-1h-1v-2H9v-4h1v-2z"
         />
         <path
            fill="var(--color-blush)"
            d="M13 16h1v1h1v1h1v1h-3zM32 16h-1v1h-1v1h-1v1h3zM13 28h3v1h-3zM30 28h3v1h-3zM22 27h3v1h-3z"
         />
         <path fill={gold} d="M16 23h3v1h1v3h-4zM27 23h3v1h1v3h-4z" />
         <path fill="var(--color-ink)" d="M17 23h2v3h-2zM28 23h2v3h-2z" />
         <path
            fill="var(--color-cream)"
            d="M17 23h1v1h-1zM28 23h1v1h-1zM23 28h1v1h-1zM20 28h1v1h-1zM21 29h2v1h-2zM24 29h2v1h-2zM26 28h1v1h-1z"
         />
         {/* Knitted scarf and paws */}
         <path
            fill="var(--color-berry)"
            d="M12 32h4v1h15v-1h3v3h-3v1H18v2h-2v2h-5v-2h2v-2h1v-1h-2z"
         />
         <path
            fill="var(--color-cream)"
            d="M16 33h2v3h-2zM23 33h2v3h-2zM30 33h2v2h-2zM13 37h4v1h-4z"
         />
         <path
            fill="var(--color-rim)"
            d="M19 40v-2h1v-1h4v1h1v2zM28 40v-2h1v-1h4v1h1v2z"
         />
         <path fill="var(--color-coal)" d="M20 40v-2h4v2zM29 40v-2h4v2z" />
         {/* Tangerine */}
         <path
            fill="var(--color-leaf)"
            d="M36 36v-2h-2v-2h3v1h1v2h1v-2h2v-1h3v2h-1v1h-3v1z"
         />
         <path
            fill="var(--color-fruit)"
            d="M35 36h6v1h2v5h-2v1h-6v-1h-2v-5h2z"
         />
         <path fill="var(--color-cream)" d="M35 38h2v1h-2z" />
      </svg>
   );
}
