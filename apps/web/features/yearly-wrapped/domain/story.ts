import { formatHeatmapDate as date } from "@/features/participant-stats/domain/study-heatmap";
import { formatSecondsToClock as clock } from "@/features/study-logs/domain/duration";
import { byKey } from "./edition";
import { reflections } from "./reflections";
import { calendar } from "./calendar";
import { editionPersonality } from "./personality";
import {
   socialLeaders,
   type PartnerCard,
   type ReadResult,
   type StoryPayload,
} from "./replay";
import type { Cue, Scene, Tile } from "./scene.types";

const short = (key: string) => date(key).split(",")[0];
const count = (n: number, unit: string) =>
   n + " " + unit + (n === 1 ? "" : "s");
const describe = (tiles: Tile[]) =>
   tiles.map((t) => t.value + " " + t.label).join(". ");

function peerPortrait(p: PartnerCard) {
   return p.name?.trim() &&
      p.avatar &&
      /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(p.avatar)
      ? p.avatar
      : undefined;
}

export function studyShare(own: number, total: number) {
   const ratio = own / total;
   const percent = (own * 100) / total;
   return {
      ratio,
      share:
         "You contributed " +
         (percent < 0.01 ? "<0.01" : percent.toFixed(2)) +
         "% of all study time.",
   };
}

