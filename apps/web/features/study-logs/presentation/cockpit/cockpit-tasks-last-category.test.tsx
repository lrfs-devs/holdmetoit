// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import {
   cleanup,
   fireEvent,
   render,
   screen,
   waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CockpitTasksSection } from "./cockpit-tasks-section";
import {
   getLastTaskCategoryStorageKey,
   readLastTaskCategory,
} from "./cockpit-tasks-storage";
import type { UserCategorizedTasks } from "@/features/tasks/domain/task.types";
import * as taskIdb from "@/features/tasks/data/local/task-idb";

vi.mock("sonner", () => ({
   toast: {
      success: vi.fn(),
      error: vi.fn(),
   },
}));

vi.mock("@/features/tasks/data/local/task-idb", async (importOriginal) => {
   const actual =
      await importOriginal<
         typeof import("@/features/tasks/data/local/task-idb")
      >();
   return {
      ...actual,
      getAllLocalCategories: vi.fn().mockResolvedValue([]),
      getAllLocalTasks: vi.fn().mockResolvedValue([]),
      getAllQueuedMutations: vi.fn().mockResolvedValue([]),
      getQueuedMutationsForUser: vi.fn().mockResolvedValue([]),
      putLocalCategories: vi.fn().mockResolvedValue(undefined),
      putLocalTasks: vi.fn().mockResolvedValue(undefined),
      putLocalTask: vi.fn().mockResolvedValue(undefined),
      enqueueMutation: vi.fn().mockResolvedValue(undefined),
      commitTaskMutation: vi.fn().mockResolvedValue(undefined),
      commitTaskBatch: vi.fn().mockResolvedValue(undefined),
      commitCategoryMutation: vi.fn().mockResolvedValue(undefined),
      commitLocalBatch: vi.fn().mockResolvedValue(undefined),
      deleteLocalCategory: vi.fn().mockResolvedValue(undefined),
      logTaskSync: vi.fn(),
   };
});

vi.mock(
   "@/features/tasks/data/local/task-sync.service",
   async (importOriginal) => {
      const actual =
         await importOriginal<
            typeof import("@/features/tasks/data/local/task-sync.service")
         >();
      return {
         ...actual,
         scheduleSync: vi.fn(),
         initTaskSync: vi.fn(() => vi.fn()),
      };
   }
);

afterEach(() => {
   cleanup();
   window.localStorage.clear();
});

beforeEach(() => {
   vi.clearAllMocks();
   window.localStorage.clear();
});

