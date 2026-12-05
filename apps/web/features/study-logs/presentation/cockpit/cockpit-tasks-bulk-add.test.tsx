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
import { CockpitTasksSection } from "./cockpit-tasks-section";
import type { UserCategorizedTasks } from "@/features/tasks/domain/task.types";
import * as taskIdb from "@/features/tasks/data/local/task-idb";
import * as taskSyncService from "@/features/tasks/data/local/task-sync.service";
import { toast } from "sonner";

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

afterEach(cleanup);
beforeEach(() => {
   vi.clearAllMocks();
});

describe("CockpitTasksSection - Multi-Task Split-Field Paste", () => {
   const todayDate = "2026-12-05";

   const sampleTasks: UserCategorizedTasks = {
      categories: [
         {
            id: "cat_daily_1",
            userId: "user_1",
            name: "Auth & UI",
            taskType: "DAILY",
            createdAt: new Date(`${todayDate}T08:00:00Z`),
            updatedAt: new Date(`${todayDate}T08:00:00Z`),
         },
         {
            id: "cat_weekly_1",
            userId: "user_1",
            name: "Sprint Goals",
            taskType: "WEEKLY",
            createdAt: new Date(`${todayDate}T08:00:00Z`),
            updatedAt: new Date(`${todayDate}T08:00:00Z`),
         },
      ],
      dailyCategories: [
         {
            id: "cat_daily_1",
            name: "Auth & UI",
            taskType: "DAILY",
            isCollapsed: false,
            tasks: [
               {
                  id: "t_existing",
                  userId: "user_1",
                  categoryId: "cat_daily_1",
                  title: "Existing Auth Check",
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
            id: "cat_weekly_1",
            name: "Sprint Goals",
            taskType: "WEEKLY",
            isCollapsed: false,
            tasks: [],
         },
      ],
      totalDailyTasks: 1,
      completedDailyTasks: 0,
      totalWeeklyTasks: 0,
      completedWeeklyTasks: 0,
   };

   it("splits a pasted bulleted list into 3 editable fields and creates 3 tasks with shared category and status", async () => {
      render(
         createElement(CockpitTasksSection, {
            isLoggedIn: true,
            userId: "user_1",
            userTasks: sampleTasks,
            todayDate,
         })
      );

      const dailyAddBtn = screen.getByRole("button", {
         name: /\+ Add more todos for/i,
      });
      fireEvent.click(dailyAddBtn);

      // Select "Auth & UI" (which already has 1 task at sortOrder 0)
      fireEvent.click(screen.getByTestId("todo-category-select"));
      fireEvent.click(screen.getByRole("option", { name: "Auth & UI" }));

      const singleInput = screen.getByPlaceholderText(
         /What needs to get done\?/i
      );

      const pastedText = [
         "- relogin button when session fails ",
         "- login screen redesign",
         "- themes ",
      ].join("\n");

      fireEvent.paste(singleInput, {
         clipboardData: {
            getData: (type: string) =>
               type === "text" || type === "text/plain" ? pastedText : "",
         },
      });

      const task1 = screen.getByLabelText("Task 1") as HTMLInputElement;
      const task2 = screen.getByLabelText("Task 2") as HTMLInputElement;
      const task3 = screen.getByLabelText("Task 3") as HTMLInputElement;

      expect(task1.value).toBe("relogin button when session fails");
      expect(task2.value).toBe("login screen redesign");
      expect(task3.value).toBe("themes");
      expect(screen.getByTestId("bulk-tasks-count").textContent).toContain(
         "3 tasks"
      );

      // Select "In Progress" status to share across all 3 tasks
      fireEvent.click(screen.getByRole("button", { name: "In Progress" }));

      const submitBtn = screen.getByRole("button", { name: "Add 3 Tasks" });
      fireEvent.click(submitBtn);

      // All 3 tasks appear in the DOM after commitLocalBatch resolves
      await waitFor(() => {
         expect(
            screen.getByText("relogin button when session fails")
         ).toBeTruthy();
      });
      expect(screen.getByText("login screen redesign")).toBeTruthy();
      expect(screen.getByText("themes")).toBeTruthy();

      // Single atomic IndexedDB batch + 3 TASK CREATE mutations sharing category & status
      expect(taskIdb.commitLocalBatch).toHaveBeenCalledTimes(1);
      const commitArg = vi.mocked(taskIdb.commitLocalBatch).mock.calls[0][0];
      expect(commitArg.tasks).toHaveLength(3);
      expect(commitArg.mutations).toHaveLength(3);

      expect(commitArg.tasks?.map((t) => t.title)).toEqual([
         "relogin button when session fails",
         "login screen redesign",
         "themes",
      ]);
      expect(commitArg.tasks?.map((t) => t.sortOrder)).toEqual([1, 2, 3]);
      commitArg.tasks?.forEach((t) => {
         expect(t.categoryId).toBe("cat_daily_1");
         expect(t.status).toBe("IN_PROGRESS");
         expect(t.isComplete).toBe(false);
         expect(t.dueDate).toBe(todayDate);
      });

      await waitFor(() => {
         expect(taskSyncService.scheduleSync).toHaveBeenCalledWith("user_1");
      });
   });

   it("allows editing and removing split rows and collapses back to 1 field when down to 1 row", () => {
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

      const singleInput = screen.getByPlaceholderText(
         /What needs to get done\?/i
      );
      fireEvent.change(singleInput, {
         target: { value: "- task alpha\n- task beta" },
      });

      const task1 = screen.getByLabelText("Task 1") as HTMLInputElement;
      fireEvent.change(task1, { target: { value: "task alpha edited" } });
      expect(task1.value).toBe("task alpha edited");

      fireEvent.click(screen.getByRole("button", { name: "Remove task 2" }));

      // Collapses back to single textarea retaining task 1's edited text
      const restoredSingle = screen.getByPlaceholderText(
         /What needs to get done\?/i
      ) as HTMLTextAreaElement;
      expect(restoredSingle.value).toBe("task alpha edited");
      expect(screen.queryByLabelText("Task 1")).toBeNull();
   });

   it("creates weekly challenge-scoped tasks with shared Completed status and blocks >255 char rows", () => {
      render(
         createElement(CockpitTasksSection, {
            isLoggedIn: true,
            userId: "user_1",
            userTasks: sampleTasks,
            todayDate,
            challengeId: "chal_active_1",
            challengeStatus: "ACTIVE",
         })
      );

      // Click Weekly "+ Add more todos"
      fireEvent.click(screen.getByRole("button", { name: "+ Add more todos" }));

      const singleInput = screen.getByPlaceholderText(
         /What needs to get done\?/i
      );

      // First test >255 char guard
      fireEvent.change(singleInput, {
         target: { value: `- valid task\n- ${"x".repeat(260)}` },
      });

      expect(screen.getByRole("alert").textContent).toContain(
         "Task #2 exceeds 255 characters"
      );
      const disabledSubmit = screen.getByRole("button", {
         name: "Add 2 Tasks",
      }) as HTMLButtonElement;
      expect(disabledSubmit.disabled).toBe(true);

      // Fix row 2 to valid text
      fireEvent.change(screen.getByLabelText("Task 2"), {
         target: { value: "finish login redesign" },
      });
      expect(screen.queryByRole("alert")).toBeNull();

      // Choose Completed status (Challenge Goal is selected by default)
      fireEvent.click(screen.getByRole("button", { name: "Completed" }));
      fireEvent.click(screen.getByRole("button", { name: "Add 2 Tasks" }));

      expect(taskIdb.commitLocalBatch).toHaveBeenCalledTimes(1);
      const commitArg = vi.mocked(taskIdb.commitLocalBatch).mock.calls[0][0];
      expect(commitArg.tasks).toHaveLength(2);
      commitArg.tasks?.forEach((t) => {
         expect(t.taskType).toBe("WEEKLY");
         expect(t.categoryId).toBe("cat_weekly_1");
         expect(t.challengeId).toBe("chal_active_1");
         expect(t.status).toBe("COMPLETED");
         expect(t.isComplete).toBe(true);
      });
   });

   it("creates one category mutation before N task mutations when adding bulk tasks into a new category", async () => {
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

      fireEvent.change(
         screen.getByPlaceholderText(/What needs to get done\?/i),
         {
            target: { value: "- wire theme tokens\n- verify contrast" },
         }
      );

      fireEvent.click(screen.getByTestId("todo-category-select"));
      fireEvent.click(
         screen.getByRole("option", {
            name: "+ Create Independent Category...",
         })
      );
      fireEvent.change(
         screen.getByPlaceholderText(/Independent category name/i),
         { target: { value: "Design Polish" } }
      );

      fireEvent.click(screen.getByRole("button", { name: "Add 2 Tasks" }));

      expect(taskIdb.commitLocalBatch).toHaveBeenCalledTimes(1);
      const commitArg = vi.mocked(taskIdb.commitLocalBatch).mock.calls[0][0];
      expect(commitArg.categories).toHaveLength(1);
      expect(commitArg.categories?.[0].name).toBe("Design Polish");
      expect(commitArg.tasks).toHaveLength(2);
      expect(
         commitArg.mutations.map((m) => `${m.entityType}:${m.action}`)
      ).toEqual(["CATEGORY:CREATE", "TASK:CREATE", "TASK:CREATE"]);
      expect(commitArg.mutations[0].createdAt).toBeLessThan(
         commitArg.mutations[1].createdAt
      );
      expect(commitArg.mutations[1].createdAt).toBeLessThan(
         commitArg.mutations[2].createdAt
      );
      expect(commitArg.mutations[2].createdAt).toBeLessThanOrEqual(Date.now());

      await waitFor(() => {
         expect(taskSyncService.scheduleSync).toHaveBeenCalledWith("user_1");
      });
   });

   it("preserves all non-empty lines when clicking Back to 1 field and deduplicates/caps drafts", () => {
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

      // Paste list with a duplicate line
      fireEvent.change(
         screen.getByPlaceholderText(/What needs to get done\?/i),
         {
            target: {
               value: "- first task\n- second task\n- FIRST TASK",
            },
         }
      );

      fireEvent.click(
         screen.getByRole("button", { name: /Remove 1 duplicate/i })
      );
      expect(screen.getByTestId("bulk-tasks-count").textContent).toContain(
         "2 tasks"
      );

      // Back to 1 field retains both lines joined by newline
      fireEvent.click(screen.getByRole("button", { name: "Back to 1 field" }));
      const textarea = screen.getByPlaceholderText(
         /What needs to get done\?/i
      ) as HTMLTextAreaElement;
      expect(textarea.value).toBe("first task\nsecond task");

      // Paste >50 items and use Keep first 50 recovery
      const fiftyTwoLines = Array.from(
         { length: 52 },
         (_, i) => `- task ${i + 1}`
      ).join("\n");
      fireEvent.change(textarea, { target: { value: fiftyTwoLines } });

      expect(screen.getByRole("alert").textContent).toContain("52/50 max");
      fireEvent.click(screen.getByRole("button", { name: "Keep first 50" }));
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.getByTestId("bulk-tasks-count").textContent).toContain(
         "50 tasks"
      );
   });

   it("reuses case-insensitive category match, validates >100 char category names, and surfaces IDB errors", async () => {
      vi.mocked(taskIdb.commitLocalBatch).mockRejectedValueOnce(
         new Error("QuotaExceededError")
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
      fireEvent.change(
         screen.getByPlaceholderText(/What needs to get done\?/i),
         { target: { value: "- item a\n- item b" } }
      );

      fireEvent.click(screen.getByTestId("todo-category-select"));
      fireEvent.click(
         screen.getByRole("option", {
            name: "+ Create Independent Category...",
         })
      );

      const catInput = screen.getByPlaceholderText(
         /Independent category name/i
      );
      fireEvent.change(catInput, { target: { value: "c".repeat(105) } });
      expect(screen.getByRole("alert").textContent).toContain(
         "Category name cannot exceed 100 characters"
      );
      expect(
         (
            screen.getByRole("button", {
               name: "Add 2 Tasks",
            }) as HTMLButtonElement
         ).disabled
      ).toBe(true);

      // Typing existing category name in different case reuses cat_daily_1 without creating a new category
      fireEvent.change(catInput, { target: { value: "auth & ui" } });
      expect(screen.queryByRole("alert")).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: "Add 2 Tasks" }));

      expect(taskIdb.commitLocalBatch).toHaveBeenCalledTimes(1);
      const commitArg = vi.mocked(taskIdb.commitLocalBatch).mock.calls[0][0];
      expect(commitArg.categories).toEqual([]);
      expect(
         commitArg.tasks?.every((t) => t.categoryId === "cat_daily_1")
      ).toBe(true);

      await waitFor(() => {
         expect(toast.error).toHaveBeenCalledWith(
            "Failed to save tasks locally. Please try again."
         );
      });
      // Modal and entered drafts remain open on failure so the user can retry
      expect(screen.getByRole("dialog")).toBeTruthy();
      expect((screen.getByLabelText("Task 1") as HTMLInputElement).value).toBe(
         "item a"
      );
      expect((screen.getByLabelText("Task 2") as HTMLInputElement).value).toBe(
         "item b"
      );
      expect(screen.queryByText("item a")).toBeNull();
   });

   it("cleans degenerate multiline single/empty inputs and merges paste at cursor selection", () => {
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

      const textarea = screen.getByPlaceholderText(
         /What needs to get done\?/i
      ) as HTMLTextAreaElement;

      // Multiline input with only 1 cleaned item stores the cleaned title rather than raw delimiters
      fireEvent.change(textarea, { target: { value: "-\n- Only item" } });
      expect(textarea.value).toBe("Only item");

      // Degenerate multiline marker-only input clears to ""
      fireEvent.change(textarea, { target: { value: "-\n- [ ]" } });
      expect(textarea.value).toBe("");

      // Typing a prefix then pasting at end merges selection rather than dropping existing text
      fireEvent.change(textarea, { target: { value: "Review " } });
      textarea.setSelectionRange(7, 7);
      fireEvent.paste(textarea, {
         clipboardData: {
            getData: () => "PR 1\n- PR 2",
         },
      });

      const row1 = screen.getByLabelText("Task 1") as HTMLInputElement;
      const row2 = screen.getByLabelText("Task 2") as HTMLInputElement;
      expect(row1.value).toBe("Review PR 1");
      expect(row2.value).toBe("PR 2");

      // Selection-aware paste inside a split row preserves surrounding prefix
      fireEvent.change(row1, { target: { value: "Prefix: " } });
      row1.setSelectionRange(8, 8);
      fireEvent.paste(row1, {
         clipboardData: {
            getData: () => "alpha\n- beta",
         },
      });
      expect((screen.getByLabelText("Task 1") as HTMLInputElement).value).toBe(
         "Prefix: alpha"
      );
      expect((screen.getByLabelText("Task 2") as HTMLInputElement).value).toBe(
         "beta"
      );
      expect((screen.getByLabelText("Task 3") as HTMLInputElement).value).toBe(
         "PR 2"
      );
   });

   it("scopes Weekly custom categories away from Daily categories and prefers exact case matches", async () => {
      const mixedTasks: UserCategorizedTasks = {
         categories: [
            {
               id: "cat_daily_work",
               userId: "user_1",
               name: "work",
               taskType: "DAILY",
               createdAt: new Date(`${todayDate}T08:00:00Z`),
               updatedAt: new Date(`${todayDate}T08:00:00Z`),
            },
            {
               id: "cat_weekly_work",
               userId: "user_1",
               name: "Work",
               taskType: "WEEKLY",
               createdAt: new Date(`${todayDate}T08:00:00Z`),
               updatedAt: new Date(`${todayDate}T08:00:00Z`),
            },
            {
               id: "cat_daily_only",
               userId: "user_1",
               name: "Errands",
               taskType: "DAILY",
               createdAt: new Date(`${todayDate}T08:00:00Z`),
               updatedAt: new Date(`${todayDate}T08:00:00Z`),
            },
         ],
         dailyCategories: [
            {
               id: "cat_daily_work",
               name: "work",
               taskType: "DAILY",
               isCollapsed: false,
               tasks: [],
            },
            {
               id: "cat_daily_only",
               name: "Errands",
               taskType: "DAILY",
               isCollapsed: false,
               tasks: [],
            },
         ],
         weeklyCategories: [
            {
               id: "cat_weekly_work",
               name: "Work",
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

      render(
         createElement(CockpitTasksSection, {
            isLoggedIn: true,
            userId: "user_1",
            userTasks: mixedTasks,
            todayDate,
         })
      );

      // Creating a Weekly category named "errands" must NOT reuse Daily "Errands"
      fireEvent.click(screen.getByRole("button", { name: "+ Add more todos" }));

      const catSelect = screen.getByTestId("todo-category-select");
      fireEvent.click(catSelect);
      fireEvent.click(
         screen.getByRole("option", { name: "+ Create New Category..." })
      );
      fireEvent.change(screen.getByPlaceholderText("Category name"), {
         target: { value: "errands" },
      });
      fireEvent.change(
         screen.getByPlaceholderText(/What needs to get done\?/i),
         { target: { value: "Weekly errand" } }
      );
      fireEvent.click(screen.getByRole("button", { name: "Submit" }));

      expect(taskIdb.commitLocalBatch).toHaveBeenCalledTimes(1);
      const weeklyArg = vi.mocked(taskIdb.commitLocalBatch).mock.calls[0][0];
      expect(weeklyArg.categories).toHaveLength(1);
      expect(weeklyArg.tasks?.[0].categoryId).not.toBe("cat_daily_only");
      expect(weeklyArg.tasks?.[0].categoryId).toBe(
         weeklyArg.categories?.[0].id
      );

      await waitFor(() => {
         expect(screen.queryByRole("dialog")).toBeNull();
      });

      // In Daily mode, selecting exact inherited Weekly "Work" resolves to cat_weekly_work rather than Daily "work"
      vi.clearAllMocks();
      fireEvent.click(
         screen.getByRole("button", { name: /\+ Add (first|more) todos? for/i })
      );
      fireEvent.click(screen.getByTestId("todo-category-select"));
      fireEvent.click(screen.getByRole("option", { name: "Work" }));
      fireEvent.change(
         screen.getByPlaceholderText(/What needs to get done\?/i),
         { target: { value: "Daily under Work" } }
      );
      fireEvent.click(screen.getByRole("button", { name: "Submit" }));

      expect(taskIdb.commitLocalBatch).toHaveBeenCalledTimes(1);
      const dailyArg = vi.mocked(taskIdb.commitLocalBatch).mock.calls[0][0];
      expect(dailyArg.tasks?.[0].categoryId).toBe("cat_weekly_work");

      await waitFor(() => {
         expect(screen.queryByRole("dialog")).toBeNull();
      });

      // In Daily mode, typing exact custom "Work" prefers exact Weekly "Work" over case-insensitive Daily "work"
      vi.clearAllMocks();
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
         { target: { value: "Work" } }
      );
      fireEvent.change(
         screen.getByPlaceholderText(/What needs to get done\?/i),
         { target: { value: "Custom exact Work" } }
      );
      fireEvent.click(screen.getByRole("button", { name: "Submit" }));

      expect(taskIdb.commitLocalBatch).toHaveBeenCalledTimes(1);
      const exactCustomArg = vi.mocked(taskIdb.commitLocalBatch).mock
         .calls[0][0];
      expect(exactCustomArg.categories).toEqual([]);
      expect(exactCustomArg.tasks?.[0].categoryId).toBe("cat_weekly_work");
   });

   it("preserves single-field drafts across Escape dismiss and preserves guest sortOrder on status toggle", async () => {
      render(
         createElement(CockpitTasksSection, {
            isLoggedIn: false,
            userId: null,
            userTasks: sampleTasks,
            todayDate,
         })
      );

      // Single-field draft persists across Escape dismissal (including after Back to 1 field)
      fireEvent.click(
         screen.getByRole("button", { name: /\+ Add (first|more) todos? for/i })
      );
      const textarea = screen.getByPlaceholderText(
         /What needs to get done\?/i
      ) as HTMLTextAreaElement;
      fireEvent.change(textarea, {
         target: { value: "- guest step 1\n- guest step 2\n- guest step 3" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Back to 1 field" }));
      expect(
         (
            screen.getByPlaceholderText(
               /What needs to get done\?/i
            ) as HTMLTextAreaElement
         ).value
      ).toBe("guest step 1\nguest step 2\nguest step 3");

      // Dismiss dialog via Escape
      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
      await waitFor(() => {
         expect(screen.queryByRole("dialog")).toBeNull();
      });

      // Reopen and verify single-field joined text is preserved
      fireEvent.click(
         screen.getByRole("button", { name: /\+ Add (first|more) todos? for/i })
      );
      const reopenedTextarea = screen.getByPlaceholderText(
         /What needs to get done\?/i
      ) as HTMLTextAreaElement;
      expect(reopenedTextarea.value).toBe(
         "guest step 1\nguest step 2\nguest step 3"
      );

      // Expand and submit all 3 tasks in guest mode
      fireEvent.change(reopenedTextarea, {
         target: { value: "- guest step 1\n- guest step 2\n- guest step 3" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Add 3 Tasks" }));

      await waitFor(() => {
         expect(screen.queryByRole("dialog")).toBeNull();
      });

      // Toggle the 3rd guest task and verify putLocalTask preserves its sortOrder (2 in Sprint Goals)
      const thirdTaskRow = screen
         .getByText("guest step 3")
         .closest("div.group")!
         .querySelector("button")!;
      fireEvent.click(thirdTaskRow);

      expect(taskIdb.putLocalTask).toHaveBeenCalledWith(
         expect.objectContaining({
            title: "guest step 3",
            sortOrder: 2,
         })
      );

      // Edit text of that 3rd guest task and verify putLocalTask still preserves sortOrder: 2
      vi.mocked(taskIdb.putLocalTask).mockClear();
      const optionsBtn = screen.getAllByRole("button", {
         name: "Options for task guest step 3",
      })[0]!;
      fireEvent.keyDown(optionsBtn, { key: "Enter" });
      fireEvent.click(await screen.findByText("Edit Task"));
      const editInput = screen.getByDisplayValue("guest step 3");
      fireEvent.change(editInput, {
         target: { value: "guest step 3 edited" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

      expect(taskIdb.putLocalTask).toHaveBeenCalledWith(
         expect.objectContaining({
            title: "guest step 3 edited",
            sortOrder: 2,
         })
      );
   });

   it("disables Cancel while commitLocalBatch is pending and re-enables it if the save fails", async () => {
      let rejectBatch!: (err: Error) => void;
      vi.mocked(taskIdb.commitLocalBatch).mockImplementationOnce(
         () =>
            new Promise<void>((_resolve, reject) => {
               rejectBatch = reject;
            })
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
      fireEvent.change(
         screen.getByPlaceholderText(/What needs to get done\?/i),
         { target: { value: "Slow write task" } }
      );
      fireEvent.click(screen.getByRole("button", { name: "Submit" }));

      const cancelBtn = screen.getByRole("button", {
         name: "Cancel",
      }) as HTMLButtonElement;
      expect(cancelBtn.disabled).toBe(true);
      fireEvent.click(cancelBtn);
      expect(screen.getByRole("dialog")).toBeTruthy();

      rejectBatch(new Error("IDB aborted"));
      await waitFor(() => {
         expect(cancelBtn.disabled).toBe(false);
         expect(toast.error).toHaveBeenCalledWith(
            "Failed to save tasks locally. Please try again."
         );
      });
   });
});
