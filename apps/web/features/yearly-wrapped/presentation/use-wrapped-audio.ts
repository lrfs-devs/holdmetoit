"use client";
import { useEffect, useRef, useState } from "react";
import type { PlayerEvent } from "./use-story-player";
import type { SceneId } from "../domain/scene.types";
import { cues, mix } from "./audio-cues";

const preference = "hmt:yearly-wrapped:muted";
function remembered() {
   try {
      return localStorage.getItem(preference) === "1";
   } catch {
      return false;
   }
}
function gain(ctx: AudioContext, parent: AudioNode, value: number) {
   const node = ctx.createGain();
   node.gain.value = value;
   node.connect(parent);
   return node;
}

// The story clock delivers milestones. No timer queues to drift during suspension.
export function soundtrack(ctx: AudioContext) {
   const master = gain(ctx, ctx.destination, 1);
   const effects = gain(ctx, master, 0.3);
   const backing = gain(ctx, master, 0.08);
   const tracks = [gain(ctx, backing, 0), gain(ctx, backing, 0)];
   const loading = new AbortController();
   const voices = new Set<AudioScheduledSourceNode>();
   const loops = new Set<AudioBufferSourceNode>();
   let current: SceneId | undefined;
   let started = false;
   let visit = 0;
   const played = new Set<string>();
   function stop(set: Set<AudioScheduledSourceNode>) {
      for (const source of set) {
         source.stop();
         source.disconnect();
      }
      set.clear();
   }
   function pause() {
      master.gain.value = 0;
      stop(voices);
      void ctx.suspend().catch(() => {});
   }
   function play(id: SceneId, elapsed: number) {
      current = id;
      if (document.hidden || loading.signal.aborted) return;
      if (!started) {
         started = true;
         void load("warm", 0);
         void load("bright", 1);
      }
      master.gain.value = 1;
      void ctx.resume().catch(() => {
         master.gain.value = 0;
      });
      const now = ctx.currentTime;
      mix(id).forEach((level, i) => {
         const param = tracks[i].gain;
         const value = param.value;
         param.cancelScheduledValues(now);
         param.setValueAtTime(value, now);
         param.linearRampToValueAtTime(
            level,
            now + (id === "finale" ? Math.max(0, 2 - elapsed / 1000) : 0.6)
         );
      });
   }
   async function load(name: string, i: number) {
      try {
         const response = await fetch("/yearly-wrapped/v1/" + name + ".wav", {
            signal: loading.signal,
         });
         if (!response.ok) return;
         const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
         if (loading.signal.aborted) return;
         const source = ctx.createBufferSource();
         source.buffer = buffer;
         source.loop = true;
         source.connect(tracks[i]);
         source.start(0, ctx.currentTime % buffer.duration);
         loops.add(source);
      } catch {
         /* Missing or undecodable music leaves the effects available. */
      }
   }

   function event(e: PlayerEvent) {
      if (loading.signal.aborted) return;
      switch (e.type) {
         case "exit":
         case "pause":
            pause();
            return;
         case "entry":
            visit++;
            played.clear();
            stop(voices);
            current = e.id;
            return;
         case "play":
         case "resume":
            play(e.id, e.elapsed);
            return;
         case "settled":
            if (e.id === "finale") pause();
            return;
         case "milestone": {
            const sound = cues[e.cue.name];
            const key = [visit, e.id, e.cue.name, e.cue.at].join("/");
            if (
               !sound ||
               current !== e.id ||
               played.has(key) ||
               document.hidden ||
               ctx.state !== "running" ||
               !master.gain.value
            )
               return;
            played.add(key);
            const [notes, spacing, length] = sound;
            const now = ctx.currentTime;
            notes.forEach((note, i) => {
               const at = now + i * spacing;
               const voice = ctx.createOscillator();
               voice.frequency.value = 440 * 2 ** ((note - 69) / 12);
               const envelope = gain(ctx, effects, 0);
               envelope.gain.setValueAtTime(0, at);
               envelope.gain.linearRampToValueAtTime(
                  0.32 / Math.sqrt(notes.length),
                  at + 0.012
               );
               envelope.gain.exponentialRampToValueAtTime(0.0001, at + length);
               voice.connect(envelope);
               voices.add(voice);
               voice.onended = () => {
                  voices.delete(voice);
                  voice.disconnect();
                  envelope.disconnect();
               };
               voice.start(at);
               voice.stop(at + length);
            });
         }
      }
   }
   function close() {
      loading.abort();
      stop(voices);
      stop(loops);
      master.disconnect();
      void ctx.close().catch(() => {});
   }
   return { event, close };
}

export function useWrappedAudio() {
   const player = useRef<ReturnType<typeof soundtrack> | null>(null);
   const [muted, setMuted] = useState(false);
   const playing = useRef<PlayerEvent | null>(null);
   function close() {
      player.current?.close();
      player.current = null;
      playing.current = null;
   }
   useEffect(() => close, []);
   function enable() {
      try {
         const ctx = new AudioContext();
         void ctx.resume().catch(() => {});
         player.current = soundtrack(ctx);
         if (playing.current) player.current.event(playing.current);
         else void ctx.suspend().catch(() => {});
      } catch {
         /* Audio is optional. */
      }
   }
   function launch() {
      close();
      const silent = remembered();
      setMuted(silent);
      if (!silent) enable();
   }
   function toggle() {
      try {
         localStorage.setItem(preference, muted ? "0" : "1");
      } catch {
         /* Session only. */
      }
      setMuted(!muted);
      if (muted) enable();
      else {
         player.current?.close();
         player.current = null;
      }
   }
   function event(e: PlayerEvent) {
      if (e.type === "play" || e.type === "resume") playing.current = e;
      if (
         e.type === "exit" ||
         e.type === "pause" ||
         e.type === "entry" ||
         (e.type === "settled" && e.id === "finale")
      )
         playing.current = null;
      player.current?.event(e);
   }
   return { launch, close, toggle, muted, event };
}
