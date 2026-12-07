// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
   cleanup,
   fireEvent,
   render,
   screen,
   within,
} from "@testing-library/react";
import React from "react";
import { CockpitTasksSection } from "./cockpit-tasks-section";
import type { UserCategorizedTasks } from "@/features/tasks/domain/task.types";

afterEach(cleanup);

const WEEK_OF_NOV_16 = "2026-11-20";
const PREVIOUS_CHALLENGE_ID = "chal-oct";

function previousChallengeTasks(): UserCategorizedTasks {
   return {
      categories: [
         {
            id: "cat_weekly_prev",
            userId: "user_1",
            name: "Previous Challenge Goals",
            taskType: "WEEKLY",
            createdAt: new Date("2026-11-17T10:00:00Z"),
            updatedAt: new Date("2026-11-17T10:00:00Z"),
         },
      ],
      dailyCategories: [],
      weeklyCategories: [
         {
            id: "cat_weekly_prev",
            name: "Previous Challenge Goals",
            taskType: "WEEKLY",
            isCollapsed: false,
            tasks: [
               {
                  id: "task_prev_open",
                  userId: "user_1",
                  categoryId: "cat_weekly_prev",
                  challengeId: PREVIOUS_CHALLENGE_ID,
                  title: "Previous Challenge Open Goal",
                  taskType: "WEEKLY",
                  isComplete: false,
                  status: "TODO",
                  createdAt: new Date("2026-11-17T10:00:00Z"),
                  updatedAt: new Date("2026-11-17T10:00:00Z"),
                  completedAt: null,
               },
               {
                  id: "task_prev_done",
                  userId: "user_1",
                  categoryId: "cat_weekly_prev",
                  challengeId: PREVIOUS_CHALLENGE_ID,
                  title: "Previous Challenge Done Goal",
                  taskType: "WEEKLY",
                  isComplete: true,
                  status: "COMPLETED",
                  createdAt: new Date("2026-11-18T10:00:00Z"),
                  updatedAt: new Date("2026-11-18T10:00:00Z"),
                  completedAt: new Date("2026-11-18T12:00:00Z"),
               },
            ],
         },
      ],
      completedChallengeIds: [PREVIOUS_CHALLENGE_ID],
      totalDailyTasks: 0,
      completedDailyTasks: 0,
      totalWeeklyTasks: 2,
      completedWeeklyTasks: 1,
   };
}

function renderWeeklyBoard(userTasks: UserCategorizedTasks) {
   render(
      <CockpitTasksSection
         isLoggedIn={true}
         userTasks={userTasks}
         completedChallengeIds={userTasks.completedChallengeIds ?? []}
         todayDate={WEEK_OF_NOV_16}
      />
   );
   return screen.getByTestId("weekly-tasks-board");
}

