import type {
  Budget,
  Category,
  DebtItem,
  FocusSession,
  LifeHabit,
  LifeProject,
  LifeTask,
  Outing,
  RecurringExpense,
  SavingsGoal,
  Transaction,
  TransactionSource,
  TransactionType,
  Wallet,
} from '@/types';
import { getCachedSnapshot, type OfflineSnapshot } from './idb';

export const UTF8_BOM = '\uFEFF';

export interface BackupSnapshot extends OfflineSnapshot {
  version?: string;
  exportedAt?: string;
  debts?: DebtItem[];
  savingsGoals?: SavingsGoal[];
  tasks?: LifeTask[];
  habits?: LifeHabit[];
  projects?: LifeProject[];
  focusSessions?: FocusSession[];
}

export interface ImportTransactionRow {
  type: TransactionType;
  amount: number;
  description: string;
  categoryName?: string | null;
  categoryId?: string | null;
  walletName?: string | null;
  walletId?: string | null;
  toWalletName?: string | null;
  toWalletId?: string | null;
  outingName?: string | null;
  outingId?: string | null;
  date: string;
  notes?: string | null;
  source?: TransactionSource;
}

export interface ParsedImportData {
  categories: Partial<Category>[];
  wallets: Partial<Wallet>[];
  transactions: ImportTransactionRow[];
  budgets: Partial<Budget>[];
  outings: Partial<Outing>[];
  recurringExpenses: Partial<RecurringExpense>[];
  debts: Partial<DebtItem>[];
  savingsGoals: Partial<SavingsGoal>[];
  tasks?: Partial<LifeTask>[];
  habits?: Partial<LifeHabit>[];
  projects?: Partial<LifeProject>[];
  focusSessions?: Partial<FocusSession>[];
}

export interface ImportValidationResult {
  valid: boolean;
  format: 'json' | 'csv';
  data: ParsedImportData | null;
  errors: string[];
  warnings: string[];
  summary: {
    transactions: number;
    categories: number;
    wallets: number;
    budgets: number;
    outings: number;
    recurringExpenses: number;
    debts: number;
    savingsGoals: number;
    tasks?: number;
    habits?: number;
    projects?: number;
    focusSessions?: number;
  };
}

const CSV_ARABIC_HEADERS = [
  'التاريخ',
  'النوع',
  'المبلغ',
  'الوصف',
  'التصنيف',
  'المحفظة',
  'إلى المحفظة',
  'الخرجة',
  'ملاحظات',
  'المصدر',
] as const;

const TYPE_ARABIC_LABELS: Record<TransactionType, string> = {
  expense: 'مصروف',
  income: 'دخل',
  transfer: 'تحويل',
};

const VALID_TYPES = new Set<TransactionType>(['expense', 'income', 'transfer']);
const VALID_DEBT_DIRECTIONS = new Set(['owed_to_me', 'i_owe']);

function emptyImportSummary() {
  return {
    transactions: 0,
    categories: 0,
    wallets: 0,
    budgets: 0,
    outings: 0,
    recurringExpenses: 0,
    debts: 0,
    savingsGoals: 0,
    tasks: 0,
    habits: 0,
    projects: 0,
    focusSessions: 0,
  };
}

function escapeCsvField(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  const safeStr =
    typeof value === 'string' && /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safeStr)) {
    return `"${safeStr.replace(/"/g, '""')}"`;
  }
  return safeStr;
}

function unescapeFormulaPrefix(value: string): string {
  if (value.length >= 2 && value[0] === "'" && /^[=+\-@\t\r]/.test(value.slice(1))) {
    return value.slice(1);
  }
  return value;
}

function normalizeType(raw: unknown): TransactionType | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === 'expense' || trimmed === 'مصروف') return 'expense';
  if (trimmed === 'income' || trimmed === 'دخل') return 'income';
  if (trimmed === 'transfer' || trimmed === 'تحويل') return 'transfer';
  return null;
}

function isValidDateString(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim().length === 0) return false;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return false;
  const parsed = Date.parse(trimmed);
  return !Number.isNaN(parsed);
}

