// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
   initTaskSync,
   scheduleSync,
   syncNow,
   TASKS_DEAD_LETTER_EVENT,
   TASKS_SYNCED_EVENT,
   TASK_SYNC_LOCK_NAME,
} from "./task-sync.service";
import * as taskIdb from "./task-idb";

vi.mock("./task-idb", () => ({
   deleteLocalCategory: vi.fn(),
   deleteLocalTask: vi.fn(),
   enqueueMutation: vi.fn(),
   getAllLocalCategories: vi.fn(),
   getAllLocalTasks: vi.fn(),
   getDeadLetterMutations: vi.fn(),
   getQueuedMutationsForUser: vi.fn(),
   logTaskSync: vi.fn(),
   migrateGuestDataToUser: vi.fn(),
   putLocalCategories: vi.fn(),
   putLocalCategory: vi.fn(),
   putLocalTask: vi.fn(),
   putLocalTasks: vi.fn(),
   recordMutationFailure: vi.fn(),
   remapLocalCategoryId: vi.fn(),
   removeQueuedMutations: vi.fn(),
   setActiveQueueUser: vi.fn(),
}));

describe("task-sync.service", () => {
   const userId = "usr_sync_test";

   beforeEach(() => {
      vi.clearAllMocks();
      vi.useFakeTimers();

      Object.defineProperty(window.navigator, "onLine", {
         value: true,
         writable: true,
         configurable: true,
      });

      vi.mocked(taskIdb.migrateGuestDataToUser).mockResolvedValue({
         tasks: [],
         categories: [],
      });
      vi.mocked(taskIdb.getDeadLetterMutations).mockResolvedValue([]);
      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue([]);
      vi.mocked(taskIdb.recordMutationFailure).mockResolvedValue("retry");
      vi.mocked(taskIdb.setActiveQueueUser).mockReturnValue(undefined);
      vi.mocked(taskIdb.removeQueuedMutations).mockResolvedValue();
      vi.mocked(taskIdb.enqueueMutation).mockResolvedValue();
      vi.mocked(taskIdb.putLocalCategories).mockResolvedValue();
      vi.mocked(taskIdb.putLocalCategory).mockResolvedValue();
      vi.mocked(taskIdb.putLocalTask).mockResolvedValue();
      vi.mocked(taskIdb.putLocalTasks).mockResolvedValue();
      vi.mocked(taskIdb.remapLocalCategoryId).mockResolvedValue();
      vi.mocked(taskIdb.getAllLocalCategories).mockResolvedValue([]);
      vi.mocked(taskIdb.getAllLocalTasks).mockResolvedValue([]);
      vi.mocked(taskIdb.deleteLocalCategory).mockResolvedValue();
      vi.mocked(taskIdb.deleteLocalTask).mockResolvedValue();
   });

   afterEach(() => {
      vi.clearAllTimers();
      vi.useRealTimers();
      vi.unstubAllGlobals();
      Object.defineProperty(navigator, "locks", {
         value: undefined,
         configurable: true,
      });
   });

   it("returns null early if userId is null or undefined", async () => {
      const res = await syncNow(null);
      expect(res).toBeNull();
      expect(taskIdb.getQueuedMutationsForUser).not.toHaveBeenCalled();
   });

   it("returns null if network is offline", async () => {
      Object.defineProperty(window.navigator, "onLine", {
         value: false,
         writable: true,
      });

      const res = await syncNow(userId);
      expect(res).toBeNull();
      expect(taskIdb.logTaskSync).toHaveBeenCalledWith(
         expect.stringContaining("Network is offline")
      );
   });

   it("returns null without fetching if mutations queue is empty and forcePull is not requested", async () => {
      vi.mocked(taskIdb.getDeadLetterMutations).mockResolvedValue([]);
      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue([]);
      const fetchSpy = vi.spyOn(global, "fetch");

      const res = await syncNow(userId);
      expect(res).toBeNull();
      expect(fetchSpy).not.toHaveBeenCalled();
   });

   it("fetches /api/tasks/sync with forcePull even if mutations queue is empty", async () => {
      vi.mocked(taskIdb.getDeadLetterMutations).mockResolvedValue([]);
      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue([]);

      const mockResponse = {
         success: true,
         processedMutationIds: [],
         authenticatedUserId: userId,
         serverChanges: {
            categories: [
               {
                  id: "cat_1",
                  name: "General",
                  taskType: "DAILY" as const,
                  sortOrder: 0,
                  createdAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
               },
            ],
            tasks: [],
         },
      };

      const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue({
         ok: true,
         json: async () => mockResponse,
      } as Response);

      const dispatchSpy = vi.spyOn(window, "dispatchEvent");

      const res = await syncNow(userId, { forcePull: true });
      expect(fetchSpy).toHaveBeenCalledWith("/api/tasks/sync", {
         method: "POST",
         headers: { "Content-Type": "application/json" },
         body: JSON.stringify({ mutations: [] }),
      });
      expect(res).toEqual(mockResponse);
      expect(taskIdb.putLocalCategories).toHaveBeenCalled();
      expect(dispatchSpy).toHaveBeenCalledWith(
         expect.objectContaining({
            type: TASKS_SYNCED_EVENT,
         })
      );
   });

   it("flushes pending mutations and removes acknowledged IDs on success", async () => {
      const mockMutations = [
         {
            id: "mut_1",
            entityType: "TASK" as const,
            action: "TOGGLE" as const,
            payload: { taskId: "t_1", isComplete: true },
            createdAt: Date.now(),
            retryCount: 0,
         },
      ];

      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue(
         mockMutations as never
      );

      vi.spyOn(global, "fetch").mockResolvedValue({
         ok: true,
         json: async () => ({
            success: true,
            processedMutationIds: ["mut_1"],
            authenticatedUserId: userId,
            serverChanges: {
               categories: [],
               tasks: [
                  {
                     id: "t_1",
                     categoryId: "cat_1",
                     challengeId: null,
                     title: "Physics Problem",
                     taskType: "DAILY",
                     sortOrder: 0,
                     isComplete: true,
                     status: "COMPLETED",
                     dueDate: "2026-10-22",
                     createdAt: new Date().toISOString(),
                     updatedAt: new Date().toISOString(),
                     completedAt: new Date().toISOString(),
                  },
               ],
            },
         }),
      } as Response);

      const res = await syncNow(userId);
      expect(res?.success).toBe(true);
      expect(taskIdb.removeQueuedMutations).toHaveBeenCalledWith(["mut_1"]);
      expect(taskIdb.putLocalTasks).toHaveBeenCalledWith(
         expect.arrayContaining([
            expect.objectContaining({
               id: "t_1",
               isComplete: true,
               syncState: "synced",
            }),
         ])
      );
   });

   it("keeps only error mutations and removes applied and conflict ids", async () => {
      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue([
         {
            id: "mut_ok",
            entityType: "TASK" as const,
            action: "TOGGLE" as const,
            payload: { taskId: "t_ok", isComplete: true },
            createdAt: 1,
            retryCount: 0,
         },
         {
            id: "mut_conflict",
            entityType: "TASK" as const,
            action: "UPDATE" as const,
            payload: { taskId: "t_conflict", title: "Stale" },
            createdAt: 2,
            retryCount: 0,
         },
         {
            id: "mut_err",
            entityType: "TASK" as const,
            action: "UPDATE" as const,
            payload: { taskId: "t_err", title: "Retry" },
            createdAt: 3,
            retryCount: 0,
         },
      ] as never);

      vi.spyOn(global, "fetch").mockResolvedValue({
         ok: true,
         json: async () => ({
            success: true,
            processedMutationIds: ["mut_ok", "mut_conflict"],
            mutationResults: [
               { id: "mut_ok", status: "applied" },
               {
                  id: "mut_conflict",
                  status: "conflict",
                  reason: "zero_rows",
                  currentTask: null,
               },
               { id: "mut_err", status: "error", reason: "invalid_payload" },
            ],
            authenticatedUserId: userId,
            serverChanges: { categories: [], tasks: [] },
         }),
      } as Response);

      await syncNow(userId);

      expect(taskIdb.removeQueuedMutations).toHaveBeenCalledWith([
         "mut_ok",
         "mut_conflict",
      ]);
      expect(taskIdb.deleteLocalTask).toHaveBeenCalledWith("t_conflict");
      expect(taskIdb.deleteLocalTask).not.toHaveBeenCalledWith("t_err");
   });

   it("applies the current server task on a conflict", async () => {
      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue([
         {
            id: "mut_conflict",
            entityType: "TASK" as const,
            action: "TOGGLE" as const,
            payload: { taskId: "t_1", isComplete: true },
            createdAt: 1,
            retryCount: 0,
         },
      ] as never);

      vi.spyOn(global, "fetch").mockResolvedValue({
         ok: true,
         json: async () => ({
            success: true,
            processedMutationIds: ["mut_conflict"],
            mutationResults: [
               {
                  id: "mut_conflict",
                  status: "conflict",
                  reason: "zero_rows",
                  currentTask: {
                     id: "t_1",
                     userId,
                     categoryId: "cat_1",
                     challengeId: null,
                     title: "Server title",
                     taskType: "DAILY",
                     sortOrder: 0,
                     isComplete: false,
                     status: "TODO",
                     dueDate: "2026-10-30",
                     isDeleted: false,
                     deletionTime: null,
                     createdAt: new Date().toISOString(),
                     updatedAt: new Date().toISOString(),
                     completedAt: null,
                     revision: 3,
                  },
               },
            ],
            authenticatedUserId: userId,
            serverChanges: {
               categories: [],
               tasks: [
                  {
                     id: "t_1",
                     categoryId: "cat_1",
                     challengeId: null,
                     title: "Server title",
                     taskType: "DAILY",
                     sortOrder: 0,
                     isComplete: false,
                     status: "TODO",
                     dueDate: "2026-10-30",
                     createdAt: new Date().toISOString(),
                     updatedAt: new Date().toISOString(),
                     completedAt: null,
                     revision: 3,
                  },
               ],
            },
         }),
      } as Response);

      await syncNow(userId);

      expect(taskIdb.putLocalTask).toHaveBeenCalledWith(
         expect.objectContaining({
            id: "t_1",
            title: "Server title",
            isComplete: true,
            status: "COMPLETED",
            syncState: "pending",
            revision: 3,
         })
      );
      expect(taskIdb.enqueueMutation).toHaveBeenCalledWith(
         expect.objectContaining({
            action: "TOGGLE",
            payload: { taskId: "t_1", isComplete: true },
            retryCount: 1,
         })
      );
      // The rebased entity must be excluded from the snapshot reconciliation.
      expect(taskIdb.putLocalTasks).toHaveBeenCalledWith([]);
   });

   it("remaps a local category id when the server returns a create conflict", async () => {
      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue([
         {
            id: "mut_cat",
            entityType: "CATEGORY" as const,
            action: "CREATE" as const,
            payload: { id: "cat_local", name: "Work", taskType: "DAILY" },
            createdAt: 1,
            retryCount: 0,
         },
      ] as never);

      vi.spyOn(global, "fetch").mockResolvedValue({
         ok: true,
         json: async () => ({
            success: true,
            processedMutationIds: ["mut_cat"],
            mutationResults: [
               {
                  id: "mut_cat",
                  status: "conflict",
                  reason: "category_name_taken",
                  currentCategory: {
                     id: "cat_server",
                     userId,
                     name: "Work",
                     taskType: "DAILY",
                     sortOrder: 0,
                     isDeleted: false,
                     deletionTime: null,
                     createdAt: new Date().toISOString(),
                     updatedAt: new Date().toISOString(),
                  },
               },
            ],
            authenticatedUserId: userId,
            serverChanges: { categories: [], tasks: [] },
         }),
      } as Response);

      await syncNow(userId);

      expect(taskIdb.remapLocalCategoryId).toHaveBeenCalledWith(
         "cat_local",
         "cat_server"
      );
      expect(taskIdb.putLocalCategory).toHaveBeenCalledWith(
         expect.objectContaining({ id: "cat_server", name: "Work" })
      );
   });

   it("removes a local task when a CREATE is rejected without a server entity", async () => {
      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue([
         {
            id: "mut_create",
            entityType: "TASK" as const,
            action: "CREATE" as const,
            payload: { id: "t_new", title: "New task" },
            createdAt: 1,
            retryCount: 0,
         },
      ] as never);

      vi.spyOn(global, "fetch").mockResolvedValue({
         ok: true,
         json: async () => ({
            success: true,
            processedMutationIds: ["mut_create"],
            mutationResults: [
               {
                  id: "mut_create",
                  status: "conflict",
                  reason: "invalid_payload",
               },
            ],
            authenticatedUserId: userId,
            serverChanges: { categories: [], tasks: [] },
         }),
      } as Response);

      await syncNow(userId);

      expect(taskIdb.deleteLocalTask).toHaveBeenCalledWith("t_new");
   });

   it("keeps a local task when an UPDATE is rejected without a server entity", async () => {
      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue([
         {
            id: "mut_update",
            entityType: "TASK" as const,
            action: "UPDATE" as const,
            payload: { taskId: "t_existing", title: "Stale" },
            createdAt: 1,
            retryCount: 0,
         },
      ] as never);

      vi.spyOn(global, "fetch").mockResolvedValue({
         ok: true,
         json: async () => ({
            success: true,
            processedMutationIds: ["mut_update"],
            mutationResults: [
               {
                  id: "mut_update",
                  status: "conflict",
                  reason: "invalid_payload",
               },
            ],
            authenticatedUserId: userId,
            serverChanges: { categories: [], tasks: [] },
         }),
      } as Response);

      await syncNow(userId);

      expect(taskIdb.deleteLocalTask).not.toHaveBeenCalledWith("t_existing");
   });

   it("does not overwrite pending local entities with stale server changes", async () => {
      // Local mutation is still in-flight/pending for t_pending
      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue([
         {
            id: "mut_pending",
            entityType: "TASK" as const,
            action: "UPDATE" as const,
            payload: { taskId: "t_pending", title: "Edited Title" },
            createdAt: Date.now(),
            retryCount: 0,
         },
      ] as never);

      vi.spyOn(global, "fetch").mockResolvedValue({
         ok: true,
         json: async () => ({
            success: true,
            processedMutationIds: [], // not processed yet
            authenticatedUserId: userId,
            serverChanges: {
               categories: [],
               tasks: [
                  {
                     id: "t_pending",
                     categoryId: "cat_1",
                     title: "Old Server Title",
                     taskType: "DAILY",
                     isComplete: false,
                     createdAt: new Date().toISOString(),
                     updatedAt: new Date().toISOString(),
                  },
               ],
            },
         }),
      } as Response);

      await syncNow(userId);
      // t_pending must be excluded from putLocalTasks because it has a pending mutation
      expect(taskIdb.putLocalTasks).toHaveBeenCalledWith([]);
   });

   it("prunes synced local entities that are absent from server changes while keeping pending entities", async () => {
      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue([
         {
            id: "mut_pending_local",
            entityType: "TASK" as const,
            action: "CREATE" as const,
            payload: { id: "t_pending_local", title: "Local Draft" },
            createdAt: Date.now(),
            retryCount: 0,
         },
      ] as never);

      // Local IndexedDB has one synced task deleted on server, and one pending draft
      vi.mocked(taskIdb.getAllLocalTasks).mockResolvedValue([
         {
            id: "t_deleted_on_server",
            userId,
            categoryId: "cat_1",
            title: "Old Task",
            taskType: "DAILY",
            isComplete: false,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            completedAt: null,
            syncState: "synced",
         },
         {
            id: "t_pending_local",
            userId,
            categoryId: "cat_1",
            title: "Local Draft",
            taskType: "DAILY",
            isComplete: false,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            completedAt: null,
            syncState: "pending",
         },
      ]);

      vi.spyOn(global, "fetch").mockResolvedValue({
         ok: true,
         json: async () => ({
            success: true,
            processedMutationIds: [],
            authenticatedUserId: userId,
            serverChanges: {
               categories: [],
               tasks: [], // Server has 0 tasks
            },
         }),
      } as Response);

      await syncNow(userId, { forcePull: true });

      // Synced task deleted remotely is deleted locally
      expect(taskIdb.deleteLocalTask).toHaveBeenCalledWith(
         "t_deleted_on_server"
      );
      // Pending local task is NOT deleted
      expect(taskIdb.deleteLocalTask).not.toHaveBeenCalledWith(
         "t_pending_local"
      );
   });

   it("aborts local persistence when authenticatedUserId mismatches client userId", async () => {
      vi.mocked(taskIdb.getDeadLetterMutations).mockResolvedValue([]);
      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue([]);

      vi.spyOn(global, "fetch").mockResolvedValue({
         ok: true,
         json: async () => ({
            success: true,
            processedMutationIds: [],
            authenticatedUserId: "different_user_b",
            serverChanges: {
               categories: [
                  {
                     id: "cat_b",
                     name: "User B Cat",
                     taskType: "DAILY",
                     sortOrder: 0,
                     createdAt: "",
                     updatedAt: "",
                  },
               ],
               tasks: [],
            },
         }),
      } as Response);

      await syncNow("user_a", { forcePull: true });

      // Should abort and NOT write user B's categories under user A
      expect(taskIdb.putLocalCategories).not.toHaveBeenCalled();
      expect(taskIdb.logTaskSync).toHaveBeenCalledWith(
         expect.stringContaining("Session user mismatch detected")
      );
   });

   it("schedules an exponential retry preserving forcePull on fetch network error", async () => {
      vi.mocked(taskIdb.getDeadLetterMutations).mockResolvedValue([]);
      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue([]);

      vi.spyOn(global, "fetch").mockRejectedValue(new Error("Network failed"));

      const res = await syncNow(userId, { forcePull: true });
      expect(res).toBeNull();
      expect(taskIdb.logTaskSync).toHaveBeenCalledWith(
         "Network error during sync flush:",
         expect.any(Error)
      );

      // Verify that retry timer is scheduled
      expect(vi.getTimerCount()).toBeGreaterThan(0);
   });

   it("initTaskSync attaches event listeners and cleans them up on teardown", () => {
      const addEventSpy = vi.spyOn(window, "addEventListener");
      const removeEventSpy = vi.spyOn(window, "removeEventListener");

      const cleanup = initTaskSync(userId);
      expect(addEventSpy).toHaveBeenCalledWith("online", expect.any(Function));
      expect(addEventSpy).toHaveBeenCalledWith("offline", expect.any(Function));

      cleanup();
      expect(removeEventSpy).toHaveBeenCalledWith(
         "online",
         expect.any(Function)
      );
      expect(removeEventSpy).toHaveBeenCalledWith(
         "offline",
         expect.any(Function)
      );
   });

   it("computes sequential baseRevision values from the local records", async () => {
      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue([
         {
            id: "mut_update",
            entityType: "TASK" as const,
            action: "UPDATE" as const,
            payload: { taskId: "t_1", title: "Edited" },
            createdAt: 1,
            retryCount: 0,
         },
         {
            id: "mut_toggle",
            entityType: "TASK" as const,
            action: "TOGGLE" as const,
            payload: { taskId: "t_1", isComplete: true },
            createdAt: 2,
            retryCount: 0,
         },
      ] as never);
      vi.mocked(taskIdb.getAllLocalTasks).mockResolvedValue([
         {
            id: "t_1",
            userId,
            categoryId: "cat_1",
            title: "Old",
            taskType: "DAILY",
            isComplete: false,
            status: "TODO",
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            completedAt: null,
            syncState: "synced",
            revision: 3,
         },
      ] as never);

      const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue({
         ok: true,
         json: async () => ({
            success: true,
            processedMutationIds: ["mut_update", "mut_toggle"],
            mutationResults: [
               { id: "mut_update", status: "applied" },
               { id: "mut_toggle", status: "applied" },
            ],
            authenticatedUserId: userId,
            serverChanges: { categories: [], tasks: [] },
         }),
      } as Response);

      await syncNow(userId);

      const requestInit = fetchSpy.mock.calls[0]?.[1] as RequestInit;
      const body = JSON.parse(String(requestInit.body)) as {
         mutations: Array<{ id: string; baseRevision?: number }>;
      };
      expect(body.mutations).toEqual([
         expect.objectContaining({ id: "mut_update", baseRevision: 3 }),
         expect.objectContaining({ id: "mut_toggle", baseRevision: 4 }),
      ]);
   });

   it("omits baseRevision for a legacy local record without a revision", async () => {
      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue([
         {
            id: "mut_legacy",
            entityType: "TASK" as const,
            action: "UPDATE" as const,
            payload: { taskId: "t_legacy", title: "Legacy edit" },
            createdAt: 1,
            retryCount: 0,
         },
      ] as never);
      vi.mocked(taskIdb.getAllLocalTasks).mockResolvedValue([
         {
            id: "t_legacy",
            userId,
            categoryId: "cat_1",
            title: "Old",
            taskType: "DAILY",
            isComplete: false,
            status: "TODO",
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            completedAt: null,
            syncState: "synced",
         },
      ] as never);

      const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue({
         ok: true,
         json: async () => ({
            success: true,
            processedMutationIds: ["mut_legacy"],
            mutationResults: [{ id: "mut_legacy", status: "applied" }],
            authenticatedUserId: userId,
            serverChanges: { categories: [], tasks: [] },
         }),
      } as Response);

      await syncNow(userId);

      const requestInit = fetchSpy.mock.calls[0]?.[1] as RequestInit;
      const body = JSON.parse(String(requestInit.body)) as {
         mutations: Array<{ id: string; baseRevision?: number }>;
      };
      expect(body.mutations[0]).not.toHaveProperty("baseRevision");
   });

   it("accepts the server row after the rebase limit", async () => {
      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue([
         {
            id: "mut_capped",
            entityType: "TASK" as const,
            action: "UPDATE" as const,
            payload: { taskId: "t_1", title: "Contended" },
            createdAt: 1,
            retryCount: 2,
         },
      ] as never);

      vi.spyOn(global, "fetch").mockResolvedValue({
         ok: true,
         json: async () => ({
            success: true,
            processedMutationIds: ["mut_capped"],
            mutationResults: [
               {
                  id: "mut_capped",
                  status: "conflict",
                  reason: "zero_rows",
                  currentTask: {
                     id: "t_1",
                     userId,
                     categoryId: "cat_1",
                     challengeId: null,
                     title: "Server title",
                     taskType: "DAILY",
                     sortOrder: 0,
                     isComplete: false,
                     status: "TODO",
                     dueDate: "2026-10-30",
                     createdAt: new Date().toISOString(),
                     updatedAt: new Date().toISOString(),
                     completedAt: null,
                     revision: 7,
                  },
               },
            ],
            authenticatedUserId: userId,
            serverChanges: { categories: [], tasks: [] },
         }),
      } as Response);

      await syncNow(userId);

      expect(taskIdb.enqueueMutation).not.toHaveBeenCalled();
      expect(taskIdb.putLocalTask).toHaveBeenCalledWith(
         expect.objectContaining({
            id: "t_1",
            title: "Server title",
            syncState: "synced",
            revision: 7,
         })
      );
   });

   it("adopts the server row on a challenge_locked conflict without rebasing", async () => {
      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue([
         {
            id: "mut_locked",
            entityType: "TASK" as const,
            action: "TOGGLE" as const,
            payload: { taskId: "t_locked", isComplete: true },
            createdAt: 1,
            retryCount: 0,
         },
      ] as never);

      vi.spyOn(global, "fetch").mockResolvedValue({
         ok: true,
         json: async () => ({
            success: true,
            processedMutationIds: ["mut_locked"],
            mutationResults: [
               {
                  id: "mut_locked",
                  status: "conflict",
                  reason: "challenge_locked",
                  currentTask: {
                     id: "t_locked",
                     userId,
                     categoryId: "cat_1",
                     challengeId: "c_locked",
                     title: "Weekly goal",
                     taskType: "WEEKLY",
                     sortOrder: 0,
                     isComplete: false,
                     status: "TODO",
                     dueDate: null,
                     createdAt: new Date().toISOString(),
                     updatedAt: new Date().toISOString(),
                     completedAt: null,
                     revision: 2,
                  },
               },
            ],
            authenticatedUserId: userId,
            serverChanges: { categories: [], tasks: [] },
         }),
      } as Response);

      await syncNow(userId);

      expect(taskIdb.enqueueMutation).not.toHaveBeenCalled();
      expect(taskIdb.putLocalTask).toHaveBeenCalledWith(
         expect.objectContaining({
            id: "t_locked",
            isComplete: false,
            syncState: "synced",
            revision: 2,
         })
      );
   });

   it("runs the flush under the Web Lock", async () => {
      const request = vi.fn(
         async (
            _name: string,
            _options: unknown,
            callback: (lock: unknown) => Promise<unknown>
         ) => callback({})
      );
      Object.defineProperty(navigator, "locks", {
         value: { request },
         configurable: true,
      });
      const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue({
         ok: true,
         json: async () => ({
            success: true,
            processedMutationIds: [],
            authenticatedUserId: userId,
            serverChanges: { categories: [], tasks: [] },
         }),
      } as Response);

      await syncNow(userId, { forcePull: true });

      expect(request).toHaveBeenCalledWith(
         TASK_SYNC_LOCK_NAME,
         expect.objectContaining({ mode: "exclusive", ifAvailable: true }),
         expect.any(Function)
      );
      expect(fetchSpy).toHaveBeenCalled();
   });

   it("skips the flush and reschedules when the lock is busy", async () => {
      const request = vi.fn(
         async (
            _name: string,
            _options: unknown,
            callback: (lock: unknown) => Promise<unknown>
         ) => callback(null)
      );
      Object.defineProperty(navigator, "locks", {
         value: { request },
         configurable: true,
      });
      const fetchSpy = vi.spyOn(global, "fetch");

      await syncNow(userId);

      expect(fetchSpy).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBeGreaterThan(0);
   });

   it("sends only the current user's queued mutations", async () => {
      const mutation = {
         id: "mut_owned",
         entityType: "TASK" as const,
         action: "TOGGLE" as const,
         payload: { taskId: "t_1", isComplete: true },
         createdAt: 1,
         retryCount: 0,
         userId,
      };
      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue([
         mutation,
      ] as never);
      const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue({
         ok: true,
         json: async () => ({
            success: true,
            processedMutationIds: ["mut_owned"],
            mutationResults: [{ id: "mut_owned", status: "applied" }],
            authenticatedUserId: userId,
            serverChanges: { categories: [], tasks: [] },
         }),
      } as Response);

      await syncNow(userId);

      expect(taskIdb.getQueuedMutationsForUser).toHaveBeenCalledWith(userId);
      const requestInit = fetchSpy.mock.calls[0]?.[1] as RequestInit;
      const body = JSON.parse(String(requestInit.body)) as {
         mutations: Array<{ id: string; userId?: string }>;
      };
      expect(body.mutations).toEqual([
         expect.objectContaining({ id: "mut_owned", userId }),
      ]);
   });

   it("dead-letters a mutation at the retry cap and emits the event", async () => {
      const mutation = {
         id: "mut_dead",
         entityType: "TASK" as const,
         action: "UPDATE" as const,
         payload: { taskId: "t_1", title: "x" },
         createdAt: 1,
         retryCount: 4,
         userId,
      };
      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue([
         mutation,
      ] as never);
      vi.mocked(taskIdb.recordMutationFailure).mockResolvedValueOnce(
         "dead-letter"
      );
      const dispatchSpy = vi.spyOn(window, "dispatchEvent");
      vi.spyOn(global, "fetch").mockResolvedValue({
         ok: true,
         json: async () => ({
            success: true,
            processedMutationIds: [],
            mutationResults: [
               { id: "mut_dead", status: "error", reason: "invalid_payload" },
            ],
            authenticatedUserId: userId,
            serverChanges: { categories: [], tasks: [] },
         }),
      } as Response);

      await syncNow(userId);

      expect(taskIdb.recordMutationFailure).toHaveBeenCalledWith(
         mutation,
         "invalid_payload"
      );
      expect(dispatchSpy).toHaveBeenCalledWith(
         expect.objectContaining({ type: TASKS_DEAD_LETTER_EVENT })
      );
   });

   it("pulls on a visible idle tab", async () => {
      Object.defineProperty(document, "visibilityState", {
         value: "visible",
         configurable: true,
      });
      const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue({
         ok: true,
         json: async () => ({
            success: true,
            processedMutationIds: [],
            authenticatedUserId: userId,
            serverChanges: { categories: [], tasks: [] },
         }),
      } as Response);

      const cleanup = initTaskSync(userId);
      await vi.advanceTimersByTimeAsync(1000);
      const initialCalls = fetchSpy.mock.calls.length;

      await vi.advanceTimersByTimeAsync(36000);

      expect(fetchSpy.mock.calls.length).toBeGreaterThan(initialCalls);
      cleanup();
   });

   it("notifies other tabs over BroadcastChannel", async () => {
      const postMessage = vi.fn();
      class FakeBroadcastChannel {
         name: string;
         onmessage: ((event: MessageEvent) => void) | null = null;
         postMessage = postMessage;
         close = vi.fn();
         constructor(name: string) {
            this.name = name;
         }
      }
      vi.stubGlobal(
         "BroadcastChannel",
         FakeBroadcastChannel as unknown as typeof BroadcastChannel
      );
      vi.spyOn(global, "fetch").mockResolvedValue({
         ok: true,
         json: async () => ({
            success: true,
            processedMutationIds: [],
            authenticatedUserId: userId,
            serverChanges: { categories: [], tasks: [] },
         }),
      } as Response);

      const cleanup = initTaskSync(userId);
      await vi.advanceTimersByTimeAsync(1000);
      await syncNow(userId, { forcePull: true });

      expect(postMessage).toHaveBeenCalledWith({
         type: "tasks-synced",
         userId,
      });
      cleanup();
   });

   it("chunks queues larger than MAX_BATCH_SYNC_MUTATIONS and carries category ID remaps across chunks", async () => {
      const catMutation = {
         id: "mut_cat_0",
         entityType: "CATEGORY" as const,
         action: "CREATE" as const,
         payload: { id: "cat_local", name: "Work", taskType: "DAILY" },
         createdAt: 1,
         retryCount: 0,
      };
      const taskMutations = Array.from({ length: 205 }, (_, i) => ({
         id: `mut_task_${i}`,
         entityType: "TASK" as const,
         action: "CREATE" as const,
         payload: {
            id: `task_${i}`,
            categoryId: "cat_local",
            title: `Task ${i}`,
            taskType: "DAILY",
         },
         createdAt: 2 + i,
         retryCount: 0,
      }));
      const allMutations = [catMutation, ...taskMutations];

      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue(
         allMutations as never
      );

      const fetchSpy = vi
         .spyOn(global, "fetch")
         .mockImplementation(async (_url, init) => {
            const body = JSON.parse(String(init?.body)) as {
               mutations: typeof allMutations;
            };
            const ids = body.mutations.map((m) => m.id);
            const isFirstBatch = ids.includes("mut_cat_0");
            return {
               ok: true,
               json: async () => ({
                  success: true,
                  processedMutationIds: isFirstBatch
                     ? ids.filter((id) => id !== "mut_cat_0")
                     : ids,
                  mutationResults: body.mutations.map((m) =>
                     m.id === "mut_cat_0"
                        ? {
                             id: m.id,
                             status: "conflict" as const,
                             reason: "duplicate_category_name" as const,
                             currentCategory: {
                                id: "cat_server",
                                name: "Work",
                                taskType: "DAILY" as const,
                                sortOrder: 0,
                                createdAt: new Date().toISOString(),
                                updatedAt: new Date().toISOString(),
                                revision: 1,
                             },
                          }
                        : { id: m.id, status: "applied" as const }
                  ),
                  authenticatedUserId: userId,
                  serverChanges: { categories: [], tasks: [] },
               }),
            } as Response;
         });

      const res = await syncNow(userId);

      expect(fetchSpy).toHaveBeenCalledTimes(2);
      const firstBody = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
      const secondBody = JSON.parse(String(fetchSpy.mock.calls[1][1]?.body));
      expect(firstBody.mutations).toHaveLength(200);
      expect(secondBody.mutations).toHaveLength(6);
      // Remapped category ID from chunk 1 conflict is applied to chunk 2 task mutations
      expect(secondBody.mutations[0].payload.categoryId).toBe("cat_server");
      expect(taskIdb.removeQueuedMutations).toHaveBeenCalledTimes(2);
      expect(res?.mutationResults).toHaveLength(206);
   });

   it("skips sending chunk-2 mutations dependent on failed chunk-1 creates and preserves deferred retry counts", async () => {
      const catMutation = {
         id: "mut_cat_fail",
         entityType: "CATEGORY" as const,
         action: "CREATE" as const,
         payload: { id: "cat_fail", name: "Broken Cat", taskType: "DAILY" },
         createdAt: 1,
         retryCount: 0,
      };
      const fillerCreates = Array.from({ length: 199 }, (_, i) => ({
         id: `mut_filler_${i}`,
         entityType: "TASK" as const,
         action: "CREATE" as const,
         payload: {
            id: `filler_${i}`,
            categoryId: "cat_existing",
            title: `Filler ${i}`,
            taskType: "DAILY",
         },
         createdAt: 2 + i,
         retryCount: 0,
      }));
      // Put a deferred create in chunk 1 right after cat_fail, and its toggle in chunk 2
      const deferredTaskCreate = {
         id: "mut_task_deferred_create",
         entityType: "TASK" as const,
         action: "CREATE" as const,
         payload: {
            id: "task_deferred_1",
            categoryId: "cat_fail",
            title: "Deferred task",
            taskType: "DAILY",
         },
         createdAt: 5,
         retryCount: 0,
      };
      // Chunk 1 = catMutation + deferredTaskCreate + 198 fillers; Chunk 2 = 1 filler + toggle on task_deferred_1 + unrelated task
      const deferredTaskToggle = {
         id: "mut_task_deferred_toggle",
         entityType: "TASK" as const,
         action: "TOGGLE" as const,
         payload: {
            taskId: "task_deferred_1",
            isComplete: true,
            status: "COMPLETED",
         },
         createdAt: 300,
         retryCount: 0,
      };
      const unrelatedTask = {
         id: "mut_unrelated",
         entityType: "TASK" as const,
         action: "CREATE" as const,
         payload: {
            id: "task_unrelated",
            categoryId: "cat_existing",
            title: "Independent task",
            taskType: "DAILY",
         },
         createdAt: 301,
         retryCount: 0,
      };

      const allMutations = [
         catMutation,
         deferredTaskCreate,
         ...fillerCreates,
         deferredTaskToggle,
         unrelatedTask,
      ];
      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue(
         allMutations as never
      );

      const fetchSpy = vi
         .spyOn(global, "fetch")
         .mockImplementation(async (_url, init) => {
            const body = JSON.parse(String(init?.body)) as {
               mutations: typeof allMutations;
            };
            const results = body.mutations.map((m) => {
               if (m.id === "mut_cat_fail") {
                  return {
                     id: m.id,
                     status: "error" as const,
                     reason: "invalid_payload" as const,
                  };
               }
               if (m.id === "mut_task_deferred_create") {
                  return { id: m.id, status: "error" as const };
               }
               return { id: m.id, status: "applied" as const };
            });
            return {
               ok: true,
               json: async () => ({
                  success: true,
                  processedMutationIds: results
                     .filter((r) => r.status !== "error")
                     .map((r) => r.id),
                  mutationResults: results,
                  authenticatedUserId: userId,
                  serverChanges: { categories: [], tasks: [] },
               }),
            } as Response;
         });

      await syncNow(userId);

      expect(fetchSpy).toHaveBeenCalledTimes(2);
      const secondBody = JSON.parse(
         String(fetchSpy.mock.calls[1][1]?.body)
      ) as {
         mutations: Array<{ id: string }>;
      };
      const secondIds = secondBody.mutations.map((m) => m.id);
      expect(secondIds).not.toContain("mut_task_deferred_toggle");
      expect(secondIds).toContain("mut_unrelated");

      // Only the root failing category create should advance retryCount; downstream deferred create/toggle retain theirs
      expect(taskIdb.recordMutationFailure).toHaveBeenCalledTimes(1);
      expect(taskIdb.recordMutationFailure).toHaveBeenCalledWith(
         catMutation,
         "invalid_payload"
      );
   });

   it("keeps same-batch deferred TOGGLE untouched while CREATE retries and prunes it if CREATE dead-letters", async () => {
      const taskCreate = {
         id: "mut_create_1",
         entityType: "TASK" as const,
         action: "CREATE" as const,
         payload: {
            id: "task_1",
            categoryId: "cat_1",
            title: "Task 1",
            taskType: "DAILY",
         },
         createdAt: 1,
         retryCount: 4,
      };
      const taskToggle = {
         id: "mut_toggle_1",
         entityType: "TASK" as const,
         action: "TOGGLE" as const,
         payload: {
            taskId: "task_1",
            isComplete: true,
            status: "COMPLETED",
         },
         createdAt: 2,
         retryCount: 0,
      };
      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue([
         taskCreate,
         taskToggle,
      ] as never);

      vi.spyOn(global, "fetch").mockResolvedValue({
         ok: true,
         json: async () => ({
            success: true,
            processedMutationIds: [],
            mutationResults: [
               {
                  id: "mut_create_1",
                  status: "error",
                  reason: "invalid_payload",
               },
               { id: "mut_toggle_1", status: "error" },
            ],
            authenticatedUserId: userId,
            serverChanges: { categories: [], tasks: [] },
         }),
      } as Response);

      // First run: CREATE dead-letters; orphaned TOGGLE is removed so it never fires zero_rows alone
      vi.mocked(taskIdb.recordMutationFailure).mockResolvedValueOnce(
         "dead-letter"
      );
      await syncNow(userId);
      expect(taskIdb.recordMutationFailure).toHaveBeenCalledTimes(1);
      expect(taskIdb.removeQueuedMutations).toHaveBeenCalledWith([
         "mut_toggle_1",
      ]);

      // Second run: CREATE merely retries; TOGGLE is kept queued with zero retryCount penalty
      vi.clearAllMocks();
      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue([
         { ...taskCreate, retryCount: 1 },
         taskToggle,
      ] as never);
      vi.mocked(taskIdb.recordMutationFailure).mockResolvedValueOnce("retry");
      await syncNow(userId);
      expect(taskIdb.recordMutationFailure).toHaveBeenCalledTimes(1);
      expect(taskIdb.removeQueuedMutations).not.toHaveBeenCalled();
   });

   it("compacts cross-chunk CREATE+DELETE pairs before splitting batches", async () => {
      const filler = Array.from({ length: 199 }, (_, i) => ({
         id: `mut_f_${i}`,
         entityType: "TASK" as const,
         action: "CREATE" as const,
         payload: {
            id: `f_${i}`,
            categoryId: "cat_1",
            title: `F ${i}`,
            taskType: "DAILY",
         },
         createdAt: 1 + i,
         retryCount: 0,
      }));
      const create200 = {
         id: "mut_ephemeral_create",
         entityType: "TASK" as const,
         action: "CREATE" as const,
         payload: {
            id: "task_ephemeral",
            categoryId: "cat_1",
            title: "Temp",
            taskType: "DAILY",
         },
         createdAt: 200,
         retryCount: 0,
      };
      const delete201 = {
         id: "mut_ephemeral_delete",
         entityType: "TASK" as const,
         action: "DELETE" as const,
         payload: { taskId: "task_ephemeral" },
         createdAt: 201,
         retryCount: 0,
      };

      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue([
         ...filler,
         create200,
         delete201,
      ] as never);

      const fetchSpy = vi
         .spyOn(global, "fetch")
         .mockImplementation(async (_url, init) => {
            const body = JSON.parse(String(init?.body)) as {
               mutations: Array<{ id: string }>;
            };
            return {
               ok: true,
               json: async () => ({
                  success: true,
                  processedMutationIds: body.mutations.map((m) => m.id),
                  mutationResults: body.mutations.map((m) => ({
                     id: m.id,
                     status: "applied" as const,
                  })),
                  authenticatedUserId: userId,
                  serverChanges: { categories: [], tasks: [] },
               }),
            } as Response;
         });

      await syncNow(userId);

      // Compaction reduces 201 mutations down to 199 -> single POST, ephemeral pair removed locally
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(taskIdb.removeQueuedMutations).toHaveBeenCalledWith([
         "mut_ephemeral_create",
         "mut_ephemeral_delete",
      ]);
   });

   it("applies categoryRemaps to rebased category mutations, partially prunes ROLLOVER targets, reconciles on chunk-2 throw, and guards in-flight edits", async () => {
      const deadCreate = {
         id: "mut_dead_task_create",
         entityType: "TASK" as const,
         action: "CREATE" as const,
         payload: {
            id: "task_dead",
            categoryId: "cat_1",
            title: "Dead task",
            taskType: "DAILY",
         },
         createdAt: 1,
         retryCount: 4,
      };
      const catCreate = {
         id: "mut_cat_tmp_create",
         entityType: "CATEGORY" as const,
         action: "CREATE" as const,
         payload: { id: "cat_tmp", name: "Work", taskType: "DAILY" },
         createdAt: 2,
         retryCount: 0,
      };
      const catRename = {
         id: "mut_cat_tmp_rename",
         entityType: "CATEGORY" as const,
         action: "UPDATE" as const,
         payload: { categoryId: "cat_tmp", name: "Work Renamed" },
         createdAt: 3,
         retryCount: 0,
      };
      const rolloverMixed = {
         id: "mut_rollover_mixed",
         entityType: "TASK" as const,
         action: "ROLLOVER" as const,
         payload: {
            taskIds: ["task_dead", "task_valid"],
            targetDateKey: "2026-12-06",
         },
         createdAt: 4,
         retryCount: 0,
      };

      const initialQueue = [deadCreate, catCreate, catRename, rolloverMixed];
      const inFlightEdit = {
         id: "mut_inflight_edit",
         entityType: "TASK" as const,
         action: "UPDATE" as const,
         payload: { taskId: "task_inflight", title: "Local Mid-Flight Edit" },
         createdAt: 999,
         retryCount: 0,
      };

      let queueCallCount = 0;
      vi.mocked(taskIdb.getQueuedMutationsForUser).mockImplementation(
         async () => {
            queueCallCount++;
            return (
               queueCallCount === 1 ? initialQueue : [inFlightEdit]
            ) as never;
         }
      );
      vi.mocked(taskIdb.recordMutationFailure).mockResolvedValueOnce(
         "dead-letter"
      );

      vi.spyOn(global, "fetch").mockResolvedValueOnce({
         ok: true,
         json: async () => ({
            success: true,
            processedMutationIds: ["mut_cat_tmp_create", "mut_cat_tmp_rename"],
            mutationResults: [
               {
                  id: "mut_dead_task_create",
                  status: "error",
                  reason: "invalid_payload",
               },
               {
                  id: "mut_cat_tmp_create",
                  status: "conflict",
                  reason: "category_name_taken",
                  currentCategory: {
                     id: "cat_server_b",
                     name: "Work",
                     taskType: "DAILY",
                     sortOrder: 0,
                     createdAt: new Date().toISOString(),
                     updatedAt: new Date().toISOString(),
                     revision: 3,
                  },
               },
               {
                  id: "mut_cat_tmp_rename",
                  status: "conflict",
                  reason: "zero_rows",
                  currentCategory: {
                     id: "cat_server_b",
                     name: "Work",
                     taskType: "DAILY",
                     sortOrder: 0,
                     createdAt: new Date().toISOString(),
                     updatedAt: new Date().toISOString(),
                     revision: 3,
                  },
               },
               { id: "mut_rollover_mixed", status: "error" },
            ],
            authenticatedUserId: userId,
            serverChanges: {
               categories: [],
               tasks: [
                  {
                     id: "task_inflight",
                     userId,
                     categoryId: "cat_1",
                     title: "Older Server Title",
                     taskType: "DAILY",
                     sortOrder: 0,
                     isComplete: false,
                     status: "TODO",
                     dueDate: null,
                     createdAt: new Date().toISOString(),
                     updatedAt: new Date().toISOString(),
                     completedAt: null,
                     revision: 1,
                  },
               ],
            },
         }),
      } as Response);

      await syncNow(userId);

      // Rebased category mutation must target authoritative cat_server_b instead of cat_tmp
      expect(taskIdb.enqueueMutation).toHaveBeenCalledWith(
         expect.objectContaining({
            entityType: "CATEGORY",
            action: "UPDATE",
            payload: expect.objectContaining({ categoryId: "cat_server_b" }),
         })
      );
      // Rollover prunes task_dead but preserves task_valid
      expect(taskIdb.enqueueMutation).toHaveBeenCalledWith(
         expect.objectContaining({
            id: "mut_rollover_mixed",
            payload: expect.objectContaining({ taskIds: ["task_valid"] }),
         })
      );
      // In-flight edit protected from serverChanges overwrite during reconciliation
      const putTasksCalls = vi.mocked(taskIdb.putLocalTasks).mock.calls;
      const syncedTasksWritten = putTasksCalls[0]?.[0] ?? [];
      expect(syncedTasksWritten.map((t) => t.id)).not.toContain(
         "task_inflight"
      );
   });

   it("reconciles accepted chunk-1 serverChanges when chunk-2 fetch rejects and blocks chunk 2 if parent recordMutationFailure rejects", async () => {
      const catFail = {
         id: "mut_cat_boom",
         entityType: "CATEGORY" as const,
         action: "CREATE" as const,
         payload: { id: "cat_boom", name: "Boom", taskType: "DAILY" },
         createdAt: 1,
         retryCount: 0,
      };
      const fillers = Array.from({ length: 199 }, (_, i) => ({
         id: `mut_ok_${i}`,
         entityType: "TASK" as const,
         action: "CREATE" as const,
         payload: {
            id: `ok_${i}`,
            categoryId: "cat_existing",
            title: `Ok ${i}`,
            taskType: "DAILY",
         },
         createdAt: 2 + i,
         retryCount: 0,
      }));
      const depTaskCreate = {
         id: "mut_dep_boom",
         entityType: "TASK" as const,
         action: "CREATE" as const,
         payload: {
            id: "task_dep_boom",
            categoryId: "cat_boom",
            title: "Dependent",
            taskType: "DAILY",
         },
         createdAt: 205,
         retryCount: 0,
      };
      const chunk2Healthy = {
         id: "mut_chunk2_ok",
         entityType: "TASK" as const,
         action: "CREATE" as const,
         payload: {
            id: "task_c2",
            categoryId: "cat_existing",
            title: "C2",
            taskType: "DAILY",
         },
         createdAt: 206,
         retryCount: 0,
      };

      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue([
         catFail,
         ...fillers,
         depTaskCreate,
         chunk2Healthy,
      ] as never);
      vi.mocked(taskIdb.recordMutationFailure).mockRejectedValueOnce(
         new Error("IDB failure")
      );
      const dispatchSpy = vi.spyOn(window, "dispatchEvent");

      const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValueOnce({
         ok: true,
         json: async () => ({
            success: true,
            processedMutationIds: fillers.map((m) => m.id),
            mutationResults: [
               {
                  id: "mut_cat_boom",
                  status: "error",
                  reason: "invalid_payload",
               },
               ...fillers.map((m) => ({
                  id: m.id,
                  status: "applied" as const,
               })),
            ],
            authenticatedUserId: userId,
            serverChanges: { categories: [], tasks: [] },
         }),
      } as Response);

      await syncNow(userId);

      // When recordMutationFailure threw on Chunk 1's category error, haltRemainingChunks stops Chunk 2 before fetching,
      // AND still reconciles Chunk 1 serverChanges
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(dispatchSpy).toHaveBeenCalledWith(
         expect.objectContaining({ type: TASKS_SYNCED_EVENT })
      );
   });

   it("reconciles chunk-1 serverChanges when chunk-2 fetch rejects after chunk-1 succeeded", async () => {
      const fillers = Array.from({ length: 202 }, (_, i) => ({
         id: `mut_c_${i}`,
         entityType: "TASK" as const,
         action: "CREATE" as const,
         payload: {
            id: `c_${i}`,
            categoryId: "cat_existing",
            title: `C ${i}`,
            taskType: "DAILY",
         },
         createdAt: 1 + i,
         retryCount: 0,
      }));
      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue(
         fillers as never
      );
      const dispatchSpy = vi.spyOn(window, "dispatchEvent");

      vi.spyOn(global, "fetch")
         .mockResolvedValueOnce({
            ok: true,
            json: async () => ({
               success: true,
               processedMutationIds: fillers.slice(0, 200).map((m) => m.id),
               mutationResults: fillers.slice(0, 200).map((m) => ({
                  id: m.id,
                  status: "applied" as const,
               })),
               authenticatedUserId: userId,
               serverChanges: { categories: [], tasks: [] },
            }),
         } as Response)
         .mockRejectedValueOnce(new Error("Chunk 2 connection dropped"));

      const res = await syncNow(userId);
      expect(res).toBeNull();
      expect(taskIdb.putLocalTasks).toHaveBeenCalled();
      expect(dispatchSpy).toHaveBeenCalledWith(
         expect.objectContaining({ type: TASKS_SYNCED_EVENT })
      );
   });

   it("keeps dependent tasks blocked across sync runs while their category create sits in dead_letter_mutations, then releases them once resolved", async () => {
      const blockedCreate = {
         id: "mut_blocked_task",
         entityType: "TASK" as const,
         action: "CREATE" as const,
         payload: {
            id: "task_blocked",
            categoryId: "cat_dead",
            title: "Blocked until category resolved",
            taskType: "DAILY",
         },
         createdAt: 10,
         retryCount: 0,
      };
      const blockedToggle = {
         id: "mut_blocked_toggle",
         entityType: "TASK" as const,
         action: "TOGGLE" as const,
         payload: {
            taskId: "task_blocked",
            isComplete: true,
            status: "COMPLETED",
         },
         createdAt: 11,
         retryCount: 0,
      };
      const healthyTask = {
         id: "mut_healthy",
         entityType: "TASK" as const,
         action: "CREATE" as const,
         payload: {
            id: "task_healthy",
            categoryId: "cat_ok",
            title: "Healthy task",
            taskType: "DAILY",
         },
         createdAt: 12,
         retryCount: 0,
      };

      // Run 1: cat_dead is in dead_letter_mutations -> only healthyTask sends; blockedCreate + blockedToggle stay untouched
      vi.mocked(taskIdb.getDeadLetterMutations).mockResolvedValueOnce([
         {
            id: "mut_cat_dead",
            entityType: "CATEGORY",
            action: "CREATE",
            payload: { id: "cat_dead", name: "Blocked Cat", taskType: "DAILY" },
            createdAt: 1,
            retryCount: 5,
            userId,
            failedAt: 50,
            lastError: "invalid_payload",
         },
      ]);
      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue([
         blockedCreate,
         blockedToggle,
         healthyTask,
      ] as never);

      const fetchSpy = vi
         .spyOn(global, "fetch")
         .mockImplementation(async (_url, init) => {
            const body = JSON.parse(String(init?.body)) as {
               mutations: Array<{ id: string }>;
            };
            return {
               ok: true,
               json: async () => ({
                  success: true,
                  processedMutationIds: body.mutations.map((m) => m.id),
                  mutationResults: body.mutations.map((m) => ({
                     id: m.id,
                     status: "applied" as const,
                  })),
                  authenticatedUserId: userId,
                  serverChanges: { categories: [], tasks: [] },
               }),
            } as Response;
         });

      await syncNow(userId);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const firstRunIds = JSON.parse(
         String(fetchSpy.mock.calls[0][1]?.body)
      ).mutations.map((m: { id: string }) => m.id);
      expect(firstRunIds).toEqual(["mut_healthy"]);
      expect(taskIdb.recordMutationFailure).not.toHaveBeenCalled();

      // Run 2 (Retry): catDeadCreate is restored ahead of blockedCreate & blockedToggle so all 3 flush in order
      const catDeadCreate = {
         id: "mut_cat_dead",
         entityType: "CATEGORY" as const,
         action: "CREATE" as const,
         payload: { id: "cat_dead", name: "Blocked Cat", taskType: "DAILY" },
         createdAt: 1,
         retryCount: 0,
      };
      vi.mocked(taskIdb.getDeadLetterMutations).mockResolvedValueOnce([]);
      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue([
         catDeadCreate,
         blockedCreate,
         blockedToggle,
      ] as never);

      await syncNow(userId);
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      const secondRunIds = JSON.parse(
         String(fetchSpy.mock.calls[1][1]?.body)
      ).mutations.map((m: { id: string }) => m.id);
      expect(secondRunIds).toEqual([
         "mut_cat_dead",
         "mut_blocked_task",
         "mut_blocked_toggle",
      ]);

      // Discard scenario with mixed rollover: while cat_dead sits in dead-letter, a mixed ROLLOVER
      // targeting [task_blocked, task_healthy] stays queued untouched until resolved.
      vi.clearAllMocks();
      const mixedRollover = {
         id: "mut_mixed_rollover",
         entityType: "TASK" as const,
         action: "ROLLOVER" as const,
         payload: {
            taskIds: ["task_blocked", "task_healthy"],
            targetDateKey: "2026-12-06",
         },
         createdAt: 20,
         retryCount: 0,
      };
      vi.mocked(taskIdb.getDeadLetterMutations).mockResolvedValueOnce([
         {
            id: "mut_cat_dead",
            entityType: "CATEGORY",
            action: "CREATE",
            payload: { id: "cat_dead", name: "Blocked Cat", taskType: "DAILY" },
            createdAt: 1,
            retryCount: 5,
            userId,
            failedAt: 50,
            lastError: "invalid_payload",
         },
      ]);
      vi.mocked(taskIdb.getQueuedMutationsForUser).mockResolvedValue([
         blockedCreate,
         mixedRollover,
         healthyTask,
      ] as never);

      await syncNow(userId);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const filteredRunIds = JSON.parse(
         String(fetchSpy.mock.calls[0][1]?.body)
      ).mutations.map((m: { id: string }) => m.id);
      expect(filteredRunIds).toEqual(["mut_healthy"]);
   });

   it("exempts deferred CATEGORY REORDER from failure accounting and ensures dead-letter read precedes queue read", async () => {
      const callOrder: string[] = [];
      const catFail = {
         id: "mut_cat_fail_2",
         entityType: "CATEGORY" as const,
         action: "CREATE" as const,
         payload: { id: "cat_fail_2", name: "Fail Cat", taskType: "DAILY" },
         createdAt: 1,
         retryCount: 0,
      };
      const catReorder = {
         id: "mut_cat_reorder_2",
         entityType: "CATEGORY" as const,
         action: "REORDER" as const,
         payload: { categoryIds: ["cat_fail_2", "cat_ok"] },
         createdAt: 2,
         retryCount: 0,
      };

      vi.mocked(taskIdb.getDeadLetterMutations).mockImplementation(async () => {
         callOrder.push("deadLetter");
         return [];
      });
      vi.mocked(taskIdb.getQueuedMutationsForUser).mockImplementation(
         async () => {
            callOrder.push("queue");
            return [catFail, catReorder] as never;
         }
      );

      vi.spyOn(global, "fetch").mockResolvedValueOnce({
         ok: true,
         json: async () => ({
            success: true,
            processedMutationIds: [],
            mutationResults: [
               {
                  id: "mut_cat_fail_2",
                  status: "error",
                  reason: "invalid_payload",
               },
               { id: "mut_cat_reorder_2", status: "error" },
            ],
            authenticatedUserId: userId,
            serverChanges: { categories: [], tasks: [] },
         }),
      } as Response);

      await syncNow(userId);

      // deadLetter read runs strictly before queue read to close Retry TOCTOU window
      expect(callOrder.slice(0, 2)).toEqual(["deadLetter", "queue"]);
      // Only root catFail increments retryCount; deferred CATEGORY:REORDER stays exempt
      expect(taskIdb.recordMutationFailure).toHaveBeenCalledTimes(1);
      expect(taskIdb.recordMutationFailure).toHaveBeenCalledWith(
         catFail,
         "invalid_payload"
      );
   });
});
