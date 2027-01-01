"use client";
import * as Dialog from "@radix-ui/react-dialog";
import { Closing, useClosing } from "./closing";
import { StoryCard } from "./scenes/story-card";
import { StoryDialog } from "./story-dialog";
import Link from "next/link";
import {
   useState,
   useRef,
   useLayoutEffect,
   useEffect,
   useSyncExternalStore,
   type KeyboardEvent,
} from "react";
import {
   Download,
   Volume2,
   VolumeX,
   ArrowLeft,
   ArrowRight,
   Pause,
   Play,
   RotateCcw,
   X,
} from "lucide-react";
import { loadPortrait } from "./portrait";
import type { StoryPayload, ReadResult } from "../domain/replay";
import { composeStory } from "../domain/story";
import type { useWrappedAudio } from "./use-wrapped-audio";
import {
   useSceneDownload,
   type Edition,
   type ExportAccess,
} from "./use-scene-download";
import { SceneArtwork } from "./scene-artwork";
import { type PlayerEvent, useStoryPlayer } from "./use-story-player";
import styles from "./player.module.css";

export type Props = {
   closing?: () => Promise<string | null>;
   year: number;
   load: (year: number) => Promise<ReadResult<StoryPayload>>;
   refresh?: (year: number) => Promise<ReadResult<StoryPayload>>;
   checkSession: () => Promise<number | null>;
   onEvent?: (event: PlayerEvent) => void;
};
function useMedia(query: string) {
   return useSyncExternalStore(
      (listener) => {
         const media = window.matchMedia(query);
         media.addEventListener("change", listener);
         return () => media.removeEventListener("change", listener);
      },
      () => window.matchMedia(query).matches,
      () => false
   );
}

export function YearlyWrappedPlayer(props: Props) {
   return <StoryDialog {...props} Story={PrivateStory} />;
}
function Close() {
   return (
      <Dialog.Close aria-label="Close Wrapped" className={styles.close}>
         <X size={22} />
      </Dialog.Close>
   );
}