describe("CockpitTasksSection - Remember Last Task Category (Local-Only)", () => {
   const todayDate = "2026-12-06";

   const sampleTasks: UserCategorizedTasks = {
      categories: [
         {
            id: "cat_weekly_1",
            userId: "user_1",
            name: "Sprint Goals",
            taskType: "WEEKLY",
            createdAt: new Date(`${todayDate}T08:00:00Z`),
            updatedAt: new Date(`${todayDate}T08:00:00Z`),
         },
         {
            id: "cat_weekly_2",
            userId: "user_1",
            name: "Deep Work",
            taskType: "WEEKLY",
            createdAt: new Date(`${todayDate}T08:00:00Z`),
            updatedAt: new Date(`${todayDate}T08:00:00Z`),
         },
         {
            id: "cat_daily_1",
            userId: "user_1",
            name: "Errands",
            taskType: "DAILY",
            createdAt: new Date(`${todayDate}T08:00:00Z`),
            updatedAt: new Date(`${todayDate}T08:00:00Z`),
         },
      ],
      dailyCategories: [
         {
            id: "cat_daily_1",
            name: "Errands",
            taskType: "DAILY",
            isCollapsed: false,
            tasks: [],
         },
      ],
      weeklyCategories: [
         {
            id: "cat_weekly_1",
            name: "Sprint Goals",
            taskType: "WEEKLY",
            isCollapsed: false,
            tasks: [],
         },
         {
            id: "cat_weekly_2",
            name: "Deep Work",
            taskType: "WEEKLY",
            isCollapsed: false,
            tasks: [],
         },
      ],
      totalDailyTasks: 0,
      completedDailyTasks: 0,
      totalWeeklyTasks: 0,
      completedWeeklyTasks: 0,
   };

   it("auto-selects the last submitted category for Daily and persists across remounts", async () => {
      const { unmount } = render(
         createElement(CockpitTasksSection, {
            isLoggedIn: true,
            userId: "user_1",
            userTasks: sampleTasks,
            todayDate,
         })
      );

      // Initially defaults to first available option ("Sprint Goals")
      fireEvent.click(
         screen.getByRole("button", { name: /\+ Add (first|more) todos? for/i })
      );
      expect(screen.getByTestId("todo-category-select").textContent).toContain(
         "Sprint Goals"
      );

      // Select non-first category "Errands" and submit
      fireEvent.click(screen.getByTestId("todo-category-select"));
      fireEvent.click(screen.getByRole("option", { name: "Errands" }));
      fireEvent.change(
         screen.getByPlaceholderText(/What needs to get done\?/i),
         { target: { value: "Buy notebooks" } }
      );
      fireEvent.click(screen.getByRole("button", { name: "Submit" }));

      await waitFor(() => {
         expect(screen.queryByRole("dialog")).toBeNull();
      });
      expect(readLastTaskCategory("user_1", "daily")).toBe("Errands");

      // Remount component (simulates page reload) and re-open Daily modal
      unmount();
      render(
         createElement(CockpitTasksSection, {
            isLoggedIn: true,
            userId: "user_1",
            userTasks: sampleTasks,
            todayDate,
         })
      );

      fireEvent.click(
         screen.getByRole("button", { name: /\+ Add (first|more) todos? for/i })
      );
      expect(screen.getByTestId("todo-category-select").textContent).toContain(
         "Errands"
      );
   });

   it("stores newly created custom category and auto-selects it next time", async () => {
      render(
         createElement(CockpitTasksSection, {
            isLoggedIn: true,
            userId: "user_1",
            userTasks: sampleTasks,
            todayDate,
         })
      );

      fireEvent.click(
         screen.getByRole("button", { name: /\+ Add (first|more) todos? for/i })
      );
      fireEvent.click(screen.getByTestId("todo-category-select"));
      fireEvent.click(
         screen.getByRole("option", {
            name: "+ Create Independent Category...",
         })
      );
      fireEvent.change(
         screen.getByPlaceholderText(/Independent category name/i),
         { target: { value: "Physics" } }
      );
      fireEvent.change(
         screen.getByPlaceholderText(/What needs to get done\?/i),
         { target: { value: "Solve kinematics set" } }
      );
      fireEvent.click(screen.getByRole("button", { name: "Submit" }));

      await waitFor(() => {
         expect(screen.queryByRole("dialog")).toBeNull();
      });
      expect(readLastTaskCategory("user_1", "daily")).toBe("Physics");

      // Next Daily modal open auto-selects "Physics"
      fireEvent.click(
         screen.getByRole("button", { name: /\+ Add (first|more) todos? for/i })
      );
      expect(screen.getByTestId("todo-category-select").textContent).toContain(
         "Physics"
      );
   });

   it("does not overwrite remembered category when modal is cancelled", async () => {
      window.localStorage.setItem(
         getLastTaskCategoryStorageKey("user_1"),
         JSON.stringify({ daily: "Errands" })
      );

      render(
         createElement(CockpitTasksSection, {
            isLoggedIn: true,
            userId: "user_1",
            userTasks: sampleTasks,
            todayDate,
         })
      );

      fireEvent.click(
         screen.getByRole("button", { name: /\+ Add (first|more) todos? for/i })
      );
      expect(screen.getByTestId("todo-category-select").textContent).toContain(
         "Errands"
      );

      // Change dropdown to Deep Work, then cancel
      fireEvent.click(screen.getByTestId("todo-category-select"));
      fireEvent.click(screen.getByRole("option", { name: "Deep Work" }));
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

      await waitFor(() => {
         expect(screen.queryByRole("dialog")).toBeNull();
      });
      expect(readLastTaskCategory("user_1", "daily")).toBe("Errands");

      // Re-opening still auto-selects "Errands"
      fireEvent.click(
         screen.getByRole("button", { name: /\+ Add (first|more) todos? for/i })
      );
      expect(screen.getByTestId("todo-category-select").textContent).toContain(
         "Errands"
      );
   });

   it("remembers Daily and Weekly categories independently", async () => {
      render(
         createElement(CockpitTasksSection, {
            isLoggedIn: true,
            userId: "user_1",
            userTasks: sampleTasks,
            todayDate,
         })
      );

      // Add a Daily task under "Errands"
      fireEvent.click(
         screen.getByRole("button", { name: /\+ Add (first|more) todos? for/i })
      );
      fireEvent.click(screen.getByTestId("todo-category-select"));
      fireEvent.click(screen.getByRole("option", { name: "Errands" }));
      fireEvent.change(
         screen.getByPlaceholderText(/What needs to get done\?/i),
         { target: { value: "Daily item" } }
      );
      fireEvent.click(screen.getByRole("button", { name: "Submit" }));
      await waitFor(() => {
         expect(screen.queryByRole("dialog")).toBeNull();
      });

      // Add a Weekly task under "Deep Work"
      fireEvent.click(
         screen.getByRole("button", {
            name: /^\+ Add (first|more) todos?$/i,
         })
      );
      fireEvent.click(screen.getByTestId("todo-category-select"));
      fireEvent.click(screen.getByRole("option", { name: "Deep Work" }));
      fireEvent.change(
         screen.getByPlaceholderText(/What needs to get done\?/i),
         { target: { value: "Weekly item" } }
      );
      fireEvent.click(screen.getByRole("button", { name: "Submit" }));
      await waitFor(() => {
         expect(screen.queryByRole("dialog")).toBeNull();
      });

      // Re-open Daily -> Errands; close; Re-open Weekly -> Deep Work
      fireEvent.click(
         screen.getByRole("button", { name: /\+ Add (first|more) todos? for/i })
      );
      expect(screen.getByTestId("todo-category-select").textContent).toContain(
         "Errands"
      );
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

      fireEvent.click(
         screen.getByRole("button", {
            name: /^\+ Add (first|more) todos?$/i,
         })
      );
      expect(screen.getByTestId("todo-category-select").textContent).toContain(
         "Deep Work"
      );
   });

   it("falls back to first category when the remembered category no longer exists and updates on rename/delete", async () => {
      window.localStorage.setItem(
         getLastTaskCategoryStorageKey("user_1"),
         JSON.stringify({ daily: "NonExistentCategory" })
      );

      render(
         createElement(CockpitTasksSection, {
            isLoggedIn: true,
            userId: "user_1",
            userTasks: sampleTasks,
            todayDate,
         })
      );

      // Falls back to first option ("Sprint Goals")
      fireEvent.click(
         screen.getByRole("button", { name: /\+ Add (first|more) todos? for/i })
      );
      expect(screen.getByTestId("todo-category-select").textContent).toContain(
         "Sprint Goals"
      );
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

      // Save "Errands" as remembered daily category
      fireEvent.click(
         screen.getByRole("button", { name: /\+ Add (first|more) todos? for/i })
      );
      fireEvent.click(screen.getByTestId("todo-category-select"));
      fireEvent.click(screen.getByRole("option", { name: "Errands" }));
      fireEvent.change(
         screen.getByPlaceholderText(/What needs to get done\?/i),
         { target: { value: "Task 1" } }
      );
      fireEvent.click(screen.getByRole("button", { name: "Submit" }));
      await waitFor(() => {
         expect(screen.queryByRole("dialog")).toBeNull();
      });

      // Rename "Errands" -> "Personal Errands"
      const user = userEvent.setup();
      await user.click(
         screen.getByRole("button", { name: "Options for category Errands" })
      );
      await user.click(
         await screen.findByRole("menuitem", { name: /Rename Category/i })
      );
      fireEvent.change(screen.getByDisplayValue("Errands"), {
         target: { value: "Personal Errands" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

      await waitFor(() => {
         expect(readLastTaskCategory("user_1", "daily")).toBe(
            "Personal Errands"
         );
      });

      // Delete "Personal Errands" -> clears remembered daily category and falls back to first option
      await user.click(
         screen.getByRole("button", {
            name: "Options for category Personal Errands",
         })
      );
      await user.click(
         await screen.findByRole("menuitem", { name: /Delete Category/i })
      );
      fireEvent.click(screen.getByRole("button", { name: "Delete Category" }));

      await waitFor(() => {
         expect(readLastTaskCategory("user_1", "daily")).toBeNull();
      });

      fireEvent.click(
         screen.getByRole("button", { name: /\+ Add (first|more) todos? for/i })
      );
      expect(screen.getByTestId("todo-category-select").textContent).toContain(
         "Sprint Goals"
      );
   });

   it("scopes remembered category under guest when unauthenticated and does not overwrite on save failure", async () => {
      vi.mocked(taskIdb.commitLocalBatch).mockRejectedValueOnce(
         new Error("IDB failure")
      );

      render(
         createElement(CockpitTasksSection, {
            isLoggedIn: false,
            userTasks: sampleTasks,
            todayDate,
         })
      );

      // Failed submit should NOT store the category
      fireEvent.click(
         screen.getByRole("button", { name: /\+ Add (first|more) todos? for/i })
      );
      fireEvent.click(screen.getByTestId("todo-category-select"));
      fireEvent.click(screen.getByRole("option", { name: "Errands" }));
      fireEvent.change(
         screen.getByPlaceholderText(/What needs to get done\?/i),
         { target: { value: "Fail task" } }
      );
      fireEvent.click(screen.getByRole("button", { name: "Submit" }));

      await waitFor(() => {
         expect(taskIdb.commitLocalBatch).toHaveBeenCalledTimes(1);
      });
      expect(readLastTaskCategory(undefined, "daily")).toBeNull();

      // Successful submit as guest stores under "guest" key
      fireEvent.click(screen.getByRole("button", { name: "Submit" }));
      await waitFor(() => {
         expect(screen.queryByRole("dialog")).toBeNull();
      });
      expect(readLastTaskCategory(undefined, "daily")).toBe("Errands");
      expect(readLastTaskCategory("user_1", "daily")).toBeNull();
   });

   it("preserves weekly preference when renaming or deleting a separate same-named daily record, and preserves daily when a same-named daily record survives", async () => {
      const sameNameTasks: UserCategorizedTasks = {
         categories: [
            {
               id: "cat_weekly_work",
               userId: "user_1",
               name: "Work",
               taskType: "WEEKLY",
               createdAt: new Date(`${todayDate}T08:00:00Z`),
               updatedAt: new Date(`${todayDate}T08:00:00Z`),
            },
            {
               id: "cat_daily_work",
               userId: "user_1",
               name: "Work",
               taskType: "DAILY",
               createdAt: new Date(`${todayDate}T08:00:00Z`),
               updatedAt: new Date(`${todayDate}T08:00:00Z`),
            },
         ],
         dailyCategories: [
            {
               id: "cat_daily_work",
               name: "Work",
               taskType: "DAILY",
               isCollapsed: false,
               tasks: [
                  {
                     id: "t_daily_work",
                     userId: "user_1",
                     categoryId: "cat_daily_work",
                     title: "Daily Work Item",
                     taskType: "DAILY",
                     sortOrder: 0,
                     isComplete: false,
                     status: "TODO",
                     dueDate: todayDate,
                     createdAt: new Date(`${todayDate}T08:00:00Z`),
                     updatedAt: new Date(`${todayDate}T08:00:00Z`),
                     completedAt: null,
                  },
               ],
            },
         ],
         weeklyCategories: [
            {
               id: "cat_weekly_work",
               name: "Work",
               taskType: "WEEKLY",
               isCollapsed: false,
               tasks: [
                  {
                     id: "t_weekly_work",
                     userId: "user_1",
                     categoryId: "cat_weekly_work",
                     title: "Weekly Work Item",
                     taskType: "WEEKLY",
                     sortOrder: 0,
                     isComplete: false,
                     status: "TODO",
                     dueDate: null,
                     createdAt: new Date(`${todayDate}T08:00:00Z`),
                     updatedAt: new Date(`${todayDate}T08:00:00Z`),
                     completedAt: null,
                  },
               ],
            },
         ],
         totalDailyTasks: 1,
         completedDailyTasks: 0,
         totalWeeklyTasks: 1,
         completedWeeklyTasks: 0,
      };

      window.localStorage.setItem(
         getLastTaskCategoryStorageKey("user_1"),
         JSON.stringify({ daily: "Work", weekly: "Work" })
      );

      const user = userEvent.setup();
      render(
         createElement(CockpitTasksSection, {
            isLoggedIn: true,
            userId: "user_1",
            userTasks: sameNameTasks,
            todayDate,
         })
      );

      const menuTriggers = screen.getAllByRole("button", {
         name: "Options for category Work",
      });
      // First trigger is Daily ("cat_daily_work"), second is Weekly ("cat_weekly_work")
      await user.click(menuTriggers[0]);
      await user.click(
         await screen.findByRole("menuitem", { name: /Rename Category/i })
      );
      fireEvent.change(screen.getByDisplayValue("Work"), {
         target: { value: "Daily Work" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

      await waitFor(() => {
         expect(readLastTaskCategory("user_1", "daily")).toBe("Daily Work");
      });
      // Weekly "Work" preference must remain untouched
      expect(readLastTaskCategory("user_1", "weekly")).toBe("Work");

      // Now test weekly delete while a separate same-named Daily record survives
      cleanup();
      window.localStorage.setItem(
         getLastTaskCategoryStorageKey("user_1"),
         JSON.stringify({ daily: "Work", weekly: "Work" })
      );

      render(
         createElement(CockpitTasksSection, {
            isLoggedIn: true,
            userId: "user_1",
            userTasks: sameNameTasks,
            todayDate,
         })
      );

      const secondTriggers = screen.getAllByRole("button", {
         name: "Options for category Work",
      });
      await user.click(secondTriggers[1]);
      await user.click(
         await screen.findByRole("menuitem", { name: /Delete Category/i })
      );
      fireEvent.click(screen.getByRole("button", { name: "Delete Category" }));

      await waitFor(() => {
         expect(readLastTaskCategory("user_1", "weekly")).toBeNull();
      });
      // Surviving Daily "Work" category keeps its preference
      expect(readLastTaskCategory("user_1", "daily")).toBe("Work");
   });

   it("clears both preferences when deleting a shared weekly category from Daily, and preserves preferences when rename/delete persistence rejects", async () => {
      const sharedTasks: UserCategorizedTasks = {
         categories: [
            {
               id: "cat_shared_1",
               userId: "user_1",
               name: "Shared Math",
               taskType: "WEEKLY",
               createdAt: new Date(`${todayDate}T08:00:00Z`),
               updatedAt: new Date(`${todayDate}T08:00:00Z`),
            },
         ],
         dailyCategories: [
            {
               id: "cat_shared_1",
               name: "Shared Math",
               taskType: "DAILY",
               isCollapsed: false,
               tasks: [
                  {
                     id: "t_shared_daily",
                     userId: "user_1",
                     categoryId: "cat_shared_1",
                     title: "Daily Shared Task",
                     taskType: "DAILY",
                     sortOrder: 0,
                     isComplete: false,
                     status: "TODO",
                     dueDate: todayDate,
                     createdAt: new Date(`${todayDate}T08:00:00Z`),
                     updatedAt: new Date(`${todayDate}T08:00:00Z`),
                     completedAt: null,
                  },
               ],
            },
         ],
         weeklyCategories: [
            {
               id: "cat_shared_1",
               name: "Shared Math",
               taskType: "WEEKLY",
               isCollapsed: false,
               tasks: [
                  {
                     id: "t_shared_weekly",
                     userId: "user_1",
                     categoryId: "cat_shared_1",
                     title: "Weekly Shared Task",
                     taskType: "WEEKLY",
                     sortOrder: 0,
                     isComplete: false,
                     status: "TODO",
                     dueDate: null,
                     createdAt: new Date(`${todayDate}T08:00:00Z`),
                     updatedAt: new Date(`${todayDate}T08:00:00Z`),
                     completedAt: null,
                  },
               ],
            },
         ],
         totalDailyTasks: 1,
         completedDailyTasks: 0,
         totalWeeklyTasks: 1,
         completedWeeklyTasks: 0,
      };

      window.localStorage.setItem(
         getLastTaskCategoryStorageKey("user_1"),
         JSON.stringify({ daily: "Shared Math", weekly: "Shared Math" })
      );

      const user = userEvent.setup();
      render(
         createElement(CockpitTasksSection, {
            isLoggedIn: true,
            userId: "user_1",
            userTasks: sharedTasks,
            todayDate,
         })
      );

      // Rename rejection must preserve stored preference
      vi.mocked(taskIdb.commitCategoryMutation).mockRejectedValueOnce(
         new Error("IDB rename failure")
      );
      const triggers = screen.getAllByRole("button", {
         name: "Options for category Shared Math",
      });
      await user.click(triggers[0]);
      await user.click(
         await screen.findByRole("menuitem", { name: /Rename Category/i })
      );
      fireEvent.change(screen.getByDisplayValue("Shared Math"), {
         target: { value: "Renamed Math" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

      await waitFor(() => {
         expect(taskIdb.commitCategoryMutation).toHaveBeenCalledTimes(1);
      });
      expect(readLastTaskCategory("user_1", "daily")).toBe("Shared Math");
      expect(readLastTaskCategory("user_1", "weekly")).toBe("Shared Math");

      // Re-render fresh and test delete rejection preserves stored preference
      cleanup();
      render(
         createElement(CockpitTasksSection, {
            isLoggedIn: true,
            userId: "user_1",
            userTasks: sharedTasks,
            todayDate,
         })
      );

      vi.mocked(taskIdb.commitCategoryMutation).mockRejectedValueOnce(
         new Error("IDB delete failure")
      );
      const triggersAfter = screen.getAllByRole("button", {
         name: "Options for category Shared Math",
      });
      await user.click(triggersAfter[0]);
      await user.click(
         await screen.findByRole("menuitem", { name: /Delete Category/i })
      );
      fireEvent.click(screen.getByRole("button", { name: "Delete Category" }));

      await waitFor(() => {
         expect(taskIdb.commitCategoryMutation).toHaveBeenCalledTimes(2);
      });
      expect(readLastTaskCategory("user_1", "daily")).toBe("Shared Math");
      expect(readLastTaskCategory("user_1", "weekly")).toBe("Shared Math");

      // Successful delete from Daily of shared weekly category clears BOTH daily and weekly
      cleanup();
      render(
         createElement(CockpitTasksSection, {
            isLoggedIn: true,
            userId: "user_1",
            userTasks: sharedTasks,
            todayDate,
         })
      );

      const triggersSuccess = screen.getAllByRole("button", {
         name: "Options for category Shared Math",
      });
      await user.click(triggersSuccess[0]);
      await user.click(
         await screen.findByRole("menuitem", { name: /Delete Category/i })
      );
      fireEvent.click(screen.getByRole("button", { name: "Delete Category" }));

      await waitFor(() => {
         expect(readLastTaskCategory("user_1", "daily")).toBeNull();
         expect(readLastTaskCategory("user_1", "weekly")).toBeNull();
      });
   });
});
