import {
   deleteLocalCategory,
   deleteLocalTask,
   enqueueMutation,
   getAllLocalCategories,
   getAllLocalTasks,
   getDeadLetterMutations,
   getQueuedMutationsForUser,
   logTaskSync,
   migrateGuestDataToUser,
   putLocalCategories,
   putLocalCategory,
   putLocalTask,
   putLocalTasks,
   recordMutationFailure,
   remapLocalCategoryId,
   removeQueuedMutations,
   setActiveQueueUser,
} from "./task-idb";
import type {
   BatchSyncResponse,
   LocalCategoryRecord,
   LocalTaskRecord,
   MutationResult,
   QueuedMutation,
} from "@/features/tasks/domain/task-sync.types";
import type {
   CategoryItem,
   TaskItem,
   TaskStatus,
} from "@/features/tasks/domain/task.types";
import {
   MAX_BATCH_SYNC_MUTATIONS,
   compactMutationQueue,
} from "@/features/tasks/domain/task-sync.schema";

/** Options controlling sync execution behavior. */
export interface SyncOptions {
   /** When true, fetches remote server changes even if the local mutation queue is empty. */
   forcePull?: boolean;
}

/** Custom DOM event dispatched when task synchronization reconciles server changes. */
export const TASKS_SYNCED_EVENT = "holdmetoit:task-synced";

/** Custom DOM event dispatched when a mutation moves to the dead-letter store. */
export const TASKS_DEAD_LETTER_EVENT = "holdmetoit:task-sync-dead-letter";

export const TASK_SYNC_LOCK_NAME = "holdmetoit-task-sync";
const TASKS_SYNC_CHANNEL = "holdmetoit-task-sync";
const LOCK_BUSY = Symbol("task-sync-lock-busy");

let isSyncing = false;
let syncTimeout: NodeJS.Timeout | null = null;
let syncChannel: BroadcastChannel | null = null;
let warnedNoLocks = false;
let retryAttempts = 0;
const INITIAL_RETRY_DELAY_MS = 2000;
const MAX_RETRY_DELAY_MS = 30000;

function mapTaskItemToLocal(task: TaskItem, userId: string): LocalTaskRecord {
   return {
      id: task.id,
      userId,
      categoryId: task.categoryId,
      challengeId: task.challengeId ?? null,
      title: task.title,
      taskType: task.taskType,
      sortOrder: task.sortOrder ?? 0,
      isComplete: task.isComplete,
      status: task.status || (task.isComplete ? "COMPLETED" : "TODO"),
      dueDate: task.dueDate
         ? typeof task.dueDate === "string"
            ? task.dueDate.slice(0, 10)
            : new Date(task.dueDate).toISOString().slice(0, 10)
         : null,
      createdAt: new Date(task.createdAt).toISOString(),
      updatedAt: new Date(task.updatedAt).toISOString(),
      completedAt: task.completedAt
         ? new Date(task.completedAt).toISOString()
         : null,
      syncState: "synced",
      revision: task.revision,
   };
}

function mapCategoryItemToLocal(
   category: CategoryItem,
   userId: string
): LocalCategoryRecord {
   return {
      id: category.id,
      userId,
      name: category.name,
      taskType: category.taskType,
      sortOrder: category.sortOrder ?? 0,
      createdAt: new Date(category.createdAt).toISOString(),
      updatedAt: new Date(category.updatedAt).toISOString(),
      syncState: "synced",
      revision: category.revision,
   };
}

const REBASE_LIMIT = 2;

function entityIdOf(mutation: QueuedMutation | undefined): string {
   if (!mutation) return "";
   const payload = mutation.payload as Record<string, unknown>;
   return String(payload.id || payload.taskId || payload.categoryId || "");
}

/**
 * Re-applies a rejected task mutation's own fields on top of the authoritative
 * server row, so the rebased mutation preserves the user's intent.
 */
function applyTaskPayloadToLocal(
   local: LocalTaskRecord,
   payload: Record<string, unknown>
): LocalTaskRecord {
   const next: LocalTaskRecord = {
      ...local,
      syncState: "pending",
      updatedAt: new Date().toISOString(),
   };

   if (typeof payload.title === "string" && payload.title.trim()) {
      next.title = payload.title.trim();
   }
   if (typeof payload.categoryId === "string") {
      next.categoryId = payload.categoryId;
   }
   if (payload.taskType === "DAILY" || payload.taskType === "WEEKLY") {
      next.taskType = payload.taskType;
   }
   if (typeof payload.sortOrder === "number") {
      next.sortOrder = payload.sortOrder;
   }
   if (payload.dueDate !== undefined) {
      next.dueDate = payload.dueDate
         ? String(payload.dueDate).slice(0, 10)
         : null;
   }
   if (payload.challengeId !== undefined) {
      next.challengeId = payload.challengeId as string | null;
   }
   if (typeof payload.isComplete === "boolean") {
      next.isComplete = payload.isComplete;
      next.status = payload.isComplete ? "COMPLETED" : "TODO";
      next.completedAt = payload.isComplete ? new Date().toISOString() : null;
   }
   if (typeof payload.status === "string") {
      next.status = payload.status as TaskStatus;
      next.isComplete = payload.status === "COMPLETED";
      next.completedAt =
         payload.status === "COMPLETED" ? new Date().toISOString() : null;
   }

   return next;
}

