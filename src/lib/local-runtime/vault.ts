import { parseDarijaTransaction, normalizeArabic } from '../ai/darija-engine';
import { generateArabicInsights, type InsightsReport } from '../ai/insights-engine';
import { parseAndValidateImport } from '../offline/backup';
import { sealLocalSecret, unsealLocalSecret } from '../security/keystore';
import type {
  AIParseResult,
  BootstrapData,
  Budget,
  Category,
  CategoryType,
  DebtDirection,
  DebtItem,
  Outing,
  OutingStatus,
  RecurringExpense,
  RecurringFrequency,
  SavingsGoal,
  SplitParticipant,
  Transaction,
  TransactionSource,
  TransactionType,
  User,
  UserCategoryRule,
  Wallet,
  WalletType,
} from '../../types';

const DB_NAME = 'masrofat_vault_v1';
const DB_VERSION = 1;
const STORE_NAME = 'vault_kv';
const VAULT_KEY = 'state';

const DEFAULT_EXPENSE_CATEGORIES: Array<{ name: string; icon: string; color: string }> = [
  { name: 'مأكولات ومشروبات', icon: 'utensils', color: '#E07A5F' },
  { name: 'النقل والوقود', icon: 'car', color: '#3D5A80' },
  { name: 'الفواتير', icon: 'receipt', color: '#F2CC8F' },
  { name: 'التسوق', icon: 'shopping-bag', color: '#9B5DE5' },
  { name: 'الصحة', icon: 'heart-pulse', color: '#E63946' },
  { name: 'التعليم', icon: 'graduation-cap', color: '#457B9D' },
  { name: 'الخرجات والترفيه', icon: 'coffee', color: '#F4A261' },
  { name: 'الألعاب والاشتراكات', icon: 'gamepad-2', color: '#2A9D8F' },
  { name: 'المشتريات عبر الإنترنت', icon: 'globe', color: '#577590' },
  { name: 'أخرى', icon: 'tag', color: '#6D6875' },
];

const DEFAULT_INCOME_CATEGORIES: Array<{ name: string; icon: string; color: string }> = [
  { name: 'الراتب', icon: 'briefcase', color: '#2A9D8F' },
  { name: 'العمل الحر', icon: 'laptop', color: '#43AA8B' },
  { name: 'التجارة', icon: 'store', color: '#4D908E' },
  { name: 'هدايا', icon: 'gift', color: '#F9C74F' },
  { name: 'مصادر دخل أخرى', icon: 'coins', color: '#90BE6D' },
];

export type SyncEntityType =
  | 'category'
  | 'wallet'
  | 'transaction'
  | 'budget'
  | 'outing'
  | 'recurring'
  | 'rule'
  | 'debt'
  | 'goal';

export interface DeletedRecord {
  userId: string;
  entity: SyncEntityType;
  id: string;
  deletedAt: string;
}

export interface SyncRecord {
  entity: SyncEntityType;
  id: string;
  updatedAt: string;
  deleted?: boolean;
  data?: Record<string, unknown>;
}

export interface CloudSyncConfig {
  mode: 'off' | 'account' | 'chain';
  chainPhrase?: string;
  deviceToken?: string;
  accountEmail?: string;
  cursor?: string;
  lastPushAt?: string;
  lastSyncAt?: string;
}

interface StoredUser extends User {
  passwordHash: string;
}

interface VaultState {
  currentUserId: string | null;
  syncServerUrl: string;
  syncConfig: CloudSyncConfig;
  users: StoredUser[];
  categories: Category[];
  wallets: Wallet[];
  transactions: Transaction[];
  budgets: Budget[];
  outings: Outing[];
  recurringExpenses: RecurringExpense[];
  userCategoryRules: UserCategoryRule[];
  debts: DebtItem[];
  savingsGoals: SavingsGoal[];
  deletedRecords: DeletedRecord[];
}

function createEmptyVault(): VaultState {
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
    deletedRecords: [],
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

async function readVault(): Promise<VaultState> {
  if (!hasIndexedDB()) {
    if (!memoryVault) memoryVault = createEmptyVault();
    return memoryVault;
  }

  const db = await openVaultDb();
  const state = await new Promise<VaultState>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(VAULT_KEY);
    req.onsuccess = () => {
      const raw = req.result as Partial<VaultState> | undefined;
      if (!raw) {
        resolve(createEmptyVault());
      } else {
        resolve({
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
          deletedRecords: Array.isArray(raw.deletedRecords) ? raw.deletedRecords : [],
        });
      }
    };
    req.onerror = () => reject(req.error || new Error('Failed to read vault'));
    tx.oncomplete = () => db.close();
  });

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
  return state;
}