export type Sound = { audio: ReturnType<typeof useWrappedAudio> };
export function PrivateStory({
   year,
   load,
   closing,
   refresh = load,
   checkSession,
   onEvent,
   audio,
}: Props & Sound) {
   const [attempt, retry] = useState(0);
   const [result, setResult] = useState<ReadResult<Edition> | null>(null);
   const [shield, setShield] = useState(false);
   const playback = useRef<HTMLDivElement>(null);
   const restoreFocus = useRef<HTMLElement | null>(null);
   useLayoutEffect(() => {
      if (shield) return;
      const previous = restoreFocus.current;
      restoreFocus.current = null;
      if (!previous || !playback.current) return;
      const target =
         playback.current.contains(previous) && !previous.matches(":disabled")
            ? previous
            : playback.current.querySelector<HTMLElement>('[role="group"]');
      target?.focus({ preventScroll: true });
   }, [shield]);
   useEffect(() => {
      let active = true,
         sequence = 0,
         timer: number;
      function fail(kind: "retry" | "unavailable") {
         active = false;
         setResult({ kind });
         setShield(false);
      }
      async function check() {
         if (!active) return;
         const current = ++sequence;
         try {
            const expires = await checkSession();
            if (!active || sequence !== current) return;
            if (!expires || expires <= Date.now()) return fail("unavailable");
            window.clearTimeout(timer);
            // Browser timeouts wrap beyond a signed 32-bit millisecond delay.
            const remaining = expires - Date.now();
            timer =
               remaining > 2_147_483_647
                  ? window.setTimeout(guard, 2_147_483_647)
                  : window.setTimeout(() => fail("unavailable"), remaining);
            setShield(document.hidden);
         } catch {
            if (active && sequence === current) fail("retry");
         }
      }
      async function read() {
         try {
            const response = await load(year);
            if (!active) return;
            if (response.kind !== "ready")
               return setResult({ kind: response.kind });
            if (response.data.edition.year !== year) return fail("unavailable");
            setShield(true);
            await check();
            if (!active) return;
            const portrait = await loadPortrait(response.data.ownerImage);
            if (!active) return;
            const story = composeStory({
               kind: "ready",
               data: { ...response.data, portrait },
            });
            setResult(
               story.kind === "ready"
                  ? {
                       kind: "ready",
                       data: {
                          scenes: story.data,
                          revision: response.data.revision,
                          portrait,
                       },
                    }
                  : story
            );
         } catch {
            if (active) fail("retry");
         }
      }
      function guard() {
         if (!active) return;
         // Hiding the player blurs its active control. Repeated checks may
         // arrive while hidden, before the original focus can be restored.
         const focused = document.activeElement;
         if (
            focused instanceof HTMLElement &&
            playback.current?.contains(focused)
         )
            restoreFocus.current = focused;
         setShield(true);
         if (!document.hidden) void check();
      }
      function pageExit() {
         if (active) fail("unavailable");
      }
      const auth =
         typeof BroadcastChannel !== "undefined"
            ? new BroadcastChannel("next-auth")
            : null;
      auth?.addEventListener("message", guard);
      document.addEventListener("visibilitychange", guard);
      window.addEventListener("focus", guard);
      window.addEventListener("pagehide", pageExit);
      void read();
      return () => {
         active = false;
         window.clearTimeout(timer);
         auth?.close();
         document.removeEventListener("visibilitychange", guard);
         window.removeEventListener("focus", guard);
         window.removeEventListener("pagehide", pageExit);
      };
   }, [attempt, year, load, checkSession]);
   if (result?.kind === "ready")
      return (
         <div className={styles.stage}>
            {shield && (
               <div className={styles.bar}>
                  <span role="status" className="animate-pulse">
                     Checking access…
                  </span>
                  <Close />
               </div>
            )}
            <div ref={playback} hidden={shield}>
               <Playback
                  closing={closing}
                  edition={result.data}
                  access={{
                     shield,
                     refresh,
                     checkSession,
                     unavailable: () => setResult({ kind: "unavailable" }),
                  }}
                  audio={audio}
                  onEvent={onEvent}
               />
            </div>
         </div>
      );
   return (
      <div className={styles.stage}>
         <div className={styles.bar}>
            <span>{year} Wrapped</span>
            <Close />
         </div>
         <div className={styles.message} role="status">
            {!result ? (
               <>
                  <div className={styles.skeleton} />
                  Loading your story…
               </>
            ) : result.kind === "empty" ? (
               <>
                  <h2>No Wrapped to show yet</h2>
                  <p>
                     Stories appear after release for members with recorded
                     study time.
                  </p>
                  <Link href="/challenges">Explore challenges</Link>
               </>
            ) : (
               <>
                  <h2>
                     {result.kind === "retry"
                        ? "We couldn’t load your story."
                        : "This story is unavailable."}
                  </h2>
                  <p>Check your connection and make sure you’re signed in.</p>
                  <button
                     onClick={() => {
                        setResult(null);
                        retry((n) => n + 1);
                     }}
                  >
                     Try again
                  </button>
               </>
            )}
         </div>
      </div>
   );
}

