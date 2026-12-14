import { describe, it, expect } from "vitest";
import { storyFixture } from "../test/edition-fixtures";
import { composeStory } from "./story";
import { personality } from "./personality";
import { calendar } from "./calendar";
import type { StoryPayload } from "./replay";

function fixture(variant: "full" | "sparse" | "anonymous" = "full") {
   const result = storyFixture(variant);
   if (result.kind !== "ready") throw Error();
   return result.data;
}
function scenes(data: StoryPayload) {
   const story = composeStory({ kind: "ready", data });
   if (story.kind !== "ready") throw Error();
   return story.data;
}
describe("v1 scene selection", () => {
   it("only pads the partial month and distinguishes leave, no log and the best date", () => {
      const months = calendar(
         [
            { date: "2026-12-09", state: "leave", seconds: 0 },
            { date: "2026-12-10", state: "no-log", seconds: 0 },
            { date: "2026-12-11", state: "credited", seconds: 21600 },
         ],
         "2026-12-11"
      );
      expect(months.map((m) => m.label)).toEqual(["Dec"]);
      expect(months[0].cells.slice(7, 12).map((c) => c.level)).toEqual([
         "outside",
         "leave",
         0,
         4,
         "outside",
      ]);
      expect(months[0].cells.filter((c) => c.best).map((c) => c.day)).toEqual([
         11,
      ]);
   });
   it("skips a recovery when its target evidence is absent and distinguishes a win from a tie", () => {
      const data = fixture();
      const event = data.facts.events.find(
         (e) => e.key === data.facts.bestRecovery?.challengeKey
      )!;
      event.targetMet = null;
      data.facts.events.forEach((e) => {
         if (e.team === "shared-first") e.team = "won";
      });
      const list = scenes(data);
      expect(list.some((s) => s.id === "comeback")).toBe(false);
      expect(list.find((s) => s.id === "team")?.title).toBe("Your team won");
   });
   it("uses real events, recovery and a private, held finale", () => {
      const data = fixture();
      data.facts.unpardonedCount = 1;
      const list = scenes(data);
      expect(list.map((s) => s.id)).toEqual([
         "opening",
         "time",
         "journey",
         "heatmap",
         "peak",
         "records",
         "commitments",
         "comeback",
         "teammates",
         "team",
         "roast",
         "growth",
         "personality",
         "together",
         "finale",
      ]);
      expect(list.reduce((t, s) => t + s.duration, 0)).toBe(74000);
      expect(list.at(-1)).toMatchObject({
         duration: 0,
         caption: "Recorded on HoldMeToIt through Dec 11, 2026",
      });
      expect(JSON.stringify(list.at(-1))).not.toMatch(/Sky|punish|roast/i);
      expect(list[7].summary).toContain("03:00:00");
      expect(list[9].summary).toContain("shared first");
      expect(list).toEqual(scenes(data));
      expect(
         list.every((s) => s.cues.every((c) => c.at < (s.duration || 2000)))
      ).toBe(true);
   });
   it("keeps a single day short, omits unknown totals and retains exact seconds", () => {
      const data = fixture("sparse");
      data.facts.totalSeconds =
         data.facts.days[0].seconds =
         data.facts.bestDay!.seconds =
            1;
      data.ownerName = "";
      const list = scenes(data);
      expect(list.map((s) => s.id)).toEqual([
         "opening",
         "time",
         "heatmap",
         "personality",
         "together",
         "finale",
      ]);
      expect(list[0].summary).toContain("Your 2026 Wrapped");
      expect(list[1].summary).toContain("00:00:01");
      expect(list[2].summary).toContain("1 day ");
      expect(list[2].summary).not.toContain("run");
      expect(list[4].summary).not.toContain("members");
   });
   it("does not invent team, recovery, growth or punishment evidence", () => {
      const data = fixture();
      const f = data.facts;
      f.partners = [];
      f.events = f.events.map((e) => ({
         ...e,
         team: null,
         studied: e.key === f.events[0].key,
      }));
      f.recoveryCount = 0;
      f.bestRecovery = null;
      f.growth = { firstDailySeconds: 50, latestDailySeconds: 40 };
      const list = scenes(data);
      expect(
         list.filter((s) =>
            ["roast", "team", "teammates", "growth", "comeback"].includes(s.id)
         )
      ).toEqual([]);
      expect(list[2].summary).toContain("1 challenge.");
   });
   it("preserves shared counts, omits avatar URLs and celebrates tied leaders", () => {
      const data = fixture("anonymous");
      const peers = data.facts.partners;
      expect(scenes(data).find((s) => s.id === "teammates")?.summary).toContain(
         "2 challenges"
      );
      peers.push(
         { sharedCount: 2, name: "光", avatar: "https://example.org/private" },
         { sharedCount: 1, name: "Other" }
      );
      const scene = scenes(data).find((s) => s.id === "teammates");
      expect(scene?.summary).toContain("光");
      expect(JSON.stringify(scene)).not.toMatch(/Sky|https|Other/);
   });
   it("handles denied, empty and unsupported templates without a story", () => {
      expect(composeStory(storyFixture("unavailable"))).toEqual({
         kind: "unavailable",
      });
      const data = fixture();
      expect(
         composeStory({
            kind: "ready",
            data: {
               ...data,
               edition: { ...data.edition, templateVersion: 2 as 1 },
            },
         })
      ).toEqual({ kind: "unavailable" });
      data.facts.totalSeconds = 0;
      expect(composeStory({ kind: "ready", data })).toEqual({ kind: "empty" });
   });
});
it("selects the first matching personality at every boundary", () => {
   const f = fixture().facts;
   Object.assign(f, {
      activeDays: 2,
      recoveryCount: 2,
      longestRun: 7,
      targetsMet: 3,
      partners: [{ sharedCount: 3 }],
   });
   const title = () => personality(f)?.title;
   expect(title()).toBe("First Chapter");
   f.activeDays = 7;
   expect(title()).toBe("Comeback Kid");
   f.recoveryCount = 1;
   expect(title()).toBe("Steady Spark");
   f.longestRun = 6;
   expect(title()).toBe("Goal Getter");
   f.targetsMet = 2;
   expect(title()).toBe("Study Buddy");
   f.partners[0].name = "Sky";
   expect(title()).toBe("Study Buddy");
   f.partners[0].sharedCount = 2;
   f.activeDays = 3;
   expect(title()).toBe("Pathfinder");
   f.activeDays = 0;
   expect(title()).toBeUndefined();
});
