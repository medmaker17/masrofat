import type {
  BootstrapData,
  Budget,
  Category,
  CategoryType,
  Outing,
  Transaction,
  TransactionType,
  UserCategoryRule,
  Wallet,
  WalletType,
} from '../../../types';
import { normalizeArabic } from '../../ai/darija-engine';
import {
  addTombstone,
  makeId,
  readVault,
  requireCurrentUser,
  toPublicUser,
  writeVault,
} from './storage';
import type { LocalTransactionInput, StoredUser, VaultState } from './types';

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

  const userTasks = vault.tasks
    .filter((t) => t.userId === userId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const userHabits = vault.habits
    .filter((h) => h.userId === userId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const userProjects = vault.projects
    .filter((p) => p.userId === userId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const userFocusSessions = vault.focusSessions
    .filter((f) => f.userId === userId)
    .sort((a, b) => b.completedAt.localeCompare(a.completedAt));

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
    tasks: userTasks,
    habits: userHabits,
    projects: userProjects,
    focusSessions: userFocusSessions,
  };
}

export async function localGetBootstrap(): Promise<BootstrapData | null> {
  const vault = await readVault();
  if (!vault.currentUserId) return null;
  const user = vault.users.find((u) => u.id === vault.currentUserId);
  if (!user) return null;
  return computeBootstrap(vault, user);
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
