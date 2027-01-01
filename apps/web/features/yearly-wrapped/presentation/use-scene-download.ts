"use client";
import { useRef, useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import type { ReadResult, StoryPayload } from "../domain/replay";
import type { Scene } from "../domain/scene.types";
import { composeStory } from "../domain/story";
import { downloadScene, renderPng } from "./download-scene";

export type Edition = Pick<StoryPayload, "revision" | "portrait"> & {
   scenes: Scene[];
};
export type ExportAccess = {
   refresh: (year: number) => Promise<ReadResult<StoryPayload>>;
   checkSession: () => Promise<number | null>;
   unavailable: () => void;
   shield: boolean;
};
export function useSceneDownload(
   edition: Edition,
   access: ExportAccess,
   index: number,
   visit: number,
   mobile: boolean,
   settle: () => void
) {
   const art = useRef<HTMLDivElement>(null);
   const active = useRef<AbortController | null>(null);
   const [status, setStatus] = useState<
      "idle" | "pending" | "saved" | "failed"
   >("idle");
   const [scenes, setScenes] = useState(edition.scenes);
   const { id, year } = scenes[index];
   useLayoutEffect(() => {
      setStatus("idle");
      return () => {
         active.current?.abort();
         active.current = null;
      };
   }, [visit, mobile, access.shield, edition]);
   const lastFormat = useRef(false);
   async function save(storyCard = false) {
      if (active.current || access.shield || document.hidden) return;
      lastFormat.current = storyCard;
      const request = new AbortController();
      active.current = request;
      const { signal } = request;
      settle();
      setStatus("pending");
      async function read() {
         const result = await access.refresh(year);
         signal.throwIfAborted();
         if (result.kind === "retry") throw Error();
         const expires = await access.checkSession();
         signal.throwIfAborted();
         if (
            !expires ||
            expires <= Date.now() ||
            result.kind !== "ready" ||
            result.data.revision !== edition.revision ||
            result.data.edition.year !== year
         ) {
            access.unavailable();
            return;
         }
         const fresh = composeStory({
            kind: "ready",
            data: { ...result.data, portrait: edition.portrait },
         });
         if (
            fresh.kind !== "ready" ||
            fresh.data.length !== edition.scenes.length ||
            fresh.data.some((frame, i) => frame.id !== edition.scenes[i].id)
         ) {
            access.unavailable();
            return;
         }
         return fresh.data;
      }
      try {
         const fresh = await read();
         if (!fresh || signal.aborted) return;
         flushSync(() => setScenes(fresh));
         const svg = art.current?.querySelector(
            storyCard ? "svg[data-story-card]" : "svg[data-scene]"
         );
         if (
            !(svg instanceof SVGSVGElement) ||
            (storyCard ? id !== "finale" : svg.dataset.scene !== id)
         )
            throw Error();
         const blob = await renderPng(svg, mobile, signal, storyCard);
         // Permissions can change during font loading, image decode or encoding.
         signal.throwIfAborted();
         const latest = await read();
         if (!latest || signal.aborted || document.hidden) return;
         setScenes(latest);
         if (JSON.stringify(latest[index]) !== JSON.stringify(fresh[index])) {
            throw Error();
         }
         downloadScene(blob, year, index, storyCard ? "story" : id);
         setStatus("saved");
      } catch {
         if (!signal.aborted) setStatus("failed");
      } finally {
         if (active.current === request) active.current = null;
      }
   }
   return { art, save, retry: () => save(lastFormat.current), status, scenes };
}
