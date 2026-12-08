import type { User } from '../../../types';
import { sealLocalSecret, unsealLocalSecret } from '../../security/keystore';
import { decryptVaultPayload, encryptVaultPayload } from '../../security/vault-crypto';
import type { CloudSyncConfig, StoredUser, SyncEntityType, VaultState } from './types';

const DB_NAME = 'masrofat_vault_v1';
const DB_VERSION = 1;
const STORE_NAME = 'vault_kv';
const VAULT_KEY = 'state';

export function createEmptyVault(): VaultState {
  return {
    currentUserId: null,
    syncServerUrl: '',
    syncConfig: { mode: 'off' },
    users: [],
    categories: [],
    wallets: [],
    transactions: [],
    budgets: [],
    outings: [],
    recurringExpenses: [],
    userCategoryRules: [],
    debts: [],
    savingsGoals: [],
    tasks: [],
    habits: [],
    projects: [],
    focusSessions: [],
    deletedRecords: [],
  };
}

function normalizeVaultState(raw: Partial<VaultState> | undefined | null): VaultState {
  if (!raw) return createEmptyVault();
  return {
    currentUserId: raw.currentUserId ?? null,
    syncServerUrl: raw.syncServerUrl ?? '',
    syncConfig: raw.syncConfig ?? { mode: 'off' },
    users: Array.isArray(raw.users) ? raw.users : [],
    categories: Array.isArray(raw.categories) ? raw.categories : [],
    wallets: Array.isArray(raw.wallets) ? raw.wallets : [],
    transactions: Array.isArray(raw.transactions) ? raw.transactions : [],
    budgets: Array.isArray(raw.budgets) ? raw.budgets : [],
    outings: Array.isArray(raw.outings) ? raw.outings : [],
    recurringExpenses: Array.isArray(raw.recurringExpenses) ? raw.recurringExpenses : [],
    userCategoryRules: Array.isArray(raw.userCategoryRules) ? raw.userCategoryRules : [],
    debts: Array.isArray(raw.debts) ? raw.debts : [],
    savingsGoals: Array.isArray(raw.savingsGoals) ? raw.savingsGoals : [],
    tasks: Array.isArray(raw.tasks) ? raw.tasks : [],
    habits: Array.isArray(raw.habits) ? raw.habits : [],
    projects: Array.isArray(raw.projects) ? raw.projects : [],
    focusSessions: Array.isArray(raw.focusSessions) ? raw.focusSessions : [],
    deletedRecords: Array.isArray(raw.deletedRecords) ? raw.deletedRecords : [],
  };
}

let memoryVault: VaultState | null = null;

function hasIndexedDB(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open vault IndexedDB'));
  });
}

export async function readVault(): Promise<VaultState> {
  if (!hasIndexedDB()) {
    if (!memoryVault) memoryVault = createEmptyVault();
    return memoryVault;
  }

  const db = await openVaultDb();
  const rawResult = await new Promise<unknown>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(VAULT_KEY);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to read vault'));
    tx.oncomplete = () => db.close();
  });

  let state: VaultState;
  let migrated = false;

  if (rawResult === undefined || rawResult === null) {
    state = createEmptyVault();
  } else {
    const decrypted = await decryptVaultPayload<Partial<VaultState>>(rawResult);
    state = normalizeVaultState(decrypted.data);
    migrated = decrypted.migrated;
  }

  if (state.syncConfig) {
    const [chainPhrase, deviceToken] = await Promise.all([
      unsealLocalSecret(state.syncConfig.chainPhrase),
      unsealLocalSecret(state.syncConfig.deviceToken),
    ]);
    state.syncConfig = {
      ...state.syncConfig,
      ...(chainPhrase !== undefined ? { chainPhrase } : { chainPhrase: undefined }),
      ...(deviceToken !== undefined ? { deviceToken } : { deviceToken: undefined }),
    };
  }

  if (migrated) {
    await writeVault(state);
  }

  return state;
}

export async function writeVault(state: VaultState): Promise<void> {
  if (!hasIndexedDB()) {
    memoryVault = state;
    return;
  }

  const sealedSyncConfig: CloudSyncConfig = {
    ...state.syncConfig,
    ...(state.syncConfig.chainPhrase
      ? { chainPhrase: await sealLocalSecret(state.syncConfig.chainPhrase) }
      : {}),
    ...(state.syncConfig.deviceToken
      ? { deviceToken: await sealLocalSecret(state.syncConfig.deviceToken) }
      : {}),
  };
  const toStore: VaultState = {
    ...state,
    syncConfig: sealedSyncConfig,
  };
  const encryptedPayload = await encryptVaultPayload(toStore);

  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(encryptedPayload, VAULT_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to write vault'));
    };
  });
}

export async function resetLocalVaultForTests(): Promise<void> {
  memoryVault = createEmptyVault();
  if (hasIndexedDB()) {
    await writeVault(createEmptyVault());
  }
}

export function getCrypto(): Crypto {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle) {
    return globalThis.crypto;
  }
  throw new Error('Web Crypto API is unavailable');
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function makeId(): string {
  return getCrypto().randomUUID();
}

export function toPublicUser(stored: StoredUser): User {
  const isGuest =
    Boolean(stored.isGuest) ||
    stored.email === 'guest@local' ||
    stored.email.endsWith('@guest.local');
  return {
    id: stored.id,
    name: stored.name,
    email: stored.email,
    currency: stored.currency,
    createdAt: stored.createdAt,
    ...(isGuest ? { isGuest: true } : {}),
  };
}

export function requireCurrentUser(vault: VaultState): StoredUser {
  if (!vault.currentUserId) {
    throw new Error('غير مصرح');
  }
  const user = vault.users.find((u) => u.id === vault.currentUserId);
  if (!user) {
    throw new Error('غير مصرح');
  }
  return user;
}

export function addTombstone(
  vault: VaultState,
  userId: string,
  entity: SyncEntityType,
  id: string,
  now: string
): void {
  const existing = vault.deletedRecords.find(
    (d) => d.userId === userId && d.entity === entity && d.id === id
  );
  if (existing) {
    if (now > existing.deletedAt) existing.deletedAt = now;
  } else {
    vault.deletedRecords.push({ userId, entity, id, deletedAt: now });
  }
}