/**
 * Export full user data as a formatted JSON snapshot.
 */
export function exportToJson(snapshot: BackupSnapshot): string {
  const payload = {
    version: snapshot.version ?? '1.0',
    exportedAt: snapshot.exportedAt ?? new Date().toISOString(),
    categories: snapshot.categories ?? [],
    wallets: snapshot.wallets ?? [],
    transactions: snapshot.transactions ?? [],
    budgets: snapshot.budgets ?? [],
    outings: snapshot.outings ?? [],
    recurringExpenses: snapshot.recurringExpenses ?? [],
    ...(Array.isArray(snapshot.debts) ? { debts: snapshot.debts } : {}),
    ...(Array.isArray(snapshot.savingsGoals) ? { savingsGoals: snapshot.savingsGoals } : {}),
    ...(Array.isArray(snapshot.tasks) ? { tasks: snapshot.tasks } : {}),
    ...(Array.isArray(snapshot.habits) ? { habits: snapshot.habits } : {}),
    ...(Array.isArray(snapshot.projects) ? { projects: snapshot.projects } : {}),
    ...(Array.isArray(snapshot.focusSessions) ? { focusSessions: snapshot.focusSessions } : {}),
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Export transactions as CSV with Arabic headers and a UTF-8 BOM
 * so Microsoft Excel opens Arabic text cleanly.
 */
export function exportToCsv(
  transactions: Transaction[],
  categories: Category[] = [],
  wallets: Wallet[] = [],
  outings: Outing[] = []
): string {
  const categoryMap = new Map(categories.map((c) => [c.id, c.name]));
  const walletMap = new Map(wallets.map((w) => [w.id, w.name]));
  const outingMap = new Map(outings.map((o) => [o.id, o.name]));

  const lines: string[] = [CSV_ARABIC_HEADERS.join(',')];

  for (const tx of transactions) {
    const row = [
      escapeCsvField(tx.date),
      escapeCsvField(TYPE_ARABIC_LABELS[tx.type] ?? tx.type),
      escapeCsvField(tx.amount),
      escapeCsvField(tx.description),
      escapeCsvField(tx.categoryId ? categoryMap.get(tx.categoryId) ?? '' : ''),
      escapeCsvField(walletMap.get(tx.walletId) ?? tx.walletId),
      escapeCsvField(tx.toWalletId ? walletMap.get(tx.toWalletId) ?? tx.toWalletId : ''),
      escapeCsvField(tx.outingId ? outingMap.get(tx.outingId) ?? '' : ''),
      escapeCsvField(tx.notes ?? ''),
      escapeCsvField(tx.source ?? 'manual'),
    ];
    lines.push(row.join(','));
  }

  return `${UTF8_BOM}${lines.join('\r\n')}`;
}

/**
 * Export backup directly from local IndexedDB (works 100% offline).
 */
export async function exportOfflineBackup(
  format: 'json' | 'csv',
  userId?: string,
  overrideSnapshot?: BackupSnapshot
): Promise<{ content: string; filename: string; mimeType: string }> {
  const snapshot = overrideSnapshot ?? (await getCachedSnapshot(userId));
  const dateStamp = new Date().toISOString().slice(0, 10);

  if (format === 'csv') {
    const content = exportToCsv(
      snapshot.transactions,
      snapshot.categories,
      snapshot.wallets,
      snapshot.outings
    );
    return {
      content,
      filename: `masrofat-transactions-${dateStamp}.csv`,
      mimeType: 'text/csv;charset=utf-8',
    };
  }

  const content = exportToJson(snapshot);
  return {
    content,
    filename: `masrofat-backup-${dateStamp}.json`,
    mimeType: 'application/json;charset=utf-8',
  };
}

/**
 * Trigger a browser file download for an exported backup string.
 */
export function downloadBackupFile(
  content: string,
  filename: string,
  mimeType: string
): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function parseCsvRows(rawCsv: string): string[][] {
  const text = rawCsv.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (char === '"' && next === '"') {
        currentField += '"';
        i += 1;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        currentField += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (char === '\r' && next === '\n') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
      i += 1;
    } else if (char === '\n' || char === '\r') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += char;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  return rows.filter((row) => row.some((cell) => cell.trim().length > 0));
}

function validateJsonImport(rawText: string): ImportValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const emptySummary = emptyImportSummary();

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText.replace(/^\uFEFF/, ''));
  } catch {
    return {
      valid: false,
      format: 'json',
      data: null,
      errors: ['ملف JSON غير صالح أو تالف'],
      warnings: [],
      summary: emptySummary,
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      valid: false,
      format: 'json',
      data: null,
      errors: ['بنية ملف النسخة الاحتياطية غير صحيحة'],
      warnings: [],
      summary: emptySummary,
    };
  }

  const obj = parsed as Record<string, unknown>;
  const rawTransactions = Array.isArray(obj.transactions) ? obj.transactions : [];
  const rawCategories = Array.isArray(obj.categories) ? obj.categories : [];
  const rawWallets = Array.isArray(obj.wallets) ? obj.wallets : [];
  const rawBudgets = Array.isArray(obj.budgets) ? obj.budgets : [];
  const rawOutings = Array.isArray(obj.outings) ? obj.outings : [];
  const rawRecurring = Array.isArray(obj.recurringExpenses) ? obj.recurringExpenses : [];
  const rawDebts = Array.isArray(obj.debts) ? obj.debts : [];
  const rawSavingsGoals = Array.isArray(obj.savingsGoals) ? obj.savingsGoals : [];
  const rawTasks = Array.isArray(obj.tasks) ? obj.tasks : [];
  const rawHabits = Array.isArray(obj.habits) ? obj.habits : [];
  const rawProjects = Array.isArray(obj.projects) ? obj.projects : [];
  const rawFocusSessions = Array.isArray(obj.focusSessions) ? obj.focusSessions : [];

  if (
    rawTransactions.length === 0 &&
    rawCategories.length === 0 &&
    rawWallets.length === 0 &&
    rawBudgets.length === 0 &&
    rawOutings.length === 0 &&
    rawRecurring.length === 0 &&
    rawDebts.length === 0 &&
    rawSavingsGoals.length === 0 &&
    rawTasks.length === 0 &&
    rawHabits.length === 0 &&
    rawProjects.length === 0 &&
    rawFocusSessions.length === 0
  ) {
    errors.push('الملف لا يحتوي على أي بيانات صالحة للاستيراد');
  }

  const MAX_IMPORT_ROWS = 25_000;
  if (rawTransactions.length > MAX_IMPORT_ROWS) {
    errors.push(`عدد العمليات يتجاوز الحد الآمن (${MAX_IMPORT_ROWS} عملية)`);
  }

  const validTransactions: ImportTransactionRow[] = [];
  rawTransactions.slice(0, MAX_IMPORT_ROWS).forEach((item, index) => {
    if (!item || typeof item !== 'object') {
      errors.push(`العملية رقم ${index + 1} غير صالحة`);
      return;
    }
    const row = item as Record<string, unknown>;
    const type = normalizeType(row.type);
    const amount = Number(row.amount);
    const description = typeof row.description === 'string' ? row.description.trim().slice(0, 500) : '';
    const date = row.date;

    if (!type || !VALID_TYPES.has(type)) {
      errors.push(`العملية رقم ${index + 1}: نوع العملية غير صالح`);
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      errors.push(`العملية رقم ${index + 1}: المبلغ يجب أن يكون أكبر من 0`);
      return;
    }
    if (!description) {
      errors.push(`العملية رقم ${index + 1}: الوصف مطلوب`);
      return;
    }
    if (!isValidDateString(date)) {
      errors.push(`العملية رقم ${index + 1}: التاريخ غير صالح`);
      return;
    }

    validTransactions.push({
      type,
      amount,
      description,
      categoryId: typeof row.categoryId === 'string' ? row.categoryId : null,
      walletId: typeof row.walletId === 'string' ? row.walletId : null,
      toWalletId: typeof row.toWalletId === 'string' ? row.toWalletId : null,
      outingId: typeof row.outingId === 'string' ? row.outingId : null,
      date: date.slice(0, 10),
      notes: typeof row.notes === 'string' ? row.notes.slice(0, 1000) : null,
      source: 'import',
    });
  });

  const validDebts: Partial<DebtItem>[] = [];
  rawDebts.slice(0, MAX_IMPORT_ROWS).forEach((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      errors.push(`الدين رقم ${index + 1} غير صالح`);
      return;
    }
    const row = item as Record<string, unknown>;
    const personName =
      typeof row.personName === 'string' ? row.personName.trim().slice(0, 200) : '';
    const direction = typeof row.direction === 'string' ? row.direction.trim() : '';
    const totalAmount = Number(row.totalAmount);
    const hasRemaining =
      row.remainingAmount !== undefined && row.remainingAmount !== null;
    const remainingAmount = hasRemaining ? Number(row.remainingAmount) : undefined;
    const hasPaid = row.paidAmount !== undefined && row.paidAmount !== null;
    const paidAmount = hasPaid ? Number(row.paidAmount) : 0;

    if (!personName) {
      errors.push(`الدين رقم ${index + 1}: اسم الشخص مطلوب`);
      return;
    }
    if (!VALID_DEBT_DIRECTIONS.has(direction)) {
      errors.push(`الدين رقم ${index + 1}: اتجاه الدين غير صالح`);
      return;
    }
    if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
      errors.push(`الدين رقم ${index + 1}: إجمالي المبلغ يجب أن يكون أكبر من 0`);
      return;
    }
    if (hasRemaining && (!Number.isFinite(remainingAmount) || (remainingAmount as number) <= 0)) {
      errors.push(`الدين رقم ${index + 1}: المبلغ المتبقي يجب أن يكون أكبر من 0`);
      return;
    }
    if (!Number.isFinite(paidAmount) || paidAmount < 0) {
      errors.push(`الدين رقم ${index + 1}: المبلغ المدفوع غير صالح`);
      return;
    }
    if (
      row.dueDate !== undefined &&
      row.dueDate !== null &&
      row.dueDate !== '' &&
      !isValidDateString(row.dueDate)
    ) {
      errors.push(`الدين رقم ${index + 1}: تاريخ الاستحقاق غير صالح`);
      return;
    }

    validDebts.push({
      ...(typeof row.id === 'string' && row.id.trim() ? { id: row.id.trim().slice(0, 200) } : {}),
      personName,
      direction: direction as DebtItem['direction'],
      totalAmount,
      paidAmount,
      dueDate: isValidDateString(row.dueDate) ? row.dueDate.slice(0, 10) : null,
      walletId: typeof row.walletId === 'string' ? row.walletId.slice(0, 200) : null,
      notes: typeof row.notes === 'string' ? row.notes.slice(0, 200) : null,
      status: row.status === 'settled' ? 'settled' : 'open',
    });
  });

  const validSavingsGoals: Partial<SavingsGoal>[] = [];
  rawSavingsGoals.slice(0, MAX_IMPORT_ROWS).forEach((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      errors.push(`هدف الادخار رقم ${index + 1} غير صالح`);
      return;
    }
    const row = item as Record<string, unknown>;
    const name = typeof row.name === 'string' ? row.name.trim().slice(0, 200) : '';
    const targetAmount = Number(row.targetAmount);
    const rawSaved =
      row.savedAmount !== undefined && row.savedAmount !== null
        ? row.savedAmount
        : row.currentAmount;
    const savedAmount =
      rawSaved !== undefined && rawSaved !== null ? Number(rawSaved) : 0;

    if (!name) {
      errors.push(`هدف الادخار رقم ${index + 1}: اسم الهدف مطلوب`);
      return;
    }
    if (!Number.isFinite(targetAmount) || targetAmount <= 0) {
      errors.push(`هدف الادخار رقم ${index + 1}: المبلغ المستهدف يجب أن يكون أكبر من 0`);
      return;
    }
    if (!Number.isFinite(savedAmount) || savedAmount < 0) {
      errors.push(`هدف الادخار رقم ${index + 1}: المبلغ المدخر غير صالح`);
      return;
    }
    if (
      row.targetDate !== undefined &&
      row.targetDate !== null &&
      row.targetDate !== '' &&
      !isValidDateString(row.targetDate)
    ) {
      errors.push(`هدف الادخار رقم ${index + 1}: التاريخ المستهدف غير صالح`);
      return;
    }

    validSavingsGoals.push({
      ...(typeof row.id === 'string' && row.id.trim() ? { id: row.id.trim().slice(0, 200) } : {}),
      name,
      targetAmount,
      savedAmount,
      targetDate: isValidDateString(row.targetDate) ? row.targetDate.slice(0, 10) : null,
      walletId: typeof row.walletId === 'string' ? row.walletId.slice(0, 200) : null,
      ...(typeof row.color === 'string' && row.color.trim()
        ? { color: row.color.trim().slice(0, 200) }
        : {}),
    });
  });

  const validTasks: Partial<LifeTask>[] = rawTasks
    .slice(0, MAX_IMPORT_ROWS)
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
    .map((row): Partial<LifeTask> => ({
      ...(typeof row.id === 'string' && row.id.trim() ? { id: row.id.trim().slice(0, 200) } : {}),
      title: typeof row.title === 'string' ? row.title.trim().slice(0, 500) : '',
      notes: typeof row.notes === 'string' ? row.notes.slice(0, 2000) : null,
      priority:
        row.priority === 'urgent' || row.priority === 'high' || row.priority === 'medium' || row.priority === 'low'
          ? row.priority
          : 'medium',
      quadrant:
        row.quadrant === 'do_now' ||
        row.quadrant === 'schedule' ||
        row.quadrant === 'delegate' ||
        row.quadrant === 'eliminate'
          ? row.quadrant
          : 'schedule',
      status:
        row.status === 'todo' || row.status === 'in_progress' || row.status === 'done'
          ? row.status
          : 'todo',
      dueDate: isValidDateString(row.dueDate) ? row.dueDate.slice(0, 10) : null,
      estimateMinutes:
        typeof row.estimateMinutes === 'number' && Number.isFinite(row.estimateMinutes) && row.estimateMinutes > 0
          ? Math.round(row.estimateMinutes)
          : null,
      projectId: typeof row.projectId === 'string' ? row.projectId.slice(0, 200) : null,
      tags: Array.isArray(row.tags) ? row.tags.filter((t): t is string => typeof t === 'string') : [],
      subtasks: Array.isArray(row.subtasks) ? (row.subtasks as LifeTask['subtasks']) : [],
      completedAt: typeof row.completedAt === 'string' ? row.completedAt : null,
    }))
    .filter((t) => Boolean(t.title));

  const validHabits: Partial<LifeHabit>[] = rawHabits
    .slice(0, MAX_IMPORT_ROWS)
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
    .map((row) => ({
      ...(typeof row.id === 'string' && row.id.trim() ? { id: row.id.trim().slice(0, 200) } : {}),
      name: typeof row.name === 'string' ? row.name.trim().slice(0, 200) : '',
      area: typeof row.area === 'string' && row.area.trim() ? row.area.trim().slice(0, 100) : 'عام',
      targetPerWeek:
        typeof row.targetPerWeek === 'number' && Number.isFinite(row.targetPerWeek)
          ? Math.min(7, Math.max(1, Math.round(row.targetPerWeek)))
          : 7,
      completedDates: Array.isArray(row.completedDates)
        ? row.completedDates.filter((d): d is string => isValidDateString(d)).map((d) => d.slice(0, 10))
        : [],
      color: typeof row.color === 'string' && row.color.trim() ? row.color.trim().slice(0, 50) : '#0ea5e9',
    }))
    .filter((h) => Boolean(h.name));

  const validProjects: Partial<LifeProject>[] = rawProjects
    .slice(0, MAX_IMPORT_ROWS)
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
    .map((row): Partial<LifeProject> => ({
      ...(typeof row.id === 'string' && row.id.trim() ? { id: row.id.trim().slice(0, 200) } : {}),
      name: typeof row.name === 'string' ? row.name.trim().slice(0, 200) : '',
      area: typeof row.area === 'string' && row.area.trim() ? row.area.trim().slice(0, 100) : 'عام',
      description: typeof row.description === 'string' ? row.description.slice(0, 1000) : null,
      color: typeof row.color === 'string' && row.color.trim() ? row.color.trim().slice(0, 50) : '#6366f1',
      status:
        row.status === 'active' || row.status === 'paused' || row.status === 'completed'
          ? row.status
          : 'active',
      dueDate: isValidDateString(row.dueDate) ? row.dueDate.slice(0, 10) : null,
    }))
    .filter((p) => Boolean(p.name));

  const validFocusSessions: Partial<FocusSession>[] = rawFocusSessions
    .slice(0, MAX_IMPORT_ROWS)
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
    .map((row) => ({
      ...(typeof row.id === 'string' && row.id.trim() ? { id: row.id.trim().slice(0, 200) } : {}),
      taskId: typeof row.taskId === 'string' ? row.taskId.slice(0, 200) : null,
      taskTitle: typeof row.taskTitle === 'string' ? row.taskTitle.slice(0, 500) : null,
      minutes: typeof row.minutes === 'number' && Number.isFinite(row.minutes) ? Math.round(row.minutes) : 0,
      completedAt: typeof row.completedAt === 'string' ? row.completedAt : undefined,
      date: isValidDateString(row.date) ? row.date.slice(0, 10) : undefined,
    }))
    .filter((f) => (f.minutes ?? 0) > 0);

  const data: ParsedImportData = {
    categories: rawCategories as Partial<Category>[],
    wallets: rawWallets as Partial<Wallet>[],
    transactions: validTransactions,
    budgets: Array.isArray(rawBudgets) ? (rawBudgets as Partial<Budget>[]) : [],
    outings: Array.isArray(rawOutings) ? (rawOutings as Partial<Outing>[]) : [],
    recurringExpenses: Array.isArray(rawRecurring)
      ? (rawRecurring as Partial<RecurringExpense>[])
      : [],
    debts: validDebts,
    savingsGoals: validSavingsGoals,
    tasks: validTasks,
    habits: validHabits,
    projects: validProjects,
    focusSessions: validFocusSessions,
  };

  return {
    valid: errors.length === 0,
    format: 'json',
    data: errors.length === 0 ? data : null,
    errors,
    warnings,
    summary: {
      transactions: validTransactions.length,
      categories: data.categories.length,
      wallets: data.wallets.length,
      budgets: data.budgets.length,
      outings: data.outings.length,
      recurringExpenses: data.recurringExpenses.length,
      debts: validDebts.length,
      savingsGoals: validSavingsGoals.length,
      tasks: validTasks.length,
      habits: validHabits.length,
      projects: validProjects.length,
      focusSessions: validFocusSessions.length,
    },
  };
}

