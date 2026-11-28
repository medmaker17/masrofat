import type {
  BootstrapData,
  Budget,
  Category,
  Outing,
  RecurringExpense,
  SyncMutation,
  Transaction,
  Wallet,
} from '@/types';

export const IDB_NAME = 'masrofat_idb';
export const IDB_VERSION = 1;

export const STORE_NAMES = [
  'categories',
  'wallets',
  'transactions',
  'budgets',
  'outings',
  'recurring_expenses',
  'sync_queue',
] as const;

export type StoreName = (typeof STORE_NAMES)[number];

export interface OfflineSnapshot {
  categories: Category[];
  wallets: Wallet[];
  transactions: Transaction[];
  budgets: Budget[];
  outings: Outing[];
  recurringExpenses: RecurringExpense[];
}

export interface QueuedSyncMutation extends SyncMutation {
  retries?: number;
  lastError?: string;
}

const ENTITY_STORES: Exclude<StoreName, 'sync_queue'>[] = [
  'categories',
  'wallets',
  'transactions',
  'budgets',
  'outings',
  'recurring_expenses',
];

let dbPromise: Promise<IDBDatabase> | null = null;

export function isIndexedDBAvailable(): boolean {
  return typeof globalThis !== 'undefined' && typeof globalThis.indexedDB !== 'undefined';
}

function resetDbPromise(): void {
  dbPromise = null;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

/**
 * Open (and initialize/upgrade) the `masrofat_idb` IndexedDB database.
 * Never stores passwords or session tokens.
 */
export function openDatabase(): Promise<IDBDatabase> {
  if (!isIndexedDBAvailable()) {
    return Promise.reject(new Error('IndexedDB is not available in this environment'));
  }

  if (dbPromise) {
    return dbPromise;
  }

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = globalThis.indexedDB.open(IDB_NAME, IDB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;

      for (const storeName of ENTITY_STORES) {
        if (!db.objectStoreNames.contains(storeName)) {
          const store = db.createObjectStore(storeName, { keyPath: 'id' });
          store.createIndex('userId', 'userId', { unique: false });
        }
      }

      if (!db.objectStoreNames.contains('sync_queue')) {
        const syncStore = db.createObjectStore('sync_queue', {
          keyPath: 'clientMutationId',
        });
        syncStore.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        resetDbPromise();
      };
      db.onclose = () => {
        resetDbPromise();
      };
      resolve(db);
    };

    request.onerror = () => {
      resetDbPromise();
      reject(request.error ?? new Error('Failed to open IndexedDB'));
    };
  });

  return dbPromise;
}

export async function getAllFromStore<T>(
  storeName: StoreName,
  userId?: string
): Promise<T[]> {
  if (!isIndexedDBAvailable()) return [];
  const db = await openDatabase();
  const tx = db.transaction(storeName, 'readonly');
  const store = tx.objectStore(storeName);

  if (userId && storeName !== 'sync_queue' && store.indexNames.contains('userId')) {
    const index = store.index('userId');
    return requestToPromise<T[]>(index.getAll(userId));
  }

  return requestToPromise<T[]>(store.getAll());
}

export async function getByKeyFromStore<T>(
  storeName: StoreName,
  key: string
): Promise<T | undefined> {
  if (!isIndexedDBAvailable()) return undefined;
  const db = await openDatabase();
  const tx = db.transaction(storeName, 'readonly');
  const store = tx.objectStore(storeName);
  return requestToPromise<T | undefined>(store.get(key));
}

export async function putInStore<T>(storeName: StoreName, item: T): Promise<void> {
  if (!isIndexedDBAvailable()) return;
  const db = await openDatabase();
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).put(item);
  await transactionDone(tx);
}

export async function putManyInStore<T>(storeName: StoreName, items: T[]): Promise<void> {
  if (!isIndexedDBAvailable() || items.length === 0) return;
  const db = await openDatabase();
  const tx = db.transaction(storeName, 'readwrite');
  const store = tx.objectStore(storeName);
  for (const item of items) {
    store.put(item);
  }
  await transactionDone(tx);
}

export async function deleteFromStore(storeName: StoreName, key: string): Promise<void> {
  if (!isIndexedDBAvailable()) return;
  const db = await openDatabase();
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).delete(key);
  await transactionDone(tx);
}

export async function clearStore(storeName: StoreName): Promise<void> {
  if (!isIndexedDBAvailable()) return;
  const db = await openDatabase();
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).clear();
  await transactionDone(tx);
}

/**
 * Cache user's financial data into IndexedDB for offline access.
 * Explicitly excludes any user credentials, passwords, or session tokens.
 */
export async function cacheBootstrapData(
  data: Pick<
    BootstrapData,
    'categories' | 'wallets' | 'transactions' | 'budgets' | 'outings' | 'recurringExpenses'
  >
): Promise<void> {
  if (!isIndexedDBAvailable()) return;
  const db = await openDatabase();
  const tx = db.transaction(ENTITY_STORES, 'readwrite');

  const mapping: Array<[Exclude<StoreName, 'sync_queue'>, unknown[]]> = [
    ['categories', data.categories ?? []],
    ['wallets', data.wallets ?? []],
    ['transactions', data.transactions ?? []],
    ['budgets', data.budgets ?? []],
    ['outings', data.outings ?? []],
    ['recurring_expenses', data.recurringExpenses ?? []],
  ];

  for (const [storeName, items] of mapping) {
    const store = tx.objectStore(storeName);
    store.clear();
    for (const item of items) {
      store.put(item);
    }
  }

  await transactionDone(tx);
}

/**
 * Read a complete offline snapshot of the cached entity stores.
 */
export async function getCachedSnapshot(userId?: string): Promise<OfflineSnapshot> {
  const [categories, wallets, transactions, budgets, outings, recurringExpenses] =
    await Promise.all([
      getAllFromStore<Category>('categories', userId),
      getAllFromStore<Wallet>('wallets', userId),
      getAllFromStore<Transaction>('transactions', userId),
      getAllFromStore<Budget>('budgets', userId),
      getAllFromStore<Outing>('outings', userId),
      getAllFromStore<RecurringExpense>('recurring_expenses', userId),
    ]);

  return {
    categories,
    wallets,
    transactions,
    budgets,
    outings,
    recurringExpenses,
  };
}

/**
 * Clear all offline stores (e.g., on user logout).
 */
export async function clearAllOfflineData(): Promise<void> {
  if (!isIndexedDBAvailable()) return;
  const db = await openDatabase();
  const tx = db.transaction([...STORE_NAMES], 'readwrite');
  for (const storeName of STORE_NAMES) {
    tx.objectStore(storeName).clear();
  }
  await transactionDone(tx);
}