function Playback({
   closing,
   edition,
   access,
   onEvent,
   audio,
}: Pick<Props, "onEvent" | "closing"> &
   Sound & { edition: Edition; access: ExportAccess }) {
   const mobile = useMedia("(max-width: 767px)");
   const reduced = useMedia("(prefers-reduced-motion: reduce)");
   const { visit, index, finished, paused, progress, elapsed, dispatch } =
      useStoryPlayer(edition.scenes, reduced, onEvent, access.shield);
   const { art, save, retry, status, scenes } = useSceneDownload(
      edition,
      access,
      index,
      visit,
      mobile,
      () => dispatch({ type: "manual" })
   );
   const scene = scenes[index];
   const pending = status === "pending";
   const soundLabel = audio.muted ? "Unmute sound" : "Mute sound";

   const ending = useClosing(
      finished && !access.shield && !pending ? closing : undefined,
      visit,
      access.checkSession
   );
   const previous = () => {
      if (ending.message) ending.back();
      else dispatch({ type: "seek", by: -1 });
   };
   const next = () => {
      if (ending.returned) ending.reopen();
      else dispatch({ type: "seek", by: 1 });
   };
   const toggle = () =>
      !pending && dispatch({ type: finished ? "replay" : "toggle" });
   function keyboard(event: KeyboardEvent<HTMLDivElement>) {
      if (
         event.altKey ||
         event.ctrlKey ||
         event.metaKey ||
         event.shiftKey ||
         event.defaultPrevented
      )
         return;
      const control = (event.target as HTMLElement).closest(
         "button,a,input,select,textarea,[contenteditable]"
      );
      if (control && (!control.matches("button") || event.key === " ")) return;
      if (event.key === "ArrowLeft") {
         if (ending.message) event.currentTarget.focus({ preventScroll: true });
         previous();
      } else if (event.key === "ArrowRight") next();
      else if (event.key === " " && !event.repeat && !ending.message) toggle();
      else return;
      event.preventDefault();
   }
   const label = finished ? "Replay" : paused ? "Play" : "Pause";
   const Icon = finished ? RotateCcw : paused ? Play : Pause;
   return (
      <div
         className={styles.content}
         role="group"
         tabIndex={0}
         onKeyDown={keyboard}
         ref={focusStage}
         aria-label="Story controls"
      >
         <div className={styles.bar}>
            <span>{scene.year} Wrapped</span>
            {!ending.message && (
               <div className={styles.notice} role="status">
                  {pending ? (
                     "Preparing image…"
                  ) : status === "saved" ? (
                     "Download started"
                  ) : status === "failed" ? (
                     <button
                        onClick={() => {
                           art.current?.parentElement?.focus({
                              preventScroll: true,
                           });
                           void retry();
                        }}
                     >
                        Couldn’t save · Retry
                     </button>
                  ) : null}
               </div>
            )}
            <span
               className={styles.steps}
               aria-hidden="true"
               style={ending.message ? { visibility: "hidden" } : undefined}
            >
               {scenes.map((s, i) => (
                  <span key={s.id}>
                     <i
                        style={{
                           transform:
                              "scaleX(" +
                              (i < index ? 1 : i === index ? progress : 0) +
                              ")",
                        }}
                     />
                  </span>
               ))}
            </span>
            <span>
               {ending.message
                  ? "Secret letter"
                  : `${index + 1} / ${scenes.length}`}
            </span>
            <button
               className={styles.close}
               aria-label={soundLabel}
               title={soundLabel}
               onClick={audio.toggle}
            >
               {audio.muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
            </button>
            {!ending.message && (
               <button
                  className={styles.close}
                  aria-label="Save PNG"
                  title="Save PNG"
                  aria-disabled={pending}
                  onClick={() => void save()}
               >
                  <Download size={19} />
               </button>
            )}
            <Close />
         </div>
         {ending.message ? (
            <Closing
               message={ending.message}
               opened={ending.opened}
               open={ending.open}
               scroll={ending.scroll}
               year={scene.year}
               mobile={mobile}
            />
         ) : (
            <>
               <div role="status" aria-atomic="true" className="sr-only">
                  {index + 1} of {scenes.length}. {scene.summary}
               </div>
               <div ref={art} className={styles.art} aria-hidden="true">
                  <SceneArtwork
                     key={scene.id}
                     scene={scene}
                     mobile={mobile}
                     elapsed={elapsed}
                  />
                  {scene.id === "finale" && <StoryCard s={scene} />}
               </div>
            </>
         )}
         <div className={styles.controls}>
            <button
               onClick={previous}
               disabled={!index}
               aria-label="Previous scene"
            >
               <ArrowLeft size={20} />
               Back
            </button>
            <button
               aria-disabled={pending}
               onClick={toggle}
               className={styles.primary}
            >
               <Icon size={18} />
               {label}
            </button>
            {!finished || ending.returned ? (
               <button onClick={next} aria-label={"Next scene"}>
                  Next
                  <ArrowRight size={20} />
               </button>
            ) : null}
            {finished && !ending.message && (
               <button
                  aria-label="Save 9:16 story PNG"
                  title="Save 9:16 story PNG"
                  aria-disabled={pending}
                  onClick={() => void save(true)}
               >
                  <Download size={16} />
                  9:16
               </button>
            )}
         </div>
      </div>
   );
}
function focusStage(node: HTMLDivElement | null) {
   node?.focus({ preventScroll: true });
}
