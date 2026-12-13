export const PLATFORM_FEEDBACK_CHANNEL = "hmt:platform-feedback";

interface HandledMessage {
   type: "handled";
   formId: string;
   challengeId?: string | null;
   submitted?: boolean;
}

function isBroadcastChannelAvailable(): boolean {
   return (
      typeof window !== "undefined" && typeof BroadcastChannel !== "undefined"
   );
}

/**
 * Notifies other open tabs that a form was handled (submitted or dismissed)
 * so an already-rendered modal can close without another server call.
 */
export function broadcastPlatformFeedbackHandled(
   formId: string,
   challengeId?: string | null,
   options: { submitted?: boolean } = {}
): void {
   if (!isBroadcastChannelAvailable()) {
      return;
   }

   const channel = new BroadcastChannel(PLATFORM_FEEDBACK_CHANNEL);

   try {
      channel.postMessage({
         type: "handled",
         formId,
         ...(challengeId ? { challengeId } : {}),
         ...(options.submitted ? { submitted: true } : {}),
      } satisfies HandledMessage);
   } catch {
      // Cross-tab sync is best-effort; the server cookie/database remains authoritative.
   } finally {
      channel.close();
   }
}

export function subscribeToPlatformFeedbackHandled(
   callback: (
      formId: string,
      challengeId?: string | null,
      options?: { submitted?: boolean }
   ) => void
): () => void {
   if (!isBroadcastChannelAvailable()) {
      return () => {};
   }

   const channel = new BroadcastChannel(PLATFORM_FEEDBACK_CHANNEL);

   const handleMessage = (event: MessageEvent<HandledMessage>) => {
      if (
         event.data?.type === "handled" &&
         typeof event.data.formId === "string"
      ) {
         if (event.data.submitted) {
            callback(event.data.formId, event.data.challengeId ?? null, {
               submitted: true,
            });
         } else {
            callback(event.data.formId, event.data.challengeId ?? null);
         }
      }
   };

   channel.addEventListener("message", handleMessage);

   return () => {
      channel.removeEventListener("message", handleMessage);
      channel.close();
   };
}
