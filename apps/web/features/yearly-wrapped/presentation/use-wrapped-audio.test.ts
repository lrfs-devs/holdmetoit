// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { soundtrack } from "./use-wrapped-audio";
import type { SceneId } from "../domain/scene.types";

afterEach(() => vi.unstubAllGlobals());
function setup() {
   const source = () => ({
      start: vi.fn(),
      stop: vi.fn(),
      connect: vi.fn(),
      disconnect: vi.fn(),
      frequency: { value: 0 },
   });
   const gain = () => ({
      connect: vi.fn(),
      disconnect: vi.fn(),
      gain: {
         value: 0,
         cancelScheduledValues: vi.fn(),
         setValueAtTime: vi.fn(),
         linearRampToValueAtTime: vi.fn(),
         exponentialRampToValueAtTime: vi.fn(),
      },
   });
   const ctx = {
      state: "running",
      currentTime: 0,
      createGain: vi.fn(gain),
      createOscillator: vi.fn(source),
      createBufferSource: vi.fn(source),
      resume: vi.fn(async () => {}),
      suspend: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
      decodeAudioData: vi.fn(async () => ({ duration: 8 })),
   };
   const { event, close } = soundtrack(ctx as unknown as AudioContext);
   function enter(id: SceneId) {
      event({ type: "entry", id, elapsed: 0 });
      event({ type: "play", id, elapsed: 0 });
   }
   return { ctx, event, close, enter };
}
it("crossfades without restarting, deduplicates marks per visit, cancels delayed voices and releases both loops", async () => {
   vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
         ok: true,
         arrayBuffer: async () => new ArrayBuffer(8),
      }))
   );
   const { ctx, enter, event, close } = setup();
   enter("opening");
   await vi.waitFor(() =>
      expect(ctx.createBufferSource).toHaveBeenCalledTimes(2)
   );
   const [master, effects, backing, warm, bright] =
      ctx.createGain.mock.results.map((r) => r.value.gain);
   expect([effects.value, backing.value]).toEqual([0.3, 0.08]);
   expect(warm.linearRampToValueAtTime).toHaveBeenCalledWith(1, 0.6);
   ctx.currentTime = 4;
   enter("comeback");
   expect(bright.linearRampToValueAtTime).toHaveBeenLastCalledWith(1, 4.6);
   const cue = {
      type: "milestone",
      id: "comeback",
      cue: { name: "finish", at: 5000 },
   } as const;
   ctx.currentTime = 9;
   event(cue);
   event(cue);
   expect(ctx.createOscillator).toHaveBeenCalledTimes(3);
   event({ type: "pause", id: "comeback", elapsed: 5000 });
   expect(master.value).toBe(0);
   expect(ctx.suspend).toHaveBeenCalled();
   for (const voice of ctx.createOscillator.mock.results)
      expect(voice.value.stop).toHaveBeenLastCalledWith();
   event({ type: "resume", id: "comeback", elapsed: 5000 });
   event(cue);
   enter("growth");
   event(cue);
   expect(ctx.createOscillator).toHaveBeenCalledTimes(3);
   expect(warm.linearRampToValueAtTime).toHaveBeenLastCalledWith(0.35, 9.6);
   enter("comeback");
   event(cue);
   expect(ctx.createOscillator).toHaveBeenCalledTimes(6);
   enter("peak");
   expect(warm.linearRampToValueAtTime).toHaveBeenLastCalledWith(1, 9.6);
   enter("finale");
   expect(warm.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, 11);
   event({ type: "resume", id: "finale", elapsed: 1500 });
   expect(warm.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, 9.5);
   close();
   for (const sound of [
      ...ctx.createOscillator.mock.results,
      ...ctx.createBufferSource.mock.results,
   ])
      expect(sound.value.disconnect).toHaveBeenCalled();
   expect(ctx.close).toHaveBeenCalledOnce();
});
it("never starts late loops after closing while decode is pending", async () => {
   const pending = Promise.withResolvers<Response>();
   vi.stubGlobal("fetch", async () => (await pending.promise).clone());
   const { ctx, close, enter } = setup();
   enter("opening");
   close();
   pending.resolve(new Response(new ArrayBuffer(4)));
   await vi.waitFor(() => expect(ctx.decodeAudioData).toHaveBeenCalledTimes(2));
   expect(ctx.createBufferSource).not.toHaveBeenCalled();
});
