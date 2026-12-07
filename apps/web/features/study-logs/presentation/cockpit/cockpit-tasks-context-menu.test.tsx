// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
   cleanup,
   fireEvent,
   render,
   screen,
   waitFor,
   within,
} from "@testing-library/react";
import React from "react";
import { toast } from "sonner";
import { CockpitTasksSection } from "./cockpit-tasks-section";
import type { UserCategorizedTasks } from "@/features/tasks/domain/task.types";

vi.mock("sonner", () => ({
   toast: {
      success: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
   },
}));

const TODAY = "2026-11-20";
const LOCKED_CHALLENGE_ID = "chal-locked";

function buildCockpitTasks(): UserCategorizedTasks {
   return {
      categories: [
         {
            id: "cat_daily_1",
            userId: "user_1",
            name: "Daily Focus",
            taskType: "DAILY",
            createdAt: new Date("2026-11-20T08:00:00Z"),
            updatedAt: new Date("2026-11-20T08:00:00Z"),
         },
         {
            id: "cat_weekly_1",
            userId: "user_1",
            name: "Weekly Goals",
            taskType: "WEEKLY",
            createdAt: new Date("2026-11-18T08:00:00Z"),
            updatedAt: new Date("2026-11-18T08:00:00Z"),
         },
      ],
      dailyCategories: [
         {
            id: "cat_daily_1",
            name: "Daily Focus",
            taskType: "DAILY",
            isCollapsed: false,
            tasks: [
               {
                  id: "task_daily_1",
                  userId: "user_1",
                  categoryId: "cat_daily_1",
                  title: "Solve 20 Calculus Integrals",
                  taskType: "DAILY",
                  isComplete: false,
                  status: "TODO",
                  dueDate: "2026-11-20",
                  createdAt: new Date("2026-11-20T08:00:00Z"),
                  updatedAt: new Date("2026-11-20T08:00:00Z"),
                  completedAt: null,
               },
            ],
         },
      ],
      weeklyCategories: [
         {
            id: "cat_weekly_1",
            name: "Weekly Goals",
            taskType: "WEEKLY",
            isCollapsed: false,
            tasks: [
               {
                  id: "task_weekly_open",
                  userId: "user_1",
                  categoryId: "cat_weekly_1",
                  title: "Finish Physics Lab Report",
                  taskType: "WEEKLY",
                  isComplete: false,
                  status: "TODO",
                  createdAt: new Date("2026-11-18T08:00:00Z"),
                  updatedAt: new Date("2026-11-18T08:00:00Z"),
                  completedAt: null,
               },
               {
                  id: "task_weekly_locked",
                  userId: "user_1",
                  categoryId: "cat_weekly_1",
                  challengeId: LOCKED_CHALLENGE_ID,
                  title: "Locked Challenge Milestone",
                  taskType: "WEEKLY",
                  isComplete: true,
                  status: "COMPLETED",
                  createdAt: new Date("2026-11-17T08:00:00Z"),
                  updatedAt: new Date("2026-11-17T08:00:00Z"),
                  completedAt: new Date("2026-11-17T12:00:00Z"),
               },
            ],
         },
      ],
      completedChallengeIds: [LOCKED_CHALLENGE_ID],
      totalDailyTasks: 1,
      completedDailyTasks: 0,
      totalWeeklyTasks: 2,
      completedWeeklyTasks: 1,
   };
}

