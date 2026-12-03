'use client';

import React, { useMemo, useState } from 'react';
import {
  Check,
  Compass,
  Copy,
  Edit3,
  Plus,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  computeSplitBillSettlements,
  formatSplitBillWhatsappText,
} from '@/lib/ai/forecast';
import type { Category, Outing, SplitParticipant, Transaction, Wallet } from '@/types';
import { formatDateShort, formatDZD, getTodayISO } from './format';

interface OutingsViewProps {
  outings: Outing[];
  transactions: Transaction[];
  categories: Category[];
  wallets: Wallet[];
  onCreateOuting: (payload: {
    name: string;
    budgetAmount: number;
    date: string;
    includeInMonthlyBudget: boolean;
    notes: string | null;
  }) => Promise<void>;
  onUpdateOuting: (
    id: string,
    payload: Partial<{
      name: string;
      budgetAmount: number;
      date: string;
      includeInMonthlyBudget: boolean;
      status: 'active' | 'completed';
      notes: string | null;
      splitParticipants: SplitParticipant[];
    }>
  ) => Promise<void>;
  onDeleteOuting: (id: string) => Promise<void>;
  onAddOutingExpense: (payload: {
    type: 'expense';
    amount: number;
    description: string;
    categoryId: string | null;
    walletId: string;
    outingId: string;
    date: string;
    source: 'manual';
  }) => Promise<void>;
}

