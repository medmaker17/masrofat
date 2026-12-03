'use client';

import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Landmark,
  Plus,
  Target,
  Trash2,
} from 'lucide-react';
import type { DebtDirection, DebtItem, SavingsGoal, Wallet } from '@/types';
import { formatDateShort, formatDZD, getTodayISO } from './format';

interface DebtsGoalsViewProps {
  debts: DebtItem[];
  savingsGoals: SavingsGoal[];
  wallets: Wallet[];
  onCreateDebt: (payload: {
    personName: string;
    direction: DebtDirection;
    totalAmount: number;
    dueDate?: string | null;
    walletId?: string | null;
    notes?: string | null;
  }) => Promise<void>;
  onRecordDebtPayment: (id: string, amount: number, walletId?: string | null) => Promise<void>;
  onDeleteDebt: (id: string) => Promise<void>;
  onCreateGoal: (payload: {
    name: string;
    targetAmount: number;
    savedAmount?: number;
    targetDate?: string | null;
    walletId?: string | null;
    color?: string;
  }) => Promise<void>;
  onContributeGoal: (id: string, deltaAmount: number, walletId?: string | null) => Promise<void>;
  onDeleteGoal: (id: string) => Promise<void>;
}

export function DebtsGoalsView({
  debts,
  savingsGoals,
  wallets,
  onCreateDebt,
  onRecordDebtPayment,
  onDeleteDebt,
  onCreateGoal,
  onContributeGoal,
  onDeleteGoal,
}: DebtsGoalsViewProps) {
  const [section, setSection] = useState<'debts' | 'goals'>('debts');
  const [debtFilter, setDebtFilter] = useState<'all' | 'open' | 'owed_to_me' | 'owed_by_me' | 'settled'>('all');

  // Debt form
  const [personName, setPersonName] = useState('');
  const [direction, setDirection] = useState<DebtDirection>('owed_to_me');
  const [debtAmount, setDebtAmount] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [debtNotes, setDebtNotes] = useState('');
  const [debtBusy, setDebtBusy] = useState(false);

  // Payment inline state
  const [payAmounts, setPayAmounts] = useState<Record<string, string>>({});
  const [payWallets, setPayWallets] = useState<Record<string, string>>({});

  // Goal form
  const [goalName, setGoalName] = useState('');
  const [goalTarget, setGoalTarget] = useState('');
  const [goalSaved, setGoalSaved] = useState('0');
  const [goalDate, setGoalDate] = useState('');
  const [goalColor, setGoalColor] = useState('#15803d');
  const [goalBusy, setGoalBusy] = useState(false);

  // Goal contribution inline state
  const [goalDelta, setGoalDelta] = useState<Record<string, string>>({});
  const [goalWallets, setGoalWallets] = useState<Record<string, string>>({});

  const todayISO = getTodayISO();

  const summary = useMemo(() => {
    let owedToMe = 0;
    let owedByMe = 0;
    for (const d of debts) {
      const rem = Math.max(0, d.totalAmount - d.paidAmount);
      if (d.direction === 'owed_to_me') owedToMe += rem;
      else owedByMe += rem;
    }
    const totalSaved = savingsGoals.reduce((sum, g) => sum + g.savedAmount, 0);
    return { owedToMe, owedByMe, totalSaved };
  }, [debts, savingsGoals]);

  const filteredDebts = useMemo(() => {
    return debts.filter((d) => {
      if (debtFilter === 'open') return d.status === 'open';
      if (debtFilter === 'settled') return d.status === 'settled';
      if (debtFilter === 'owed_to_me') return d.direction === 'owed_to_me';
      if (debtFilter === 'owed_by_me') return d.direction === 'owed_by_me';
      return true;
    });
  }, [debts, debtFilter]);

  async function handleAddDebt(e: React.FormEvent) {
    e.preventDefault();
    const num = Number(debtAmount);
    if (!personName.trim() || !Number.isFinite(num) || num <= 0) return;
    setDebtBusy(true);
    try {
      await onCreateDebt({
        personName: personName.trim(),
        direction,
        totalAmount: num,
        dueDate: dueDate || null,
        notes: debtNotes.trim() || null,
      });
      setPersonName('');
      setDebtAmount('');
      setDueDate('');
      setDebtNotes('');
    } finally {
      setDebtBusy(false);
    }
  }

  async function handleAddGoal(e: React.FormEvent) {
    e.preventDefault();
    const target = Number(goalTarget);
    const initial = Number(goalSaved) || 0;
    if (!goalName.trim() || !Number.isFinite(target) || target <= 0) return;
    setGoalBusy(true);
    try {
      await onCreateGoal({
        name: goalName.trim(),
        targetAmount: target,
        savedAmount: initial,
        targetDate: goalDate || null,
        color: goalColor,
      });
      setGoalName('');
      setGoalTarget('');
      setGoalSaved('0');
      setGoalDate('');
    } finally {
      setGoalBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Summary Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="ledger-card rounded-xl p-5">
          <div className="text-xs text-[var(--text-secondary)] mb-1">ديون لي عند الغير (سلفتلو)</div>
          <div className="text-2xl font-medium font-mono-num text-[var(--accent)]">
            {formatDZD(summary.owedToMe)}
          </div>
        </div>
        <div className="ledger-card rounded-xl p-5">
          <div className="text-xs text-[var(--text-secondary)] mb-1">كريدي عليّ للغير (سلفني)</div>
          <div className="text-2xl font-medium font-mono-num text-[var(--negative)]">
            {formatDZD(summary.owedByMe)}
          </div>
        </div>
        <div className="ledger-card rounded-xl p-5">
          <div className="text-xs text-[var(--text-secondary)] mb-1">إجمالي الحصالة والادخار</div>
          <div className="text-2xl font-medium font-mono-num text-[var(--text-primary)]">
            {formatDZD(summary.totalSaved)}
          </div>
        </div>
      </section>

      {/* Section Switcher */}
      <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-raised)] w-fit">
        <button
          type="button"
          onClick={() => setSection('debts')}
          className={`h-9 px-4 rounded-lg text-sm font-medium flex items-center gap-2 transition-colors ${
            section === 'debts'
              ? 'bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--hairline)]'
              : 'text-[var(--text-secondary)]'
          }`}
        >
          <Landmark size={16} strokeWidth={1.5} />
          <span>دفتر الديون والكريدي</span>
        </button>
        <button
          type="button"
          onClick={() => setSection('goals')}
          className={`h-9 px-4 rounded-lg text-sm font-medium flex items-center gap-2 transition-colors ${
            section === 'goals'
              ? 'bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--hairline)]'
              : 'text-[var(--text-secondary)]'
          }`}
        >
          <Target size={16} strokeWidth={1.5} />
          <span>أهداف الادخار (الحصالة)</span>
        </button>
      </div>

      {section === 'debts' ? (
        <div className="space-y-4">
          <form onSubmit={handleAddDebt} className="ledger-card rounded-2xl p-5 space-y-3">
            <h2 className="text-base font-medium text-[var(--text-primary)]">إضافة دين أو كريدي</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              <input
                type="text"
                required
                value={personName}
                onChange={(e) => setPersonName(e.target.value)}
                placeholder="اسم الشخص أو المتجر"
                className="ledger-input h-9 px-3 rounded-lg text-sm"
              />
              <select
                value={direction}
                onChange={(e) => setDirection(e.target.value as DebtDirection)}
                className="ledger-input h-9 px-2.5 rounded-lg text-sm"
              >
                <option value="owed_to_me">سلفتلو (لي عنده)</option>
                <option value="owed_by_me">سلفني / كريدي (عليّ له)</option>
              </select>
              <input
                type="number"
                min="1"
                step="any"
                dir="ltr"
                required
                value={debtAmount}
                onChange={(e) => setDebtAmount(e.target.value)}
                placeholder="المبلغ (دج)"
                className="ledger-input h-9 px-3 rounded-lg text-sm font-mono-num text-end"
              />
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                aria-label="تاريخ الاستحقاق"
                className="ledger-input h-9 px-2.5 rounded-lg text-xs font-mono-num"
              />
              <input
                type="text"
                value={debtNotes}
                onChange={(e) => setDebtNotes(e.target.value)}
                placeholder="ملاحظة (اختياري)"
                className="ledger-input h-9 px-3 rounded-lg text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={debtBusy}
              className="ledger-btn-primary h-9 px-4 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Plus size={15} strokeWidth={1.5} />
              <span>حفظ السجل</span>
            </button>
          </form>

          <div className="flex flex-wrap gap-2">
            {(
              [
                ['all', 'الكل'],
                ['open', 'نشطة'],
                ['owed_to_me', 'لي عند الغير'],
                ['owed_by_me', 'عليّ للغير'],
                ['settled', 'مسددة'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setDebtFilter(key)}
                className={`h-8 px-3 rounded-lg text-xs border transition-colors ${
                  debtFilter === key
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/40 font-medium'
                    : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--hairline)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {filteredDebts.length === 0 ? (
            <div className="ledger-card rounded-2xl p-8 text-center text-sm text-[var(--text-muted)]">
              لا توجد ديون مسجلة في هذا التصنيف
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredDebts.map((debt) => {
                const remaining = Math.max(0, debt.totalAmount - debt.paidAmount);
                const pct =
                  debt.totalAmount > 0
                    ? Math.round((debt.paidAmount / debt.totalAmount) * 100)
                    : 0;
                const isOverdue =
                  debt.status === 'open' && debt.dueDate && debt.dueDate < todayISO;
                const payVal = payAmounts[debt.id] || '';
                const selectedWallet = payWallets[debt.id] ?? '';

                return (
                  <div key={debt.id} className="ledger-card rounded-2xl p-5 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-medium text-[var(--text-primary)]">
                            <bdi>{debt.personName}</bdi>
                          </h3>
                          <span
                            className={`text-[11px] px-2 py-0.5 rounded-md ${
                              debt.direction === 'owed_to_me'
                                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                                : 'bg-[var(--negative-soft)] text-[var(--negative)]'
                            }`}
                          >
                            {debt.direction === 'owed_to_me' ? 'سلفتلو' : 'سلفني / كريدي'}
                          </span>
                          {debt.status === 'settled' && (
                            <span className="text-[11px] px-2 py-0.5 rounded-md bg-[var(--bg-raised)] text-[var(--text-muted)]">
                              مسدد
                            </span>
                          )}
                          {isOverdue && (
                            <span className="text-[11px] px-2 py-0.5 rounded-md bg-[var(--warning-soft)] text-[var(--warning)]">
                              متأخر
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[var(--text-muted)] mt-1 flex flex-wrap gap-2">
                          {debt.dueDate && (
                            <span className="font-mono-num">
                              الاستحقاق: {formatDateShort(debt.dueDate)}
                            </span>
                          )}
                          {debt.notes && <span>• {debt.notes}</span>}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onDeleteDebt(debt.id)}
                        className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--negative)]"
                        aria-label="حذف السجل"
                      >
                        <Trash2 size={16} strokeWidth={1.5} />
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-mono-num">
                        <span className="text-[var(--text-secondary)]">
                          المسدد: {formatDZD(debt.paidAmount)} / {formatDZD(debt.totalAmount)}
                        </span>
                        <span className="text-[var(--text-primary)] font-medium">
                          المتبقي: {formatDZD(remaining)}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-[var(--bg-raised)] overflow-hidden flex justify-start">
                        <div
                          className="h-full rounded-full bg-[var(--accent)]"
                          style={{ width: `${Math.min(100, pct)}%` }}
                        />
                      </div>
                    </div>

                    {debt.status === 'open' && (
                      <div className="pt-2 border-t border-[var(--hairline)] space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="number"
                            min="1"
                            max={remaining}
                            step="any"
                            dir="ltr"
                            value={payVal}
                            onChange={(e) =>
                              setPayAmounts((prev) => ({ ...prev, [debt.id]: e.target.value }))
                            }
                            placeholder={`مبلغ الدفعة (≤ ${remaining})`}
                            className="ledger-input h-8 px-2.5 rounded-lg text-xs font-mono-num text-end"
                          />
                          <select
                            value={selectedWallet}
                            onChange={(e) =>
                              setPayWallets((prev) => ({ ...prev, [debt.id]: e.target.value }))
                            }
                            className="ledger-input h-8 px-2 rounded-lg text-xs"
                          >
                            <option value="">بدون تعديل المحفظة</option>
                            {wallets.map((w) => (
                              <option key={w.id} value={w.id}>
                                ربط بـ {w.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={!payVal || Number(payVal) <= 0}
                            onClick={async () => {
                              await onRecordDebtPayment(
                                debt.id,
                                Number(payVal),
                                selectedWallet || null
                              );
                              setPayAmounts((prev) => ({ ...prev, [debt.id]: '' }));
                            }}
                            className="ledger-btn-secondary h-8 px-3 rounded-lg text-xs font-medium disabled:opacity-40"
                          >
                            تسجيل دفعة
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onRecordDebtPayment(debt.id, remaining, selectedWallet || null)
                            }
                            className="ledger-btn-primary h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1"
                          >
                            <CheckCircle2 size={14} strokeWidth={1.5} />
                            <span>تسديد كامل</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <form onSubmit={handleAddGoal} className="ledger-card rounded-2xl p-5 space-y-3">
            <h2 className="text-base font-medium text-[var(--text-primary)]">
              إنشاء هدف ادخار (الحصالة)
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              <input
                type="text"
                required
                value={goalName}
                onChange={(e) => setGoalName(e.target.value)}
                placeholder="مثال: هاتف جديد، سفر، صندوق طوارئ"
                className="ledger-input h-9 px-3 rounded-lg text-sm"
              />
              <input
                type="number"
                min="1"
                step="any"
                dir="ltr"
                required
                value={goalTarget}
                onChange={(e) => setGoalTarget(e.target.value)}
                placeholder="الهدف (دج)"
                className="ledger-input h-9 px-3 rounded-lg text-sm font-mono-num text-end"
              />
              <input
                type="number"
                min="0"
                step="any"
                dir="ltr"
                value={goalSaved}
                onChange={(e) => setGoalSaved(e.target.value)}
                placeholder="المدخر مسبقاً"
                className="ledger-input h-9 px-3 rounded-lg text-sm font-mono-num text-end"
              />
              <input
                type="date"
                value={goalDate}
                onChange={(e) => setGoalDate(e.target.value)}
                aria-label="التاريخ المستهدف"
                className="ledger-input h-9 px-2.5 rounded-lg text-xs font-mono-num"
              />
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={goalColor}
                  onChange={(e) => setGoalColor(e.target.value)}
                  className="w-9 h-9 rounded-lg border border-[var(--hairline)] bg-transparent cursor-pointer"
                />
                <button
                  type="submit"
                  disabled={goalBusy}
                  className="ledger-btn-primary flex-1 h-9 px-3 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5"
                >
                  <Plus size={15} strokeWidth={1.5} />
                  <span>إضافة الهدف</span>
                </button>
              </div>
            </div>
          </form>

          {savingsGoals.length === 0 ? (
            <div className="ledger-card rounded-2xl p-8 text-center text-sm text-[var(--text-muted)]">
              لا توجد أهداف ادخار مسجلة بعد
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {savingsGoals.map((goal) => {
                const remaining = Math.max(0, goal.targetAmount - goal.savedAmount);
                const pct =
                  goal.targetAmount > 0
                    ? Math.round((goal.savedAmount / goal.targetAmount) * 100)
                    : 0;
                const daysLeft =
                  goal.targetDate && goal.targetDate > todayISO
                    ? Math.max(
                        1,
                        Math.ceil(
                          (Date.parse(goal.targetDate) - Date.parse(todayISO)) / 86_400_000
                        )
                      )
                    : null;
                const dailyNeeded = daysLeft && remaining > 0 ? Math.ceil(remaining / daysLeft) : null;
                const monthlyNeeded =
                  daysLeft && remaining > 0
                    ? Math.ceil(remaining / Math.max(1, daysLeft / 30))
                    : null;

                const deltaVal = goalDelta[goal.id] || '';
                const walletSel = goalWallets[goal.id] ?? '';

                return (
                  <div key={goal.id} className="ledger-card rounded-2xl p-5 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span
                          className="w-3 h-3 rounded-full shrink-0"
                          style={{ backgroundColor: goal.color || '#15803d' }}
                        />
                        <div>
                          <h3 className="text-base font-medium text-[var(--text-primary)]">
                            <bdi>{goal.name}</bdi>
                          </h3>
                          {goal.targetDate && (
                            <div className="text-xs text-[var(--text-muted)] font-mono-num">
                              الموعد المستهدف: {formatDateShort(goal.targetDate)}
                            </div>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteGoal(goal.id)}
                        className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--negative)]"
                        aria-label="حذف الهدف"
                      >
                        <Trash2 size={16} strokeWidth={1.5} />
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-mono-num">
                        <span className="text-[var(--text-secondary)]">
                          {formatDZD(goal.savedAmount)} / {formatDZD(goal.targetAmount)}
                        </span>
                        <span className="text-[var(--accent)] font-medium">{pct}%</span>
                      </div>
                      <div className="h-2.5 rounded-full bg-[var(--bg-raised)] overflow-hidden flex justify-start">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.min(100, pct)}%`,
                            backgroundColor: goal.color || 'var(--accent)',
                          }}
                        />
                      </div>
                      {dailyNeeded !== null && monthlyNeeded !== null && (
                        <div className="text-[11px] text-[var(--text-muted)]">
                          لتصل في الموعد: وفّر تقريباً {formatDZD(dailyNeeded)} يومياً ({formatDZD(monthlyNeeded)} شهرياً)
                        </div>
                      )}
                    </div>

                    <div className="pt-2 border-t border-[var(--hairline)] space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="number"
                          min="1"
                          step="any"
                          dir="ltr"
                          value={deltaVal}
                          onChange={(e) =>
                            setGoalDelta((prev) => ({ ...prev, [goal.id]: e.target.value }))
                          }
                          placeholder="المبلغ (دج)"
                          className="ledger-input h-8 px-2.5 rounded-lg text-xs font-mono-num text-end"
                        />
                        <select
                          value={walletSel}
                          onChange={(e) =>
                            setGoalWallets((prev) => ({ ...prev, [goal.id]: e.target.value }))
                          }
                          className="ledger-input h-8 px-2 rounded-lg text-xs"
                        >
                          <option value="">بدون تعديل المحفظة</option>
                          {wallets.map((w) => (
                            <option key={w.id} value={w.id}>
                              ربط بـ {w.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={!deltaVal || Number(deltaVal) <= 0}
                          onClick={async () => {
                            await onContributeGoal(
                              goal.id,
                              Number(deltaVal),
                              walletSel || null
                            );
                            setGoalDelta((prev) => ({ ...prev, [goal.id]: '' }));
                          }}
                          className="ledger-btn-primary h-8 px-3 rounded-lg text-xs font-medium disabled:opacity-40"
                        >
                          + إيداع في الحصالة
                        </button>
                        <button
                          type="button"
                          disabled={!deltaVal || Number(deltaVal) <= 0 || goal.savedAmount <= 0}
                          onClick={async () => {
                            await onContributeGoal(
                              goal.id,
                              -Number(deltaVal),
                              walletSel || null
                            );
                            setGoalDelta((prev) => ({ ...prev, [goal.id]: '' }));
                          }}
                          className="ledger-btn-secondary h-8 px-3 rounded-lg text-xs font-medium disabled:opacity-40"
                        >
                          - سحب
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
