'use client';

import React, { useState } from 'react';
import { ArrowLeftRight, Plus, Trash2, Wallet as WalletIcon } from 'lucide-react';
import type { Wallet, WalletType } from '@/types';
import {
  convertToDZD,
  formatCurrencyAmount,
  formatDZD,
  getDisplayPrefs,
  getTodayISO,
  getWalletDisplayBalance,
  updateDisplayPrefs,
  WALLET_TYPE_LABELS,
} from '../format';

interface WalletsCurrencyPanelProps {
  wallets: Wallet[];
  onCreateWallet: (payload: {
    name: string;
    type: WalletType;
    initialBalance: number;
    currency?: string;
  }) => Promise<void>;
  onDeleteWallet: (id: string) => Promise<void>;
  onTransferBetweenWallets: (payload: {
    type: 'transfer';
    amount: number;
    description: string;
    walletId: string;
    toWalletId: string;
    date: string;
    source: 'manual';
  }) => Promise<void>;
}

export function WalletsCurrencyPanel({
  wallets,
  onCreateWallet,
  onDeleteWallet,
  onTransferBetweenWallets,
}: WalletsCurrencyPanelProps) {
  const [walletName, setWalletName] = useState('');
  const [walletType, setWalletType] = useState<WalletType>('cash');
  const [walletInitial, setWalletInitial] = useState('0');
  const [walletCurrency, setWalletCurrency] = useState<'DZD' | 'EUR' | 'USD'>('DZD');
  const [displayPrefs, setDisplayPrefsState] = useState(() => getDisplayPrefs());

  const [fromWalletId, setFromWalletId] = useState(wallets[0]?.id || '');
  const [toWalletId, setToWalletId] = useState(wallets[1]?.id || '');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferDesc, setTransferDesc] = useState('تحويل بين المحافظ');
  const [transferDate, setTransferDate] = useState(() => getTodayISO());
  const [transferStatus, setTransferStatus] = useState<string | null>(null);

  async function handleAddWallet(e: React.FormEvent) {
    e.preventDefault();
    if (!walletName.trim()) return;
    const initNum = Number(walletInitial) || 0;
    await onCreateWallet({
      name: walletName.trim(),
      type: walletType,
      initialBalance: initNum,
      currency: walletCurrency,
    });
    setWalletName('');
    setWalletInitial('0');
    setWalletCurrency('DZD');
  }

  async function handleTransfer(e: React.FormEvent) {
    e.preventDefault();
    setTransferStatus(null);
    const num = Number(transferAmount);
    const effFrom = fromWalletId || wallets[0]?.id || '';
    const effTo = toWalletId || wallets.find((w) => w.id !== effFrom)?.id || '';
    if (!effFrom || !effTo || effFrom === effTo || !Number.isFinite(num) || num <= 0) {
      setTransferStatus('يرجى اختيار محفظتين مختلفتين ومبلغ صحيح');
      return;
    }

    await onTransferBetweenWallets({
      type: 'transfer',
      amount: num,
      description: transferDesc.trim() || 'تحويل بين المحافظ',
      walletId: effFrom,
      toWalletId: effTo,
      date: transferDate,
      source: 'manual',
    });

    setTransferAmount('');
    setTransferStatus('تم تنفيذ التحويل بنجاح');
  }

  return (
    <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div className="ledger-card rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <WalletIcon size={18} strokeWidth={1.5} className="text-[var(--accent)]" />
          <h2 className="text-base font-medium text-[var(--text-primary)]">المحافظ والحسابات</h2>
        </div>

        <div className="space-y-2.5">
          {wallets.map((w) => {
            const bal = getWalletDisplayBalance(w);
            const cur = (w.currency || 'DZD').toUpperCase();
            return (
              <div
                key={w.id}
                className="p-3 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-[var(--text-primary)] truncate">
                      <bdi>{w.name}</bdi>
                    </span>
                    <span className="text-[11px] px-2 py-0.5 rounded bg-[var(--bg-raised)] text-[var(--text-muted)]">
                      {WALLET_TYPE_LABELS[w.type] || w.type}
                    </span>
                    {cur !== 'DZD' && (
                      <span className="text-[11px] px-2 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)] font-mono-num">
                        {cur}
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-mono-num text-[var(--text-secondary)] mt-0.5">
                    الرصيد الحالي: {formatCurrencyAmount(bal, cur)}
                    {cur !== 'DZD' && (
                      <span className="text-[var(--text-muted)]">
                        {' '}≈ {formatDZD(convertToDZD(bal, cur))}
                      </span>
                    )}
                  </div>
                </div>

                {!w.isDefault && (
                  <button
                    type="button"
                    onClick={() => onDeleteWallet(w.id)}
                    className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--negative)] transition-colors"
                    aria-label="حذف المحفظة"
                  >
                    <Trash2 size={16} strokeWidth={1.5} />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <form onSubmit={handleAddWallet} className="pt-2 border-t border-[var(--hairline)] space-y-2.5">
          <div className="text-xs text-[var(--text-muted)]">إضافة محفظة جديدة</div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <input
              type="text"
              required
              value={walletName}
              onChange={(e) => setWalletName(e.target.value)}
              placeholder="مثال: CCP، يورو"
              className="ledger-input h-9 px-2.5 rounded-lg text-sm"
            />
            <select
              value={walletType}
              onChange={(e) => setWalletType(e.target.value as WalletType)}
              className="ledger-input h-9 px-2 rounded-lg text-xs"
            >
              <option value="cash">نقدي</option>
              <option value="ccp">CCP</option>
              <option value="bank">بنك</option>
              <option value="card">بطاقة</option>
              <option value="other">أخرى</option>
            </select>
            <select
              value={walletCurrency}
              onChange={(e) => setWalletCurrency(e.target.value as 'DZD' | 'EUR' | 'USD')}
              className="ledger-input h-9 px-2 rounded-lg text-xs font-mono-num"
            >
              <option value="DZD">DZD (دج)</option>
              <option value="EUR">EUR (€)</option>
              <option value="USD">USD ($)</option>
            </select>
            <input
              type="number"
              step="any"
              dir="ltr"
              value={walletInitial}
              onChange={(e) => setWalletInitial(e.target.value)}
              placeholder="الرصيد الافتتاحي"
              className="ledger-input h-9 px-2.5 rounded-lg text-sm font-mono-num text-end"
            />
          </div>
          <button
            type="submit"
            className="ledger-btn-secondary h-9 px-4 rounded-lg text-xs font-medium flex items-center gap-1.5"
          >
            <Plus size={15} strokeWidth={1.5} />
            <span>إضافة محفظة</span>
          </button>
        </form>

        <div className="pt-3 border-t border-[var(--hairline)] grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] text-[var(--text-muted)] mb-1">
              سعر 1 يورو EUR بالدينار (بنكي أو موازي)
            </label>
            <input
              type="number"
              min="1"
              step="any"
              dir="ltr"
              value={displayPrefs.eurRateDzd}
              onChange={(e) => {
                const val = Number(e.target.value);
                if (Number.isFinite(val) && val > 0) {
                  setDisplayPrefsState(updateDisplayPrefs({ eurRateDzd: val }));
                }
              }}
              className="ledger-input w-full h-8 px-2.5 rounded-lg text-xs font-mono-num text-end"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[var(--text-muted)] mb-1">
              سعر 1 دولار USD بالدينار
            </label>
            <input
              type="number"
              min="1"
              step="any"
              dir="ltr"
              value={displayPrefs.usdRateDzd}
              onChange={(e) => {
                const val = Number(e.target.value);
                if (Number.isFinite(val) && val > 0) {
                  setDisplayPrefsState(updateDisplayPrefs({ usdRateDzd: val }));
                }
              }}
              className="ledger-input w-full h-8 px-2.5 rounded-lg text-xs font-mono-num text-end"
            />
          </div>
        </div>
      </div>

      <div className="ledger-card rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <ArrowLeftRight size={18} strokeWidth={1.5} className="text-[var(--accent)]" />
          <div>
            <h2 className="text-base font-medium text-[var(--text-primary)]">
              تحويل بين المحافظ
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              التحويلات الداخلية تنقل الرصيد ولا تُحتسب كدخل أو مصروف
            </p>
          </div>
        </div>

        <form onSubmit={handleTransfer} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">من المحفظة</label>
              <select
                value={fromWalletId || wallets[0]?.id || ''}
                onChange={(e) => setFromWalletId(e.target.value)}
                className="ledger-input w-full h-9 px-2.5 rounded-lg text-sm"
              >
                {wallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">إلى المحفظة</label>
              <select
                value={
                  toWalletId ||
                  wallets.find((w) => w.id !== (fromWalletId || wallets[0]?.id))?.id ||
                  ''
                }
                onChange={(e) => setToWalletId(e.target.value)}
                className="ledger-input w-full h-9 px-2.5 rounded-lg text-sm"
              >
                {wallets
                  .filter((w) => w.id !== (fromWalletId || wallets[0]?.id))
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">المبلغ (دج)</label>
              <input
                type="number"
                min="0.01"
                step="any"
                dir="ltr"
                required
                value={transferAmount}
                onChange={(e) => setTransferAmount(e.target.value)}
                placeholder="0"
                className="ledger-input w-full h-9 px-3 rounded-lg text-sm font-mono-num text-end"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">التاريخ</label>
              <input
                type="date"
                value={transferDate}
                onChange={(e) => setTransferDate(e.target.value)}
                className="ledger-input w-full h-9 px-2.5 rounded-lg text-sm font-mono-num"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1">الوصف</label>
            <input
              type="text"
              value={transferDesc}
              onChange={(e) => setTransferDesc(e.target.value)}
              className="ledger-input w-full h-9 px-3 rounded-lg text-sm"
            />
          </div>

          {transferStatus && (
            <div className="p-2.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] text-xs">
              {transferStatus}
            </div>
          )}

          <button
            type="submit"
            disabled={wallets.length < 2}
            className="ledger-btn-primary h-9 px-4 rounded-lg text-sm font-medium disabled:opacity-50"
          >
            تنفيذ التحويل
          </button>
        </form>
      </div>
    </section>
  );
}
