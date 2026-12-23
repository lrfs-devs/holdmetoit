import type { reflections } from "./reflections";
import type { Badge } from "./personality";

export type Month = {
   label: string;
   cells: {
      day: number;
      column: number;
      row: number;
      week: number;
      level: number | "outside";
      best: boolean;
      description: string;
   }[];
};
export type Tile = { value: string; label: string };
type Cover = { name: string; caption: string };
type Portrait = { name: string; portrait?: string };
type Point = { x: number; pace: number; credit: number };
type Inputs = {
   opening: Cover & Portrait & { month: string };
   time: { milestones: Tile[]; seconds: number; clock: string };
   journey: { markers: Tile[] };
   heatmap: {
      rhythm: ReturnType<typeof reflections>["rhythm"];
      months: Month[];
      active: string;
      spotlight: string;
      run: string;
   };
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
   teammates: {
      names: (string | null)[];
      portraits: (string | undefined)[];
      count: number;
      caption: string;
      roster: string;
   };
   buddies: { faces: Portrait[]; days: string; names: string; caption: string };
   team: { event: string };
   growth: { first: string; latest: string; ratio: number };
   personality: Portrait & { badge: Badge };
   together: {
      own: string;
      community: {
         clock: string;
         members: string;
         ratio: number;
         share: string;
      } | null;
   };
   finale: Cover &
      Portrait & {
         clock: string;
         active: string;
         months: Month[];
         personality: string;
         closing: string;
         badges: string[];
         highlight: string;
         streak: string;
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
      | "tap"
      | "spotlight"
      | "run"
      | "check"
      | "gap"
      | "finish"
      | "pair"
      | "stamp"
      | "resolve"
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