describe("CockpitTasksSection previous-challenge weekly todos", () => {
   it("renders results-locked weekly todos AND keeps the Completed counter in sync", () => {
      const weeklyBoard = renderWeeklyBoard(previousChallengeTasks());

      expect(
         within(weeklyBoard).getByText("Previous Challenge Goals")
      ).toBeTruthy();
      expect(
         within(weeklyBoard).getByText("Previous Challenge Open Goal")
      ).toBeTruthy();
      expect(
         within(weeklyBoard).getByText("Previous Challenge Done Goal")
      ).toBeTruthy();

      expect(
         within(weeklyBoard).queryByText("No weekly todos for this week")
      ).toBeNull();

      expect(within(weeklyBoard).getByText("1/2 Completed")).toBeTruthy();
   });

   it("marks previous-challenge rows read-only and hides mutation affordances", () => {
      renderWeeklyBoard(previousChallengeTasks());

      const checkboxes = screen.getAllByRole("checkbox");
      expect(checkboxes).toHaveLength(2);
      checkboxes.forEach((checkbox) => {
         expect(checkbox.getAttribute("aria-disabled")).toBe("true");
         expect(checkbox.className).toContain("cursor-not-allowed");
      });

      expect(screen.getAllByTestId("weekly-task-lock-badge")).toHaveLength(2);

      const badge = screen.getAllByTestId("weekly-task-lock-badge")[0];
      expect(badge.className).toContain("text-meta");
      expect(badge.className).not.toContain("text-micro");
      expect(badge.className).toContain("text-text-secondary");
      expect(badge.className).toContain("shrink-0");
      // Trailing cluster, outside the clickable checkbox area and the title span.
      expect(
         badge.closest("span[title='Previous Challenge Open Goal']")
      ).toBeNull();
      expect(badge.closest("[role='checkbox']")).toBeNull();

      expect(
         screen.queryByRole("button", {
            name: /Options for task Previous Challenge Open Goal/i,
         })
      ).toBeNull();
      expect(
         screen.queryByRole("button", {
            name: /Delete task Previous Challenge Open Goal/i,
         })
      ).toBeNull();
   });

   it("does not offer a drag on a category that holds results-locked goals", () => {
      renderWeeklyBoard(previousChallengeTasks());

      const grip = screen.getByLabelText(
         "Drag category Previous Challenge Goals"
      );
      const header = grip.closest("[draggable]");
      expect(header).toBeTruthy();
      expect(header!.getAttribute("draggable")).toBe("false");
      expect(header!.className).toContain("cursor-pointer");
      expect(header!.className).not.toContain("cursor-grab");
   });

   it("keeps the category header draggable when it holds no locked goals", () => {
      const userTasks = previousChallengeTasks();
      userTasks.completedChallengeIds = [];
      userTasks.weeklyCategories[0].tasks = [
         {
            id: "task_unlocked_only",
            userId: "user_1",
            categoryId: "cat_weekly_prev",
            challengeId: null,
            title: "Unlocked Only Goal",
            taskType: "WEEKLY",
            isComplete: false,
            status: "TODO",
            createdAt: new Date("2026-11-17T10:00:00Z"),
            updatedAt: new Date("2026-11-17T10:00:00Z"),
            completedAt: null,
         },
      ];

      renderWeeklyBoard(userTasks);

      const grip = screen.getByLabelText(
         "Drag category Previous Challenge Goals"
      );
      const header = grip.closest("[draggable]");
      expect(header!.getAttribute("draggable")).toBe("true");
      expect(header!.className).toContain("cursor-grab");
   });

   it("does not toggle a results-locked weekly task when clicked", () => {
      renderWeeklyBoard(previousChallengeTasks());

      const checkbox = screen
         .getAllByRole("checkbox")
         .find((el) =>
            el.textContent?.includes("Previous Challenge Open Goal")
         );
      expect(checkbox).toBeTruthy();
      expect(checkbox!.getAttribute("aria-checked")).toBe("false");

      fireEvent.click(checkbox!);

      expect(checkbox!.getAttribute("aria-checked")).toBe("false");
   });

   it("keeps unlocked weekly tasks interactive in the same week", () => {
      const userTasks = previousChallengeTasks();
      userTasks.weeklyCategories[0].tasks.push({
         id: "task_personal_open",
         userId: "user_1",
         categoryId: "cat_weekly_prev",
         challengeId: null,
         title: "Personal Open Goal",
         taskType: "WEEKLY",
         isComplete: false,
         status: "TODO",
         createdAt: new Date("2026-11-19T10:00:00Z"),
         updatedAt: new Date("2026-11-19T10:00:00Z"),
         completedAt: null,
      });
      userTasks.totalWeeklyTasks = 3;

      renderWeeklyBoard(userTasks);

      const checkbox = screen
         .getAllByRole("checkbox")
         .find((el) => el.textContent?.includes("Personal Open Goal"));
      expect(checkbox).toBeTruthy();
      expect(checkbox!.getAttribute("aria-disabled")).toBeNull();
      expect(checkbox!.className).toContain("cursor-pointer");

      fireEvent.click(checkbox!);

      expect(checkbox!.getAttribute("aria-checked")).toBe("true");
      expect(
         within(screen.getByTestId("weekly-tasks-board")).getByText(
            "2/3 Completed"
         )
      ).toBeTruthy();
   });

   it("hides previous-challenge todos when paging to a week they do not belong to", () => {
      const weeklyBoard = renderWeeklyBoard(previousChallengeTasks());

      expect(within(weeklyBoard).getByText("Nov 16 – 22")).toBeTruthy();
      expect(
         within(weeklyBoard).getByText("Previous Challenge Open Goal")
      ).toBeTruthy();

      const nextWeekBtn = within(weeklyBoard).getByRole("button", {
         name: /Next week for weekly todos/i,
      });
      fireEvent.click(nextWeekBtn);

      expect(within(weeklyBoard).getByText("Nov 23 – 29")).toBeTruthy();
      expect(
         within(weeklyBoard).queryByText("Previous Challenge Open Goal")
      ).toBeNull();
      expect(
         within(weeklyBoard).getByText("No weekly todos for this week")
      ).toBeTruthy();
      expect(within(weeklyBoard).getByText("0/0 Completed")).toBeTruthy();
   });
});
