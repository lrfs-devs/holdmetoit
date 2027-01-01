// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StudyActivityHeatmap } from "./study-activity-heatmap";

describe("StudyActivityHeatmap", () => {
   afterEach(() => {
      cleanup();
   });

   const refDate = new Date("2026-12-11T12:00:00.000Z");

   it("renders empty-state summary and 53-week grid when no study activity exists", () => {
      render(
         <StudyActivityHeatmap studyActivity={[]} referenceDate={refDate} />
      );

      expect(screen.getByTestId("study-activity-heatmap")).toBeDefined();
      expect(screen.getByTestId("study-heatmap-summary").textContent).toContain(
         "No study activity recorded in the last 12 months"
      );
      expect(
         screen
            .getByTestId("heatmap-cell-2026-12-11")
            .getAttribute("data-level")
      ).toBe("0");
      expect(
         screen
            .getByTestId("heatmap-cell-2026-12-11")
            .getAttribute("aria-label")
      ).toBe("Dec 11, 2026: No study recorded");
   });

   it("renders intensity levels and updates tooltip on hover and leave", () => {
      render(
         <StudyActivityHeatmap
            studyActivity={[
               { date: "2026-12-10", durationSeconds: 16200 }, // 4h 30m -> level 3
               { date: "2026-12-11", durationSeconds: 25200 }, // 7h -> level 4
            ]}
            referenceDate={refDate}
         />
      );

      expect(screen.getByTestId("study-heatmap-summary").textContent).toContain(
         "11h 30m"
      );
      expect(screen.getByTestId("study-heatmap-summary").textContent).toContain(
         "2 active days"
      );

      const dec10Cell = screen.getByTestId("heatmap-cell-2026-12-10");
      expect(dec10Cell.getAttribute("data-level")).toBe("3");

      // Hover cell -> floating tooltip displays day's study
      fireEvent.mouseEnter(dec10Cell);

      const tooltip = screen.getByTestId("study-heatmap-tooltip");
      expect(tooltip.textContent).toContain("04:30:00 (4h 30m)");
      expect(tooltip.textContent).toContain("Dec 10, 2026");
      expect(screen.queryByTestId("study-heatmap-readout")).toBeNull();

      // Focus another cell -> tooltip updates
      const dec11Cell = screen.getByTestId("heatmap-cell-2026-12-11");
      fireEvent.focus(dec11Cell);
      expect(screen.getByTestId("study-heatmap-tooltip").textContent).toContain(
         "07:00:00 (7h)"
      );

      // Blur -> tooltip clears
      fireEvent.blur(dec11Cell);
      expect(screen.queryByTestId("study-heatmap-tooltip")).toBeNull();
   });
});
