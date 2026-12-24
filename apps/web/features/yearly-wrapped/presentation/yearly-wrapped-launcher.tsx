"use client";
import { useCallback, useEffect, useState } from "react";
import {
   getMyWrapped,
   refreshMyWrappedForExport,
   getMyWrappedSession,
   listMyWrappedYears,
} from "../api/edition.actions";
import * as Dialog from "@radix-ui/react-dialog";
import { StoryDialog } from "./story-dialog";
import type { Props, Sound, PrivateStory } from "./yearly-wrapped-player";
import styles from "./player.module.css";

// Keep the audio gesture and focus management synchronous. Fetch artwork only on open.
function DeferredStory(props: Props & Sound) {
   const [Story, setStory] = useState<typeof PrivateStory>();
   const [failed, setFailed] = useState(false);
   useEffect(() => {
      let active = true;
      import("./yearly-wrapped-player").then(
         (module) => {
            if (active) setStory(() => module.PrivateStory);
         },
         () => {
            if (active) setFailed(true);
         }
      );
      return () => {
         active = false;
      };
   }, []);
   if (Story) return <Story {...props} />;
   return (
      <div className={styles.message}>
         <p role="status" className={failed ? "" : "animate-pulse"}>
            {failed
               ? "Couldn’t load your story. Close and try again."
               : "Loading your story…"}
         </p>
         <Dialog.Close aria-label="Close Wrapped">Close</Dialog.Close>
      </div>
   );
}

async function load(year: number, owner: string) {
   const result = await getMyWrapped(year, owner);
   if (
      result.kind === "unavailable" &&
      (await listMyWrappedYears(owner)).kind === "empty"
   )
      return { kind: "empty" } as const;
   return result;
}

export function YearlyWrappedLauncher({
   owner,
   year,
   allowClosing = false,
}: {
   allowClosing?: boolean;
   owner: string;
   year: number;
}) {
   const checkSession = useCallback(async () => {
      const session = await getMyWrappedSession();
      if (session.kind === "retry") throw new Error("Session check failed");
      return session.kind === "ready" && session.data.id === owner
         ? session.data.expiresAt
         : null;
   }, [owner]);
   const closing = useCallback(async () => {
      const { readClosing } = await import("../api/closing.actions");
      return readClosing(owner);
   }, [owner]);
   const loadMine = useCallback((year: number) => load(year, owner), [owner]);
   const refreshMine = useCallback(
      (year: number) => refreshMyWrappedForExport(year, owner),
      [owner]
   );
   return (
      <StoryDialog
         Story={DeferredStory}
         key={owner + ":" + year}
         year={year}
         load={loadMine}
         closing={allowClosing && year === 2026 ? closing : undefined}
         refresh={refreshMine}
         checkSession={checkSession}
      />
   );
}
