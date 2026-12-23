import { expect, it } from "vitest";
import { reflections } from "./reflections";

function day(n: number, seconds = 3600) {
   return {
      date: "2026-12-" + String(n).padStart(2, "0"),
      seconds,
      state: "credited" as const,
   };
}
it("uses UTC dates, skips zeroes, and preserves weekday ties", () => {
   const { rhythm } = reflections(
      [day(1), day(2), day(3, 0), day(8), day(9)],
      2
   );
   expect(rhythm?.bars.map((b) => b.count)).toEqual([0, 2, 2, 0, 0, 0, 0]);
   expect(rhythm?.caption).toBe("Study days by weekday");
   expect(reflections([day(1), day(8)], 1).rhythm?.caption).toBe(
      "You logged 2 Tuesdays"
   );
});
it("keeps short histories short and recognizes cumulative crossings to the second", () => {
   const one = reflections([day(1, 36000)], 1);
   expect(one.rhythm).toBeNull();
   expect(one.milestones).toEqual([]);
   expect(one.closing).toContain("first day");
   const days = [day(1, 3599), day(2, 1), day(3, 9 * 3600), day(4, 15 * 3600)];
   expect(reflections(days, 4).milestones).toEqual([
      { value: "1 hour", label: "Dec 2" },
      { value: "10 hours", label: "Dec 3" },
      { value: "25 hours", label: "Dec 4" },
   ]);
   expect(
      reflections([...days, day(5, 25 * 3600)], 5).milestones.map(
         (m) => m.value
      )
   ).toEqual(["1 hour", "25 hours", "50 hours"]);
});
