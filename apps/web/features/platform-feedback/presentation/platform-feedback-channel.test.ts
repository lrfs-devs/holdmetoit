// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
   broadcastPlatformFeedbackHandled,
   PLATFORM_FEEDBACK_CHANNEL,
   subscribeToPlatformFeedbackHandled,
} from "./platform-feedback-channel";

class MockBroadcastChannel {
   static instances: MockBroadcastChannel[] = [];

   readonly name: string;
   private readonly listeners = new Set<(event: MessageEvent) => void>();

   constructor(name: string) {
      this.name = name;
      MockBroadcastChannel.instances.push(this);
   }

   addEventListener(type: string, listener: (event: MessageEvent) => void) {
      if (type === "message") {
         this.listeners.add(listener);
      }
   }

   removeEventListener(type: string, listener: (event: MessageEvent) => void) {
      if (type === "message") {
         this.listeners.delete(listener);
      }
   }

   postMessage(data: unknown) {
      for (const instance of MockBroadcastChannel.instances) {
         if (instance === this || instance.name !== this.name) continue;
         const event = { data } as MessageEvent;
         instance.listeners.forEach((listener) => listener(event));
      }
   }

   close() {
      MockBroadcastChannel.instances = MockBroadcastChannel.instances.filter(
         (instance) => instance !== this
      );
   }
}

const originalBroadcastChannel = globalThis.BroadcastChannel;

describe("platform feedback channel", () => {
   beforeEach(() => {
      MockBroadcastChannel.instances = [];
      globalThis.BroadcastChannel =
         MockBroadcastChannel as unknown as typeof BroadcastChannel;
   });

   afterEach(() => {
      globalThis.BroadcastChannel = originalBroadcastChannel;
      vi.restoreAllMocks();
   });

   it("delivers handled messages to subscribers", () => {
      const onHandled = vi.fn();
      const unsubscribe = subscribeToPlatformFeedbackHandled(onHandled);

      broadcastPlatformFeedbackHandled("form-1");

      expect(onHandled).toHaveBeenCalledWith("form-1", null);

      broadcastPlatformFeedbackHandled("form-1", "chal-1");
      expect(onHandled).toHaveBeenCalledWith("form-1", "chal-1");

      broadcastPlatformFeedbackHandled("form-1", "chal-1", {
         submitted: true,
      });
      expect(onHandled).toHaveBeenCalledWith("form-1", "chal-1", {
         submitted: true,
      });
      unsubscribe();
   });

   it("uses the documented channel name", () => {
      const unsubscribe = subscribeToPlatformFeedbackHandled(() => {});
      expect(MockBroadcastChannel.instances.at(-1)?.name).toBe(
         PLATFORM_FEEDBACK_CHANNEL
      );
      unsubscribe();
   });

   it("stops delivering after unsubscribe", () => {
      const onHandled = vi.fn();
      const unsubscribe = subscribeToPlatformFeedbackHandled(onHandled);

      unsubscribe();
      broadcastPlatformFeedbackHandled("form-1");

      expect(onHandled).not.toHaveBeenCalled();
   });

   it("is a safe no-op when BroadcastChannel is unavailable", () => {
      // @ts-expect-error — simulate older browsers / SSR.
      delete globalThis.BroadcastChannel;

      expect(() => broadcastPlatformFeedbackHandled("form-1")).not.toThrow();

      const unsubscribe = subscribeToPlatformFeedbackHandled(() => {});
      expect(typeof unsubscribe).toBe("function");
      unsubscribe();
   });
});
