"use server";

import { closingConfig } from "./closing-config";
import { withOwner } from "./access";
import { readStory } from "../data/edition.repository";

// The launcher account is a stale-tab veto only. Never select an account
// or edition from request data. No message in the normal story or export.
export async function readClosing(expectedOwner: string, ...extra: never[]) {
   const result = await withOwner<string>(
      async (id, _now, expires, discordId) => {
         const { recipient, raw } = closingConfig();
         const denied = { kind: "unavailable" } as const;
         if (
            extra.length ||
            id !== expectedOwner ||
            !recipient ||
            !/^[1-9]\d{16,19}$/.test(recipient) ||
            recipient !== discordId ||
            !(Date.parse(expires) > Date.now())
         )
            return denied;

         const message = raw?.replace(/\\n|\r\n?/g, "\n");
         if (
            !message ||
            !message.split("\n", 1)[0].trim() ||
            message.trimEnd().split("\n").length < 2 ||
            message.includes("\0")
         )
            return denied;

         // Reuse publication, validity and snapshot checks with the real clock.
         const story = await readStory(id, 2026, new Date());
         if (story.kind !== "ready" || !(Date.parse(expires) > Date.now()))
            return denied;
         return { kind: "ready", data: message };
      }
   );
   return result.kind === "ready" ? result.data : null;
}