async function writeVault(state: VaultState): Promise<void> {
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

  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(toStore, VAULT_KEY);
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

function getCrypto(): Crypto {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle) {
    return globalThis.crypto;
  }
  throw new Error('Web Crypto API is unavailable');
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function makeId(): string {
  return getCrypto().randomUUID();
}

const PBKDF2_ITERATIONS = 100_000;

async function hashPasswordLocal(password: string): Promise<string> {
  const c = getCrypto();
  const salt = new Uint8Array(16);
  c.getRandomValues(salt);

  const enc = new TextEncoder();
  const keyMaterial = await c.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const derived = await c.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );

  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(derived))}`;
}

async function verifyPasswordLocal(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false;

  const iterations = Number(parts[1]);
  const salt = hexToBytes(parts[2]);
  const expected = hexToBytes(parts[3]);
  if (!Number.isFinite(iterations) || salt.length !== 16 || expected.length !== 32) {
    return false;
  }

  const c = getCrypto();
  const enc = new TextEncoder();
  const keyMaterial = await c.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const derived = new Uint8Array(
    await c.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: salt as BufferSource,
        iterations,
        hash: 'SHA-256',
      },
      keyMaterial,
      256
    )
  );

  if (derived.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < derived.length; i++) {
    diff |= derived[i] ^ expected[i];
  }
  return diff === 0;
}

function toPublicUser(stored: StoredUser): User {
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

function requireCurrentUser(vault: VaultState): StoredUser {
  if (!vault.currentUserId) {
    throw new Error('غير مصرح');
  }
  const user = vault.users.find((u) => u.id === vault.currentUserId);
  if (!user) {
    throw new Error('غير مصرح');
  }
  return user;
}

function seedDefaultsForUser(vault: VaultState, userId: string, now: string): void {
  for (const cat of DEFAULT_EXPENSE_CATEGORIES) {
    vault.categories.push({
      id: makeId(),
      userId,
      name: cat.name,
      type: 'expense',
      icon: cat.icon,
      color: cat.color,
      isDefault: true,
      createdAt: now,
    });
  }

  for (const cat of DEFAULT_INCOME_CATEGORIES) {
    vault.categories.push({
      id: makeId(),
      userId,
      name: cat.name,
      type: 'income',
      icon: cat.icon,
      color: cat.color,
      isDefault: true,
      createdAt: now,
    });
  }

  vault.wallets.push({
    id: makeId(),
    userId,
    name: 'الكاش',
    type: 'cash',
    initialBalance: 0,
    currency: 'DZD',
    color: '#2A9D8F',
    isDefault: true,
    createdAt: now,
  });
}

export async function localRegister(
  name: string,
  email: string,
  password: string,
  currency = 'DZD'
): Promise<User> {
  const trimmedName = name.trim();
  const normalizedEmail = email.trim().toLowerCase();

  if (!trimmedName) throw new Error('الاسم مطلوب');
  if (!normalizedEmail || !normalizedEmail.includes('@')) {
    throw new Error('البريد الإلكتروني غير صالح');
  }
  if (!password || password.length < 6) {
    throw new Error('كلمة المرور يجب أن تكون 6 أحرف على الأقل');
  }

  const vault = await readVault();
  if (vault.users.some((u) => u.email === normalizedEmail)) {
    throw new Error('البريد الإلكتروني مستخدم بالفعل');
  }

  const now = new Date().toISOString();
  const passwordHash = await hashPasswordLocal(password);
  const newUser: StoredUser = {
    id: makeId(),
    name: trimmedName,
    email: normalizedEmail,
    currency: currency || 'DZD',
    passwordHash,
    createdAt: now,
  };

  vault.users.push(newUser);
  seedDefaultsForUser(vault, newUser.id, now);
  vault.currentUserId = newUser.id;
  await writeVault(vault);

  return toPublicUser(newUser);
}

export async function localLogin(email: string, password: string): Promise<User> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || !password) {
    throw new Error('البريد الإلكتروني وكلمة المرور مطلوبان');
  }

  const vault = await readVault();
  const user = vault.users.find((u) => u.email === normalizedEmail);
  if (!user) {
    throw new Error('بيانات الدخول غير صحيحة');
  }
  if (!user.passwordHash) {
    throw new Error('هذا الحساب يستخدم تسجيل الدخول السحابي');
  }

  const ok = await verifyPasswordLocal(password, user.passwordHash);
  if (!ok) {
    throw new Error('بيانات الدخول غير صحيحة');
  }

  vault.currentUserId = user.id;
  await writeVault(vault);
  return toPublicUser(user);
}

export async function localLoginExternal(params: {
  email: string;
  name?: string;
  provider?: 'google' | 'cloud';
}): Promise<User> {
  const normalizedEmail = params.email.trim().toLowerCase();
  if (!normalizedEmail) {
    throw new Error('البريد الإلكتروني مطلوب');
  }

  const vault = await readVault();
  let user = vault.users.find((u) => u.email === normalizedEmail);
  if (!user) {
    const now = new Date().toISOString();
    user = {
      id: makeId(),
      name: (params.name || normalizedEmail.split('@')[0] || 'مستخدم').trim(),
      email: normalizedEmail,
      passwordHash: '',
      currency: 'DZD',
      createdAt: now,
    };
    vault.users.push(user);
    seedDefaultsForUser(vault, user.id, now);
  }
  vault.currentUserId = user.id;
  await writeVault(vault);
  return toPublicUser(user);
}

export async function localLoginAsGuest(): Promise<User> {
  const vault = await readVault();
  let guest = vault.users.find((u) => u.isGuest || u.email === 'guest@local');
  if (!guest) {
    const now = new Date().toISOString();
    guest = {
      id: makeId(),
      name: 'ضيف',
      email: 'guest@local',
      passwordHash: '',
      currency: 'DZD',
      createdAt: now,
      isGuest: true,
    };
    vault.users.push(guest);
    seedDefaultsForUser(vault, guest.id, now);
  }
  vault.currentUserId = guest.id;
  await writeVault(vault);
  return toPublicUser(guest);
}

export async function localUpgradeGuestToAccount(params: {
  email: string;
  name?: string;
}): Promise<User> {
  const normalizedEmail = params.email.trim().toLowerCase();
  if (!normalizedEmail) {
    throw new Error('البريد الإلكتروني مطلوب');
  }
  const vault = await readVault();
  const current = vault.users.find((u) => u.id === vault.currentUserId);
  if (
    current &&
    (current.isGuest || current.email === 'guest@local' || current.email.endsWith('@guest.local'))
  ) {
    current.email = normalizedEmail;
    if (params.name && params.name.trim()) {
      current.name = params.name.trim();
    }
    current.isGuest = false;
    await writeVault(vault);
    return toPublicUser(current);
  }
  return localLoginExternal({ email: normalizedEmail, name: params.name, provider: 'cloud' });
}

export async function localGetCurrentUser(): Promise<User | null> {
  const vault = await readVault();
  if (!vault.currentUserId) return null;
  const user = vault.users.find((u) => u.id === vault.currentUserId);
  return user ? toPublicUser(user) : null;
}

export async function localLogout(): Promise<void> {
  const vault = await readVault();
  vault.currentUserId = null;
  await writeVault(vault);
}

function computeBootstrap(vault: VaultState, user: StoredUser): BootstrapData {
  const userId = user.id;
  const userCategories = vault.categories.filter((c) => c.userId === userId);
  const userWallets = vault.wallets
    .filter((w) => w.userId === userId)
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.createdAt.localeCompare(b.createdAt));

  const userTransactions = vault.transactions
    .filter((t) => t.userId === userId)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

  const deltas = new Map<string, number>();
  for (const tx of userTransactions) {
    if (tx.type === 'income') {
      deltas.set(tx.walletId, (deltas.get(tx.walletId) ?? 0) + tx.amount);
    } else if (tx.type === 'expense') {
      deltas.set(tx.walletId, (deltas.get(tx.walletId) ?? 0) - tx.amount);
    } else if (tx.type === 'transfer') {
      deltas.set(tx.walletId, (deltas.get(tx.walletId) ?? 0) - tx.amount);
      if (tx.toWalletId) {
        deltas.set(tx.toWalletId, (deltas.get(tx.toWalletId) ?? 0) + tx.amount);
      }
    }
  }

  const walletsWithBalances: Wallet[] = userWallets.map((w) => ({
    ...w,
    computedBalance: w.initialBalance + (deltas.get(w.id) ?? 0),
  }));

  const userOutings = vault.outings
    .filter((o) => o.userId === userId)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

  const outingSpentMap = new Map<string, number>();
  const outingIncludeMap = new Map<string, boolean>();
  for (const o of userOutings) {
    outingIncludeMap.set(o.id, o.includeInMonthlyBudget);
  }

  for (const tx of userTransactions) {
    if (tx.type === 'expense' && tx.outingId) {
      outingSpentMap.set(tx.outingId, (outingSpentMap.get(tx.outingId) ?? 0) + tx.amount);
    }
  }

  const outingsWithStats: Outing[] = userOutings.map((o) => {
    const spent = outingSpentMap.get(o.id) ?? 0;
    return {
      ...o,
      spent,
      remaining: o.budgetAmount - spent,
    };
  });

  const overallByMonth = new Map<string, number>();
  const categoryByMonth = new Map<string, number>();

  for (const tx of userTransactions) {
    if (tx.type !== 'expense') continue;
    if (tx.outingId && outingIncludeMap.get(tx.outingId) === false) continue;

    const month = tx.date.slice(0, 7);
    overallByMonth.set(month, (overallByMonth.get(month) ?? 0) + tx.amount);
    if (tx.categoryId) {
      const key = `${month}:${tx.categoryId}`;
      categoryByMonth.set(key, (categoryByMonth.get(key) ?? 0) + tx.amount);
    }
  }

  const budgetsWithStats: Budget[] = vault.budgets
    .filter((b) => b.userId === userId)
    .sort((a, b) => b.month.localeCompare(a.month) || a.createdAt.localeCompare(b.createdAt))
    .map((b) => {
      const spent = b.categoryId
        ? categoryByMonth.get(`${b.month}:${b.categoryId}`) ?? 0
        : overallByMonth.get(b.month) ?? 0;
      return {
        ...b,
        spent,
        remaining: b.amount - spent,
      };
    });

  const userRecurring = vault.recurringExpenses.filter((r) => r.userId === userId);
  const catNameMap = new Map(userCategories.map((c) => [c.id, c.name]));
  const userRules: UserCategoryRule[] = vault.userCategoryRules
    .filter((r) => r.userId === userId)
    .sort((a, b) => b.hitCount - a.hitCount || b.updatedAt.localeCompare(a.updatedAt))
    .map((r) => ({
      ...r,
      categoryName: catNameMap.get(r.categoryId) || r.categoryName,
    }));

  const userDebts = vault.debts
    .filter((d) => d.userId === userId)
    .sort((a, b) => a.status.localeCompare(b.status) || b.updatedAt.localeCompare(a.updatedAt));
  const userGoals = vault.savingsGoals
    .filter((g) => g.userId === userId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  return {
    user: toPublicUser(user),
    categories: userCategories,
    wallets: walletsWithBalances,
    transactions: userTransactions,
    budgets: budgetsWithStats,
    outings: outingsWithStats,
    recurringExpenses: userRecurring,
    userCategoryRules: userRules,
    debts: userDebts,
    savingsGoals: userGoals,
  };
}

export async function localGetBootstrap(): Promise<BootstrapData | null> {
  const vault = await readVault();
  if (!vault.currentUserId) return null;
  const user = vault.users.find((u) => u.id === vault.currentUserId);
  if (!user) return null;
  return computeBootstrap(vault, user);
}

export interface LocalTransactionInput {
  type: TransactionType;
  amount: number;
  description: string;
  categoryId: string | null;
  walletId: string;
  toWalletId: string | null;
  outingId?: string | null;
  date: string;
  notes?: string | null;
  source?: TransactionSource;
}

export async function localLearnCategoryRule(
  keyword: string,
  categoryId: string,
  type: CategoryType
): Promise<UserCategoryRule> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const normKeyword = normalizeArabic(keyword).trim().toLowerCase();
  if (!normKeyword) throw new Error('الكلمة المفتاحية مطلوبة');

  const now = new Date().toISOString();
  const existing = vault.userCategoryRules.find(
    (r) => r.userId === user.id && r.keyword === normKeyword && r.type === type
  );
  const cat = vault.categories.find((c) => c.id === categoryId && c.userId === user.id);

  if (existing) {
    existing.categoryId = categoryId;
    existing.categoryName = cat?.name;
    existing.hitCount += 1;
    existing.updatedAt = now;
    await writeVault(vault);
    return { ...existing };
  }

  const rule: UserCategoryRule = {
    id: makeId(),
    userId: user.id,
    keyword: normKeyword,
    categoryId,
    categoryName: cat?.name,
    type,
    hitCount: 1,
    createdAt: now,
    updatedAt: now,
  };
  vault.userCategoryRules.push(rule);
  await writeVault(vault);
  return { ...rule };
}

export async function localSaveTransactions(
  items: LocalTransactionInput[],
  learnedCorrections: Array<{ keyword: string; categoryId: string; type: CategoryType }> = []
): Promise<Transaction[]> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const now = new Date().toISOString();
  const created: Transaction[] = [];

  for (const item of items) {
    if (!Number.isFinite(item.amount) || item.amount <= 0) {
      throw new Error('المبلغ يجب أن يكون أكبر من الصفر');
    }
    if (!item.walletId) {
      throw new Error('المحفظة مطلوبة');
    }
    if (item.type === 'transfer' && !item.toWalletId) {
      throw new Error('المحفظة المستقبلة مطلوبة للتحويل');
    }

    const tx: Transaction = {
      id: makeId(),
      userId: user.id,
      type: item.type,
      amount: Number(item.amount),
      description: (item.description || '').trim() || 'معاملة',
      categoryId: item.type === 'transfer' ? null : item.categoryId ?? null,
      walletId: item.walletId,
      toWalletId: item.type === 'transfer' ? item.toWalletId ?? null : null,
      outingId: item.outingId ?? null,
      date: item.date || now.slice(0, 10),
      notes: item.notes ?? null,
      source: item.source || 'manual',
      createdAt: now,
      updatedAt: now,
    };
    vault.transactions.push(tx);
    created.push(tx);
  }

  for (const correction of learnedCorrections) {
    const normKeyword = normalizeArabic(correction.keyword).trim().toLowerCase();
    if (!normKeyword) continue;
    const cat = vault.categories.find(
      (c) => c.id === correction.categoryId && c.userId === user.id
    );
    const existing = vault.userCategoryRules.find(
      (r) => r.userId === user.id && r.keyword === normKeyword && r.type === correction.type
    );
    if (existing) {
      existing.categoryId = correction.categoryId;
      existing.categoryName = cat?.name;
      existing.hitCount += 1;
      existing.updatedAt = now;
    } else {
      vault.userCategoryRules.push({
        id: makeId(),
        userId: user.id,
        keyword: normKeyword,
        categoryId: correction.categoryId,
        categoryName: cat?.name,
        type: correction.type,
        hitCount: 1,
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  await writeVault(vault);
  return created;
}

export async function localUpdateTransaction(
  id: string,
  payload: Partial<{
    type: TransactionType;
    amount: number;
    description: string;
    categoryId: string | null;
    walletId: string;
    toWalletId: string | null;
    outingId: string | null;
    date: string;
    notes: string | null;
  }>
): Promise<Transaction> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const tx = vault.transactions.find((t) => t.id === id && t.userId === user.id);
  if (!tx) throw new Error('المعاملة غير موجودة');

  if (payload.amount !== undefined && (!Number.isFinite(payload.amount) || payload.amount <= 0)) {
    throw new Error('المبلغ يجب أن يكون أكبر من الصفر');
  }

  Object.assign(tx, {
    ...payload,
    updatedAt: new Date().toISOString(),
  });
  await writeVault(vault);
  return { ...tx };
}

function addTombstone(vault: VaultState, userId: string, entity: SyncEntityType, id: string, now: string): void {
  const existing = vault.deletedRecords.find(
    (d) => d.userId === userId && d.entity === entity && d.id === id
  );
  if (existing) {
    if (now > existing.deletedAt) existing.deletedAt = now;
  } else {
    vault.deletedRecords.push({ userId, entity, id, deletedAt: now });
  }
}

export async function localDeleteTransaction(id: string): Promise<void> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const exists = vault.transactions.some((t) => t.id === id && t.userId === user.id);
  if (exists) {
    vault.transactions = vault.transactions.filter((t) => !(t.id === id && t.userId === user.id));
    addTombstone(vault, user.id, 'transaction', id, new Date().toISOString());
    await writeVault(vault);
  }
}

export async function localCreateOuting(payload: {
  name: string;
  budgetAmount: number;
  date: string;
  includeInMonthlyBudget: boolean;
  notes: string | null;
}): Promise<Outing> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const now = new Date().toISOString();

  const outing: Outing = {
    id: makeId(),
    userId: user.id,
    name: payload.name.trim(),
    budgetAmount: Number(payload.budgetAmount) || 0,
    date: payload.date || now.slice(0, 10),
    includeInMonthlyBudget: Boolean(payload.includeInMonthlyBudget),
    status: 'active',
    notes: payload.notes ?? null,
    createdAt: now,
    updatedAt: now,
  };
  vault.outings.push(outing);
  await writeVault(vault);
  return { ...outing, spent: 0, remaining: outing.budgetAmount };
}

export async function localUpdateOuting(
  id: string,
  payload: Partial<{
    name: string;
    budgetAmount: number;
    date: string;
    includeInMonthlyBudget: boolean;
    status: OutingStatus;
    notes: string | null;
    splitParticipants: SplitParticipant[];
  }>
): Promise<Outing> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const outing = vault.outings.find((o) => o.id === id && o.userId === user.id);
  if (!outing) throw new Error('الخرجة غير موجودة');

  Object.assign(outing, {
    ...payload,
    updatedAt: new Date().toISOString(),
  });
  await writeVault(vault);
  return { ...outing };
}

export async function localDeleteOuting(id: string): Promise<void> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const now = new Date().toISOString();
  const exists = vault.outings.some((o) => o.id === id && o.userId === user.id);
  if (!exists) return;
  vault.outings = vault.outings.filter((o) => !(o.id === id && o.userId === user.id));
  addTombstone(vault, user.id, 'outing', id, now);
  for (const tx of vault.transactions) {
    if (tx.userId === user.id && tx.outingId === id) {
      tx.outingId = null;
      tx.updatedAt = now;
    }
  }
  await writeVault(vault);
}

export async function localSaveBudget(payload: {
  month: string;
  categoryId: string | null;
  amount: number;
}): Promise<Budget> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const now = new Date().toISOString();
  const catId = payload.categoryId || null;

  const existing = vault.budgets.find(
    (b) => b.userId === user.id && b.month === payload.month && (b.categoryId || null) === catId
  );

  if (existing) {
    existing.amount = Number(payload.amount);
    existing.updatedAt = now;
    await writeVault(vault);
    return { ...existing };
  }

  const budget: Budget = {
    id: makeId(),
    userId: user.id,
    month: payload.month,
    categoryId: catId,
    amount: Number(payload.amount),
    createdAt: now,
    updatedAt: now,
  };
  vault.budgets.push(budget);
  await writeVault(vault);
  return { ...budget };
}

export async function localCreateRecurring(payload: {
  name: string;
  amount: number;
  type: 'expense' | 'income';
  categoryId: string | null;
  walletId: string;
  frequency: RecurringFrequency;
  nextDueDate: string;
}): Promise<RecurringExpense> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const now = new Date().toISOString();

  const item: RecurringExpense = {
    id: makeId(),
    userId: user.id,
    name: payload.name.trim(),
    amount: Number(payload.amount),
    type: payload.type,
    categoryId: payload.categoryId || null,
    walletId: payload.walletId,
    frequency: payload.frequency,
    nextDueDate: payload.nextDueDate,
    isActive: true,
    lastProcessedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  vault.recurringExpenses.push(item);
  await writeVault(vault);
  return { ...item };
}

export async function localToggleRecurring(id: string, isActive: boolean): Promise<RecurringExpense> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const item = vault.recurringExpenses.find((r) => r.id === id && r.userId === user.id);
  if (!item) throw new Error('المعاملة المتكررة غير موجودة');
  item.isActive = isActive;
  item.updatedAt = new Date().toISOString();
  await writeVault(vault);
  return { ...item };
}

export async function localDeleteRecurring(id: string): Promise<void> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const exists = vault.recurringExpenses.some((r) => r.id === id && r.userId === user.id);
  if (!exists) return;
  vault.recurringExpenses = vault.recurringExpenses.filter(
    (r) => !(r.id === id && r.userId === user.id)
  );
  addTombstone(vault, user.id, 'recurring', id, new Date().toISOString());
  await writeVault(vault);
}

function advanceDate(dateIso: string, frequency: RecurringFrequency): string {
  const d = new Date(`${dateIso}T00:00:00Z`);
  if (frequency === 'daily') d.setUTCDate(d.getUTCDate() + 1);
  else if (frequency === 'weekly') d.setUTCDate(d.getUTCDate() + 7);
  else if (frequency === 'monthly') d.setUTCMonth(d.getUTCMonth() + 1);
  else if (frequency === 'yearly') d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

export async function localProcessDueRecurring(): Promise<number> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  let processedCount = 0;

  for (const rec of vault.recurringExpenses) {
    if (rec.userId !== user.id || !rec.isActive) continue;

    while (rec.nextDueDate <= today) {
      vault.transactions.push({
        id: makeId(),
        userId: user.id,
        type: rec.type,
        amount: rec.amount,
        description: rec.name,
        categoryId: rec.categoryId,
        walletId: rec.walletId,
        toWalletId: null,
        outingId: null,
        date: rec.nextDueDate,
        notes: 'عملية متكررة تلقائية',
        source: 'recurring',
        createdAt: now,
        updatedAt: now,
      });
      rec.nextDueDate = advanceDate(rec.nextDueDate, rec.frequency);
      rec.lastProcessedAt = now;
      rec.updatedAt = now;
      processedCount += 1;
    }
  }

  if (processedCount > 0) {
    await writeVault(vault);
  }
  return processedCount;
}

export async function localCreateWallet(payload: {
  name: string;
  type: WalletType;
  initialBalance: number;
  currency?: string;
}): Promise<Wallet> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const now = new Date().toISOString();

  const wallet: Wallet = {
    id: makeId(),
    userId: user.id,
    name: payload.name.trim(),
    type: payload.type,
    initialBalance: Number(payload.initialBalance) || 0,
    currency: (payload.currency || user.currency || 'DZD').toUpperCase(),
    color: '#2A9D8F',
    isDefault: false,
    createdAt: now,
  };
  vault.wallets.push(wallet);
  await writeVault(vault);
  return { ...wallet, computedBalance: wallet.initialBalance };
}

export async function localCreateDebt(payload: {
  personName: string;
  direction: DebtDirection;
  totalAmount: number;
  dueDate?: string | null;
  walletId?: string | null;
  notes?: string | null;
}): Promise<DebtItem> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const now = new Date().toISOString();
  const total = Number(payload.totalAmount);
  if (!payload.personName.trim() || !Number.isFinite(total) || total <= 0) {
    throw new Error('اسم الشخص والمبلغ الصحيح مطلوبان');
  }

  const debt: DebtItem = {
    id: makeId(),
    userId: user.id,
    personName: payload.personName.trim(),
    direction: payload.direction,
    totalAmount: total,
    paidAmount: 0,
    dueDate: payload.dueDate || null,
    walletId: payload.walletId || null,
    notes: payload.notes?.trim() || null,
    status: 'open',
    createdAt: now,
    updatedAt: now,
  };
  vault.debts.push(debt);
  await writeVault(vault);
  return { ...debt };
}

export async function localRecordDebtPayment(
  id: string,
  amount: number,
  walletId?: string | null
): Promise<DebtItem> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const debt = vault.debts.find((d) => d.id === id && d.userId === user.id);
  if (!debt) throw new Error('سجل الدين غير موجود');

  const remaining = Math.max(0, debt.totalAmount - debt.paidAmount);
  const pay = Math.min(remaining, Number(amount) || 0);
  if (!Number.isFinite(pay) || pay <= 0) {
    throw new Error('أدخل مبلغ تسديد صحيحاً');
  }

  const now = new Date().toISOString();
  debt.paidAmount = Math.min(debt.totalAmount, debt.paidAmount + pay);
  debt.status = debt.paidAmount >= debt.totalAmount ? 'settled' : 'open';
  debt.updatedAt = now;

  if (walletId) {
    const wallet = vault.wallets.find((w) => w.id === walletId && w.userId === user.id);
    if (wallet) {
      vault.transactions.push({
        id: makeId(),
        userId: user.id,
        type: debt.direction === 'owed_to_me' ? 'income' : 'expense',
        amount: pay,
        description:
          debt.direction === 'owed_to_me'
            ? `استرجاع دين من ${debt.personName}`
            : `تسديد كريدي لـ ${debt.personName}`,
        categoryId: null,
        walletId: wallet.id,
        toWalletId: null,
        outingId: null,
        date: now.slice(0, 10),
        notes: debt.notes,
        source: 'manual',
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  await writeVault(vault);
  return { ...debt };
}

export async function localDeleteDebt(id: string): Promise<void> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const exists = vault.debts.some((d) => d.id === id && d.userId === user.id);
  if (!exists) return;
  vault.debts = vault.debts.filter((d) => !(d.id === id && d.userId === user.id));
  addTombstone(vault, user.id, 'debt', id, new Date().toISOString());
  await writeVault(vault);
}

export async function localCreateSavingsGoal(payload: {
  name: string;
  targetAmount: number;
  savedAmount?: number;
  targetDate?: string | null;
  walletId?: string | null;
  color?: string;
}): Promise<SavingsGoal> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const now = new Date().toISOString();
  const target = Number(payload.targetAmount);
  if (!payload.name.trim() || !Number.isFinite(target) || target <= 0) {
    throw new Error('اسم الهدف والمبلغ المستهدف مطلوبان');
  }

  const goal: SavingsGoal = {
    id: makeId(),
    userId: user.id,
    name: payload.name.trim(),
    targetAmount: target,
    savedAmount: Math.max(0, Number(payload.savedAmount) || 0),
    targetDate: payload.targetDate || null,
    walletId: payload.walletId || null,
    color: payload.color || '#15803d',
    createdAt: now,
    updatedAt: now,
  };
  vault.savingsGoals.push(goal);
  await writeVault(vault);
  return { ...goal };
}

export async function localContributeSavingsGoal(
  id: string,
  deltaAmount: number,
  walletId?: string | null
): Promise<SavingsGoal> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const goal = vault.savingsGoals.find((g) => g.id === id && g.userId === user.id);
  if (!goal) throw new Error('هدف الادخار غير موجود');

  const delta = Number(deltaAmount);
  if (!Number.isFinite(delta) || delta === 0) {
    throw new Error('أدخل مبلغاً صحيحاً');
  }

  const now = new Date().toISOString();
  goal.savedAmount = Math.max(0, goal.savedAmount + delta);
  goal.updatedAt = now;

  if (walletId) {
    const wallet = vault.wallets.find((w) => w.id === walletId && w.userId === user.id);
    if (wallet) {
      vault.transactions.push({
        id: makeId(),
        userId: user.id,
        type: delta > 0 ? 'expense' : 'income',
        amount: Math.abs(delta),
        description: delta > 0 ? `إيداع في حصالة: ${goal.name}` : `سحب من حصالة: ${goal.name}`,
        categoryId: null,
        walletId: wallet.id,
        toWalletId: null,
        outingId: null,
        date: now.slice(0, 10),
        notes: null,
        source: 'manual',
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  await writeVault(vault);
  return { ...goal };
}

export async function localDeleteSavingsGoal(id: string): Promise<void> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const exists = vault.savingsGoals.some((g) => g.id === id && g.userId === user.id);
  if (!exists) return;
  vault.savingsGoals = vault.savingsGoals.filter((g) => !(g.id === id && g.userId === user.id));
  addTombstone(vault, user.id, 'goal', id, new Date().toISOString());
  await writeVault(vault);
}

export async function localDeleteWallet(id: string): Promise<void> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const target = vault.wallets.find((w) => w.id === id && w.userId === user.id);
  if (!target) return;
  if (target.isDefault) {
    throw new Error('لا يمكن حذف المحفظة الافتراضية');
  }
  vault.wallets = vault.wallets.filter((w) => !(w.id === id && w.userId === user.id));
  addTombstone(vault, user.id, 'wallet', id, new Date().toISOString());
  await writeVault(vault);
}

export async function localCreateCategory(payload: {
  name: string;
  type: CategoryType;
  color: string;
}): Promise<Category> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const now = new Date().toISOString();

  const category: Category = {
    id: makeId(),
    userId: user.id,
    name: payload.name.trim(),
    type: payload.type,
    icon: 'tag',
    color: payload.color || '#15803d',
    isDefault: false,
    createdAt: now,
  };
  vault.categories.push(category);
  await writeVault(vault);
  return { ...category };
}

export async function localDeleteCategory(id: string): Promise<void> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const target = vault.categories.find((c) => c.id === id && c.userId === user.id);
  if (!target || target.isDefault) return;
  const now = new Date().toISOString();
  vault.categories = vault.categories.filter((c) => !(c.id === id && c.userId === user.id));
  addTombstone(vault, user.id, 'category', id, now);
  for (const tx of vault.transactions) {
    if (tx.userId === user.id && tx.categoryId === id) {
      tx.categoryId = null;
      tx.updatedAt = now;
    }
  }
  await writeVault(vault);
}

export async function localImportBackup(rawText: string, format: 'json' | 'csv'): Promise<void> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const result = parseAndValidateImport(rawText, format);
  if (!result.valid || !result.data) {
    throw new Error(result.errors[0] || 'ملف غير صالح');
  }

  const now = new Date().toISOString();
  const userWallets = vault.wallets.filter((w) => w.userId === user.id);
  const userCategories = vault.categories.filter((c) => c.userId === user.id);
  const defaultWallet = userWallets.find((w) => w.isDefault) || userWallets[0];

  for (const row of result.data.transactions) {
    const cat =
      userCategories.find((c) => c.name === row.categoryName) ||
      userCategories.find((c) => c.id === row.categoryId);
    const wal =
      userWallets.find((w) => w.name === row.walletName) ||
      userWallets.find((w) => w.id === row.walletId) ||
      defaultWallet;

    if (!wal) continue;
    vault.transactions.push({
      id: makeId(),
      userId: user.id,
      type: row.type,
      amount: row.amount,
      description: row.description,
      categoryId: row.type === 'transfer' ? null : cat?.id ?? null,
      walletId: wal.id,
      toWalletId: row.type === 'transfer' ? row.toWalletId ?? null : null,
      outingId: row.outingId ?? null,
      date: row.date,
      notes: row.notes ?? null,
      source: row.source || 'import',
      createdAt: now,
      updatedAt: now,
    });
  }

  await writeVault(vault);
}

export async function localParseDarija(text: string, date?: string): Promise<AIParseResult> {
  const vault = await readVault();
  const user = vault.currentUserId
    ? vault.users.find((u) => u.id === vault.currentUserId)
    : null;

  const userCategories = user ? vault.categories.filter((c) => c.userId === user.id) : [];
  const userWallets = user ? vault.wallets.filter((w) => w.userId === user.id) : [];
  const userRules = user ? vault.userCategoryRules.filter((r) => r.userId === user.id) : [];
  const defaultWallet = userWallets.find((w) => w.isDefault) || userWallets[0];

  const catNameMap = new Map(userCategories.map((c) => [c.id, c.name]));

  const parsed = parseDarijaTransaction(text, {
    userRules: userRules.map((r) => ({
      keyword: r.keyword,
      categoryName: catNameMap.get(r.categoryId) || r.categoryName || '',
      type: r.type,
    })),
    knownWallets: userWallets.map((w) => w.name),
    knownCategories: userCategories.map((c) => c.name),
  });

  const defaultDate = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : new Date().toISOString().slice(0, 10);

  const findCategoryId = (name: string | null, type: string): string | null => {
    if (!name) return null;
    const normTarget = normalizeArabic(name).toLowerCase();
    const exact = userCategories.find(
      (c) => normalizeArabic(c.name).toLowerCase() === normTarget && (type === 'transfer' || c.type === type)
    );
    if (exact) return exact.id;
    const anyType = userCategories.find((c) => normalizeArabic(c.name).toLowerCase() === normTarget);
    return anyType ? anyType.id : null;
  };

  const findWalletId = (name: string | null | undefined): string | null => {
    if (!name) return defaultWallet?.id ?? null;
    const normTarget = normalizeArabic(name).toLowerCase();
    const match = userWallets.find((w) => normalizeArabic(w.name).toLowerCase() === normTarget);
    return match ? match.id : defaultWallet?.id ?? null;
  };

  return {
    items: parsed.items.map((item) => ({
      type: item.type,
      amount: item.amount,
      description: item.description,
      categoryName: item.categoryName,
      categoryId: item.type === 'transfer' ? null : findCategoryId(item.categoryName, item.type),
      walletName: item.walletName || defaultWallet?.name || 'الكاش',
      walletId:
        item.type === 'transfer'
          ? findWalletId(item.fromWalletName)
          : findWalletId(item.walletName),
      fromWalletName: item.fromWalletName || null,
      fromWalletId: item.type === 'transfer' ? findWalletId(item.fromWalletName) : null,
      toWalletName: item.toWalletName || null,
      toWalletId: item.type === 'transfer' ? findWalletId(item.toWalletName) : null,
      date: defaultDate,
      confidence: item.confidence,
    })),
    needsClarification: parsed.needsClarification,
    clarificationQuestion: parsed.clarificationQuestion,
    clarificationOptions: parsed.clarificationOptions?.map((o) => o.label),
    provider: 'local-darija',
    rawInput: text,
  };
}

export async function localGenerateInsights(month?: string): Promise<InsightsReport> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const targetMonth = month || new Date().toISOString().slice(0, 7);

  const userCategories = vault.categories.filter((c) => c.userId === user.id);
  const catMap = new Map(userCategories.map((c) => [c.id, c.name]));

  const txs = vault.transactions
    .filter((t) => t.userId === user.id)
    .map((t) => ({
      type: t.type,
      amount: t.amount,
      categoryName: t.categoryId ? catMap.get(t.categoryId) || 'أخرى' : 'أخرى',
      description: t.description,
      date: t.date,
    }));

  const budgets = vault.budgets
    .filter((b) => b.userId === user.id && b.month === targetMonth)
    .map((b) => ({
      amount: b.amount,
      categoryName: b.categoryId ? catMap.get(b.categoryId) || null : null,
    }));

  return generateArabicInsights(txs, budgets, targetMonth);
}

export async function localGetSyncServerUrl(): Promise<string> {
  const vault = await readVault();
  return vault.syncServerUrl || '';
}

export async function localSetSyncServerUrl(url: string): Promise<void> {
  const vault = await readVault();
  vault.syncServerUrl = url.trim();
  await writeVault(vault);
}

export async function localGetSyncConfig(): Promise<CloudSyncConfig> {
  const vault = await readVault();
  return { ...(vault.syncConfig || { mode: 'off' }) };
}

export async function localSetSyncConfig(patch: Partial<CloudSyncConfig>): Promise<CloudSyncConfig> {
  const vault = await readVault();
  vault.syncConfig = {
    ...(vault.syncConfig || { mode: 'off' }),
    ...patch,
  };
  await writeVault(vault);
  return { ...vault.syncConfig };
}

function stripUserId<T extends { userId?: string }>(obj: T): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...obj };
  delete copy.userId;
  return copy;
}

export async function localExportSyncRecords(sinceIso: string | null): Promise<SyncRecord[]> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const out: SyncRecord[] = [];
  const after = sinceIso || '';

  const pushIfNewer = (
    entity: SyncEntityType,
    item: { id: string; userId: string; createdAt?: string; updatedAt?: string }
  ) => {
    if (item.userId !== user.id) return;
    const updatedAt = item.updatedAt || item.createdAt || '';
    if (!after || updatedAt > after) {
      out.push({
        entity,
        id: item.id,
        updatedAt,
        data: stripUserId(item),
      });
    }
  };

  for (const c of vault.categories) pushIfNewer('category', c as Category & { updatedAt?: string });
  for (const w of vault.wallets) pushIfNewer('wallet', w as Wallet & { updatedAt?: string });
  for (const t of vault.transactions) pushIfNewer('transaction', t);
  for (const b of vault.budgets) pushIfNewer('budget', b);
  for (const o of vault.outings) pushIfNewer('outing', o);
  for (const r of vault.recurringExpenses) pushIfNewer('recurring', r);
  for (const u of vault.userCategoryRules) pushIfNewer('rule', u);
  for (const d of vault.debts) pushIfNewer('debt', d);
  for (const g of vault.savingsGoals) pushIfNewer('goal', g);

  for (const d of vault.deletedRecords) {
    if (d.userId !== user.id) continue;
    if (!after || d.deletedAt > after) {
      out.push({
        entity: d.entity,
        id: d.id,
        updatedAt: d.deletedAt,
        deleted: true,
      });
    }
  }

  return out;
}

function dedupeUserEntities(vault: VaultState, userId: string, now: string): void {
  // 1. Dedupe default categories by (type, name) keeping lexicographically smallest id
  const catRemap = new Map<string, string>();
  const defaultCatsByKey = new Map<string, Category[]>();
  for (const c of vault.categories) {
    if (c.userId !== userId || !c.isDefault) continue;
    const key = `${c.type}:${c.name}`;
    const list = defaultCatsByKey.get(key) || [];
    list.push(c);
    defaultCatsByKey.set(key, list);
  }
  for (const list of defaultCatsByKey.values()) {
    if (list.length <= 1) continue;
    list.sort((a, b) => (a.id < b.id ? -1 : 1));
    const keeper = list[0];
    for (let i = 1; i < list.length; i++) {
      catRemap.set(list[i].id, keeper.id);
      addTombstone(vault, userId, 'category', list[i].id, now);
    }
  }
  if (catRemap.size > 0) {
    vault.categories = vault.categories.filter((c) => !catRemap.has(c.id));
    for (const tx of vault.transactions) {
      if (tx.userId === userId && tx.categoryId && catRemap.has(tx.categoryId)) {
        tx.categoryId = catRemap.get(tx.categoryId)!;
      }
    }
    for (const b of vault.budgets) {
      if (b.userId === userId && b.categoryId && catRemap.has(b.categoryId)) {
        b.categoryId = catRemap.get(b.categoryId)!;
      }
    }
    for (const r of vault.recurringExpenses) {
      if (r.userId === userId && r.categoryId && catRemap.has(r.categoryId)) {
        r.categoryId = catRemap.get(r.categoryId)!;
      }
    }
    for (const rule of vault.userCategoryRules) {
      if (rule.userId === userId && catRemap.has(rule.categoryId)) {
        rule.categoryId = catRemap.get(rule.categoryId)!;
      }
    }
  }

  // 2. Dedupe default wallets by name keeping lexicographically smallest id
  const walRemap = new Map<string, string>();
  const defaultWalsByName = new Map<string, Wallet[]>();
  for (const w of vault.wallets) {
    if (w.userId !== userId || !w.isDefault) continue;
    const list = defaultWalsByName.get(w.name) || [];
    list.push(w);
    defaultWalsByName.set(w.name, list);
  }
  for (const list of defaultWalsByName.values()) {
    if (list.length <= 1) continue;
    list.sort((a, b) => (a.id < b.id ? -1 : 1));
    const keeper = list[0];
    for (let i = 1; i < list.length; i++) {
      walRemap.set(list[i].id, keeper.id);
      addTombstone(vault, userId, 'wallet', list[i].id, now);
    }
  }
  if (walRemap.size > 0) {
    vault.wallets = vault.wallets.filter((w) => !walRemap.has(w.id));
    for (const tx of vault.transactions) {
      if (tx.userId !== userId) continue;
      if (walRemap.has(tx.walletId)) tx.walletId = walRemap.get(tx.walletId)!;
      if (tx.toWalletId && walRemap.has(tx.toWalletId)) tx.toWalletId = walRemap.get(tx.toWalletId)!;
    }
    for (const r of vault.recurringExpenses) {
      if (r.userId === userId && walRemap.has(r.walletId)) {
        r.walletId = walRemap.get(r.walletId)!;
      }
    }
  }

  // 3. Dedupe rules by (keyword, type) keeping smallest id with max hitCount
  const ruleGroups = new Map<string, UserCategoryRule[]>();
  for (const r of vault.userCategoryRules) {
    if (r.userId !== userId) continue;
    const key = `${r.type}:${r.keyword}`;
    const list = ruleGroups.get(key) || [];
    list.push(r);
    ruleGroups.set(key, list);
  }
  const droppedRules = new Set<string>();
  for (const list of ruleGroups.values()) {
    if (list.length <= 1) continue;
    list.sort((a, b) => (a.id < b.id ? -1 : 1));
    const keeper = list[0];
    keeper.hitCount = Math.max(...list.map((x) => x.hitCount));
    for (let i = 1; i < list.length; i++) {
      droppedRules.add(list[i].id);
      addTombstone(vault, userId, 'rule', list[i].id, now);
    }
  }
  if (droppedRules.size > 0) {
    vault.userCategoryRules = vault.userCategoryRules.filter((r) => !droppedRules.has(r.id));
  }

  // 4. Dedupe budgets by (month, categoryId) keeping newest
  const budgetGroups = new Map<string, Budget[]>();
  for (const b of vault.budgets) {
    if (b.userId !== userId) continue;
    const key = `${b.month}:${b.categoryId || '__OVERALL__'}`;
    const list = budgetGroups.get(key) || [];
    list.push(b);
    budgetGroups.set(key, list);
  }
  const droppedBudgets = new Set<string>();
  for (const list of budgetGroups.values()) {
    if (list.length <= 1) continue;
    list.sort((a, b) => (a.updatedAt > b.updatedAt ? -1 : 1));
    for (let i = 1; i < list.length; i++) {
      droppedBudgets.add(list[i].id);
      addTombstone(vault, userId, 'budget', list[i].id, now);
    }
  }
  if (droppedBudgets.size > 0) {
    vault.budgets = vault.budgets.filter((b) => !droppedBudgets.has(b.id));
  }
}

export async function localApplySyncRecords(records: SyncRecord[]): Promise<number> {
  if (records.length === 0) return 0;
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const now = new Date().toISOString();
  let changed = 0;

  const getCollection = (entity: SyncEntityType): Array<{ id: string; userId: string; createdAt?: string; updatedAt?: string }> => {
    switch (entity) {
      case 'category':
        return vault.categories as Array<{ id: string; userId: string; createdAt?: string; updatedAt?: string }>;
      case 'wallet':
        return vault.wallets as Array<{ id: string; userId: string; createdAt?: string; updatedAt?: string }>;
      case 'transaction':
        return vault.transactions;
      case 'budget':
        return vault.budgets;
      case 'outing':
        return vault.outings;
      case 'recurring':
        return vault.recurringExpenses;
      case 'rule':
        return vault.userCategoryRules;
      case 'debt':
        return vault.debts;
      case 'goal':
        return vault.savingsGoals;
    }
  };

  for (const rec of records) {
    if (!rec || !rec.entity || !rec.id || !rec.updatedAt) continue;
    const collection = getCollection(rec.entity);
    const localIdx = collection.findIndex((item) => item.id === rec.id && item.userId === user.id);
    const localItem = localIdx >= 0 ? collection[localIdx] : null;
    const localUpdatedAt = localItem ? localItem.updatedAt || localItem.createdAt || '' : '';
    const tomb = vault.deletedRecords.find(
      (d) => d.userId === user.id && d.entity === rec.entity && d.id === rec.id
    );

    if (rec.deleted) {
      if (localItem && rec.updatedAt >= localUpdatedAt) {
        collection.splice(localIdx, 1);
        addTombstone(vault, user.id, rec.entity, rec.id, rec.updatedAt);
        changed += 1;
      } else if (!localItem && (!tomb || rec.updatedAt > tomb.deletedAt)) {
        addTombstone(vault, user.id, rec.entity, rec.id, rec.updatedAt);
      }
      continue;
    }

    if (!rec.data) continue;
    if (tomb && tomb.deletedAt >= rec.updatedAt) {
      continue; // deletion is newer or equal
    }

    if (!localItem) {
      if (tomb) {
        vault.deletedRecords = vault.deletedRecords.filter(
          (d) => !(d.userId === user.id && d.entity === rec.entity && d.id === rec.id)
        );
      }
      collection.push({
        ...(rec.data as Record<string, unknown>),
        id: rec.id,
        userId: user.id,
        updatedAt: rec.updatedAt,
      } as { id: string; userId: string; createdAt?: string; updatedAt?: string });
      changed += 1;
    } else if (rec.updatedAt > localUpdatedAt) {
      collection[localIdx] = {
        ...(rec.data as Record<string, unknown>),
        id: rec.id,
        userId: user.id,
        updatedAt: rec.updatedAt,
      } as { id: string; userId: string; createdAt?: string; updatedAt?: string };
      changed += 1;
    }
  }

  dedupeUserEntities(vault, user.id, now);
  await writeVault(vault);
  return changed;
}
