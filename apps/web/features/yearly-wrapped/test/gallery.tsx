// Bundled in memory by scripts/test-yearly-player.ts. Never imported by Next.
import { createRoot } from "react-dom/client";
import "@/app/globals.css";
import { YearlyWrappedPlayer } from "../presentation/yearly-wrapped-player";

createRoot(document.getElementById("gallery")!).render(
   <YearlyWrappedPlayer
      year={2026}
      closing={async () => (await fetch("/closing")).json()}
      load={async () => (await fetch("/fixture")).json()}
      checkSession={async () => (await fetch("/session")).json()}
   />
);
