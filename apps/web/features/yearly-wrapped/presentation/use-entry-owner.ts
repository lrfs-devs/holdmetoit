"use client";
import { useEffect, useState } from "react";
import { getMyWrappedSession } from "../api/edition.actions";

export async function stillOwner(owner: string) {
   const session = await getMyWrappedSession();
   if (session.kind === "retry") throw new Error("Session check failed");
   return session.kind === "ready" && session.data.id === owner;
}

// The page can survive sign-out in another tab or a browser history restore.
export function useEntryOwner(owner: string) {
   const [status, setStatus] = useState<"ready" | "retry" | "revoked">("ready");
   const [attempt, reload] = useState(0);
   useEffect(() => {
      let active = true,
         sequence = 0;
      async function verify() {
         const check = ++sequence;
         try {
            const allowed = await stillOwner(owner);
            if (active && check === sequence)
               setStatus(allowed ? "ready" : "revoked");
         } catch {
            if (active && check === sequence) setStatus("retry");
         }
      }
      if (attempt) void verify();
      const channel =
         typeof BroadcastChannel === "undefined"
            ? null
            : new BroadcastChannel("next-auth");
      channel?.addEventListener("message", verify);
      window.addEventListener("focus", verify);
      window.addEventListener("pageshow", verify);
      return () => {
         active = false;
         channel?.close();
         window.removeEventListener("focus", verify);
         window.removeEventListener("pageshow", verify);
      };
   }, [owner, attempt]);
   return { status, retry: () => reload((n) => n + 1) };
}