function applyCategoryPayloadToLocal(
   local: LocalCategoryRecord,
   payload: Record<string, unknown>
): LocalCategoryRecord {
   const next: LocalCategoryRecord = {
      ...local,
      syncState: "pending",
      updatedAt: new Date().toISOString(),
   };

   if (typeof payload.name === "string" && payload.name.trim()) {
      next.name = payload.name.trim();
   }
   if (payload.taskType === "DAILY" || payload.taskType === "WEEKLY") {
      next.taskType = payload.taskType;
   }
   if (typeof payload.sortOrder === "number") {
      next.sortOrder = payload.sortOrder;
   }

   return next;
}

/**
 * Schedules an exponential-backoff retry attempt for synchronization failures.
 *
 * @param userId - Authenticated user identifier.
 * @param options - Optional sync configuration flags preserving forcePull across retries.
 */
function scheduleRetry(userId: string | null, options?: SyncOptions): void {
   if (!userId || typeof window === "undefined") return;
   retryAttempts++;
   const delayMs = Math.min(
      MAX_RETRY_DELAY_MS,
      INITIAL_RETRY_DELAY_MS * Math.pow(1.5, retryAttempts - 1)
   );
   logTaskSync(
      `Scheduling sync retry #${retryAttempts} in ${Math.round(delayMs)}ms${options?.forcePull ? " (forced pull)" : ""}`
   );
   scheduleSync(userId, delayMs, options);
}

/**
 * Executes immediate batch synchronization between client IndexedDB and server.
 * Flushes queued mutations or pulls fresh server changes when forcePull is enabled.
 * Reconciles remote updates and cleans up remotely deleted entities without clobbering pending local edits.
 *
 * @param userId - Authenticated user identifier.
 * @param options - Configuration options controlling forcePull behavior.
 * @returns BatchSyncResponse if successful, or null on rejection/network failure.
 */
export async function syncNow(
   userId: string | null,
   options?: SyncOptions
): Promise<BatchSyncResponse | null> {
   if (typeof window === "undefined" || !userId) {
      return null;
   }

   if (typeof navigator !== "undefined" && !navigator.onLine) {
      logTaskSync("Network is offline. Changes remain saved locally.");
      return null;
   }

   if (isSyncing) {
      logTaskSync("Sync already in progress. Skipping duplicate run.");
      return null;
   }

   isSyncing = true;

   try {
      if (
         typeof navigator === "undefined" ||
         typeof navigator.locks?.request !== "function"
      ) {
         if (!warnedNoLocks) {
            warnedNoLocks = true;
            logTaskSync(
               "Web Locks unavailable; running sync without cross-tab coordination."
            );
         }
         return await runSync(userId, options);
      }

      const result = await navigator.locks.request(
         TASK_SYNC_LOCK_NAME,
         { mode: "exclusive", ifAvailable: true },
         async (lock) => (lock ? runSync(userId, options) : LOCK_BUSY)
      );

      if (result === LOCK_BUSY) {
         // The leader drains the shared queue. Retry shortly in case it read
         // the queue before this edit was enqueued.
         if (!options?.forcePull) {
            scheduleSync(userId, 300);
         }
         return null;
      }

      return result;
   } finally {
      isSyncing = false;
   }
}

function applyCategoryRemapsToMutation(
   mutation: QueuedMutation,
   remaps: Map<string, string>
): QueuedMutation {
   if (remaps.size === 0) return mutation;
   const payload = mutation.payload as Record<string, unknown>;

   if (mutation.entityType === "TASK") {
      const catId = payload.categoryId;
      if (typeof catId === "string" && remaps.has(catId)) {
         return {
            ...mutation,
            payload: { ...payload, categoryId: remaps.get(catId) },
         } as QueuedMutation;
      }
      return mutation;
   }

   if (mutation.action === "REORDER" && Array.isArray(payload.categoryIds)) {
      let changed = false;
      const categoryIds = (payload.categoryIds as string[]).map((id) => {
         const mapped = remaps.get(id);
         if (mapped) {
            changed = true;
            return mapped;
         }
         return id;
      });
      return changed
         ? ({
              ...mutation,
              payload: { ...payload, categoryIds },
           } as QueuedMutation)
         : mutation;
   }

   const catId = payload.categoryId;
   if (typeof catId === "string" && remaps.has(catId)) {
      return {
         ...mutation,
         payload: { ...payload, categoryId: remaps.get(catId) },
      } as QueuedMutation;
   }

   return mutation;
}