function v1({
   edition: { year, through, dailyCapSeconds },
   ownerName,
   portrait,
   facts: f,
   community,
}: StoryPayload): Scene[] {
   const badge = editionPersonality(
      f,
      dailyCapSeconds,
      community?.activeMembers
   );
   if (!badge || !f.bestDay) return [];
   const list: Scene[] = [];
   function frame(
      title: string,
      detail: string,
      seconds: number,
      ...cues: [Cue["name"], number][]
   ) {
      return {
         year,
         templateVersion: 1 as const,
         title,
         summary: [title, detail].filter(Boolean).join(". "),
         duration: seconds * 1000,
         cues: cues.map(([name, at]) => ({ name, at })),
      };
   }
   const name = ownerName.trim();
   const cover = {
      name,
      caption: "Recorded on HoldMeToIt through " + date(through),
   };
   const months = calendar(f.days, f.bestDay.date);
   const total = clock(f.totalSeconds);
   const {
      milestones,
      rhythm,
      closing: reflection,
   } = reflections(f.days, f.longestRun);
   const active = count(f.activeDays, "day");
   const single = f.activeDays === 1;
   const month = months[0].label;
   const greeting = name
      ? name + ", here’s what we recorded together"
      : "Your " + year + " Wrapped";
   list.push({
      id: "opening",
      ...frame(greeting, "From " + month + ". " + cover.caption, 4, [
         "underline",
         800,
      ]),
      ...cover,
      month,
      portrait,
   });
   list.push({
      id: "time",
      ...frame(
         "Your time on HoldMeToIt",
         [total, describe(milestones)].filter(Boolean).join(". "),
         5,
         ["land", 2000]
      ),
      milestones,
      seconds: f.totalSeconds,
      clock: total,
   });

   const events = [...f.events].sort(
      (a, b) => byKey(a.start, b.start) || byKey(a.key, b.key)
   );
   const studied = events.filter((e) => e.studied);
   if (!single && studied.length) {
      const markers = [
         ...new Set([0, Math.floor(studied.length / 2), studied.length - 1]),
      ].map((i) => ({
         value: studied[i].title.trim() || "Study challenge",
         label: short(studied[i].start),
      }));
      list.push({
         id: "journey",
         ...frame(
            "You studied in " + count(studied.length, "challenge"),
            describe(markers),
            5,
            ["page", 400]
         ),
         markers,
      });
   }
   const run = f.longestRun > 1 ? f.longestRun + " days in a row" : "";
   const spotlight =
      short(f.bestDay.date) +
      (single || !f.bestWeek || !run ? " · " + clock(f.bestDay.seconds) : "");
   list.push({
      id: "heatmap",
      ...frame(
         active + " with study time recorded",
         [
            spotlight,
            run,
            rhythm &&
               rhythm.bars.map((b) => b.label + " " + b.count).join(", "),
         ]
            .filter(Boolean)
            .join(". "),
         7,
         ["tick", 400],
         ["tap", 1450],
         ["spotlight", 3500],
         ["run", 4100]
      ),
      active,
      rhythm,
      spotlight,
      run,
      months,
   });

   const week = f.bestWeek;
   if (!single && week) {
      const days = f.days.filter(
         (d) => d.date >= week.start && d.date <= week.end
      );
      const max = Math.max(...days.map((d) => d.seconds));
      const range = short(week.start) + " – " + short(week.end);
      if (days.length === 7 && max > 0) {
         list.push({
            id: "peak",
            ...frame(
               "Your strongest seven-day window",
               range + " · " + clock(week.seconds),
               5,
               ["tick", 2000]
            ),
            range,
            clock: clock(week.seconds),
            bars: days.map((d) => ({
               day: d.date.slice(-2),
               ratio: d.seconds / max,
               clock: clock(d.seconds),
            })),
         });
         // Save the clock and exact run dates for the record tiles, away from the calendar.
         if (run) {
            let consecutive = 0;
            const end = f.days.findIndex(
               (d) =>
                  (consecutive = d.seconds ? consecutive + 1 : 0) ===
                  f.longestRun
            );
            if (end >= 0) {
               const tiles = [
                  {
                     value: clock(f.bestDay.seconds),
                     label: "Best day · " + short(f.bestDay.date),
                  },
                  {
                     value:
                        short(f.days[end - f.longestRun + 1].date) +
                        " – " +
                        short(f.days[end].date),
                     label: "Longest run",
                  },
               ];
               list.push({
                  id: "records",
                  ...frame("A few moments worth keeping", describe(tiles), 5, [
                     "land",
                     800,
                  ]),
                  tiles,
               });
            }
         }
      }
   }
   const tiles: Tile[] = [];
   if (f.targetsMet)
      tiles.push({
         value: String(f.targetsMet),
         label: f.targetsMet === 1 ? "target reached" : "targets reached",
      });
   if (f.verifiedTasksDone)
      tiles.push({
         value: String(f.verifiedTasksDone),
         label:
            f.verifiedTasksDone === 1
               ? "challenge task done"
               : "challenge tasks done",
      });
   if (tiles.length)
      list.push({
         id: "commitments",
         ...frame("You followed through", describe(tiles), 5, ["check", 1800]),
         tiles,
      });
   const r = f.bestRecovery;
   const recovered = events.find(
      (e) => e.key === r?.challengeKey && e.result === "locked" && e.targetMet
   );
   if (r && recovered) {
      const last = r.points.at(-1)!;
      const gapIndex = r.points.findIndex((p) => p.date === r.gapDate);
      const atGap = r.points[gapIndex];
      if (
         gapIndex >= 0 &&
         gapIndex < r.points.length - 1 &&
         atGap.paceSeconds - atGap.creditedSeconds === r.gapSeconds &&
         r.gapSeconds > 0 &&
         last.creditedSeconds >= r.targetSeconds
      ) {
         const event = recovered.title.trim() || "Your challenge";
         const gap =
            short(r.gapDate) + " · " + clock(r.gapSeconds) + " behind pace";
         const target = "Target · " + clock(r.targetSeconds);
         const finish =
            short(last.date) +
            " · " +
            clock(last.creditedSeconds) +
            " credited";
         const max = Math.max(
            r.targetSeconds,
            ...r.points.map((p) => p.creditedSeconds)
         );
         const points = r.points.map((p, i) => ({
            x: (i + 1) / r.points.length,
            pace: p.paceSeconds / max,
            credit: p.creditedSeconds / max,
         }));
         list.push({
            id: "comeback",
            ...frame(
               "Back on pace",
               [event, gap, target, finish].join(". "),
               7,
               ["gap", 2000],
               ["finish", 5000]
            ),
            event,
            gap,
            target,
            finish,
            points,
            gapIndex,
         });
      }
   }
   const {
      high: shared,
      teammates: leaders,
      buddies,
      visibleBuddies,
   } = socialLeaders(f.partners);
   if (shared) {
      const names = leaders.slice(0, 3).map((p) => p.name?.trim() || null);
      const roster =
         count(f.partners.length, "teammate") + " across your saved rosters";
      const caption =
         leaders.length === 1
            ? "with " + (names[0] || "a teammate")
            : "with each of " + leaders.length + " teammates";
      list.push({
         id: "teammates",
         ...frame(
            "You shared " + count(shared, "challenge"),
            caption +
               (leaders.length > 1
                  ? " · " + names.map((n) => n || "Teammate").join(", ")
                  : "") +
               ". " +
               roster,
            6,
            ["pair", 2000]
         ),
         count: shared,
         portraits: leaders.slice(0, 3).map(peerPortrait),
         names,
         caption,
         roster,
      });
   }
   const best = buddies[0]?.buddyDays;
   if (best) {
      const days = count(best, "day");
      const visible = visibleBuddies.map((p) => p.name!.trim());
      const others = buddies.length - visible.length;
      const names = visible.length
         ? visible.join(" · ") + (others ? " +" + others : "")
         : buddies.length === 1
           ? "A teammate"
           : count(buddies.length, "teammate");
      const caption =
         buddies.length === 1
            ? "when you both logged study time"
            : "of study in common with each of " +
              count(buddies.length, "teammate");
      list.push({
         id: "buddies",
         ...frame(
            buddies.length === 1 ? "Your study buddy" : "Your study buddies",
            names +
               ". " +
               days +
               " " +
               caption +
               ". Study logs on the same team in the same challenge.",
            6,
            ["pair", 1200]
         ),
         days,
         faces: visibleBuddies.length
            ? [
                 { name, portrait },
                 ...visibleBuddies.map((p, i) => ({
                    name: visible[i],
                    portrait: peerPortrait(p),
                 })),
              ]
            : [],
         names,
         caption,
      });
   }
   const team = events.find(
      (e) =>
         e.result === "locked" &&
         (e.team === "won" || e.team === "shared-first")
   );
   if (team) {
      const event = team.title.trim() || "Your team challenge";
      list.push({
         id: "team",
         ...frame(
            team.team === "won"
               ? "Your team won"
               : "Your team shared first place",
            event,
            4,
            ["stamp", 1000]
         ),
         event,
      });
   }
   const g = f.growth;
   if (
      g &&
      g.latestDailySeconds > g.firstDailySeconds &&
      g.firstDailySeconds > 0
   ) {
      const first = clock(g.firstDailySeconds),
         latest = clock(g.latestDailySeconds);
      list.push({
         id: "growth",
         ...frame(
            "More time per challenge day",
            "First three challenges · " + first + ". Latest three · " + latest,
            5,
            ["rise", 500]
         ),
         first,
         latest,
         ratio: g.firstDailySeconds / g.latestDailySeconds,
      });
   }
   list.push({
      id: "personality",
      ...frame(
         badge.title,
         [
            badge.line + " " + badge.reason,
            badge.share,
            badge.secondary?.length
               ? "Other strengths · " +
                 badge.secondary
                    .map((d) => d.title + ". " + d.line + " " + d.reason)
                    .join(". ")
               : "",
         ]
            .filter(Boolean)
            .join(". "),
         7,
         ["silhouette", 500],
         ["badge", 2000],
         ["reason", 3000]
      ),
      badge,
      name,
      portrait,
   });
   const group =
      community &&
      community.activeMembers >= 3 &&
      community.totalSeconds >= f.totalSeconds
         ? {
              ...studyShare(f.totalSeconds, community.totalSeconds),
              members: count(community.activeMembers, "active member"),
              clock: clock(community.totalSeconds),
           }
         : null;
   list.push({
      id: "together",
      ...frame(
         group ? "Together on HoldMeToIt" : "Thanks for studying with us",
         (group
            ? group.members +
              " logged " +
              group.clock +
              ". " +
              group.share +
              " "
            : "") +
            "Your part · " +
            total,
         5,
         ["land", 2000]
      ),
      community: group,
      own: total,
   });
   const highlight = single
      ? date(f.bestDay.date)
      : "Best day · " +
        short(f.bestDay.date) +
        " · " +
        clock(f.bestDay.seconds);
   const closing = list.some((s) => s.id === "comeback")
      ? "You fell behind pace and still reached your goal."
      : reflection;
   const streak = single
      ? ""
      : "Longest streak · " + count(f.longestRun, "day");
   list.push({
      id: "finale",
      ...frame(
         (name || "You") + " · " + year + " on HoldMeToIt",
         [
            total,
            single ? "" : active + " logged",
            streak,
            badge.title,
            highlight,
            closing,
            cover.caption,
         ]
            .filter(Boolean)
            .join(". "),
         0,
         ["resolve", 210],
         ["settle", 1800]
      ),
      ...cover,
      clock: total,
      active,
      months,
      personality: badge.title,
      closing,
      badges: badge.secondary?.map((b) => b.title) ?? [],
      highlight,
      streak,
      portrait,
   });
   return list;
}

const templates = new Map([[1, v1]]);
export function composeStory(
   result: ReadResult<StoryPayload>
): ReadResult<Scene[]> {
   if (result.kind !== "ready") return { kind: result.kind };
   const { edition } = result.data;
   const template = templates.get(edition.templateVersion);
   if (!template || edition.rulesVersion !== 1) return { kind: "unavailable" };
   const data = template(result.data);
   return data.length ? { kind: "ready", data } : { kind: "empty" };
}
