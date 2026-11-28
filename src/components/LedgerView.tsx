'use client';

import React, { useMemo, useState } from 'react';
import { Check, Edit3, Search, Trash2, X } from 'lucide-react';
import type { Category, Outing, Transaction, TransactionType, Wallet } from '@/types';
import {
  filterTransactionsByPeriod,
  formatDateShort,
  formatDZD,
  type PeriodRange,
} from './format';

interface LedgerViewProps {
  transactions: Transaction[];
  categories: Category[];
  wallets: Wallet[];
  outings: Outing[];
  periodRange: PeriodRange;
  onUpdateTransaction: (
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
  ) => Promise<void>;
  onDeleteTransaction: (id: string) => Promise<void>;
}

export function LedgerView({
  transactions,
  categories,
  wallets,
  outings,
  periodRange,
  onUpdateTransaction,
  onDeleteTransaction,
}: LedgerViewProps) {
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<'all' | TransactionType>('all');
  const [filterCategoryId, setFilterCategoryId] = useState('');
  const [filterOutingId, setFilterOutingId] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDesc, setEditDesc] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editType, setEditType] = useState<TransactionType>('expense');
  const [editCategoryId, setEditCategoryId] = useState('');
  const [editWalletId, setEditWalletId] = useState('');
  const [editDate, setEditDate] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);

  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const walletMap = useMemo(() => new Map(wallets.map((w) => [w.id, w])), [wallets]);
  const outingMap = useMemo(() => new Map(outings.map((o) => [o.id, o])), [outings]);

  const filtered = useMemo(() => {
    const base = filterTransactionsByPeriod(transactions, periodRange);
    const q = search.trim().toLowerCase();
    const minVal = minAmount ? Number(minAmount) : null;
    const maxVal = maxAmount ? Number(maxAmount) : null;

    return base.filter((tx) => {
      if (filterType !== 'all' && tx.type !== filterType) return false;
      if (filterCategoryId && tx.categoryId !== filterCategoryId) return false;
      if (filterOutingId && tx.outingId !== filterOutingId) return false;
      if (minVal !== null && Number.isFinite(minVal) && tx.amount < minVal) return false;
      if (maxVal !== null && Number.isFinite(maxVal) && tx.amount > maxVal) return false;
      if (q) {
        const descMatch = tx.description.toLowerCase().includes(q);
        const notesMatch = (tx.notes || '').toLowerCase().includes(q);
        const catName = tx.categoryId ? categoryMap.get(tx.categoryId)?.name.toLowerCase() || '' : '';
        if (!descMatch && !notesMatch && !catName.includes(q)) return false;
      }
      return true;
    });
  }, [
    transactions,
    periodRange,
    search,
    filterType,
    filterCategoryId,
    filterOutingId,
    minAmount,
    maxAmount,
    categoryMap,
  ]);

  function startEdit(tx: Transaction) {
    setEditingId(tx.id);
    setEditDesc(tx.description);
    setEditAmount(String(tx.amount));
    setEditType(tx.type);
    setEditCategoryId(tx.categoryId || '');
    setEditWalletId(tx.walletId);
    setEditDate(tx.date);
  }

  async function saveEdit(id: string) {
    const num = Number(editAmount);
    if (!Number.isFinite(num) || num <= 0 || !editDesc.trim()) return;
    setSavingId(id);
    try {
      await onUpdateTransaction(id, {
        type: editType,
        amount: num,
        description: editDesc.trim(),
        categoryId: editType === 'transfer' ? null : editCategoryId || null,
        walletId: editWalletId,
        date: editDate,
      });
      setEditingId(null);
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="space-y-4">
      {/* Filters */}
      <section className="ledger-card rounded-2xl p-4 space-y-3" aria-label="تصفية سجل العمليات">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative flex items-center">
            <Search
              size={16}
              strokeWidth={1.5}
              className="absolute start-3 text-[var(--text-muted)] pointer-events-none"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث في السجل"
              className="ledger-input w-full h-9 ps-9 pe-3 rounded-lg text-sm"
            />
          </div>

          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value as 'all' | TransactionType)}
            className="ledger-input h-9 px-2.5 rounded-lg text-sm"
          >
            <option value="all">جميع الأنواع</option>
            <option value="expense">مصروف</option>
            <option value="income">دخل</option>
            <option value="transfer">تحويل</option>
          </select>

          <select
            value={filterCategoryId}
            onChange={(e) => setFilterCategoryId(e.target.value)}
            className="ledger-input h-9 px-2.5 rounded-lg text-sm"
          >
            <option value="">جميع التصنيفات</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={filterOutingId}
            onChange={(e) => setFilterOutingId(e.target.value)}
            className="ledger-input h-9 px-2.5 rounded-lg text-sm"
          >
            <option value="">جميع الخرجات</option>
            {outings.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <input
              type="number"
              min="0"
              dir="ltr"
              value={minAmount}
              onChange={(e) => setMinAmount(e.target.value)}
              placeholder="الحد الأدنى"
              className="ledger-input w-28 h-8 px-2.5 rounded-lg text-xs font-mono-num text-end"
            />
            <span className="text-xs text-[var(--text-muted)]">إلى</span>
            <input
              type="number"
              min="0"
              dir="ltr"
              value={maxAmount}
              onChange={(e) => setMaxAmount(e.target.value)}
              placeholder="الحد الأقصى"
              className="ledger-input w-28 h-8 px-2.5 rounded-lg text-xs font-mono-num text-end"
            />
          </div>

          <div className="text-xs text-[var(--text-muted)] font-mono-num">
            {filtered.length} عملية
          </div>
        </div>
      </section>

      {/* Transactions List */}
      <section className="ledger-card rounded-2xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-[var(--text-muted)]">
            لا توجد عمليات مطابقة للبحث
          </div>
        ) : (
          <div className="divide-y divide-[var(--hairline)]">
            {filtered.map((tx) => {
              const isEditing = editingId === tx.id;
              const cat = tx.categoryId ? categoryMap.get(tx.categoryId) : undefined;
              const wallet = walletMap.get(tx.walletId);
              const toWallet = tx.toWalletId ? walletMap.get(tx.toWalletId) : undefined;
              const outing = tx.outingId ? outingMap.get(tx.outingId) : undefined;

              if (isEditing) {
                return (
                  <div key={tx.id} className="p-4 bg-[var(--bg-page)] space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                      <input
                        type="text"
                        value={editDesc}
                        onChange={(e) => setEditDesc(e.target.value)}
                        className="ledger-input h-9 px-2.5 rounded-lg text-sm sm:col-span-2"
                      />
                      <input
                        type="number"
                        min="0.01"
                        step="any"
                        dir="ltr"
                        value={editAmount}
                        onChange={(e) => setEditAmount(e.target.value)}
                        className="ledger-input h-9 px-2.5 rounded-lg text-sm font-mono-num text-end"
                      />
                      <input
                        type="date"
                        value={editDate}
                        onChange={(e) => setEditDate(e.target.value)}
                        className="ledger-input h-9 px-2.5 rounded-lg text-xs font-mono-num"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        {editType !== 'transfer' && (
                          <select
                            value={editCategoryId}
                            onChange={(e) => setEditCategoryId(e.target.value)}
                            className="ledger-input h-8 px-2 rounded-lg text-xs"
                          >
                            {categories
                              .filter((c) => c.type === editType)
                              .map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                          </select>
                        )}
                        <select
                          value={editWalletId}
                          onChange={(e) => setEditWalletId(e.target.value)}
                          className="ledger-input h-8 px-2 rounded-lg text-xs"
                        >
                          {wallets.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="ledger-btn-secondary h-8 px-3 rounded-lg text-xs flex items-center gap-1"
                        >
                          <X size={14} strokeWidth={1.5} />
                          <span>إلغاء</span>
                        </button>
                        <button
                          type="button"
                          disabled={savingId === tx.id}
                          onClick={() => saveEdit(tx.id)}
                          className="ledger-btn-primary h-8 px-3 rounded-lg text-xs font-medium flex items-center gap-1"
                        >
                          <Check size={14} strokeWidth={1.5} />
                          <span>حفظ</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={tx.id}
                  className="px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[var(--bg-page)]/60 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{
                        backgroundColor:
                          tx.type === 'transfer'
                            ? 'var(--text-muted)'
                            : cat?.color || 'var(--accent)',
                      }}
                    />
                    <div className="min-w-0">
                      <div className="text-sm text-[var(--text-primary)] truncate">
                        <bdi>{tx.description}</bdi>
                      </div>
                      <div className="text-xs text-[var(--text-muted)] flex flex-wrap items-center gap-2 mt-0.5">
                        <span>
                          {tx.type === 'transfer'
                            ? `تحويل: ${wallet?.name || ''} إلى ${toWallet?.name || ''}`
                            : cat?.name || 'أخرى'}
                        </span>
                        <span>•</span>
                        <span>{wallet?.name || 'الكاش'}</span>
                        {outing && (
                          <>
                            <span>•</span>
                            <span className="text-[var(--accent)]">{outing.name}</span>
                          </>
                        )}
                        <span>•</span>
                        <span className="font-mono-num">{formatDateShort(tx.date)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <div
                      className={`font-mono-num text-sm font-medium ${
                        tx.type === 'income'
                          ? 'text-[var(--accent)]'
                          : tx.type === 'expense'
                          ? 'text-[var(--negative)]'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      <bdi dir="ltr">
                        {tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : ''}
                        {formatDZD(tx.amount)}
                      </bdi>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => startEdit(tx)}
                        className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                        aria-label="تعديل"
                      >
                        <Edit3 size={16} strokeWidth={1.5} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteTransaction(tx.id)}
                        className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--negative)] transition-colors"
                        aria-label="حذف"
                      >
                        <Trash2 size={16} strokeWidth={1.5} />
                      </button>
                    </div>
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
