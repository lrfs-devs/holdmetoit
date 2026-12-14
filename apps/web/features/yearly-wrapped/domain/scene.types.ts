import type { WrappedMascotVariant } from "@/features/wrapped/domain/wrapped-mascot.types";
import type { Badge } from "./personality";

export type Month = {
   label: string;
   cells: {
      day: number;
      column: number;
      row: number;
      week: number;
      level: number | "outside" | "leave";
      best: boolean;
      description: string;
   }[];
};
export type Tile = { value: string; label: string };
type Cover = { name: string; caption: string };
type Mascot = { mascot: WrappedMascotVariant };
type Point = { x: number; pace: number; credit: number };
type Inputs = {
   opening: Cover & Mascot & { month: string };
   time: { seconds: number; clock: string };
   journey: { markers: Tile[] };
   heatmap: { months: Month[]; active: string; spotlight: string; run: string };
   peak: {
      clock: string;
      range: string;
      bars: { day: string; ratio: number; clock: string }[];
   };
   records: { tiles: Tile[] };
   commitments: { tiles: Tile[] };
   comeback: {
      event: string;
      gap: string;
      target: string;
      finish: string;
      points: Point[];
      gapIndex: number;
   };
   teammates: { names: (string | null)[]; count: number; caption: string };
   team: { event: string };
   roast: Mascot & { count: string };
   growth: { first: string; latest: string; ratio: number };
   personality: Mascot & { badge: Badge };
   together: {
      own: string;
      community: { clock: string; members: string } | null;
   };
   finale: Cover & {
      clock: string;
      active: string;
      months: Month[];
      personality: string;
      highlight: string;
   };
};
export type SceneId = keyof Inputs;
export type Cue = {
   at: number;
   name:
      | "underline"
      | "land"
      | "page"
      | "tick"
      | "spotlight"
      | "run"
      | "check"
      | "gap"
      | "finish"
      | "pair"
      | "stamp"
      | "peek"
      | "rise"
      | "silhouette"
      | "badge"
      | "reason"
      | "settle";
};
export type Scene<K extends SceneId = SceneId> = {
   [I in K]: {
      id: I;
      title: string;
      summary: string;
      duration: number;
      cues: Cue[];
      year: number;
      templateVersion: 1;
   } & Inputs[I];
}[K];