describe("CockpitTasksSection context menu and copy option", () => {
   const originalClipboard = navigator.clipboard;
   let writeTextMock: ReturnType<typeof vi.fn>;

   beforeEach(() => {
      vi.clearAllMocks();
      writeTextMock = vi.fn().mockResolvedValue(undefined);
      Object.assign(navigator, {
         clipboard: { writeText: writeTextMock },
      });
   });

   afterEach(() => {
      cleanup();
      Object.assign(navigator, { clipboard: originalClipboard });
   });

   it("opens a non-empty context menu with Copy Task on the Daily side and copies task text", async () => {
      render(
         <CockpitTasksSection
            isLoggedIn={true}
            userTasks={buildCockpitTasks()}
            completedChallengeIds={[LOCKED_CHALLENGE_ID]}
            todayDate={TODAY}
         />
      );

      const dailyBoard = screen.getByTestId("daily-tasks-board");
      const dailyTaskText = within(dailyBoard).getByText(
         "Solve 20 Calculus Integrals"
      );

      fireEvent.contextMenu(dailyTaskText);

      const copyItem = await screen.findByText("Copy Task");
      expect(screen.getByText("Edit Task")).toBeTruthy();

      fireEvent.click(copyItem);

      await waitFor(() => {
         expect(writeTextMock).toHaveBeenCalledTimes(1);
         expect(writeTextMock).toHaveBeenCalledWith(
            "Solve 20 Calculus Integrals"
         );
         expect(toast.success).toHaveBeenCalledWith(
            "Task copied to clipboard."
         );
      });
   });

   it("opens a non-empty context menu with Copy Task on the Weekly side and copies task text", async () => {
      render(
         <CockpitTasksSection
            isLoggedIn={true}
            userTasks={buildCockpitTasks()}
            completedChallengeIds={[LOCKED_CHALLENGE_ID]}
            todayDate={TODAY}
         />
      );

      const weeklyBoard = screen.getByTestId("weekly-tasks-board");
      const weeklyTaskText = within(weeklyBoard).getByText(
         "Finish Physics Lab Report"
      );

      fireEvent.contextMenu(weeklyTaskText);

      const copyItem = await screen.findByText("Copy Task");
      expect(screen.getByText("Edit Task")).toBeTruthy();

      fireEvent.click(copyItem);

      await waitFor(() => {
         expect(writeTextMock).toHaveBeenCalledTimes(1);
         expect(writeTextMock).toHaveBeenCalledWith(
            "Finish Physics Lab Report"
         );
         expect(toast.success).toHaveBeenCalledWith(
            "Task copied to clipboard."
         );
      });
   });

   it("opens a read-only context menu with only Copy Task for results-locked weekly todos", async () => {
      render(
         <CockpitTasksSection
            isLoggedIn={true}
            userTasks={buildCockpitTasks()}
            completedChallengeIds={[LOCKED_CHALLENGE_ID]}
            todayDate={TODAY}
         />
      );

      const weeklyBoard = screen.getByTestId("weekly-tasks-board");
      const lockedTaskText = within(weeklyBoard).getByText(
         "Locked Challenge Milestone"
      );
      const lockedRow = lockedTaskText.closest("[data-task-id]")!;

      // Locked rows keep the 3-dots options button hidden
      expect(
         lockedRow.querySelectorAll("[aria-label^='Options for task']").length
      ).toBe(0);

      fireEvent.contextMenu(lockedTaskText);

      const copyItem = await screen.findByText("Copy Task");
      expect(screen.queryByText("Edit Task")).toBeNull();
      expect(screen.queryByText("Delete Task")).toBeNull();
      expect(screen.queryByText("Mark as Completed")).toBeNull();

      fireEvent.click(copyItem);

      await waitFor(() => {
         expect(writeTextMock).toHaveBeenCalledTimes(1);
         expect(writeTextMock).toHaveBeenCalledWith(
            "Locked Challenge Milestone"
         );
      });
   });

   it("opens non-empty category context menus on both Daily and Weekly sides", async () => {
      render(
         <CockpitTasksSection
            isLoggedIn={true}
            userTasks={buildCockpitTasks()}
            completedChallengeIds={[LOCKED_CHALLENGE_ID]}
            todayDate={TODAY}
         />
      );

      const dailyBoard = screen.getByTestId("daily-tasks-board");
      fireEvent.contextMenu(within(dailyBoard).getByText("Daily Focus"));
      expect(await screen.findByText("Rename Category")).toBeTruthy();
      expect(screen.getByText("Delete Category")).toBeTruthy();

      // Dismiss before opening Weekly category context menu
      fireEvent.keyDown(document, { key: "Escape" });

      const weeklyBoard = screen.getByTestId("weekly-tasks-board");
      fireEvent.contextMenu(within(weeklyBoard).getByText("Weekly Goals"));
      expect(await screen.findByText("Rename Category")).toBeTruthy();
   });
});
