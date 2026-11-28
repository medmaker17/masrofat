import type { SyncAction, SyncEntity, SyncMutation } from '@/types';
import {
  clearStore,
  deleteFromStore,
  getAllFromStore,
  isIndexedDBAvailable,
  putInStore,
  putManyInStore,
  type QueuedSyncMutation,
} from './idb';

export interface EnqueueMutationInput {
  entity: SyncEntity;
  action: SyncAction;
  payload: Record<string, unknown>;
  clientMutationId?: string;
  createdAt?: string;
}

export interface SyncQueueStorage {
  getAll(): Promise<QueuedSyncMutation[]>;
  put(item: QueuedSyncMutation): Promise<void>;
  replaceAll(items: QueuedSyncMutation[]): Promise<void>;
  remove(clientMutationId: string): Promise<void>;
  clear(): Promise<void>;
}

export interface SyncServerItemResult {
  clientMutationId: string;
  status: 'applied' | 'skipped' | 'conflict' | 'error';
  error?: string;
}

export interface FlushResult {
  flushed: number;
  skipped: number;
  conflicts: number;
  remaining: number;
  offline: boolean;
  error?: string;
}

export interface FlushOptions {
  storage?: SyncQueueStorage;
  fetcher?: typeof fetch;
  endpoint?: string;
  isOnline?: () => boolean;
}

const memoryQueue = new Map<string, QueuedSyncMutation>();

export const memorySyncQueueStorage: SyncQueueStorage = {
  async getAll() {
    return Array.from(memoryQueue.values());
  },
  async put(item) {
    memoryQueue.set(item.clientMutationId, item);
  },
  async replaceAll(items) {
    memoryQueue.clear();
    for (const item of items) {
      memoryQueue.set(item.clientMutationId, item);
    }
  },
  async remove(clientMutationId) {
    memoryQueue.delete(clientMutationId);
  },
  async clear() {
    memoryQueue.clear();
  },
};

export const idbSyncQueueStorage: SyncQueueStorage = {
  async getAll() {
    if (!isIndexedDBAvailable()) {
      return memorySyncQueueStorage.getAll();
    }
    return getAllFromStore<QueuedSyncMutation>('sync_queue');
  },
  async put(item) {
    if (!isIndexedDBAvailable()) {
      return memorySyncQueueStorage.put(item);
    }
    return putInStore('sync_queue', item);
  },
  async replaceAll(items) {
    if (!isIndexedDBAvailable()) {
      return memorySyncQueueStorage.replaceAll(items);
    }
    await clearStore('sync_queue');
    await putManyInStore('sync_queue', items);
  },
  async remove(clientMutationId) {
    if (!isIndexedDBAvailable()) {
      return memorySyncQueueStorage.remove(clientMutationId);
    }
    return deleteFromStore('sync_queue', clientMutationId);
  },
  async clear() {
    if (!isIndexedDBAvailable()) {
      return memorySyncQueueStorage.clear();
    }
    return clearStore('sync_queue');
  },
};

function generateUuid(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function defaultIsOnline(): boolean {
  if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
    return navigator.onLine;
  }
  return true;
}

function sortMutationsChronologically(mutations: QueuedSyncMutation[]): QueuedSyncMutation[] {
  return [...mutations].sort((a, b) => {
    const timeDiff = Date.parse(a.createdAt) - Date.parse(b.createdAt);
    if (!Number.isNaN(timeDiff) && timeDiff !== 0) {
      return timeDiff;
    }
    return a.createdAt.localeCompare(b.createdAt);
  });
}

function getEntityTargetKey(mutation: SyncMutation): string | null {
  const rawId = mutation.payload?.id;
  if (typeof rawId === 'string' && rawId.trim().length > 0) {
    return `${mutation.entity}:${rawId}`;
  }
  return null;
}

