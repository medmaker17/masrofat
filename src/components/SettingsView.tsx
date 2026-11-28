'use client';

import React, { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Cpu,
  Download,
  Info,
  Link2,
  Plus,
  Trash2,
  Upload,
  Wallet as WalletIcon,
} from 'lucide-react';
import type { AIMode, OllamaStatus } from '@/lib/ai/ollama-provider';
import {
  getAiStatus,
  getSavedAiPrefs,
  getSyncServerUrl,
  saveAiPrefs,
  setSyncServerUrl,
  testAiConnection,
} from '@/lib/local-runtime/client';
import {
  downloadBackupFile,
  exportToCsv,
  exportToJson,
  parseAndValidateImport,
} from '@/lib/offline/backup';
import type {
  Budget,
  Category,
  CategoryType,
  Outing,
  RecurringExpense,
  Transaction,
  Wallet,
  WalletType,
} from '@/types';
import {
  formatDZD,
  getTodayISO,
  getWalletDisplayBalance,
  WALLET_TYPE_LABELS,
} from './format';

interface SettingsViewProps {
  wallets: Wallet[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  outings: Outing[];
  recurringExpenses: RecurringExpense[];
  isOnline: boolean;
  onCreateWallet: (payload: {
    name: string;
    type: WalletType;
    initialBalance: number;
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
  onCreateCategory: (payload: {
    name: string;
    type: CategoryType;
    color: string;
  }) => Promise<void>;
  onDeleteCategory: (id: string) => Promise<void>;
  onImportBackup: (rawText: string, format: 'json' | 'csv') => Promise<void>;
}

interface OllamaStatusState {
  available: boolean;
  baseUrl: string;
  model: string;
  localEngineActive: boolean;
}

export function SettingsView({
  wallets,
  categories,
  transactions,
  budgets,
  outings,
  recurringExpenses,
  isOnline,
  onCreateWallet,
  onDeleteWallet,
  onTransferBetweenWallets,
  onCreateCategory,
  onDeleteCategory,
  onImportBackup,
}: SettingsViewProps) {
  // Wallet form
  const [walletName, setWalletName] = useState('');
  const [walletType, setWalletType] = useState<WalletType>('cash');
  const [walletInitial, setWalletInitial] = useState('0');

  // Transfer form
  const [fromWalletId, setFromWalletId] = useState(wallets[0]?.id || '');
  const [toWalletId, setToWalletId] = useState(wallets[1]?.id || '');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferDesc, setTransferDesc] = useState('تحويل بين المحافظ');
  const [transferDate, setTransferDate] = useState(getTodayISO());
  const [transferStatus, setTransferStatus] = useState<string | null>(null);

  // Category form
  const [catName, setCatName] = useState('');
  const [catType, setCatType] = useState<CategoryType>('expense');
  const [catColor, setCatColor] = useState('#15803d');

  // Backup status
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);

  // Ollama status
  const [ollamaStatus, setOllamaStatus] = useState<OllamaStatus | null>(null);
  const [preferredModel, setPreferredModel] = useState('');
  const [aiMode, setAiMode] = useState<AIMode>('auto');
  const [testingAi, setTestingAi] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<string | null>(null);

  // Optional sync server URL
  const [syncUrl, setSyncUrl] = useState('');
  const [syncSaved, setSyncSaved] = useState(false);

  useEffect(() => {
    let active = true;
    const saved = getSavedAiPrefs();
    setAiMode(saved.mode);
    if (saved.model) setPreferredModel(saved.model);

    getAiStatus(saved.model || undefined).then((data) => {
      if (!active) return;
      setOllamaStatus(data);
      if (!saved.model && data.model) {
        setPreferredModel(data.model);
      }
    });
    getSyncServerUrl().then((url) => {
      if (active) setSyncUrl(url);
    });
    return () => {
      active = false;
    };
  }, [isOnline]);

  async function handleTestOllama() {
    setTestingAi(true);
    setAiTestResult(null);
    try {
      const res = await testAiConnection(preferredModel || undefined);
      setOllamaStatus(res.status);
      if (res.sample.provider === 'ollama') {
        setAiTestResult(
          `نجح الاختبار عبر Ollama (${res.sample.modelUsed}) خلال ${(res.sample.latencyMs / 1000).toFixed(1)} ثانية`
        );
      } else {
        setAiTestResult('Ollama غير متاح حالياً — تم التحليل بالمحرك المحلي بنجاح');
      }
    } catch {
      setAiTestResult('تعذر الاتصال بخادم Ollama، المحرك المحلي يعمل كبديل تلقائي');
    } finally {
      setTestingAi(false);
    }
  }

  async function handleSaveSyncUrl(e: React.FormEvent) {
    e.preventDefault();
    await setSyncServerUrl(syncUrl);
    setSyncSaved(true);
    setTimeout(() => setSyncSaved(false), 2500);
  }

  async function handleAddWallet(e: React.FormEvent) {
    e.preventDefault();
    if (!walletName.trim()) return;
    const initNum = Number(walletInitial) || 0;
    await onCreateWallet({
      name: walletName.trim(),
      type: walletType,
      initialBalance: initNum,
    });
    setWalletName('');
    setWalletInitial('0');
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

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!catName.trim()) return;
    await onCreateCategory({
      name: catName.trim(),
      type: catType,
      color: catColor,
    });
    setCatName('');
  }

