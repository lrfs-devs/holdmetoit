import { expect, it } from "vitest";
import { achievements, assignBadges, titles } from "./achievements";
import { parseFacts } from "../api/edition.schemas";
import { storyFixture } from "../test/edition-fixtures";
import { composeStory } from "./story";
import { HOUR } from "../test/fixtures";

const cap = 14 * HOUR;
const repeat = (n: number, h: number) => Array<number>(n).fill(h);
function history(hours: number[]) {
   let run = 0,
      longestRun = 0;
   const days = hours.map((h, i) => {
      run = h ? run + 1 : 0;
      longestRun = Math.max(run, longestRun);
      return {
         date: new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10),
         state: h ? ("credited" as const) : ("no-log" as const),
         seconds: h * HOUR,
      };
   });
   return {
      days,
      longestRun,
      totalSeconds: days.reduce((n, d) => n + d.seconds, 0),
   };
}
const qualify = (h: number[]) =>
   achievements(history(h), cap).map((x) => x.title);
it("covers every title using only credited daily history", () => {
   const cases = [
      repeat(62, 10),
      repeat(68, 5),
      [...repeat(5, 3), ...repeat(5, 4.5)],
      [3, 3, 4, 4, 3, 3, 3, 3, 3, 4, 4, 3],
      [1, 2, 3, 4, 8],
      [...repeat(3, 2), ...repeat(14, 0), ...repeat(5, 2)],
      [1],
      [1, 2, 3],
   ];
   expect(new Set(cases.flatMap(qualify))).toEqual(new Set(titles));
   expect(qualify([3, 3, 4, 4, 3, 3, 3, 3, 3, 4, 4, 3])).toContain(
      "Weekend Warrior"
   );
   expect(qualify(repeat(13, 14))).not.toContain("Metronome");
   expect(qualify(repeat(14, 2))).not.toContain("Steady Spark");
   expect(qualify(repeat(66, 2))).toContain("Three-Month Regular");
   expect(qualify(repeat(65, 2))).not.toContain("Three-Month Regular");
   expect(qualify([1, 1, 1, ...repeat(13, 0), ...repeat(6, 1)])).not.toContain(
      "Phoenix"
   );
   expect(qualify([...repeat(5, 2), ...repeat(4, 5)])).not.toContain(
      "Rising Star"
   );
   expect(qualify([1, 2, 3, 8])).not.toContain("Limit Breaker");
   expect(qualify([])).toEqual([]);
});
it("counts all ties, compares both streak tiers, and ignores input order and zero histories", () => {
   const members = new Map([
      ["a", history(repeat(7, 9))],
      ["b", history(repeat(7, 5))],
      ["c", history(repeat(14, 5))],
      ["d", history([])],
   ]);
   const badges = assignBadges(members, cap);
   expect(badges.size).toBe(3);
   expect(badges.get("a")).toEqual({
      version: 2,
      primary: "Powerhouse",
      secondary: ["Metronome", "Steady Spark"],
      recipients: 1,
   });
   expect(badges.get("b")?.primary).toBe("Metronome");
   expect(badges.get("c")?.primary).toBe("Unstoppable");
   expect(assignBadges(new Map([...members].reverse()), cap)).toEqual(badges);
   const pair = assignBadges(new Map([...members].slice(0, 2)), cap);
   expect(pair.get("a")?.recipients).toBeNull();
});
it("freezes the top three, including primary counts, without double counting secondaries", () => {
   const all = history(repeat(32, 11));
   const badges = assignBadges(
      new Map([
         ["A", all],
         ["B", all],
         ["C", history([1])],
      ]),
      cap
   );
   expect(badges.get("A")).toMatchObject({
      primary: "Unstoppable",
      secondary: ["Metronome", "Marathoner"],
      recipients: 2,
   });
});
it("includes both secondary titles in the accessible reveal and only the primary in the finale", () => {
   const input = storyFixture("full");
   if (input.kind !== "ready") throw Error();
   const member = history(repeat(32, 11));
   const badge = assignBadges(new Map([["A", member]]), cap).get("A")!;
   Object.assign(input.data.facts, member, {
      badge,
      activeDays: 32,
      bestDay: member.days[0],
   });
   input.data.community = null;
   const story = composeStory(input);
   if (story.kind !== "ready") throw Error();
   const reveal = story.data.find((s) => s.id === "personality")!;
   expect(reveal.summary).toContain("Other strengths · Metronome.");
   expect(reveal.summary).toContain("You found a steady rhythm.");
   expect(reveal.summary).toContain("0% daily variation across 32 days");
   expect(reveal.summary).toContain("Marathoner. You went the distance.");
   expect(reveal.summary).toContain("352:00:00 across 32 days");
   expect(reveal.badge.share).toBeUndefined();
   expect(story.data.at(-1)).toMatchObject({ personality: "Unstoppable" });
});
it("rejects malformed and unsupported assignments and replays unranked archives", () => {
   const input = storyFixture("full");
   if (input.kind !== "ready") throw Error();
   const { partners: _partners, ...facts } = input.data.facts;
   const parse = (badge: unknown) =>
      parseFacts({ ...facts, badge }, input.data.edition);
   expect(parse(facts.badge)).toBeTruthy();
   for (const bad of [
      { version: 3 },
      { primary: "Double Take" },
      { secondary: [facts.badge!.primary] },
      { recipients: 0 },
      { primary: "Unstoppable" },
      { peerId: "A" },
   ])
      expect(parse({ ...facts.badge, ...bad })).toBeNull();
   const result = composeStory(input);
   if (result.kind !== "ready") throw Error();
   const badge = result.data.find((s) => s.id === "personality")!;
   expect(badge.summary).toContain(facts.badge!.primary);
   expect(badge.summary).toContain("Only you");
   delete input.data.facts.badge;
   const legacy = composeStory(input);
   if (legacy.kind !== "ready") throw Error();
   expect(legacy.data.find((s) => s.id === "personality")?.badge.title).toBe(
      "Double Take"
   );
});