function referencesFailedCategory(
   mutation: QueuedMutation,
   failedCategoryIds: Set<string>
): boolean {
   if (failedCategoryIds.size === 0) return false;
   const payload = mutation.payload as {
      id?: string;
      categoryId?: string;
      categoryIds?: string[];
   };

   if (mutation.entityType === "TASK") {
      if (
         (mutation.action === "CREATE" ||
            mutation.action === "MOVE" ||
            mutation.action === "UPDATE") &&
         typeof payload.categoryId === "string"
      ) {
         return failedCategoryIds.has(payload.categoryId);
      }
      return false;
   }

   if (mutation.action === "REORDER" && Array.isArray(payload.categoryIds)) {
      return payload.categoryIds.some((id) => failedCategoryIds.has(id));
   }

   if (mutation.action !== "CREATE") {
      const targetCatId =
         typeof payload.categoryId === "string"
            ? payload.categoryId
            : typeof payload.id === "string"
              ? payload.id
              : null;
      return targetCatId !== null && failedCategoryIds.has(targetCatId);
   }

   return false;
}

function referencedTaskIdsForMutation(mutation: QueuedMutation): string[] {
   if (mutation.entityType !== "TASK" || mutation.action === "CREATE") {
      return [];
   }
   const payload = mutation.payload as {
      id?: string;
      taskId?: string;
      taskIds?: string[];
   };
   if (mutation.action === "REORDER" || mutation.action === "ROLLOVER") {
      return Array.isArray(payload.taskIds)
         ? payload.taskIds.filter((id): id is string => typeof id === "string")
         : [];
   }
   const targetTaskId =
      typeof payload.taskId === "string"
         ? payload.taskId
         : typeof payload.id === "string"
           ? payload.id
           : null;
   return targetTaskId ? [targetTaskId] : [];
}

function pruneDeadLetteredTaskIdsFromMutation(
   mutation: QueuedMutation,
   deadLetteredIds: Set<string>
):
   | { action: "keep" }
   | { action: "drop" }
   | { action: "update"; mutation: QueuedMutation } {
   if (
      deadLetteredIds.size === 0 ||
      mutation.entityType !== "TASK" ||
      mutation.action === "CREATE"
   ) {
      return { action: "keep" };
   }

   const payload = mutation.payload as Record<string, unknown>;
   if (mutation.action === "REORDER" || mutation.action === "ROLLOVER") {
      if (!Array.isArray(payload.taskIds)) return { action: "keep" };
      const taskIds = payload.taskIds.filter(
         (id): id is string => typeof id === "string"
      );
      if (!taskIds.some((id) => deadLetteredIds.has(id))) {
         return { action: "keep" };
      }
      const remaining = taskIds.filter((id) => !deadLetteredIds.has(id));
      if (remaining.length === 0) {
         return { action: "drop" };
      }
      return {
         action: "update",
         mutation: {
            ...mutation,
            payload: { ...payload, taskIds: remaining },
         } as QueuedMutation,
      };
   }

   const refIds = referencedTaskIdsForMutation(mutation);
   if (refIds.some((id) => deadLetteredIds.has(id))) {
      return { action: "drop" };
   }
   return { action: "keep" };
}

