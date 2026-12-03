import type {
  DebtDirection,
  DebtItem,
  OutingStatus,
  RecurringFrequency,
  SavingsGoal,
  SplitParticipant,
} from '../../../types';
import { enqueueMutation } from '../../offline/sync-queue';
import {
  localContributeSavingsGoal,
  localCreateDebt,
  localCreateOuting,
  localCreateRecurring,
  localCreateSavingsGoal,
  localDeleteDebt,
  localDeleteOuting,
  localDeleteRecurring,
  localDeleteSavingsGoal,
  localProcessDueRecurring,
  localRecordDebtPayment,
  localSaveBudget,
  localToggleRecurring,
  localUpdateOuting,
} from '../vault';
import { isStandaloneMode } from './transport';

export async function createOuting(payload: {
  name: string;
  budgetAmount: number;
  date: string;
  includeInMonthlyBudget: boolean;
  notes: string | null;
}): Promise<{ offlineQueued: boolean }> {
  if (isStandaloneMode()) {
    await localCreateOuting(payload);
    return { offlineQueued: false };
  }
  if (typeof navigator === 'undefined' || navigator.onLine) {
    const res = await fetch('/api/outings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error('تعذر إنشاء الخرجة');
    return { offlineQueued: false };
  }
  const id = crypto.randomUUID();
  await enqueueMutation({
    entity: 'outing',
    action: 'create',
    payload: { id, ...payload },
  });
  return { offlineQueued: true };
}

export async function updateOuting(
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
): Promise<{ offlineQueued: boolean }> {
  if (isStandaloneMode()) {
    await localUpdateOuting(id, payload);
    return { offlineQueued: false };
  }
  if (typeof navigator === 'undefined' || navigator.onLine) {
    await fetch(`/api/outings/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return { offlineQueued: false };
  }
  await enqueueMutation({
    entity: 'outing',
    action: 'update',
    payload: { id, ...payload },
  });
  return { offlineQueued: true };
}

export async function deleteOuting(id: string): Promise<{ offlineQueued: boolean }> {
  if (isStandaloneMode()) {
    await localDeleteOuting(id);
    return { offlineQueued: false };
  }
  if (typeof navigator === 'undefined' || navigator.onLine) {
    await fetch(`/api/outings/${id}`, { method: 'DELETE' });
    return { offlineQueued: false };
  }
  await enqueueMutation({
    entity: 'outing',
    action: 'delete',
    payload: { id },
  });
  return { offlineQueued: true };
}

export async function saveBudget(payload: {
  month: string;
  categoryId: string | null;
  amount: number;
}): Promise<{ offlineQueued: boolean }> {
  if (isStandaloneMode()) {
    await localSaveBudget(payload);
    return { offlineQueued: false };
  }
  if (typeof navigator === 'undefined' || navigator.onLine) {
    await fetch('/api/budgets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return { offlineQueued: false };
  }
  await enqueueMutation({
    entity: 'budget',
    action: 'create',
    payload,
  });
  return { offlineQueued: true };
}

export async function createRecurring(payload: {
  name: string;
  amount: number;
  type: 'expense' | 'income';
  categoryId: string | null;
  walletId: string;
  frequency: RecurringFrequency;
  nextDueDate: string;
}): Promise<{ offlineQueued: boolean }> {
  if (isStandaloneMode()) {
    await localCreateRecurring(payload);
    return { offlineQueued: false };
  }
  if (typeof navigator === 'undefined' || navigator.onLine) {
    await fetch('/api/recurring', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return { offlineQueued: false };
  }
  await enqueueMutation({
    entity: 'recurring',
    action: 'create',
    payload,
  });
  return { offlineQueued: true };
}

export async function toggleRecurring(id: string, isActive: boolean): Promise<{ offlineQueued: boolean }> {
  if (isStandaloneMode()) {
    await localToggleRecurring(id, isActive);
    return { offlineQueued: false };
  }
  if (typeof navigator === 'undefined' || navigator.onLine) {
    await fetch(`/api/recurring/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive }),
    });
    return { offlineQueued: false };
  }
  await enqueueMutation({
    entity: 'recurring',
    action: 'update',
    payload: { id, isActive },
  });
  return { offlineQueued: true };
}

export async function deleteRecurring(id: string): Promise<{ offlineQueued: boolean }> {
  if (isStandaloneMode()) {
    await localDeleteRecurring(id);
    return { offlineQueued: false };
  }
  if (typeof navigator === 'undefined' || navigator.onLine) {
    await fetch(`/api/recurring/${id}`, { method: 'DELETE' });
    return { offlineQueued: false };
  }
  await enqueueMutation({
    entity: 'recurring',
    action: 'delete',
    payload: { id },
  });
  return { offlineQueued: true };
}

export async function processDueRecurring(): Promise<number> {
  if (isStandaloneMode()) {
    return localProcessDueRecurring();
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) return 0;
  const res = await fetch('/api/recurring', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'process' }),
  });
  if (!res.ok) return 0;
  const data = await res.json();
  return Number(data.processedCount || 0);
}

export async function createDebt(payload: {
  personName: string;
  direction: DebtDirection;
  totalAmount: number;
  dueDate?: string | null;
  walletId?: string | null;
  notes?: string | null;
}): Promise<DebtItem> {
  return localCreateDebt(payload);
}

export async function recordDebtPayment(
  id: string,
  amount: number,
  walletId?: string | null
): Promise<DebtItem> {
  return localRecordDebtPayment(id, amount, walletId);
}

export async function deleteDebt(id: string): Promise<void> {
  return localDeleteDebt(id);
}

export async function createSavingsGoal(payload: {
  name: string;
  targetAmount: number;
  savedAmount?: number;
  targetDate?: string | null;
  walletId?: string | null;
  color?: string;
}): Promise<SavingsGoal> {
  return localCreateSavingsGoal(payload);
}

export async function contributeSavingsGoal(
  id: string,
  deltaAmount: number,
  walletId?: string | null
): Promise<SavingsGoal> {
  return localContributeSavingsGoal(id, deltaAmount, walletId);
}

export async function deleteSavingsGoal(id: string): Promise<void> {
  return localDeleteSavingsGoal(id);
}