function validateCsvImport(rawText: string): ImportValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const emptySummary = emptyImportSummary();

  const rows = parseCsvRows(rawText);
  if (rows.length < 2) {
    return {
      valid: false,
      format: 'csv',
      data: null,
      errors: ['ملف CSV فارغ أو لا يحتوي على صفوف بيانات'],
      warnings: [],
      summary: emptySummary,
    };
  }

  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const findCol = (candidates: string[]): number =>
    headers.findIndex((h) => candidates.some((c) => h === c.toLowerCase()));

  const dateIdx = findCol(['التاريخ', 'date']);
  const typeIdx = findCol(['النوع', 'type']);
  const amountIdx = findCol(['المبلغ', 'amount']);
  const descIdx = findCol(['الوصف', 'description']);
  const catIdx = findCol(['التصنيف', 'category', 'categoryname']);
  const walletIdx = findCol(['المحفظة', 'wallet', 'walletname']);
  const toWalletIdx = findCol(['إلى المحفظة', 'towallet', 'towalletname']);
  const outingIdx = findCol(['الخرجة', 'outing', 'outingname']);
  const notesIdx = findCol(['ملاحظات', 'notes']);

  if (dateIdx === -1 || typeIdx === -1 || amountIdx === -1 || descIdx === -1) {
    return {
      valid: false,
      format: 'csv',
      data: null,
      errors: ['أعمدة CSV المطلوبة مفقودة (التاريخ، النوع، المبلغ، الوصف)'],
      warnings: [],
      summary: emptySummary,
    };
  }

  const transactions: ImportTransactionRow[] = [];
  const MAX_IMPORT_ROWS = 25_000;
  if (rows.length - 1 > MAX_IMPORT_ROWS) {
    return {
      valid: false,
      format: 'csv',
      data: null,
      errors: [`عدد الصفوف يتجاوز الحد الآمن (${MAX_IMPORT_ROWS} عملية)`],
      warnings: [],
      summary: emptySummary,
    };
  }

  for (let i = 1; i < rows.length; i += 1) {
    const row = rows[i];
    const rowNum = i + 1;
    const rawDate = row[dateIdx]?.trim() ?? '';
    const rawType = row[typeIdx]?.trim() ?? '';
    const rawAmount = row[amountIdx]?.trim() ?? '';
    const rawDesc = unescapeFormulaPrefix(row[descIdx]?.trim() ?? '').slice(0, 500);

    const type = normalizeType(rawType);
    const amount = Number(rawAmount);

    if (!isValidDateString(rawDate)) {
      errors.push(`السطر ${rowNum}: التاريخ "${rawDate}" غير صالح`);
      continue;
    }
    if (!type) {
      errors.push(`السطر ${rowNum}: النوع "${rawType}" غير صالح`);
      continue;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      errors.push(`السطر ${rowNum}: المبلغ "${rawAmount}" غير صالح`);
      continue;
    }
    if (!rawDesc) {
      errors.push(`السطر ${rowNum}: الوصف فارغ`);
      continue;
    }

    transactions.push({
      date: rawDate.slice(0, 10),
      type,
      amount,
      description: rawDesc,
      categoryName: catIdx >= 0 ? unescapeFormulaPrefix(row[catIdx]?.trim() || '') || null : null,
      walletName: walletIdx >= 0 ? unescapeFormulaPrefix(row[walletIdx]?.trim() || '') || null : null,
      toWalletName: toWalletIdx >= 0 ? unescapeFormulaPrefix(row[toWalletIdx]?.trim() || '') || null : null,
      outingName: outingIdx >= 0 ? unescapeFormulaPrefix(row[outingIdx]?.trim() || '') || null : null,
      notes: notesIdx >= 0 ? unescapeFormulaPrefix(row[notesIdx]?.trim() || '').slice(0, 1000) || null : null,
      source: 'import',
    });
  }

  const data: ParsedImportData = {
    categories: [],
    wallets: [],
    transactions,
    budgets: [],
    outings: [],
    recurringExpenses: [],
    debts: [],
    savingsGoals: [],
  };

  return {
    valid: errors.length === 0,
    format: 'csv',
    data: errors.length === 0 ? data : null,
    errors,
    warnings,
    summary: {
      ...emptySummary,
      transactions: transactions.length,
    },
  };
}

/**
 * Parse and validate a JSON or CSV backup file before importing.
 */
export function parseAndValidateImport(
  rawContent: string,
  format?: 'json' | 'csv'
): ImportValidationResult {
  if (rawContent.length > 10 * 1024 * 1024) {
    return {
      valid: false,
      format: format ?? 'json',
      data: null,
      errors: ['حجم ملف الاستيراد يتجاوز الحد الآمن (10 ميغابايت)'],
      warnings: [],
      summary: emptyImportSummary(),
    };
  }
  const cleaned = rawContent.replace(/^\uFEFF/, '').trim();
  const detectedFormat: 'json' | 'csv' =
    format ?? (cleaned.startsWith('{') || cleaned.startsWith('[') ? 'json' : 'csv');

  if (detectedFormat === 'json') {
    return validateJsonImport(cleaned);
  }
  return validateCsvImport(cleaned);
}
