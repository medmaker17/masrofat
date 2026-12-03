import type {
  BootstrapData,
  CategoryType,
  Transaction,
  TransactionType,
  WalletType,
} from '../../../types';
import { cacheBootstrapData, getCachedSnapshot } from '../../offline/idb';
import { enqueueMutation } from '../../offline/sync-queue';
import {
  localCreateCategory,
  localCreateWallet,
  localDeleteCategory,
  localDeleteTransaction,
  localDeleteWallet,
  localGetBootstrap,
  localSaveTransactions,
  localUpdateTransaction,
  type LocalTransactionInput,
} from '../vault';
import { isStandaloneMode, setDetectedStaticExport } from './transport';

export async function getBootstrapData(): Promise<{
  data: BootstrapData | null;
  fromOfflineCache: boolean;
}> {
  if (isStandaloneMode()) {
    const data = await localGetBootstrap();
    return { data, fromOfflineCache: false };
  }

  try {
    const res = await fetch('/api/bootstrap', { cache: 'no-store' });
    if (res.status === 404) {
      setDetectedStaticExport(true);
      const data = await localGetBootstrap();
      return { data, fromOfflineCache: false };
    }
    if (res.status === 401) {
      return { data: null, fromOfflineCache: false };
    }
    if (!res.ok) {
      throw new Error('Bootstrap failed');
    }
    const data: BootstrapData = await res.json();
    await cacheBootstrapData(data);
    return { data, fromOfflineCache: false };
  } catch {
    try {
      const snap = await getCachedSnapshot();
      if (snap.categories.length > 0 || snap.wallets.length > 0) {
        return {
          data: {
            user: {
              id: 'offline-user',
              name: 'مستخدم دون اتصال',
              email: '',
              currency: 'DZD',
              createdAt: '',
            },
            categories: snap.categories,
            wallets: snap.wallets,
            transactions: snap.transactions,
            budgets: snap.budgets,
            outings: snap.outings,
            recurringExpenses: snap.recurringExpenses,
            userCategoryRules: [],
          },
          fromOfflineCache: true,
        };
      }
    } catch {
      // ignore
    }
    return { data: null, fromOfflineCache: true };
  }
}

export async function saveTransactions(
  items: LocalTransactionInput[],
  learnedCorrections: Array<{ keyword: string; categoryId: string; type: CategoryType }> = [],
  currentUserId = ''
): Promise<{ offlineQueued: boolean; optimisticTransactions?: Transaction[] }> {
  if (isStandaloneMode()) {
    await localSaveTransactions(items, learnedCorrections);
    return { offlineQueued: false };
  }

  if (typeof navigator === 'undefined' || navigator.onLine) {
    const res = await fetch('/api/transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'تعذر حفظ العمليات');
    }
    for (const correction of learnedCorrections) {
      await fetch('/api/ai/learn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(correction),
      }).catch(() => undefined);
    }
    return { offlineQueued: false };
  }

  const now = new Date().toISOString();
  const optimisticTransactions: Transaction[] = [];
  for (const item of items) {
    const id = crypto.randomUUID();
    await enqueueMutation({
      entity: 'transaction',
      action: 'create',
      payload: { id, ...item },
    });
    optimisticTransactions.push({
      id,
      userId: currentUserId,
      type: item.type,
      amount: item.amount,
      description: item.description,
      categoryId: item.categoryId,
      walletId: item.walletId,
      toWalletId: item.toWalletId,
      outingId: item.outingId ?? null,
      date: item.date,
      notes: item.notes ?? null,
      source: item.source || 'manual',
      createdAt: now,
      updatedAt: now,
    });
  }
  return { offlineQueued: true, optimisticTransactions };
}

export async function updateTransaction(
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
): Promise<{ offlineQueued: boolean }> {
  if (isStandaloneMode()) {
    await localUpdateTransaction(id, payload);
    return { offlineQueued: false };
  }
  if (typeof navigator === 'undefined' || navigator.onLine) {
    const res = await fetch(`/api/transactions/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error('تعذر تعديل العملية');
    return { offlineQueued: false };
  }
  await enqueueMutation({
    entity: 'transaction',
    action: 'update',
    payload: { id, ...payload },
  });
  return { offlineQueued: true };
}

export async function deleteTransaction(id: string): Promise<{ offlineQueued: boolean }> {
  if (isStandaloneMode()) {
    await localDeleteTransaction(id);
    return { offlineQueued: false };
  }
  if (typeof navigator === 'undefined' || navigator.onLine) {
    await fetch(`/api/transactions/${id}`, { method: 'DELETE' });
    return { offlineQueued: false };
  }
  await enqueueMutation({
    entity: 'transaction',
    action: 'delete',
    payload: { id },
  });
  return { offlineQueued: true };
}

export async function createWallet(payload: {
  name: string;
  type: WalletType;
  initialBalance: number;
  currency?: string;
}): Promise<{ offlineQueued: boolean }> {
  if (isStandaloneMode()) {
    await localCreateWallet(payload);
    return { offlineQueued: false };
  }
  if (typeof navigator === 'undefined' || navigator.onLine) {
    await fetch('/api/wallets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return { offlineQueued: false };
  }
  await enqueueMutation({
    entity: 'wallet',
    action: 'create',
    payload,
  });
  return { offlineQueued: true };
}

export async function deleteWallet(id: string): Promise<{ offlineQueued: boolean }> {
  if (isStandaloneMode()) {
    await localDeleteWallet(id);
    return { offlineQueued: false };
  }
  if (typeof navigator === 'undefined' || navigator.onLine) {
    await fetch(`/api/wallets/${id}`, { method: 'DELETE' });
    return { offlineQueued: false };
  }
  await enqueueMutation({
    entity: 'wallet',
    action: 'delete',
    payload: { id },
  });
  return { offlineQueued: true };
}

export async function createCategory(payload: {
  name: string;
  type: CategoryType;
  color: string;
}): Promise<{ offlineQueued: boolean }> {
  if (isStandaloneMode()) {
    await localCreateCategory(payload);
    return { offlineQueued: false };
  }
  if (typeof navigator === 'undefined' || navigator.onLine) {
    await fetch('/api/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return { offlineQueued: false };
  }
  await enqueueMutation({
    entity: 'category',
    action: 'create',
    payload,
  });
  return { offlineQueued: true };
}

export async function deleteCategory(id: string): Promise<{ offlineQueued: boolean }> {
  if (isStandaloneMode()) {
    await localDeleteCategory(id);
    return { offlineQueued: false };
  }
  if (typeof navigator === 'undefined' || navigator.onLine) {
    await fetch(`/api/categories/${id}`, { method: 'DELETE' });
    return { offlineQueued: false };
  }
  await enqueueMutation({
    entity: 'category',
    action: 'delete',
    payload: { id },
  });
  return { offlineQueued: true };
}
