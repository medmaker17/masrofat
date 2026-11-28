'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Play,
  Plus,
  Repeat,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Budget,
  Category,
  RecurringExpense,
  RecurringFrequency,
  Wallet,
} from '@/types';
import {
  formatDateShort,
  formatDZD,
  FREQUENCY_LABELS,
  getMonthLabel,
  getTodayISO,
} from './format';

interface BudgetsViewProps {
  month: string;
  budgets: Budget[];
  categories: Category[];
  wallets: Wallet[];
  recurringExpenses: RecurringExpense[];
  onSaveBudget: (payload: {
    month: string;
    categoryId: string | null;
    amount: number;
  }) => Promise<void>;
  onCreateRecurring: (payload: {
    name: string;
    amount: number;
    type: 'expense' | 'income';
    categoryId: string | null;
    walletId: string;
    frequency: RecurringFrequency;
    nextDueDate: string;
  }) => Promise<void>;
  onToggleRecurring: (id: string, isActive: boolean) => Promise<void>;
  onDeleteRecurring: (id: string) => Promise<void>;
  onProcessDueRecurring: () => Promise<number>;
}

export function BudgetsView({
  month,
  budgets,
  categories,
  wallets,
  recurringExpenses,
  onSaveBudget,
  onCreateRecurring,
  onToggleRecurring,
  onDeleteRecurring,
  onProcessDueRecurring,
}: BudgetsViewProps) {
  const monthBudgets = useMemo(
    () => budgets.filter((b) => b.month === month),
    [budgets, month]
  );

  const overallBudget = useMemo(
    () => monthBudgets.find((b) => !b.categoryId) || null,
    [monthBudgets]
  );

  const [overallInput, setOverallInput] = useState(
    overallBudget ? String(overallBudget.amount) : ''
  );
  const [catBudgetDrafts, setCatBudgetDrafts] = useState<Record<string, string>>({});
  const [savingBudgetKey, setSavingBudgetKey] = useState<string | null>(null);

  // Recurring form state
  const [showRecForm, setShowRecForm] = useState(false);
  const [recName, setRecName] = useState('');
  const [recAmount, setRecAmount] = useState('');
  const [recType, setRecType] = useState<'expense' | 'income'>('expense');
  const [recCategoryId, setRecCategoryId] = useState('');
  const [recWalletId, setRecWalletId] = useState('');
  const [recFrequency, setRecFrequency] = useState<RecurringFrequency>('monthly');
  const [recNextDueDate, setRecNextDueDate] = useState(getTodayISO());
  const [processingDue, setProcessingDue] = useState(false);
  const [processMessage, setProcessMessage] = useState<string | null>(null);

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === 'expense'),
    [categories]
  );
  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );
  const walletMap = useMemo(
    () => new Map(wallets.map((w) => [w.id, w])),
    [wallets]
  );
  const defaultWallet = useMemo(
    () => wallets.find((w) => w.isDefault) || wallets.find((w) => w.name === 'الكاش') || wallets[0],
    [wallets]
  );

  const today = getTodayISO();
  const dueCount = useMemo(
    () => recurringExpenses.filter((r) => r.isActive && r.nextDueDate <= today).length,
    [recurringExpenses, today]
  );

  async function handleSaveOverall(e: React.FormEvent) {
    e.preventDefault();
    const num = Number(overallInput);
    if (!Number.isFinite(num) || num < 0) return;
    setSavingBudgetKey('overall');
    try {
      await onSaveBudget({ month, categoryId: null, amount: num });
    } finally {
      setSavingBudgetKey(null);
    }
  }

  async function handleSaveCategoryBudget(categoryId: string) {
    const existing = monthBudgets.find((b) => b.categoryId === categoryId);
    const raw = catBudgetDrafts[categoryId] ?? (existing ? String(existing.amount) : '');
    const num = Number(raw);
    if (!Number.isFinite(num) || num < 0) return;
    setSavingBudgetKey(categoryId);
    try {
      await onSaveBudget({ month, categoryId, amount: num });
    } finally {
      setSavingBudgetKey(null);
    }
  }

  async function handleCreateRec(e: React.FormEvent) {
    e.preventDefault();
    const num = Number(recAmount);
    if (!recName.trim() || !Number.isFinite(num) || num <= 0) return;
    const typeCats = categories.filter((c) => c.type === recType);
    const catId = recCategoryId || typeCats[0]?.id || null;
    const walId = recWalletId || defaultWallet?.id || '';

    await onCreateRecurring({
      name: recName.trim(),
      amount: num,
      type: recType,
      categoryId: catId,
      walletId: walId,
      frequency: recFrequency,
      nextDueDate: recNextDueDate,
    });

    setRecName('');
    setRecAmount('');
    setShowRecForm(false);
  }

  async function handleProcessDue() {
    setProcessingDue(true);
    setProcessMessage(null);
    try {
      const count = await onProcessDueRecurring();
      setProcessMessage(
        count > 0
          ? `تم تسجيل ${count} عمليات مستحقة`
          : 'لا توجد مصاريف متكررة مستحقة حالياً'
      );
    } finally {
      setProcessingDue(false);
    }
  }

  const overallSpent = overallBudget?.spent ?? 0;
  const overallAmount = overallBudget?.amount ?? 0;
  const overallPct = overallAmount > 0 ? Math.round((overallSpent / overallAmount) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Overall Monthly Budget */}
      <section className="ledger-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-medium text-[var(--text-primary)]">
              الميزانية الشهرية العامة
            </h2>
            <p className="text-xs text-[var(--text-muted)]">{getMonthLabel(month)}</p>
          </div>
          {overallBudget && overallPct >= 80 && (
            <div
              className={`px-3 py-1 rounded-lg text-xs flex items-center gap-1.5 ${
                overallPct >= 100
                  ? 'bg-[var(--negative-soft)] text-[var(--negative)]'
                  : 'bg-[var(--warning-soft)] text-[var(--warning)]'
              }`}
            >
              <AlertTriangle size={15} strokeWidth={1.5} />
              <span>
                {overallPct >= 100
                  ? 'تم تجاوز الميزانية الشهرية'
                  : 'اقتربت من الحد الأقصى للميزانية'}
              </span>
            </div>
          )}
        </div>

        <form onSubmit={handleSaveOverall} className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[200px]">
            <label className="block text-xs text-[var(--text-muted)] mb-1">
              سقف المصاريف للشهر (دج)
            </label>
            <input
              type="number"
              min="0"
              step="any"
              dir="ltr"
              value={overallInput || (overallBudget ? String(overallBudget.amount) : '')}
              onChange={(e) => setOverallInput(e.target.value)}
              placeholder="مثال: 40000"
              className="ledger-input w-full h-10 px-3 rounded-lg text-sm font-mono-num text-end"
            />
          </div>
          <button
            type="submit"
            disabled={savingBudgetKey === 'overall'}
            className="ledger-btn-primary h-10 px-5 rounded-lg text-sm font-medium flex items-center gap-1.5"
          >
            <Check size={18} strokeWidth={1.5} />
            <span>حفظ الميزانية</span>
          </button>
        </form>

        {overallBudget && overallAmount > 0 && (
          <div className="space-y-2 pt-2">
            <div className="flex items-center justify-between text-xs font-mono-num">
              <span className="text-[var(--text-secondary)]">
                المصروف: {formatDZD(overallSpent)}
              </span>
              <span className="text-[var(--text-primary)] font-medium">
                المتبقي: {formatDZD(overallBudget.remaining ?? overallAmount - overallSpent)} ({overallPct}%)
              </span>
            </div>
            <div className="h-2.5 rounded-full bg-[var(--bg-raised)] overflow-hidden flex justify-start">
              <div
                className={`h-full rounded-full ${
                  overallPct >= 100
                    ? 'bg-[var(--negative)]'
                    : overallPct >= 80
                    ? 'bg-[var(--warning)]'
                    : 'bg-[var(--accent)]'
                }`}
                style={{ width: `${Math.min(100, overallPct)}%` }}
              />
            </div>
          </div>
        )}
      </section>

      {/* Per-Category Budgets */}
      <section className="ledger-card rounded-2xl p-5 space-y-4">
        <div>
          <h2 className="text-base font-medium text-[var(--text-primary)]">
            ميزانيات التصنيفات
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            حدد سقفاً لكل تصنيف مع تنبيهات تلقائية عند 80% و 100%
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {expenseCategories.map((cat) => {
            const existing = monthBudgets.find((b) => b.categoryId === cat.id);
            const draftVal =
              catBudgetDrafts[cat.id] !== undefined
                ? catBudgetDrafts[cat.id]
                : existing
                ? String(existing.amount)
                : '';
            const spent = existing?.spent ?? 0;
            const amount = existing?.amount ?? 0;
            const pct = amount > 0 ? Math.round((spent / amount) * 100) : 0;

            return (
              <div
                key={cat.id}
                className="p-3.5 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: cat.color }}
                    />
                    <span className="text-sm font-medium text-[var(--text-primary)] truncate">
                      {cat.name}
                    </span>
                  </div>
                  {amount > 0 && pct >= 80 && (
                    <span
                      className={`text-[11px] px-2 py-0.5 rounded font-mono-num ${
                        pct >= 100
                          ? 'bg-[var(--negative-soft)] text-[var(--negative)]'
                          : 'bg-[var(--warning-soft)] text-[var(--warning)]'
                      }`}
                    >
                      {pct}%
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    step="any"
                    dir="ltr"
                    value={draftVal}
                    onChange={(e) =>
                      setCatBudgetDrafts((prev) => ({
                        ...prev,
                        [cat.id]: e.target.value,
                      }))
                    }
                    placeholder="0"
                    className="ledger-input flex-1 h-9 px-2.5 rounded-lg text-sm font-mono-num text-end"
                  />
                  <button
                    type="button"
                    disabled={savingBudgetKey === cat.id}
                    onClick={() => handleSaveCategoryBudget(cat.id)}
                    className="ledger-btn-secondary h-9 px-3 rounded-lg text-xs font-medium"
                  >
                    حفظ
                  </button>
                </div>

                {amount > 0 && (
                  <div className="space-y-1">
                    <div className="h-1.5 rounded-full bg-[var(--bg-raised)] overflow-hidden flex justify-start">
                      <div
                        className={`h-full rounded-full ${
                          pct >= 100
                            ? 'bg-[var(--negative)]'
                            : pct >= 80
                            ? 'bg-[var(--warning)]'
                            : 'bg-[var(--accent)]'
                        }`}
                        style={{ width: `${Math.min(100, pct)}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[11px] text-[var(--text-muted)] font-mono-num">
                      <span>مصروف: {formatDZD(spent)}</span>
                      <span>متبقي: {formatDZD(existing?.remaining ?? amount - spent)}</span>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Recurring Expenses */}
      <section className="ledger-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Repeat size={18} strokeWidth={1.5} className="text-[var(--accent)]" />
            <div>
              <h2 className="text-base font-medium text-[var(--text-primary)]">
                العمليات المتكررة
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                الإيجار، الفواتير، الاشتراكات، أو الراتب الشهري
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={processingDue}
              onClick={handleProcessDue}
              className="ledger-btn-secondary h-9 px-3 rounded-lg text-xs font-medium flex items-center gap-1.5"
            >
              <Play size={15} strokeWidth={1.5} />
              <span>
                {processingDue
                  ? 'جاري التطبيق'
                  : dueCount > 0
                  ? `تطبيق المستحقة (${dueCount})`
                  : 'فحص المستحقة'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setShowRecForm((v) => !v)}
              className="ledger-btn-primary h-9 px-3.5 rounded-lg text-xs font-medium flex items-center gap-1.5"
            >
              <Plus size={16} strokeWidth={1.5} />
              <span>إضافة متكررة</span>
            </button>
          </div>
        </div>

        {processMessage && (
          <div className="p-2.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] text-xs">
            {processMessage}
          </div>
        )}

        {showRecForm && (
          <form
            onSubmit={handleCreateRec}
            className="p-4 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-3"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-[var(--text-primary)]">
                عملية متكررة جديدة
              </span>
              <button
                type="button"
                onClick={() => setShowRecForm(false)}
                className="text-[var(--text-muted)]"
              >
                <X size={16} strokeWidth={1.5} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                required
                value={recName}
                onChange={(e) => setRecName(e.target.value)}
                placeholder="الاسم (مثال: اشتراك الإنترنت)"
                className="ledger-input h-9 px-3 rounded-lg text-sm"
              />
              <input
                type="number"
                min="0.01"
                step="any"
                dir="ltr"
                required
                value={recAmount}
                onChange={(e) => setRecAmount(e.target.value)}
                placeholder="المبلغ (دج)"
                className="ledger-input h-9 px-3 rounded-lg text-sm font-mono-num text-end"
              />
              <select
                value={recType}
                onChange={(e) => setRecType(e.target.value as 'expense' | 'income')}
                className="ledger-input h-9 px-2.5 rounded-lg text-sm"
              >
                <option value="expense">مصروف</option>
                <option value="income">دخل</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <select
                value={recCategoryId || categories.find((c) => c.type === recType)?.id || ''}
                onChange={(e) => setRecCategoryId(e.target.value)}
                className="ledger-input h-9 px-2.5 rounded-lg text-xs"
              >
                {categories
                  .filter((c) => c.type === recType)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>

              <select
                value={recWalletId || defaultWallet?.id || ''}
                onChange={(e) => setRecWalletId(e.target.value)}
                className="ledger-input h-9 px-2.5 rounded-lg text-xs"
              >
                {wallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>

              <select
                value={recFrequency}
                onChange={(e) => setRecFrequency(e.target.value as RecurringFrequency)}
                className="ledger-input h-9 px-2.5 rounded-lg text-xs"
              >
                <option value="daily">يومي</option>
                <option value="weekly">أسبوعي</option>
                <option value="monthly">شهري</option>
                <option value="yearly">سنوي</option>
              </select>

              <input
                type="date"
                value={recNextDueDate}
                onChange={(e) => setRecNextDueDate(e.target.value)}
                className="ledger-input h-9 px-2.5 rounded-lg text-xs font-mono-num"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="ledger-btn-primary h-9 px-4 rounded-lg text-xs font-medium"
              >
                حفظ العملية المتكررة
              </button>
            </div>
          </form>
        )}

        {recurringExpenses.length === 0 ? (
          <div className="py-6 text-center text-sm text-[var(--text-muted)]">
            لا توجد عمليات متكررة مسجلة
          </div>
        ) : (
          <div className="divide-y divide-[var(--hairline)]">
            {recurringExpenses.map((rec) => {
              const cat = rec.categoryId ? categoryMap.get(rec.categoryId) : undefined;
              const wal = walletMap.get(rec.walletId);
              return (
                <div
                  key={rec.id}
                  className="py-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-[var(--text-primary)]">
                        <bdi>{rec.name}</bdi>
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[var(--bg-raised)] text-[11px] text-[var(--text-secondary)]">
                        {FREQUENCY_LABELS[rec.frequency] || rec.frequency}
                      </span>
                      {!rec.isActive && (
                        <span className="px-2 py-0.5 rounded bg-[var(--bg-raised)] text-[11px] text-[var(--text-muted)]">
                          متوقف
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[var(--text-muted)] flex flex-wrap items-center gap-2 mt-0.5">
                      <span>{cat?.name || 'أخرى'}</span>
                      <span>•</span>
                      <span>{wal?.name || 'الكاش'}</span>
                      <span>•</span>
                      <span className="font-mono-num">
                        الاستحقاق القادم: {formatDateShort(rec.nextDueDate)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <span
                      className={`font-mono-num text-sm font-medium ${
                        rec.type === 'income' ? 'text-[var(--accent)]' : 'text-[var(--negative)]'
                      }`}
                    >
                      {formatDZD(rec.amount)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onToggleRecurring(rec.id, !rec.isActive)}
                      className="ledger-btn-secondary h-8 px-2.5 rounded-lg text-xs"
                    >
                      {rec.isActive ? 'إيقاف' : 'تفعيل'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteRecurring(rec.id)}
                      className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--negative)]"
                      aria-label="حذف"
                    >
                      <Trash2 size={16} strokeWidth={1.5} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