  function handleExportJson() {
    setBackupError(null);
    const json = exportToJson({
      categories,
      wallets,
      transactions,
      budgets,
      outings,
      recurringExpenses,
    });
    downloadBackupFile(json, `masrofat-backup-${getTodayISO()}.json`, 'application/json;charset=utf-8');
    setBackupMessage('تم تصدير النسخة الاحتياطية JSON');
  }

  function handleExportCsv() {
    setBackupError(null);
    const csv = exportToCsv(transactions, categories, wallets, outings);
    downloadBackupFile(csv, `masrofat-transactions-${getTodayISO()}.csv`, 'text/csv;charset=utf-8');
    setBackupMessage('تم تصدير جدول العمليات CSV');
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupMessage(null);
    setBackupError(null);

    try {
      const content = await file.text();
      const format = file.name.toLowerCase().endsWith('.csv') ? 'csv' : 'json';
      const validation = parseAndValidateImport(content, format);
      if (!validation.valid) {
        setBackupError(validation.errors[0] || 'ملف النسخة الاحتياطية غير صالح');
        return;
      }
      await onImportBackup(content, format);
      setBackupMessage(
        `تم استيراد ${validation.summary.transactions} عملية بنجاح`
      );
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'تعذر استيراد الملف');
    } finally {
      e.target.value = '';
    }
  }

  return (
    <div className="space-y-6">
      {/* Wallets + Transfer */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="ledger-card rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <WalletIcon size={18} strokeWidth={1.5} className="text-[var(--accent)]" />
            <h2 className="text-base font-medium text-[var(--text-primary)]">المحافظ والحسابات</h2>
          </div>

          <div className="space-y-2.5">
            {wallets.map((w) => (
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
                  </div>
                  <div className="text-xs font-mono-num text-[var(--text-secondary)] mt-0.5">
                    الرصيد الحالي: {formatDZD(getWalletDisplayBalance(w))}
                  </div>
                </div>

                {!w.isDefault && (
                  <button
                    type="button"
                    onClick={() => onDeleteWallet(w.id)}
                    className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--negative)]"
                    aria-label="حذف المحفظة"
                  >
                    <Trash2 size={16} strokeWidth={1.5} />
                  </button>
                )}
              </div>
            ))}
          </div>

          <form onSubmit={handleAddWallet} className="pt-2 border-t border-[var(--hairline)] space-y-2.5">
            <div className="text-xs text-[var(--text-muted)]">إضافة محفظة جديدة</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                required
                value={walletName}
                onChange={(e) => setWalletName(e.target.value)}
                placeholder="مثال: CCP، بريدي موب، الادخار"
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
        </div>

        {/* Wallet Transfer */}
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
                  value={toWalletId || wallets.find((w) => w.id !== (fromWalletId || wallets[0]?.id))?.id || ''}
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

      {/* Categories CRUD */}
      <section className="ledger-card rounded-2xl p-5 space-y-4">
        <h2 className="text-base font-medium text-[var(--text-primary)]">إدارة التصنيفات</h2>

        <form onSubmit={handleAddCategory} className="flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            required
            value={catName}
            onChange={(e) => setCatName(e.target.value)}
            placeholder="اسم التصنيف الجديد"
            className="ledger-input h-9 px-3 rounded-lg text-sm flex-1 min-w-[180px]"
          />
          <select
            value={catType}
            onChange={(e) => setCatType(e.target.value as CategoryType)}
            className="ledger-input h-9 px-2.5 rounded-lg text-sm"
          >
            <option value="expense">مصروف</option>
            <option value="income">دخل</option>
          </select>
          <input
            type="color"
            value={catColor}
            onChange={(e) => setCatColor(e.target.value)}
            aria-label="لون التصنيف"
            className="w-9 h-9 rounded-lg border border-[var(--hairline)] bg-transparent cursor-pointer"
          />
          <button
            type="submit"
            className="ledger-btn-primary h-9 px-4 rounded-lg text-sm font-medium flex items-center gap-1.5"
          >
            <Plus size={16} strokeWidth={1.5} />
            <span>إضافة</span>
          </button>
        </form>

        <div className="flex flex-wrap gap-2">
          {categories.map((cat) => (
            <div
              key={cat.id}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[var(--bg-page)] border border-[var(--hairline)] text-xs"
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: cat.color }}
              />
              <span className="text-[var(--text-primary)]">{cat.name}</span>
              <span className="text-[var(--text-muted)]">
                ({cat.type === 'income' ? 'دخل' : 'مصروف'})
              </span>
              {!cat.isDefault && (
                <button
                  type="button"
                  onClick={() => onDeleteCategory(cat.id)}
                  className="text-[var(--text-muted)] hover:text-[var(--negative)]"
                  aria-label="حذف التصنيف"
                >
                  <Trash2 size={14} strokeWidth={1.5} />
                </button>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Backup Export / Import + Ollama Status */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="ledger-card rounded-2xl p-5 space-y-4">
          <div>
            <h2 className="text-base font-medium text-[var(--text-primary)]">
              النسخ الاحتياطي والاستيراد
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              تصدير واستيراد بياناتك بصيغة JSON أو CSV حتى دون اتصال بالإنترنت
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={handleExportJson}
              className="ledger-btn-secondary h-9 px-3.5 rounded-lg text-xs font-medium flex items-center gap-1.5"
            >
              <Download size={16} strokeWidth={1.5} />
              <span>تصدير JSON</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="ledger-btn-secondary h-9 px-3.5 rounded-lg text-xs font-medium flex items-center gap-1.5"
            >
              <Download size={16} strokeWidth={1.5} />
              <span>تصدير CSV</span>
            </button>

            <label className="ledger-btn-primary h-9 px-3.5 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer">
              <Upload size={16} strokeWidth={1.5} />
              <span>استيراد JSON / CSV</span>
              <input
                type="file"
                accept=".json,.csv"
                onChange={handleImportFile}
                className="hidden"
              />
            </label>
          </div>

          {backupMessage && (
            <div className="p-2.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] text-xs">
              {backupMessage}
            </div>
          )}
          {backupError && (
            <div className="p-2.5 rounded-lg bg-[var(--negative-soft)] text-[var(--negative)] text-xs">
              {backupError}
            </div>
          )}
        </div>

        <div className="ledger-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Cpu size={18} strokeWidth={1.5} className="text-[var(--accent)]" />
              <h2 className="text-base font-medium text-[var(--text-primary)]">
                حالة الذكاء الاصطناعي المحلي
              </h2>
            </div>

            <button
              type="button"
              disabled={testingAi}
              onClick={handleTestOllama}
              className="ledger-btn-secondary h-8 px-3 rounded-lg text-xs font-medium disabled:opacity-50"
            >
              {testingAi ? 'جاري الاختبار' : 'اختبار Ollama الآن'}
            </button>
          </div>

          <div className="p-3.5 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-2.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-secondary)]">محرك الدارجة المحلي</span>
              <span className="text-xs px-2 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)]">
                نشط دائماً
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-secondary)]">
                خادم Ollama (<bdi dir="ltr">{ollamaStatus?.model || 'qwen2.5-coder:1.5b'}</bdi>)
              </span>
              <span
                className={`text-xs px-2 py-0.5 rounded ${
                  ollamaStatus?.available
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'bg-[var(--bg-raised)] text-[var(--text-muted)]'
                }`}
              >
                {ollamaStatus?.available ? 'متصل' : 'غير متصل (الاعتماد على المحرك المحلي)'}
              </span>
            </div>

            {ollamaStatus && ollamaStatus.installedModels.length > 0 && (
              <div className="pt-2 border-t border-[var(--hairline)] grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs text-[var(--text-muted)] mb-1">
                    النموذج المستخدم ({ollamaStatus.installedModels.length} مثبت)
                  </label>
                  <select
                    value={preferredModel || ollamaStatus.model}
                    onChange={(e) => {
                      setPreferredModel(e.target.value);
                      saveAiPrefs({ model: e.target.value });
                    }}
                    className="ledger-input w-full h-9 px-2.5 rounded-lg text-xs font-mono-num"
                  >
                    {ollamaStatus.installedModels.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-[var(--text-muted)] mb-1">
                    وضع التشغيل
                  </label>
                  <select
                    value={aiMode}
                    onChange={(e) => {
                      const next = e.target.value as AIMode;
                      setAiMode(next);
                      saveAiPrefs({ mode: next });
                    }}
                    className="ledger-input w-full h-9 px-2.5 rounded-lg text-xs"
                  >
                    <option value="auto">هجين ذكي (تلقائي)</option>
                    <option value="ollama-first">Ollama أولاً</option>
                    <option value="local-only">محلي سريع فقط</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          {aiTestResult && (
            <div className="p-2.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] text-xs">
              {aiTestResult}
            </div>
          )}
        </div>
      </section>

      {/* Optional Sync Server + App Info */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form onSubmit={handleSaveSyncUrl} className="ledger-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Link2 size={18} strokeWidth={1.5} className="text-[var(--accent)]" />
            <h2 className="text-base font-medium text-[var(--text-primary)]">
              رابط خادم المزامنة الاختياري
            </h2>
          </div>
          <p className="text-xs text-[var(--text-muted)]">
            اتركه فارغاً للعمل محلياً بالكامل على هذا الجهاز، أو أدخل عنوان خادم مصروفات الخاص بك.
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="url"
              dir="ltr"
              value={syncUrl}
              onChange={(e) => setSyncUrl(e.target.value)}
              placeholder="https://example.com"
              className="ledger-input flex-1 h-9 px-3 rounded-lg text-sm text-end"
            />
            <button
              type="submit"
              className="ledger-btn-secondary h-9 px-4 rounded-lg text-xs font-medium shrink-0"
            >
              حفظ الرابط
            </button>
          </div>
          {syncSaved && (
            <div className="text-xs text-[var(--accent)]">تم حفظ إعداد المزامنة</div>
          )}
        </form>

        <div className="ledger-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Info size={18} strokeWidth={1.5} className="text-[var(--accent)]" />
            <h2 className="text-base font-medium text-[var(--text-primary)]">
              حول التطبيق
            </h2>
          </div>
          <div className="p-3.5 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-2 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-secondary)]">الإصدار</span>
              <span className="font-mono-num text-xs text-[var(--text-primary)]">1.0.0</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-secondary)]">الترخيص</span>
              <span className="text-xs text-[var(--text-primary)]">MIT مفتوح المصدر</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