async function runSync(
   userId: string,
   options?: SyncOptions
): Promise<BatchSyncResponse | null> {
   const startTime = Date.now();

   try {
      // Read dead-letter store BEFORE the queue so a concurrent Retry moving a
      // category from dead_letter_mutations back into queued_mutations cannot fall
      // between the two reads and leave dependent tasks unblocked.
      const deadLetters = await getDeadLetterMutations(userId);
      const rawMutations = await getQueuedMutationsForUser(userId);
      if (rawMutations.length === 0 && !options?.forcePull) {
         return null;
      }

      const mutations = compactMutationQueue(rawMutations);
      const compactedIds = new Set(mutations.map((m) => m.id));
      const elidedMutationIds = rawMutations
         .filter((m) => !compactedIds.has(m.id))
         .map((m) => m.id);

      if (mutations.length === 0 && !options?.forcePull) {
         if (elidedMutationIds.length > 0) {
            await removeQueuedMutations(elidedMutationIds);
         }
         return null;
      }

      const deadLetterCategoryIds = new Set<string>();
      for (const dl of deadLetters) {
         if (dl.entityType === "CATEGORY" && dl.action === "CREATE") {
            const catId = entityIdOf(dl);
            if (catId) deadLetterCategoryIds.add(catId);
         }
      }

      const blockedTaskIds = new Set<string>();
      const sendableMutations: QueuedMutation[] = [];
      for (const m of mutations) {
         if (referencesFailedCategory(m, deadLetterCategoryIds)) {
            if (
               m.entityType === "TASK" &&
               (m.action === "CREATE" ||
                  m.action === "MOVE" ||
                  m.action === "UPDATE")
            ) {
               const tid = entityIdOf(m);
               if (tid) blockedTaskIds.add(tid);
            }
            continue;
         }

         const refTaskIds = referencedTaskIdsForMutation(m);
         if (refTaskIds.some((id) => blockedTaskIds.has(id))) {
            // Defer the entire ROLLOVER/REORDER when any target task is blocked behind
            // a dead-lettered category so partial sync never drops the blocked task's slice.
            continue;
         }

         sendableMutations.push(m);
      }

      if (sendableMutations.length === 0 && !options?.forcePull) {
         if (elidedMutationIds.length > 0) {
            await removeQueuedMutations(elidedMutationIds);
         }
         return null;
      }

      const [localTaskRecords, localCategoryRecords] = await Promise.all([
         getAllLocalTasks(userId),
         getAllLocalCategories(userId),
      ]);

      const tracked = new Map<string, number>();
      for (const task of localTaskRecords) {
         if (typeof task.revision === "number") {
            tracked.set(task.id, task.revision);
         }
      }
      for (const category of localCategoryRecords) {
         if (typeof category.revision === "number") {
            tracked.set(category.id, category.revision);
         }
      }

      const enriched = sendableMutations.map((m) => {
         const id = entityIdOf(m);

         if (m.action === "CREATE") {
            // A locally created entity starts at revision 0.
            if (!tracked.has(id)) tracked.set(id, 0);
            return m;
         }

         if (m.action === "REORDER" || m.action === "ROLLOVER") {
            const payload = m.payload as {
               taskIds?: string[];
               categoryIds?: string[];
            };
            const affected =
               m.action === "ROLLOVER" || m.entityType === "TASK"
                  ? (payload.taskIds ?? [])
                  : (payload.categoryIds ?? []);
            for (const affectedId of affected) {
               const revision = tracked.get(affectedId);
               if (typeof revision === "number") {
                  tracked.set(affectedId, revision + 1);
               }
            }
            return m;
         }

         if (m.action === "DELETE") {
            // The row is gone; a later mutation must not match a stale revision.
            const revision = tracked.get(id);
            if (typeof revision === "number") {
               tracked.set(id, revision + 1);
            }
            return m;
         }

         const baseRevision = tracked.get(id);
         if (typeof baseRevision === "number") {
            tracked.set(id, baseRevision + 1);
            return { ...m, baseRevision };
         }

         // Legacy local record: apply unconditionally once, then the snapshot
         // supplies the revision.
         return m;
      });

      const chunks: QueuedMutation[][] = [];
      if (enriched.length === 0) {
         chunks.push([]);
      } else {
         for (let i = 0; i < enriched.length; i += MAX_BATCH_SYNC_MUTATIONS) {
            chunks.push(enriched.slice(i, i + MAX_BATCH_SYNC_MUTATIONS));
         }
      }

      logTaskSync(
         sendableMutations.length > 0
            ? `Flushing ${sendableMutations.length} pending mutations to cloud (${chunks.length} batch${chunks.length === 1 ? "" : "es"})...`
            : "Pulling latest task changes from cloud..."
      );

      const mutationById = new Map(sendableMutations.map((m) => [m.id, m]));
      const acknowledgedSet = new Set<string>(elidedMutationIds);
      const rebasedEntityIds = new Set<string>();
      const categoryRemaps = new Map<string, string>();
      const failedCategoryIds = new Set<string>(deadLetterCategoryIds);
      const deferredTaskIds = new Set<string>();
      const retryingCategoryIds = new Set<string>();
      const retryingTaskIds = new Set<string>();
      const deadLetteredTaskCreateIds = new Set<string>();
      const orphanedMutationIds: string[] = [];
      const allProcessedIds = new Set<string>();
      const allMutationResults: MutationResult[] = [];
      let sawMutationResults = false;
      let deadLettered = 0;
      let totalAcknowledged = 0;
      let lastData: BatchSyncResponse | null = null;
      let failedAfterSuccess = false;
      let haltRemainingChunks = false;

      if (elidedMutationIds.length > 0) {
         await removeQueuedMutations(elidedMutationIds);
      }

      for (const rawChunk of chunks) {
         if (haltRemainingChunks) {
            failedAfterSuccess = Boolean(lastData);
            break;
         }

         const chunk: QueuedMutation[] = [];
         for (const rawMutation of rawChunk) {
            let candidate =
               categoryRemaps.size > 0
                  ? applyCategoryRemapsToMutation(rawMutation, categoryRemaps)
                  : rawMutation;

            const pruned = pruneDeadLetteredTaskIdsFromMutation(
               candidate,
               deadLetteredTaskCreateIds
            );
            if (pruned.action === "drop") {
               orphanedMutationIds.push(candidate.id);
               continue;
            }
            if (pruned.action === "update") {
               candidate = pruned.mutation;
               mutationById.set(candidate.id, candidate);
               await enqueueMutation(candidate);
            }

            const refTaskIds = referencedTaskIdsForMutation(candidate);
            if (
               referencesFailedCategory(candidate, failedCategoryIds) ||
               refTaskIds.some((id) => deferredTaskIds.has(id))
            ) {
               const depTaskId = entityIdOf(candidate);
               if (
                  depTaskId &&
                  candidate.entityType === "TASK" &&
                  (candidate.action === "CREATE" ||
                     candidate.action === "MOVE" ||
                     candidate.action === "UPDATE")
               ) {
                  deferredTaskIds.add(depTaskId);
                  retryingTaskIds.add(depTaskId);
               }
               continue;
            }
            chunk.push(candidate);
         }

         if (chunk.length === 0 && lastData) {
            continue;
         }

         let res: Response;
         let data: BatchSyncResponse;
         try {
            res = await fetch("/api/tasks/sync", {
               method: "POST",
               headers: { "Content-Type": "application/json" },
               body: JSON.stringify({ mutations: chunk }),
            });

            if (!res.ok) {
               const errorData = await res.json().catch(() => ({}));
               const errorMsg = errorData.error || `HTTP ${res.status}`;
               logTaskSync(`Batch sync error: ${errorMsg}`);
               if (!lastData) {
                  scheduleRetry(userId, options);
                  return null;
               }
               failedAfterSuccess = true;
               break;
            }

            data = await res.json();
         } catch (chunkErr) {
            logTaskSync("Network error during sync flush:", chunkErr);
            if (!lastData) {
               scheduleRetry(userId, options);
               return null;
            }
            failedAfterSuccess = true;
            break;
         }

         if (!data.success) {
            logTaskSync(
               `Batch sync rejected: ${data.error || "Unknown error"}`
            );
            if (!lastData) {
               scheduleRetry(userId, options);
               return null;
            }
            failedAfterSuccess = true;
            break;
         }

         retryAttempts = 0;

         // Cross-account boundary check: verify authenticated user matches client state
         if (
            data.authenticatedUserId &&
            userId &&
            data.authenticatedUserId !== userId
         ) {
            logTaskSync(
               `Session user mismatch detected (client: ${userId}, server: ${data.authenticatedUserId}). Aborting local mutation write.`
            );
            if (typeof window !== "undefined") {
               window.location.reload();
            }
            return data;
         }

         lastData = data;
         for (const id of data.processedMutationIds) {
            allProcessedIds.add(id);
         }
         if (data.mutationResults) {
            sawMutationResults = true;
            allMutationResults.push(...data.mutationResults);
         }

         const results: MutationResult[] =
            data.mutationResults ??
            data.processedMutationIds.map((id) => ({
               id,
               status: "applied" as const,
            }));

         const acknowledged = results.filter((r) => r.status !== "error");
         totalAcknowledged += acknowledged.length;
         for (const r of acknowledged) {
            acknowledgedSet.add(r.id);
         }

         if (acknowledged.length > 0) {
            await removeQueuedMutations(acknowledged.map((r) => r.id));
         }

         // Conflicts with a current row are rebased onto its revision; other
         // conflicts adopt the authoritative row immediately.
         for (const result of results) {
            if (result.status !== "conflict") continue;
            const mutation = mutationById.get(result.id);
            const entityId = entityIdOf(mutation);
            const isCreate = mutation?.action === "CREATE";
            const hasCurrentEntity =
               result.currentTask !== undefined ||
               result.currentCategory !== undefined;

            // A rejected CREATE has no server row to adopt; remove the local one.
            if (isCreate && !hasCurrentEntity) {
               if (mutation?.entityType === "TASK") {
                  if (entityId) await deleteLocalTask(entityId);
               } else if (mutation?.entityType === "CATEGORY") {
                  if (entityId) await deleteLocalCategory(entityId);
               }
               continue;
            }

            const isTaskRevisionConflict =
               result.reason === "zero_rows" &&
               Boolean(result.currentTask) &&
               mutation?.entityType === "TASK" &&
               (mutation.action === "UPDATE" ||
                  mutation.action === "TOGGLE" ||
                  mutation.action === "MOVE");

            if (isTaskRevisionConflict && result.currentTask && mutation) {
               const effectiveMutation =
                  categoryRemaps.size > 0
                     ? applyCategoryRemapsToMutation(mutation, categoryRemaps)
                     : mutation;
               const effectiveEntityId = entityIdOf(effectiveMutation);
               const current = mapTaskItemToLocal(result.currentTask, userId);
               if (
                  !effectiveEntityId ||
                  effectiveMutation.retryCount >= REBASE_LIMIT
               ) {
                  await putLocalTask(current);
                  if (
                     effectiveEntityId &&
                     effectiveMutation.retryCount >= REBASE_LIMIT
                  ) {
                     logTaskSync(
                        "Task conflict rebase limit reached; accepting the server row.",
                        { taskId: effectiveEntityId }
                     );
                  }
                  continue;
               }

               const rebased = applyTaskPayloadToLocal(
                  current,
                  effectiveMutation.payload as Record<string, unknown>
               );
               await putLocalTask(rebased);
               await enqueueMutation({
                  ...effectiveMutation,
                  id: crypto.randomUUID(),
                  createdAt: Date.now(),
                  retryCount: effectiveMutation.retryCount + 1,
               });
               rebasedEntityIds.add(effectiveEntityId);
               logTaskSync(
                  "Task conflict rebased onto the current server revision.",
                  {
                     taskId: effectiveEntityId,
                     retryCount: effectiveMutation.retryCount + 1,
                  }
               );
               continue;
            }

            const isCategoryRevisionConflict =
               result.reason === "zero_rows" &&
               Boolean(result.currentCategory) &&
               mutation?.entityType === "CATEGORY" &&
               (mutation.action === "UPDATE" || mutation.action === "MOVE");

            if (
               isCategoryRevisionConflict &&
               result.currentCategory &&
               mutation
            ) {
               const effectiveMutation =
                  categoryRemaps.size > 0
                     ? applyCategoryRemapsToMutation(mutation, categoryRemaps)
                     : mutation;
               const effectiveEntityId = entityIdOf(effectiveMutation);
               const current = mapCategoryItemToLocal(
                  result.currentCategory,
                  userId
               );
               if (
                  !effectiveEntityId ||
                  effectiveMutation.retryCount >= REBASE_LIMIT
               ) {
                  await putLocalCategory(current);
                  if (
                     effectiveEntityId &&
                     effectiveMutation.retryCount >= REBASE_LIMIT
                  ) {
                     logTaskSync(
                        "Category conflict rebase limit reached; accepting the server row.",
                        { categoryId: effectiveEntityId }
                     );
                  }
                  continue;
               }

               const rebased = applyCategoryPayloadToLocal(
                  current,
                  effectiveMutation.payload as Record<string, unknown>
               );
               await putLocalCategory(rebased);
               await enqueueMutation({
                  ...effectiveMutation,
                  id: crypto.randomUUID(),
                  createdAt: Date.now(),
                  retryCount: effectiveMutation.retryCount + 1,
               });
               rebasedEntityIds.add(effectiveEntityId);
               logTaskSync(
                  "Category conflict rebased onto the current server revision.",
                  {
                     categoryId: effectiveEntityId,
                     retryCount: effectiveMutation.retryCount + 1,
                  }
               );
               continue;
            }

            // Non-revision conflicts (name taken, challenge locked, row gone)
            // adopt the authoritative row.
            if (result.currentTask === null) {
               if (entityId) await deleteLocalTask(entityId);
            } else if (result.currentTask) {
               await putLocalTask(
                  mapTaskItemToLocal(result.currentTask, userId)
               );
            }

            if (result.currentCategory === null) {
               if (entityId) await deleteLocalCategory(entityId);
            } else if (result.currentCategory) {
               const requestedCategoryId =
                  (mutation?.payload as { id?: string } | undefined)?.id ??
                  entityId;

               if (
                  requestedCategoryId &&
                  requestedCategoryId !== result.currentCategory.id
               ) {
                  categoryRemaps.set(
                     requestedCategoryId,
                     result.currentCategory.id
                  );
                  await remapLocalCategoryId(
                     requestedCategoryId,
                     result.currentCategory.id
                  );
               }

               await putLocalCategory(
                  mapCategoryItemToLocal(result.currentCategory, userId)
               );
            }
         }

         for (const result of results) {
            if (result.status !== "error") continue;
            const mutation = mutationById.get(result.id);
            if (!mutation) continue;
            const eid = entityIdOf(mutation);

            // Dependency-deferred task CREATE / MOVE / UPDATE stays queued behind the parent category
            // create (whether retrying or dead-lettered) until resolved via Retry or Discard.
            if (
               mutation.entityType === "TASK" &&
               (mutation.action === "CREATE" ||
                  mutation.action === "MOVE" ||
                  mutation.action === "UPDATE") &&
               !result.reason &&
               referencesFailedCategory(mutation, failedCategoryIds)
            ) {
               if (eid) {
                  deferredTaskIds.add(eid);
                  retryingTaskIds.add(eid);
               }
               continue;
            }

            // Dependency-deferred CATEGORY mutations (REORDER, UPDATE, MOVE, DELETE)
            // share their parent category create's retention without burning retries.
            if (
               mutation.entityType === "CATEGORY" &&
               mutation.action !== "CREATE" &&
               !result.reason &&
               referencesFailedCategory(mutation, failedCategoryIds)
            ) {
               continue;
            }

            // Downstream task mutations deferred behind a CREATE/MOVE/UPDATE share its retention.
            if (
               mutation.entityType === "TASK" &&
               mutation.action !== "CREATE" &&
               !result.reason
            ) {
               const refTaskIds = referencedTaskIdsForMutation(mutation);
               if (refTaskIds.some((id) => deadLetteredTaskCreateIds.has(id))) {
                  const pruned = pruneDeadLetteredTaskIdsFromMutation(
                     mutation,
                     deadLetteredTaskCreateIds
                  );
                  if (pruned.action === "drop") {
                     orphanedMutationIds.push(mutation.id);
                     continue;
                  }
                  if (pruned.action === "update") {
                     await enqueueMutation(pruned.mutation);
                     continue;
                  }
               }
               if (refTaskIds.some((id) => deferredTaskIds.has(id))) {
                  if (refTaskIds.some((id) => retryingTaskIds.has(id))) {
                     continue;
                  }
               }
            }

            // Record dependency failures BEFORE calling recordMutationFailure so
            // subsequent chunks still block dependents if IndexedDB fails.
            const isCategoryCreate =
               mutation.entityType === "CATEGORY" &&
               mutation.action === "CREATE";
            const isTrackedTaskDep =
               mutation.entityType === "TASK" &&
               (mutation.action === "CREATE" ||
                  mutation.action === "MOVE" ||
                  mutation.action === "UPDATE");

            if (isCategoryCreate && eid) {
               failedCategoryIds.add(eid);
            } else if (isTrackedTaskDep && eid) {
               deferredTaskIds.add(eid);
            }

            try {
               const outcome = await recordMutationFailure(
                  mutation,
                  result.reason
               );
               if (isCategoryCreate && eid) {
                  if (outcome === "retry") retryingCategoryIds.add(eid);
               } else if (isTrackedTaskDep && eid) {
                  if (outcome === "retry") retryingTaskIds.add(eid);
                  if (
                     outcome === "dead-letter" &&
                     mutation.action === "CREATE"
                  ) {
                     deadLetteredTaskCreateIds.add(eid);
                  }
               }
               if (outcome === "dead-letter") deadLettered++;
            } catch (error) {
               logTaskSync("Failed to record mutation failure:", error);
               if (isCategoryCreate && eid) {
                  retryingCategoryIds.add(eid);
               } else if (isTrackedTaskDep && eid) {
                  retryingTaskIds.add(eid);
               }
               haltRemainingChunks = true;
            }
         }
      }

      if (orphanedMutationIds.length > 0) {
         await removeQueuedMutations(orphanedMutationIds);
         for (const id of orphanedMutationIds) {
            acknowledgedSet.add(id);
         }
      }

      if (deadLettered > 0 && typeof window !== "undefined") {
         window.dispatchEvent(
            new CustomEvent(TASKS_DEAD_LETTER_EVENT, {
               detail: { count: deadLettered, userId },
            })
         );
      }

      if (rebasedEntityIds.size > 0) {
         scheduleSync(userId, 100);
      }

      // Reconcile server changes locally without clobbering pending or in-flight local edits
      if (lastData?.serverChanges) {
         const currentQueued = await getQueuedMutationsForUser(userId);
         const remainingMutations = currentQueued.filter(
            (m) => !acknowledgedSet.has(m.id)
         );
         const pendingEntityIds = new Set<string>();
         for (const m of remainingMutations) {
            const eid = entityIdOf(m);
            if (eid) pendingEntityIds.add(eid);
            const payload = m.payload as {
               taskIds?: string[];
               categoryIds?: string[];
            };
            if (Array.isArray(payload.taskIds)) {
               for (const tid of payload.taskIds) pendingEntityIds.add(tid);
            }
            if (Array.isArray(payload.categoryIds)) {
               for (const cid of payload.categoryIds) pendingEntityIds.add(cid);
            }
         }
         rebasedEntityIds.forEach((id) => pendingEntityIds.add(id));

         const localCategories = lastData.serverChanges.categories
            .filter((c) => !pendingEntityIds.has(c.id))
            .map((c) => mapCategoryItemToLocal(c, userId));

         const localTasks = lastData.serverChanges.tasks
            .filter((t) => !pendingEntityIds.has(t.id))
            .map((t) => mapTaskItemToLocal(t, userId));

         await putLocalCategories(localCategories);
         await putLocalTasks(localTasks);

         // Prune local synced tasks that were deleted remotely
         const serverTaskIdSet = new Set(
            lastData.serverChanges.tasks.map((t) => t.id)
         );
         const existingTasks = await getAllLocalTasks(userId);
         for (const lt of existingTasks) {
            if (
               lt.syncState === "synced" &&
               !serverTaskIdSet.has(lt.id) &&
               !pendingEntityIds.has(lt.id)
            ) {
               await deleteLocalTask(lt.id);
            }
         }

         // Prune local synced categories that were deleted remotely
         const serverCatIdSet = new Set(
            lastData.serverChanges.categories.map((c) => c.id)
         );
         const existingCats = await getAllLocalCategories(userId);
         for (const lc of existingCats) {
            if (
               lc.syncState === "synced" &&
               !serverCatIdSet.has(lc.id) &&
               !pendingEntityIds.has(lc.id)
            ) {
               await deleteLocalCategory(lc.id);
            }
         }

         if (typeof window !== "undefined") {
            window.dispatchEvent(
               new CustomEvent(TASKS_SYNCED_EVENT, {
                  detail: lastData.serverChanges,
               })
            );
         }
      }

      if (failedAfterSuccess) {
         scheduleRetry(userId, options);
         return null;
      }

      syncChannel?.postMessage({ type: "tasks-synced", userId });

      const durationMs = Date.now() - startTime;
      logTaskSync(
         `Batch sync completed in ${durationMs}ms: ${totalAcknowledged} mutations processed.`
      );

      if (!lastData) return null;
      if (chunks.length === 1) return lastData;

      return {
         ...lastData,
         processedMutationIds: Array.from(allProcessedIds),
         ...(sawMutationResults ? { mutationResults: allMutationResults } : {}),
      };
   } catch (err) {
      logTaskSync("Network error during sync flush:", err);
      scheduleRetry(userId, options);
      return null;
   }
}