export function OutingsView({
  outings,
  transactions,
  categories,
  wallets,
  onCreateOuting,
  onUpdateOuting,
  onDeleteOuting,
  onAddOutingExpense,
}: OutingsViewProps) {
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [budgetAmount, setBudgetAmount] = useState('');
  const [date, setDate] = useState(getTodayISO());
  const [includeInMonthlyBudget, setIncludeInMonthlyBudget] = useState(true);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Dedicated inline expense form per outing
  const [expenseOutingId, setExpenseOutingId] = useState<string | null>(null);
  const [expAmount, setExpAmount] = useState('');
  const [expDesc, setExpDesc] = useState('');
  const [expCategoryId, setExpCategoryId] = useState('');
  const [expWalletId, setExpWalletId] = useState('');
  const [expDate, setExpDate] = useState(getTodayISO());

  // Split Bill state
  const [splitOutingId, setSplitOutingId] = useState<string | null>(null);
  const [partName, setPartName] = useState('');
  const [partPaid, setPartPaid] = useState('');
  const [copiedSplitId, setCopiedSplitId] = useState<string | null>(null);

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === 'expense'),
    [categories]
  );
  const defaultWallet = useMemo(
    () => wallets.find((w) => w.isDefault) || wallets.find((w) => w.name === 'الكاش') || wallets[0],
    [wallets]
  );
  const defaultOutingCategory = useMemo(
    () =>
      expenseCategories.find((c) => c.name.includes('الخرجات')) ||
      expenseCategories[0],
    [expenseCategories]
  );

  function openNewForm() {
    setEditingId(null);
    setName('');
    setBudgetAmount('');
    setDate(getTodayISO());
    setIncludeInMonthlyBudget(true);
    setNotes('');
    setError(null);
    setShowForm(true);
  }

  function openEditForm(o: Outing) {
    setEditingId(o.id);
    setName(o.name);
    setBudgetAmount(String(o.budgetAmount));
    setDate(o.date);
    setIncludeInMonthlyBudget(o.includeInMonthlyBudget);
    setNotes(o.notes || '');
    setError(null);
    setShowForm(true);
  }

  async function handleSaveOuting(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const num = Number(budgetAmount);
    if (!name.trim()) {
      setError('يرجى إدخال اسم الخرجة');
      return;
    }
    if (!Number.isFinite(num) || num <= 0) {
      setError('يرجى إدخال ميزانية صحيحة أكبر من صفر');
      return;
    }

    setSaving(true);
    try {
      if (editingId) {
        await onUpdateOuting(editingId, {
          name: name.trim(),
          budgetAmount: num,
          date,
          includeInMonthlyBudget,
          notes: notes.trim() || null,
        });
      } else {
        await onCreateOuting({
          name: name.trim(),
          budgetAmount: num,
          date,
          includeInMonthlyBudget,
          notes: notes.trim() || null,
        });
      }
      setShowForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ الخرجة');
    } finally {
      setSaving(false);
    }
  }

  async function handleAddExpense(e: React.FormEvent, outingId: string) {
    e.preventDefault();
    const num = Number(expAmount);
    if (!Number.isFinite(num) || num <= 0 || !expDesc.trim()) return;

    await onAddOutingExpense({
      type: 'expense',
      amount: num,
      description: expDesc.trim(),
      categoryId: expCategoryId || defaultOutingCategory?.id || null,
      walletId: expWalletId || defaultWallet?.id || '',
      outingId,
      date: expDate || getTodayISO(),
      source: 'manual',
    });

    setExpAmount('');
    setExpDesc('');
    setExpenseOutingId(null);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-medium text-[var(--text-primary)]">إدارة الخرجات</h2>
          <p className="text-sm text-[var(--text-secondary)]">
            خصص ميزانية مستقلة لكل خرجة أو رحلة، مع خيار احتسابها أو فصلها عن الميزانية الشهرية
          </p>
        </div>
        <button
          type="button"
          onClick={openNewForm}
          className="ledger-btn-primary h-10 px-4 rounded-xl text-sm font-medium flex items-center gap-2"
        >
          <Plus size={18} strokeWidth={1.5} />
          <span>خرجة جديدة</span>
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleSaveOuting} className="ledger-card rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-medium text-[var(--text-primary)]">
              {editingId ? 'تعديل الخرجة' : 'إنشاء خرجة جديدة'}
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X size={18} strokeWidth={1.5} />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">اسم الخرجة</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="مثال: رحلة تيبازة"
                className="ledger-input w-full h-10 px-3 rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">الميزانية (دج)</label>
              <input
                type="number"
                min="1"
                step="any"
                dir="ltr"
                required
                value={budgetAmount}
                onChange={(e) => setBudgetAmount(e.target.value)}
                placeholder="5000"
                className="ledger-input w-full h-10 px-3 rounded-lg text-sm font-mono-num text-end"
              />
            </div>

            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">التاريخ</label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="ledger-input w-full h-10 px-3 rounded-lg text-sm font-mono-num"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <label className="flex items-center gap-2.5 text-sm text-[var(--text-primary)] cursor-pointer">
              <input
                type="checkbox"
                checked={includeInMonthlyBudget}
                onChange={(e) => setIncludeInMonthlyBudget(e.target.checked)}
                className="w-4 h-4 accent-[var(--accent)]"
              />
              <span>احتساب مصاريف هذه الخرجة ضمن الميزانية الشهرية</span>
            </label>

            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="ملاحظات (اختياري)"
              className="ledger-input w-full h-10 px-3 rounded-lg text-sm"
            />
          </div>

          {error && (
            <div className="p-2.5 rounded-lg bg-[var(--negative-soft)] text-[var(--negative)] text-xs">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="ledger-btn-secondary h-9 px-4 rounded-lg text-sm"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="ledger-btn-primary h-9 px-4 rounded-lg text-sm font-medium flex items-center gap-1.5"
            >
              <Check size={18} strokeWidth={1.5} />
              <span>{saving ? 'جاري الحفظ' : 'حفظ الخرجة'}</span>
            </button>
          </div>
        </form>
      )}

      {outings.length === 0 ? (
        <div className="ledger-card rounded-2xl p-10 text-center space-y-2">
          <Compass size={24} strokeWidth={1.5} className="mx-auto text-[var(--text-muted)]" />
          <div className="text-sm text-[var(--text-secondary)]">لا توجد خرجات مسجلة بعد</div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {outings.map((outing) => {
            const outingTxs = transactions.filter(
              (t) => t.outingId === outing.id && t.type === 'expense'
            );
            const spent =
              typeof outing.spent === 'number'
                ? outing.spent
                : outingTxs.reduce((s, t) => s + t.amount, 0);
            const remaining =
              typeof outing.remaining === 'number'
                ? outing.remaining
                : outing.budgetAmount - spent;
            const pct =
              outing.budgetAmount > 0
                ? Math.round((spent / outing.budgetAmount) * 100)
                : 0;
            const barColor =
              pct >= 100
                ? 'bg-[var(--negative)]'
                : pct >= 80
                ? 'bg-[var(--warning)]'
                : 'bg-[var(--accent)]';

            const isAddingExpense = expenseOutingId === outing.id;

            return (
              <div key={outing.id} className="ledger-card rounded-2xl p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-medium text-[var(--text-primary)]">
                        <bdi>{outing.name}</bdi>
                      </h3>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] ${
                          outing.includeInMonthlyBudget
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'bg-[var(--bg-raised)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {outing.includeInMonthlyBudget
                          ? 'مشمولة في الميزانية الشهرية'
                          : 'مستقلة عن الميزانية الشهرية'}
                      </span>
                    </div>
                    <div className="text-xs text-[var(--text-muted)] font-mono-num mt-1">
                      {formatDateShort(outing.date)}
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditForm(outing)}
                      className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      aria-label="تعديل الخرجة"
                    >
                      <Edit3 size={16} strokeWidth={1.5} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteOuting(outing.id)}
                      className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--negative)]"
                      aria-label="حذف الخرجة"
                    >
                      <Trash2 size={16} strokeWidth={1.5} />
                    </button>
                  </div>
                </div>

                {/* Budget vs Actual */}
                <div className="grid grid-cols-3 gap-2 p-3 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] text-center">
                  <div>
                    <div className="text-[11px] text-[var(--text-muted)]">الميزانية</div>
                    <div className="text-sm font-mono-num font-medium text-[var(--text-primary)]">
                      {formatDZD(outing.budgetAmount)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--text-muted)]">المصروف</div>
                    <div className="text-sm font-mono-num font-medium text-[var(--negative)]">
                      {formatDZD(spent)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--text-muted)]">المتبقي</div>
                    <div
                      className={`text-sm font-mono-num font-medium ${
                        remaining < 0 ? 'text-[var(--negative)]' : 'text-[var(--accent)]'
                      }`}
                    >
                      {formatDZD(remaining)}
                    </div>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="h-2 rounded-full bg-[var(--bg-raised)] overflow-hidden flex justify-start">
                    <div
                      className={`h-full rounded-full ${barColor}`}
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs text-[var(--text-muted)] font-mono-num">
                    <span>نسبة الاستهلاك: {pct}%</span>
                    <span>{outingTxs.length} عمليات</span>
                  </div>
                </div>

                {/* Inline Add Expense inside Outing */}
                {isAddingExpense ? (
                  <form
                    onSubmit={(e) => handleAddExpense(e, outing.id)}
                    className="p-3 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-2.5"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="number"
                        min="0.01"
                        step="any"
                        dir="ltr"
                        required
                        value={expAmount}
                        onChange={(e) => setExpAmount(e.target.value)}
                        placeholder="المبلغ (دج)"
                        className="ledger-input h-9 px-2.5 rounded-lg text-sm font-mono-num text-end"
                      />
                      <input
                        type="text"
                        required
                        value={expDesc}
                        onChange={(e) => setExpDesc(e.target.value)}
                        placeholder="الوصف (مثال: غداء، تذاكر)"
                        className="ledger-input h-9 px-2.5 rounded-lg text-sm"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <select
                        value={expCategoryId || defaultOutingCategory?.id || ''}
                        onChange={(e) => setExpCategoryId(e.target.value)}
                        className="ledger-input h-9 px-2 rounded-lg text-xs"
                      >
                        {expenseCategories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                      <select
                        value={expWalletId || defaultWallet?.id || ''}
                        onChange={(e) => setExpWalletId(e.target.value)}
                        className="ledger-input h-9 px-2 rounded-lg text-xs"
                      >
                        {wallets.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name}
                          </option>
                        ))}
                      </select>
                      <input
                        type="date"
                        value={expDate}
                        onChange={(e) => setExpDate(e.target.value)}
                        className="ledger-input h-9 px-2 rounded-lg text-xs font-mono-num"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setExpenseOutingId(null)}
                        className="ledger-btn-secondary h-8 px-3 rounded-lg text-xs"
                      >
                        إلغاء
                      </button>
                      <button
                        type="submit"
                        className="ledger-btn-primary h-8 px-3 rounded-lg text-xs font-medium"
                      >
                        إضافة للخرجة
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setExpenseOutingId(outing.id);
                          setExpDate(outing.date || getTodayISO());
                        }}
                        className="ledger-btn-secondary h-8 px-3 rounded-lg text-xs flex items-center gap-1.5"
                      >
                        <Plus size={15} strokeWidth={1.5} />
                        <span>إضافة مصروف للخرجة</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSplitOutingId((prev) => (prev === outing.id ? null : outing.id))
                        }
                        className="ledger-btn-secondary h-8 px-3 rounded-lg text-xs flex items-center gap-1.5"
                      >
                        <Users size={14} strokeWidth={1.5} />
                        <span>تقسيم الفاتورة</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        onUpdateOuting(outing.id, {
                          includeInMonthlyBudget: !outing.includeInMonthlyBudget,
                        })
                      }
                      className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      {outing.includeInMonthlyBudget ? 'فصل عن ميزانية الشهر' : 'ضم لميزانية الشهر'}
                    </button>
                  </div>
                )}

                {splitOutingId === outing.id && (() => {
                  const parts = outing.splitParticipants || [];
                  const split = computeSplitBillSettlements(parts);
                  return (
                    <div className="p-3.5 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[var(--text-primary)]">
                          تقسيم فاتورة الأصدقاء
                        </span>
                        {parts.length > 0 && (
                          <span className="font-mono-num text-[var(--text-muted)]">
                            حصة الفرد: {formatDZD(split.perPerson)}
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={partName}
                          onChange={(e) => setPartName(e.target.value)}
                          placeholder="اسم الصديق"
                          className="ledger-input h-8 px-2.5 rounded-lg text-xs"
                        />
                        <input
                          type="number"
                          min="0"
                          step="any"
                          dir="ltr"
                          value={partPaid}
                          onChange={(e) => setPartPaid(e.target.value)}
                          placeholder="كم دفع (دج)"
                          className="ledger-input h-8 px-2.5 rounded-lg text-xs font-mono-num text-end"
                        />
                        <button
                          type="button"
                          disabled={!partName.trim()}
                          onClick={async () => {
                            const next: SplitParticipant[] = [
                              ...parts,
                              {
                                id: Math.random().toString(36).slice(2, 10),
                                name: partName.trim(),
                                paid: Number(partPaid) || 0,
                              },
                            ];
                            await onUpdateOuting(outing.id, { splitParticipants: next });
                            setPartName('');
                            setPartPaid('');
                          }}
                          className="ledger-btn-primary h-8 px-3 rounded-lg text-xs font-medium disabled:opacity-40"
                        >
                          إضافة مشارك
                        </button>
                      </div>

                      {parts.length > 0 && (
                        <div className="space-y-1.5 text-xs">
                          {parts.map((p) => (
                            <div
                              key={p.id}
                              className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--hairline)]"
                            >
                              <span className="text-[var(--text-primary)]">{p.name}</span>
                              <div className="flex items-center gap-2">
                                <span className="font-mono-num text-[var(--text-secondary)]">
                                  دفع {formatDZD(p.paid)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateOuting(outing.id, {
                                      splitParticipants: parts.filter((x) => x.id !== p.id),
                                    })
                                  }
                                  className="text-[var(--text-muted)] hover:text-[var(--negative)]"
                                >
                                  <X size={13} strokeWidth={1.5} />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {split.transfers.length > 0 && (
                        <div className="space-y-1 text-xs pt-1 border-t border-[var(--hairline)]">
                          <div className="text-[var(--text-muted)]">التسوية المطلوبة:</div>
                          {split.transfers.map((t, idx) => (
                            <div key={idx} className="text-[var(--text-primary)]">
                              <span className="font-medium">{t.from}</span> يدفع لـ{' '}
                              <span className="font-medium">{t.to}</span>:{' '}
                              <span className="font-mono-num text-[var(--accent)] font-medium">
                                {formatDZD(t.amount)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {parts.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(
                              formatSplitBillWhatsappText(outing.name, parts)
                            );
                            setCopiedSplitId(outing.id);
                            setTimeout(() => setCopiedSplitId(null), 2000);
                          }}
                          className="ledger-btn-secondary h-8 px-3 rounded-lg text-xs inline-flex items-center gap-1.5"
                        >
                          <Copy size={13} strokeWidth={1.5} />
                          <span>
                            {copiedSplitId === outing.id ? 'تم نسخ ملخص واتساب' : 'نسخ ملخص واتساب'}
                          </span>
                        </button>
                      )}
                    </div>
                  );
                })()}

                {outingTxs.length > 0 && (
                  <div className="pt-2 border-t border-[var(--hairline)] space-y-1.5 max-h-40 overflow-y-auto">
                    {outingTxs.map((tx) => (
                      <div
                        key={tx.id}
                        className="flex items-center justify-between text-xs py-1"
                      >
                        <span className="text-[var(--text-secondary)] truncate">
                          <bdi>{tx.description}</bdi>
                        </span>
                        <span className="font-mono-num text-[var(--negative)] shrink-0">
                          {formatDZD(tx.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
