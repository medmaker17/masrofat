import type { DebtDirection, DebtItem, SavingsGoal } from '../../../types';
import { addTombstone, makeId, readVault, requireCurrentUser, writeVault } from './storage';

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
