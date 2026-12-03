import type {
  AIParseResult,
  Budget,
  CategoryType,
  Outing,
  OutingStatus,
  RecurringExpense,
  RecurringFrequency,
  SplitParticipant,
  UserCategoryRule,
} from '../../../types';
import { normalizeArabic, parseDarijaTransaction } from '../../ai/darija-engine';
import { generateArabicInsights, type InsightsReport } from '../../ai/insights-engine';
import { addTombstone, makeId, readVault, requireCurrentUser, writeVault } from './storage';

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

  const defaultDate =
    date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : new Date().toISOString().slice(0, 10);

  const findCategoryId = (name: string | null, type: string): string | null => {
    if (!name) return null;
    const normTarget = normalizeArabic(name).toLowerCase();
    const exact = userCategories.find(
      (c) =>
        normalizeArabic(c.name).toLowerCase() === normTarget &&
        (type === 'transfer' || c.type === type)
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