/**
 * Deduplicate and coalesce queued mutations while preserving chronological order:
 * - Duplicate `clientMutationId` entries are collapsed.
 * - `create` followed by `update` on the same `(entity, id)` merges into one `create`.
 * - `create` followed by `delete` on the same `(entity, id)` cancels out completely.
 * - `update` followed by `update` on the same `(entity, id)` merges payloads.
 * - `update` followed by `delete` on the same `(entity, id)` collapses to `delete`.
 */
export function deduplicateMutations(mutations: QueuedSyncMutation[]): QueuedSyncMutation[] {
  const sorted = sortMutationsChronologically(mutations);
  const seenIds = new Set<string>();
  const result: QueuedSyncMutation[] = [];
  const targetIndex = new Map<string, number>();

  for (const current of sorted) {
    if (seenIds.has(current.clientMutationId)) {
      continue;
    }
    seenIds.add(current.clientMutationId);

    const targetKey = getEntityTargetKey(current);
    if (!targetKey) {
      result.push(current);
      continue;
    }

    const existingIdx = targetIndex.get(targetKey);
    if (existingIdx === undefined) {
      targetIndex.set(targetKey, result.length);
      result.push({ ...current, payload: { ...current.payload } });
      continue;
    }

    const existing = result[existingIdx];

    if (existing.action === 'create' && current.action === 'update') {
      result[existingIdx] = {
        ...existing,
        payload: { ...existing.payload, ...current.payload },
      };
    } else if (existing.action === 'create' && current.action === 'delete') {
      // Created and deleted while offline: cancel both out
      result.splice(existingIdx, 1);
      targetIndex.delete(targetKey);
      // Reindex remaining entries after splice
      for (const [key, idx] of targetIndex.entries()) {
        if (idx > existingIdx) {
          targetIndex.set(key, idx - 1);
        }
      }
    } else if (existing.action === 'update' && current.action === 'update') {
      result[existingIdx] = {
        ...existing,
        clientMutationId: current.clientMutationId,
        payload: { ...existing.payload, ...current.payload },
      };
    } else if (existing.action === 'update' && current.action === 'delete') {
      result[existingIdx] = {
        ...current,
        createdAt: existing.createdAt,
        payload: { ...existing.payload, ...current.payload },
      };
    } else {
      result[existingIdx] = { ...current, payload: { ...current.payload } };
    }
  }

  return result;
}

/**
 * Get all pending mutations sorted chronologically and deduplicated.
 */
export async function getPendingMutations(
  storage: SyncQueueStorage = idbSyncQueueStorage
): Promise<QueuedSyncMutation[]> {
  const all = await storage.getAll();
  return deduplicateMutations(all);
}

/**
 * Get the count of pending mutations waiting to be synced.
 */
export async function getPendingCount(
  storage: SyncQueueStorage = idbSyncQueueStorage
): Promise<number> {
  const pending = await getPendingMutations(storage);
  return pending.length;
}

/**
 * Enqueue an offline or failed mutation with a unique `clientMutationId` (UUID) and timestamp.
 * Automatically deduplicates and coalesces redundant mutations on the same entity.
 */
export async function enqueueMutation(
  input: EnqueueMutationInput,
  storage: SyncQueueStorage = idbSyncQueueStorage
): Promise<QueuedSyncMutation> {
  const mutation: QueuedSyncMutation = {
    clientMutationId: input.clientMutationId ?? generateUuid(),
    entity: input.entity,
    action: input.action,
    payload: { ...input.payload },
    createdAt: input.createdAt ?? new Date().toISOString(),
  };

  const existing = await storage.getAll();
  const coalesced = deduplicateMutations([...existing, mutation]);
  await storage.replaceAll(coalesced);
  return mutation;
}

let inFlightFlush: Promise<FlushResult> | null = null;

/**
 * Flush queued mutations to `POST /api/sync`.
 * Handles concurrency locking, deduplication, idempotent server skips, and conflicts.
 */
