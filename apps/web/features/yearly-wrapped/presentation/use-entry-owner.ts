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
   const [revoked, revoke] = useState(false);
   useEffect(() => {
      let active = true;
      async function verify() {
         try {
            if (!(await stillOwner(owner)) && active) revoke(true);
         } catch {
            if (active) revoke(true);
         }
      }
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
   }, [owner]);
   return !revoked;
}