/**
 * Schedules a debounced sync invocation after a specified delay.
 *
 * @param userId - Authenticated user identifier.
 * @param delayMs - Delay in milliseconds before executing syncNow (default 1500ms).
 * @param options - Optional sync configuration flags such as forcePull.
 */
export function scheduleSync(
   userId: string | null | undefined,
   delayMs = 1500,
   options?: SyncOptions
): void {
   if (typeof window === "undefined" || !userId) return;

   if (syncTimeout) {
      clearTimeout(syncTimeout);
   }

   syncTimeout = setTimeout(() => {
      syncNow(userId, options).catch(() => {});
   }, delayMs);
}

/**
 * Initializes browser background sync listeners for network online transitions,
 * tab visibility changes, and periodic polling.
 *
 * @param userId - Current authenticated user ID, or null/undefined if guest.
 * @returns Cleanup function removing all registered event listeners and timers.
 */
export function initTaskSync(userId?: string | null): () => void {
   if (typeof window === "undefined") {
      return () => {};
   }

   setActiveQueueUser(userId ?? null);

   if (typeof BroadcastChannel !== "undefined") {
      syncChannel = new BroadcastChannel(TASKS_SYNC_CHANNEL);
      syncChannel.onmessage = (event) => {
         const data = event.data as { type?: string; userId?: string };
         if (
            data?.type === "tasks-synced" &&
            (!userId || data.userId === userId)
         ) {
            window.dispatchEvent(new CustomEvent(TASKS_SYNCED_EVENT));
         }
      };
   }

   const handleOnline = () => {
      logTaskSync("Device transitioned to ONLINE. Checking pending queue...");
      retryAttempts = 0;
      if (userId) {
         syncNow(userId, { forcePull: true }).catch(() => {});
      }
   };

   const handleOffline = () => {
      logTaskSync(
         "Device transitioned to OFFLINE. Offline-first persistence active."
      );
   };

   const handleVisibility = () => {
      if (
         document.visibilityState === "visible" &&
         navigator.onLine &&
         userId
      ) {
         logTaskSync(
            "App tab became visible. Triggering background sync check."
         );
         retryAttempts = 0;
         syncNow(userId, { forcePull: true }).catch(() => {});
      }
   };

   window.addEventListener("online", handleOnline);
   window.addEventListener("offline", handleOffline);
   document.addEventListener("visibilitychange", handleVisibility);

   // Periodic interval ticker: every 15s checks if there are pending mutations
   const SYNC_INTERVAL_MS = 15000;
   const intervalId = setInterval(() => {
      if (
         userId &&
         typeof navigator !== "undefined" &&
         navigator.onLine &&
         !isSyncing
      ) {
         getQueuedMutationsForUser(userId)
            .then((mutations) => {
               if (mutations.length > 0) {
                  logTaskSync(
                     `Periodic background ticker found ${mutations.length} pending mutations. Syncing...`
                  );
                  syncNow(userId).catch(() => {});
               }
            })
            .catch(() => {});
      }
   }, SYNC_INTERVAL_MS);

   // Visible-tab idle pull: keeps an otherwise idle tab fresh without waiting
   // for a click. Jitter avoids every tab firing at the same moment.
   const IDLE_PULL_MS = 30000;
   const IDLE_PULL_JITTER_MS = 5000;
   let idleTimeout: ReturnType<typeof setTimeout> | null = null;
   let isActive = true;

   const scheduleIdlePull = () => {
      if (!userId || !isActive) return;
      const jitter =
         Math.floor(Math.random() * (IDLE_PULL_JITTER_MS * 2 + 1)) -
         IDLE_PULL_JITTER_MS;
      idleTimeout = setTimeout(() => {
         const run = async () => {
            if (
               !isActive ||
               document.visibilityState !== "visible" ||
               !navigator.onLine ||
               isSyncing
            ) {
               return;
            }
            const pending = await getQueuedMutationsForUser(userId);
            if (pending.length > 0) return;
            await syncNow(userId, { forcePull: true });
         };
         run()
            .catch(() => {})
            .finally(() => scheduleIdlePull());
      }, IDLE_PULL_MS + jitter);
   };

   scheduleIdlePull();

   // Initial trigger & guest data migration check
   if (userId) {
      migrateGuestDataToUser(userId)
         .then(() => syncNow(userId, { forcePull: true }))
         .catch((err) => {
            logTaskSync("Initial sync error:", err);
         });
   }

   return () => {
      isActive = false;
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      document.removeEventListener("visibilitychange", handleVisibility);
      clearInterval(intervalId);
      if (idleTimeout) {
         clearTimeout(idleTimeout);
         idleTimeout = null;
      }
      if (syncTimeout) {
         clearTimeout(syncTimeout);
      }
      setActiveQueueUser(null);
      if (syncChannel) {
         syncChannel.close();
         syncChannel = null;
      }
   };
}