export async function flushSyncQueue(options: FlushOptions = {}): Promise<FlushResult> {
  if (inFlightFlush) {
    return inFlightFlush;
  }

  const run = async (): Promise<FlushResult> => {
    const storage = options.storage ?? idbSyncQueueStorage;
    const fetcher = options.fetcher ?? globalThis.fetch;
    const endpoint = options.endpoint ?? '/api/sync';
    const isOnline = options.isOnline ?? defaultIsOnline;

    const queue = await getPendingMutations(storage);
    if (queue.length === 0) {
      return {
        flushed: 0,
        skipped: 0,
        conflicts: 0,
        remaining: 0,
        offline: !isOnline(),
      };
    }

    if (!isOnline()) {
      return {
        flushed: 0,
        skipped: 0,
        conflicts: 0,
        remaining: queue.length,
        offline: true,
      };
    }

    const mutationsPayload: SyncMutation[] = queue.map(
      ({ clientMutationId, entity, action, payload, createdAt }) => ({
        clientMutationId,
        entity,
        action,
        payload,
        createdAt,
      })
    );

    try {
      const response = await fetcher(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ mutations: mutationsPayload }),
      });

      if (!response.ok) {
        return {
          flushed: 0,
          skipped: 0,
          conflicts: 0,
          remaining: queue.length,
          offline: false,
          error: `Sync failed with HTTP ${response.status}`,
        };
      }

      const data = (await response.json().catch(() => ({}))) as {
        results?: SyncServerItemResult[];
        applied?: number | string[];
        skipped?: number | string[];
      };

      let flushed = 0;
      let skipped = 0;
      let conflicts = 0;

      if (Array.isArray(data.results)) {
        const resultMap = new Map<string, SyncServerItemResult>();
        for (const item of data.results) {
          resultMap.set(item.clientMutationId, item);
        }

        const remainingItems: QueuedSyncMutation[] = [];
        for (const item of queue) {
          const res = resultMap.get(item.clientMutationId);
          if (!res || res.status === 'applied') {
            flushed += 1;
          } else if (res.status === 'skipped') {
            skipped += 1;
          } else if (res.status === 'conflict') {
            // Server wins on conflict so the queue does not stall forever
            conflicts += 1;
          } else {
            remainingItems.push({
              ...item,
              retries: (item.retries ?? 0) + 1,
              lastError: res.error ?? 'Unknown sync error',
            });
          }
        }

        await storage.replaceAll(remainingItems);
        return {
          flushed,
          skipped,
          conflicts,
          remaining: remainingItems.length,
          offline: false,
        };
      }

      // If server returned a simple 2xx acknowledgement without per-item results, clear all sent items
      await storage.replaceAll([]);
      flushed = typeof data.applied === 'number' ? data.applied : queue.length;
      skipped = typeof data.skipped === 'number' ? data.skipped : 0;

      return {
        flushed,
        skipped,
        conflicts: 0,
        remaining: 0,
        offline: false,
      };
    } catch (error) {
      return {
        flushed: 0,
        skipped: 0,
        conflicts: 0,
        remaining: queue.length,
        offline: !isOnline(),
        error: error instanceof Error ? error.message : 'Network error during sync',
      };
    }
  };

  inFlightFlush = run().finally(() => {
    inFlightFlush = null;
  });

  return inFlightFlush;
}

/**
 * Automatically flush the sync queue whenever the browser transitions back online.
 * Returns an unsubscribe function.
 */
export function registerOnlineSyncListener(
  onFlushed?: (result: FlushResult) => void,
  options: FlushOptions = {}
): () => void {
  if (typeof window === 'undefined') {
    return () => undefined;
  }

  const handler = async () => {
    const result = await flushSyncQueue(options);
    onFlushed?.(result);
  };

  window.addEventListener('online', handler);
  return () => {
    window.removeEventListener('online', handler);
  };
}
