import { describe, it, expect } from "vitest";
import { storyFixture } from "../test/edition-fixtures";
import { composeStory, studyShare } from "./story";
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
   it("only pads the partial month and treats leave as no log and marks the best date", () => {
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
         0,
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
         "buddies",
         "team",
         "growth",
         "personality",
         "together",
         "finale",
      ]);
      expect(list.reduce((t, s) => t + s.duration, 0)).toBe(76000);
      expect(list.at(-1)).toMatchObject({
         duration: 0,
         closing: "You fell behind pace and still reached your goal.",
         caption: "Recorded on HoldMeToIt through Dec 11, 2026",
      });
      expect(JSON.stringify(list.at(-1))).not.toMatch(/Sky|punish|roast/i);
      expect(list[7].summary).toContain("03:00:00");
      expect(list[9].summary).toContain("Sky. 3 days");
      expect(list[10].summary).toContain("shared first");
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
            [
               "roast",
               "team",
               "teammates",
               "buddies",
               "growth",
               "comeback",
            ].includes(s.id)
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
   it("pairs the owner portrait with visible study buddies and hides the pair on redaction", () => {
      const data = fixture();
      data.portrait = "data:image/png;base64,AAAA";
      const peer = data.facts.partners[0];
      peer.avatar = "data:image/png;base64,BBBB";
      const faces = () => scenes(data).find((s) => s.id === "buddies")?.faces;
      expect(faces()).toEqual([
         { name: data.ownerName.trim(), portrait: data.portrait },
         { name: peer.name, portrait: peer.avatar },
      ]);
      delete peer.name;
      expect(faces()).toEqual([]);
   });
   it("separates repeated teammates from study buddies and preserves ties and privacy", () => {
      const data = fixture("anonymous");
      const current = () => scenes(data).find((s) => s.id === "buddies");
      expect(current()?.summary).not.toContain("Sky");
      data.facts.partners = [
         { name: "Frequent", sharedCount: 3 },
         ...["Sky", "Ari", "光", "Another"].map((name) => ({
            name,
            sharedCount: 1,
            buddyDays: 7,
         })),
      ];
      expect(current()?.summary).toContain("each of 4 teammates");
      expect(current()?.names).toBe("Sky · Ari · 光 +1");
      expect(current()?.summary).not.toContain("Frequent");
      expect(scenes(data).find((s) => s.id === "teammates")?.summary).toContain(
         "5 teammates"
      );
      data.facts.partners = [{ sharedCount: 3 }];
      expect(current()).toBeUndefined();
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
   f.days = [f.bestDay!];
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

it("uses exact UTC weekend weights and resolves overlapping tags deterministically", () => {
   const f = fixture().facts;
   const days = ["2026-10-03", "2026-11-01", "2026-12-07", "2026-12-08"].map(
      (date, i) => ({
         date,
         seconds: [35, 25, 24, 16][i],
         state: "credited" as const,
      })
   );
   Object.assign(f, {
      days,
      totalSeconds: 100,
      activeDays: 4,
      bestDay: days[0],
      longestRun: 2,
      recoveryCount: 0,
      targetsMet: 0,
      partners: [],
   });
   expect(personality(f)?.title).toBe("Weekend Warrior");
   days[1].seconds--;
   days[3].seconds++;
   expect(personality(f)?.title).toBe("Three-Month Regular");
   days[2].seconds = 35;
   days[3].seconds = 6;
   expect(personality(f)?.title).toBe("Double Take");
   expect(personality({ ...f, days: [...days].reverse() })).toEqual(
      personality(f)
   );
   days[2].seconds = 34;
   days[3].seconds = 7;
   days[0].date = "2026-11-07";
   expect(personality(f)?.title).toBe("Pathfinder");
   days.pop();
   f.activeDays = 3;
   f.totalSeconds = 93;
   expect(personality(f)?.title).toBe("Pathfinder");
});
it("speaks the unrounded proportion using the same labels as the saved scene", () => {
   const data = fixture();
   data.facts.totalSeconds = 7200;
   data.community = { activeMembers: 4, totalSeconds: 288000 };
   const together = () => scenes(data).find((s) => s.id === "together")!;
   expect(together().community?.ratio).toBe(0.025);
   for (const phrase of [
      "You contributed 2.50% of all study time.",
      "02:00:00",
      "80:00:00",
      "4 active members",
   ])
      expect(together().summary).toContain(phrase);
   expect(studyShare(1, 10001).share).toContain("<0.01%");
   expect(studyShare(1, 10000).share).toContain("0.01%");
   data.community.activeMembers = 2;
   expect(together().community).toBeNull();
   data.community = { activeMembers: 3, totalSeconds: 0 };
   expect(together().summary).not.toContain("%");
});
it("keeps the one-day finale concise and never serializes the remote image into scenes", () => {
   const data = fixture("sparse");
   data.ownerImage = "https://cdn.discordapp.com/avatars/123/abc.png";
   const list = scenes(data);
   expect(JSON.stringify(list)).not.toContain("discordapp");
   expect(list.at(-1)?.summary).not.toMatch(/streak|days? logged|best day/i);
   expect(list.at(-1)).toMatchObject({ streak: "" });
});
