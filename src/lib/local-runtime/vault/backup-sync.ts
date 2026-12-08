import type { Budget, Category, UserCategoryRule, Wallet } from '../../../types';
import { parseAndValidateImport } from '../../offline/backup';
import { addTombstone, makeId, readVault, requireCurrentUser, writeVault } from './storage';
import type { CloudSyncConfig, SyncEntityType, SyncRecord, VaultState } from './types';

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

  for (const row of result.data.debts) {
    const totalAmount = Number(row.totalAmount);
    if (!row.personName || !Number.isFinite(totalAmount) || totalAmount <= 0) continue;
    if (row.id && vault.debts.some((d) => d.id === row.id && d.userId === user.id)) continue;
    const matchedWallet = row.walletId ? userWallets.find((w) => w.id === row.walletId) : undefined;
    const paidAmount = Math.min(totalAmount, Math.max(0, Number(row.paidAmount) || 0));
    vault.debts.push({
      id: row.id && !vault.debts.some((d) => d.id === row.id) ? row.id : makeId(),
      userId: user.id,
      personName: row.personName,
      direction: row.direction === 'owed_to_me' ? 'owed_to_me' : 'owed_by_me',
      totalAmount,
      paidAmount,
      dueDate: row.dueDate ?? null,
      walletId: matchedWallet?.id ?? row.walletId ?? null,
      notes: row.notes ?? null,
      status: row.status === 'settled' || paidAmount >= totalAmount ? 'settled' : 'open',
      createdAt: now,
      updatedAt: now,
    });
  }

  for (const row of result.data.savingsGoals) {
    const targetAmount = Number(row.targetAmount);
    if (!row.name || !Number.isFinite(targetAmount) || targetAmount <= 0) continue;
    if (row.id && vault.savingsGoals.some((g) => g.id === row.id && g.userId === user.id)) continue;
    const matchedWallet = row.walletId ? userWallets.find((w) => w.id === row.walletId) : undefined;
    vault.savingsGoals.push({
      id: row.id && !vault.savingsGoals.some((g) => g.id === row.id) ? row.id : makeId(),
      userId: user.id,
      name: row.name,
      targetAmount,
      savedAmount: Math.max(0, Number(row.savedAmount) || 0),
      targetDate: row.targetDate ?? null,
      walletId: matchedWallet?.id ?? row.walletId ?? null,
      color: row.color || '#15803d',
      createdAt: now,
      updatedAt: now,
    });
  }

  for (const row of result.data.projects || []) {
    if (!row.name) continue;
    if (row.id && vault.projects.some((p) => p.id === row.id && p.userId === user.id)) continue;
    vault.projects.push({
      id: row.id && !vault.projects.some((p) => p.id === row.id) ? row.id : makeId(),
      userId: user.id,
      name: row.name,
      area: row.area || 'عام',
      description: row.description ?? null,
      color: row.color || '#6366f1',
      status: row.status === 'paused' || row.status === 'completed' ? row.status : 'active',
      dueDate: row.dueDate ?? null,
      createdAt: row.createdAt || now,
      updatedAt: row.updatedAt || now,
    });
  }

  for (const row of result.data.tasks || []) {
    if (!row.title) continue;
    if (row.id && vault.tasks.some((t) => t.id === row.id && t.userId === user.id)) continue;
    vault.tasks.push({
      id: row.id && !vault.tasks.some((t) => t.id === row.id) ? row.id : makeId(),
      userId: user.id,
      title: row.title,
      notes: row.notes ?? null,
      priority: row.priority ?? 'medium',
      quadrant: row.quadrant ?? 'schedule',
      status: row.status === 'in_progress' || row.status === 'done' ? row.status : 'todo',
      dueDate: row.dueDate ?? null,
      estimateMinutes: row.estimateMinutes ?? null,
      projectId: row.projectId ?? null,
      tags: Array.isArray(row.tags) ? row.tags : [],
      subtasks: Array.isArray(row.subtasks) ? row.subtasks : [],
      completedAt: row.completedAt ?? null,
      createdAt: row.createdAt || now,
      updatedAt: row.updatedAt || now,
    });
  }

  for (const row of result.data.habits || []) {
    if (!row.name) continue;
    if (row.id && vault.habits.some((h) => h.id === row.id && h.userId === user.id)) continue;
    vault.habits.push({
      id: row.id && !vault.habits.some((h) => h.id === row.id) ? row.id : makeId(),
      userId: user.id,
      name: row.name,
      area: row.area || 'عام',
      targetPerWeek: Math.min(7, Math.max(1, Number(row.targetPerWeek) || 7)),
      completedDates: Array.isArray(row.completedDates) ? row.completedDates : [],
      color: row.color || '#0ea5e9',
      createdAt: row.createdAt || now,
      updatedAt: row.updatedAt || now,
    });
  }

  for (const row of result.data.focusSessions || []) {
    const minutes = Number(row.minutes);
    if (!Number.isFinite(minutes) || minutes <= 0) continue;
    if (row.id && vault.focusSessions.some((f) => f.id === row.id && f.userId === user.id)) continue;
    const completedAt = row.completedAt || now;
    vault.focusSessions.push({
      id: row.id && !vault.focusSessions.some((f) => f.id === row.id) ? row.id : makeId(),
      userId: user.id,
      taskId: row.taskId ?? null,
      taskTitle: row.taskTitle ?? null,
      minutes,
      completedAt,
      date: row.date || completedAt.slice(0, 10),
    });
  }

  await writeVault(vault);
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
    item: { id: string; userId: string; createdAt?: string; updatedAt?: string; completedAt?: string | null }
  ) => {
    if (item.userId !== user.id) return;
    const updatedAt = item.updatedAt || item.createdAt || item.completedAt || '';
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
  for (const task of vault.tasks) pushIfNewer('task', task);
  for (const habit of vault.habits) pushIfNewer('habit', habit);
  for (const project of vault.projects) pushIfNewer('project', project);
  for (const focus of vault.focusSessions) pushIfNewer('focus', focus);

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

  const getCollection = (
    entity: SyncEntityType
  ): Array<{ id: string; userId: string; createdAt?: string; updatedAt?: string }> => {
    switch (entity) {
      case 'category':
        return vault.categories as Array<{
          id: string;
          userId: string;
          createdAt?: string;
          updatedAt?: string;
        }>;
      case 'wallet':
        return vault.wallets as Array<{
          id: string;
          userId: string;
          createdAt?: string;
          updatedAt?: string;
        }>;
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
      case 'task':
        return vault.tasks;
      case 'habit':
        return vault.habits;
      case 'project':
        return vault.projects;
      case 'focus':
        return vault.focusSessions as Array<{
          id: string;
          userId: string;
          createdAt?: string;
          updatedAt?: string;
        }>;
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
      continue;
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
