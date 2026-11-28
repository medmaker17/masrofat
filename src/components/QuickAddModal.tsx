'use client';

import React, { useMemo, useState } from 'react';
import { Check, X } from 'lucide-react';
import type { Category, Outing, TransactionType, Wallet } from '@/types';
import { getTodayISO } from './format';

interface QuickAddModalProps {
  open: boolean;
  onClose: () => void;
  categories: Category[];
  wallets: Wallet[];
  outings: Outing[];
  onSave: (payload: {
    type: TransactionType;
    amount: number;
    description: string;
    categoryId: string | null;
    walletId: string;
    toWalletId: string | null;
    outingId: string | null;
    date: string;
    notes: string | null;
    source: 'manual';
  }) => Promise<void>;
}

export function QuickAddModal({
  open,
  onClose,
  categories,
  wallets,
  outings,
  onSave,
}: QuickAddModalProps) {
  const defaultWallet = useMemo(
    () => wallets.find((w) => w.isDefault) || wallets.find((w) => w.name === 'الكاش') || wallets[0],
    [wallets]
  );

  const [type, setType] = useState<TransactionType>('expense');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [walletId, setWalletId] = useState(defaultWallet?.id || '');
  const [toWalletId, setToWalletId] = useState('');
  const [outingId, setOutingId] = useState('');
  const [date, setDate] = useState(getTodayISO());
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const filteredCategories = categories.filter(
    (c) => c.type === (type === 'income' ? 'income' : 'expense')
  );

  const effectiveWalletId = walletId || defaultWallet?.id || '';
  const effectiveCategoryId =
    type === 'transfer'
      ? ''
      : categoryId && filteredCategories.some((c) => c.id === categoryId)
      ? categoryId
      : filteredCategories[0]?.id || '';

  const effectiveToWalletId =
    type === 'transfer'
      ? toWalletId && toWalletId !== effectiveWalletId
        ? toWalletId
        : wallets.find((w) => w.id !== effectiveWalletId)?.id || ''
      : '';

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) {
      setError('يرجى إدخال مبلغ صحيح أكبر من صفر');
      return;
    }
    if (!description.trim()) {
      setError('يرجى إدخال وصف للعملية');
      return;
    }
    if (!effectiveWalletId) {
      setError('يرجى اختيار المحفظة');
      return;
    }
    if (type === 'transfer' && (!effectiveToWalletId || effectiveToWalletId === effectiveWalletId)) {
      setError('يرجى اختيار محفظة وجهة مختلفة');
      return;
    }

    setSaving(true);
    try {
      await onSave({
        type,
        amount: num,
        description: description.trim(),
        categoryId: type === 'transfer' ? null : effectiveCategoryId || null,
        walletId: effectiveWalletId,
        toWalletId: type === 'transfer' ? effectiveToWalletId : null,
        outingId: type === 'expense' && outingId ? outingId : null,
        date,
        notes: notes.trim() || null,
        source: 'manual',
      });
      setAmount('');
      setDescription('');
      setNotes('');
      setOutingId('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ العملية');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="إضافة عملية جديدة"
    >
      <div className="ledger-card rounded-2xl w-full max-w-lg p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-medium text-[var(--text-primary)]">إضافة عملية</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            aria-label="إغلاق"
          >
            <X size={18} strokeWidth={1.5} />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[var(--bg-raised)]">
          {(
            [
              { id: 'expense', label: 'مصروف' },
              { id: 'income', label: 'دخل' },
              { id: 'transfer', label: 'تحويل' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setType(t.id)}
              className={`h-9 rounded-md text-sm font-medium transition-colors ${
                type === t.id
                  ? 'bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--hairline)]'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">المبلغ (دج)</label>
              <input
                type="number"
                min="0.01"
                step="any"
                dir="ltr"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0"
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

          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1">الوصف</label>
            <input
              type="text"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={type === 'transfer' ? 'مثال: تحويل إلى الادخار' : 'مثال: غداء، فاتورة الكهرباء'}
              className="ledger-input w-full h-10 px-3 rounded-lg text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">
                {type === 'transfer' ? 'من المحفظة' : 'المحفظة'}
              </label>
              <select
                value={effectiveWalletId}
                onChange={(e) => setWalletId(e.target.value)}
                className="ledger-input w-full h-10 px-2.5 rounded-lg text-sm"
              >
                {wallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>

            {type === 'transfer' ? (
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">إلى المحفظة</label>
                <select
                  value={effectiveToWalletId}
                  onChange={(e) => setToWalletId(e.target.value)}
                  className="ledger-input w-full h-10 px-2.5 rounded-lg text-sm"
                >
                  {wallets
                    .filter((w) => w.id !== effectiveWalletId)
                    .map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">التصنيف</label>
                <select
                  value={effectiveCategoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="ledger-input w-full h-10 px-2.5 rounded-lg text-sm"
                >
                  {filteredCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {type === 'expense' && outings.filter((o) => o.status === 'active').length > 0 && (
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">الخرجة (اختياري)</label>
              <select
                value={outingId}
                onChange={(e) => setOutingId(e.target.value)}
                className="ledger-input w-full h-10 px-2.5 rounded-lg text-sm"
              >
                <option value="">بدون خرجة</option>
                {outings
                  .filter((o) => o.status === 'active')
                  .map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1">ملاحظات (اختياري)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="ملاحظة إضافية"
              className="ledger-input w-full h-10 px-3 rounded-lg text-sm"
            />
          </div>

          {error && (
            <div className="p-2.5 rounded-lg bg-[var(--negative-soft)] text-[var(--negative)] text-xs">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="ledger-btn-secondary h-9 px-4 rounded-lg text-sm"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="ledger-btn-primary h-9 px-4 rounded-lg text-sm font-medium flex items-center gap-1.5 disabled:opacity-50"
            >
              <Check size={18} strokeWidth={1.5} />
              <span>{saving ? 'جاري الحفظ' : 'حفظ'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
