'use client';

import React, { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Bell,
  CloudOff,
  Copy,
  Cpu,
  Download,
  Fingerprint,
  Info,
  KeyRound,
  Link2,
  Lock,
  Plus,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  Wallet as WalletIcon,
} from 'lucide-react';
import QRCode from 'qrcode';
import type { AIMode, AIProviderPref } from '@/lib/ai/ollama-provider';
import { loadEmbeddedModel, unloadEmbeddedModel } from '@/lib/ai/embedded-llm';
import { generateSyncPhrase, normalizeSyncPhrase, validateSyncPhrase } from '@/lib/cloud-sync/chain';
import { CLOUD_URL, isCloudSyncConfigured } from '@/lib/cloud-sync/config';
import {
  claimLinkCode,
  createLinkCode,
  listLinkedDevices,
  revokeLinkedDevice,
  syncNow,
  type LinkedDeviceInfo,
} from '@/lib/cloud-sync/engine';
import { localGetSyncConfig, localSetSyncConfig, type CloudSyncConfig } from '@/lib/local-runtime/vault';
import { AI_ENABLED, APP_VERSION } from '@/lib/variant';
import {
  getAiStatus,
  getSavedAiPrefs,
  getSyncServerUrl,
  saveAiPrefs,
  setSyncServerUrl,
  testAiConnection,
  type ExtendedAiStatus,
} from '@/lib/local-runtime/client';
import {
  downloadBackupFile,
  exportToCsv,
  exportToJson,
  parseAndValidateImport,
} from '@/lib/offline/backup';
import {
  decryptBackupJson,
  encryptBackupJson,
  isEncryptedBackup,
} from '@/lib/offline/backup-crypto';
import {
  disableAppLock,
  emergencyWipeAllLocalData,
  getAppLockConfig,
  isPlatformBiometricSupported,
  registerBiometricUnlock,
  setupAppLockPin,
  updateAutoLockMinutes,
  verifyAppLockPin,
  type AutoLockMinutes,
} from '@/lib/security/app-lock';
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
  convertToDZD,
  formatCurrencyAmount,
  formatDZD,
  getDisplayPrefs,
  getTodayISO,
  getWalletDisplayBalance,
  updateDisplayPrefs,
  WALLET_TYPE_LABELS,
} from './format';
import {
  getReminderPrefs,
  requestNotificationPermissionIfNeeded,
  saveReminderPrefs,
} from '@/lib/notifications/reminders';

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
  onCreateCategory: (payload: {
    name: string;
    type: CategoryType;
    color: string;
  }) => Promise<void>;
  onDeleteCategory: (id: string) => Promise<void>;
  onImportBackup: (rawText: string, format: 'json' | 'csv') => Promise<void>;
  onReloadBootstrap?: () => Promise<void>;
  onAppLockChange?: (enabled: boolean) => void;
  aiEnabled?: boolean;
  user?: { name: string; email: string; isGuest?: boolean };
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
  onReloadBootstrap,
  onAppLockChange,
  aiEnabled = AI_ENABLED,
  user,
}: SettingsViewProps) {
  // Wallet form
  const [walletName, setWalletName] = useState('');
  const [walletType, setWalletType] = useState<WalletType>('cash');
  const [walletInitial, setWalletInitial] = useState('0');
  const [walletCurrency, setWalletCurrency] = useState<'DZD' | 'EUR' | 'USD'>('DZD');
  const [displayPrefs, setDisplayPrefsState] = useState(() => getDisplayPrefs());
  const [reminderPrefs, setReminderPrefsState] = useState(() => getReminderPrefs());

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
  const [backupPassword, setBackupPassword] = useState('');

  // App Lock & Security state
  const [lockCfg, setLockCfg] = useState(() => getAppLockConfig());
  const [bioSupported, setBioSupported] = useState(false);
  const [newPin, setNewPin] = useState('');
  const [disablePinInput, setDisablePinInput] = useState('');
  const [lockBusy, setLockBusy] = useState(false);
  const [lockMessage, setLockMessage] = useState<string | null>(null);
  const [lockError, setLockError] = useState<string | null>(null);
  const [confirmWipe, setConfirmWipe] = useState(false);

  // AI status
  const [ollamaStatus, setOllamaStatus] = useState<ExtendedAiStatus | null>(null);
  const [preferredModel, setPreferredModel] = useState('');
  const [aiMode, setAiMode] = useState<AIMode>('auto');
  const [aiProvider, setAiProvider] = useState<AIProviderPref>('auto');
  const [ollamaUrl, setOllamaUrl] = useState('');
  const [testingAi, setTestingAi] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<string | null>(null);
  const [embedProgress, setEmbedProgress] = useState<number | null>(null);
  const [embedError, setEmbedError] = useState<string | null>(null);

  // Cloud sync state
  const [syncCfg, setSyncCfg] = useState<CloudSyncConfig>({ mode: 'off' });
  const [joinPhrase, setJoinPhrase] = useState('');
  const [linkCodeInput, setLinkCodeInput] = useState('');
  const [generatedCode, setGeneratedCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [linkedDevices, setLinkedDevices] = useState<LinkedDeviceInfo[]>([]);
  const [showPhrase, setShowPhrase] = useState(false);
  const [phraseQrSvg, setPhraseQrSvg] = useState<string>('');
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  // Optional sync server URL
  const [syncUrl, setSyncUrl] = useState('');
  const [syncSaved, setSyncSaved] = useState(false);

  useEffect(() => {
    let active = true;
    isPlatformBiometricSupported()
      .then((ok) => {
        if (active) setBioSupported(ok);
      })
      .catch(() => undefined);
    if (aiEnabled) {
      const saved = getSavedAiPrefs();
      setAiMode(saved.mode);
      setAiProvider(saved.provider);
      setOllamaUrl(saved.ollamaUrl);
      if (saved.model) setPreferredModel(saved.model);

      getAiStatus(saved.model || undefined).then((data) => {
        if (!active) return;
        setOllamaStatus(data);
        if (!saved.model && data.model) {
          setPreferredModel(data.model);
        }
      });
    }
    getSyncServerUrl().then((url) => {
      if (active) setSyncUrl(url);
    });
    localGetSyncConfig().then((cfg) => {
      if (!active) return;
      setSyncCfg(cfg);
      if (cfg.mode === 'account' && isCloudSyncConfigured() && isOnline) {
        listLinkedDevices()
          .then((devs) => {
            if (active) setLinkedDevices(devs);
          })
          .catch(() => undefined);
      } else if (!isOnline) {
        setLinkedDevices([]);
      }
    });
    return () => {
      active = false;
    };
  }, [isOnline]);

  useEffect(() => {
    if (!showPhrase || !syncCfg.chainPhrase) {
      setPhraseQrSvg('');
      return;
    }
    const qrPayload = `${CLOUD_URL}/app/#sync-chain=${encodeURIComponent(syncCfg.chainPhrase)}`;
    QRCode.toDataURL(qrPayload, { margin: 1, width: 168 })
      .then((url) => setPhraseQrSvg(url))
      .catch(() => setPhraseQrSvg(''));
  }, [showPhrase, syncCfg.chainPhrase]);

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

  async function handleToggleEmbeddedModel() {
    setEmbedError(null);
    if (ollamaStatus?.embedded?.loaded) {
      await unloadEmbeddedModel();
      const updated = await getAiStatus(preferredModel || undefined);
      setOllamaStatus(updated);
      return;
    }
    try {
      setEmbedProgress(0);
      const allowRemote = !ollamaStatus?.embedded?.present;
      await loadEmbeddedModel((pct) => setEmbedProgress(pct), allowRemote);
      const updated = await getAiStatus(preferredModel || undefined);
      setOllamaStatus(updated);
    } catch (err) {
      setEmbedError(err instanceof Error ? err.message : 'تعذر تحميل النموذج المدمج');
    } finally {
      setEmbedProgress(null);
    }
  }

  async function refreshSyncConfig() {
    const cfg = await localGetSyncConfig();
    setSyncCfg(cfg);
    if (cfg.mode === 'account' && isCloudSyncConfigured() && isOnline) {
      const devs = await listLinkedDevices().catch(() => []);
      setLinkedDevices(devs);
    } else {
      setLinkedDevices([]);
    }
  }

  async function handleCreateChain() {
    if (!isOnline) {
      setSyncError('لا يوجد اتصال بالإنترنت — الميزات السحابية متوقفة حالياً');
      return;
    }
    setSyncBusy(true);
    setSyncError(null);
    setSyncNotice(null);
    try {
      const phrase = generateSyncPhrase();
      await localSetSyncConfig({
        mode: 'chain',
        chainPhrase: phrase,
        cursor: undefined,
        lastPushAt: undefined,
      });
      await syncNow();
      await refreshSyncConfig();
      setShowPhrase(true);
      setSyncNotice('تم إنشاء سلسلة المزامنة وتشفير البيانات بنجاح');
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'تعذر إنشاء سلسلة المزامنة');
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleJoinChain(e: React.FormEvent) {
    e.preventDefault();
    if (!isOnline) {
      setSyncError('لا يوجد اتصال بالإنترنت — الميزات السحابية متوقفة حالياً');
      return;
    }
    setSyncError(null);
    setSyncNotice(null);
    const cleaned = normalizeSyncPhrase(joinPhrase);
    if (!validateSyncPhrase(cleaned)) {
      setSyncError('عبارة المزامنة غير صالحة، تأكد من إدخال 24 كلمة صحيحة');
      return;
    }
    setSyncBusy(true);
    try {
      await localSetSyncConfig({
        mode: 'chain',
        chainPhrase: cleaned,
        cursor: undefined,
        lastPushAt: undefined,
      });
      await syncNow();
      await refreshSyncConfig();
      await onReloadBootstrap?.();
      setJoinPhrase('');
      setSyncNotice('تم ربط الجهاز ومزامنة البيانات بنجاح');
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'تعذر ربط السلسلة');
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleClaimCode(e: React.FormEvent) {
    e.preventDefault();
    if (!isOnline) {
      setSyncError('لا يوجد اتصال بالإنترنت — الميزات السحابية متوقفة حالياً');
      return;
    }
    setSyncError(null);
    setSyncNotice(null);
    const code = linkCodeInput.trim().toUpperCase();
    if (code.length < 6) {
      setSyncError('أدخل رمز الربط المكوّن من 8 أحرف');
      return;
    }
    setSyncBusy(true);
    try {
      const res = await claimLinkCode(code, 'جهاز مصروفات');
      await localSetSyncConfig({
        mode: 'account',
        deviceToken: res.deviceToken,
        accountEmail: res.email,
        cursor: undefined,
        lastPushAt: undefined,
      });
      await syncNow();
      await refreshSyncConfig();
      await onReloadBootstrap?.();
      setLinkCodeInput('');
      setSyncNotice('تم ربط الجهاز بحسابك السحابي بنجاح');
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'تعذر التحقق من رمز الربط');
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleManualSyncNow() {
    if (!isOnline) {
      setSyncError('لا يوجد اتصال بالإنترنت — الميزات السحابية متوقفة حالياً');
      return;
    }
    setSyncBusy(true);
    setSyncError(null);
    setSyncNotice(null);
    try {
      const res = await syncNow();
      await refreshSyncConfig();
      await onReloadBootstrap?.();
      if (res.error) {
        setSyncError(res.error);
      } else {
        setSyncNotice(`تمت المزامنة (سحب ${res.pulled} / رفع ${res.pushed})`);
      }
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'تعذرت المزامنة');
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleStopSync() {
    await localSetSyncConfig({
      mode: 'off',
      chainPhrase: undefined,
      deviceToken: undefined,
      accountEmail: undefined,
      cursor: undefined,
      lastPushAt: undefined,
    });
    setShowPhrase(false);
    setGeneratedCode(null);
    await refreshSyncConfig();
    setSyncNotice('تم إيقاف المزامنة السحابية، بياناتك محفوظة محلياً');
  }

  async function handleCreateDeviceCode() {
    if (!isOnline) {
      setSyncError('لا يوجد اتصال بالإنترنت — الميزات السحابية متوقفة حالياً');
      return;
    }
    setSyncBusy(true);
    setSyncError(null);
    try {
      const res = await createLinkCode();
      setGeneratedCode({ code: res.code, expiresAt: res.expiresAt });
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'تعذر إنشاء رمز الربط');
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleRevokeDevice(id: string) {
    if (!isOnline) {
      setSyncError('لا يوجد اتصال بالإنترنت — الميزات السحابية متوقفة حالياً');
      return;
    }
    try {
      await revokeLinkedDevice(id);
      await refreshSyncConfig();
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'تعذر إلغاء ربط الجهاز');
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

  async function handleExportEncryptedJson() {
    setBackupError(null);
    setBackupMessage(null);
    try {
      const json = exportToJson({
        categories,
        wallets,
        transactions,
        budgets,
        outings,
        recurringExpenses,
      });
      const encrypted = await encryptBackupJson(json, backupPassword);
      downloadBackupFile(
        encrypted,
        `masrofat-backup-${getTodayISO()}.enc.json`,
        'application/json;charset=utf-8'
      );
      setBackupMessage('تم تصدير النسخة الاحتياطية المشفرة (AES-256-GCM)');
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'تعذر تشفير النسخة الاحتياطية');
    }
  }

  async function handleEnablePinLock(e: React.FormEvent) {
    e.preventDefault();
    setLockError(null);
    setLockMessage(null);
    setLockBusy(true);
    try {
      await setupAppLockPin(newPin, lockCfg.autoLockMinutes);
      const updated = getAppLockConfig();
      setLockCfg(updated);
      onAppLockChange?.(updated.enabled);
      setNewPin('');
      setLockMessage('تم تفعيل قفل التطبيق برمز PIN بنجاح');
    } catch (err) {
      setLockError(err instanceof Error ? err.message : 'تعذر تفعيل رمز PIN');
    } finally {
      setLockBusy(false);
    }
  }

  async function handleDisablePinLock(e: React.FormEvent) {
    e.preventDefault();
    setLockError(null);
    setLockMessage(null);
    setLockBusy(true);
    try {
      const res = await verifyAppLockPin(disablePinInput);
      if (!res.ok) {
        setLockError('رمز PIN الحالي غير صحيح');
        return;
      }
      disableAppLock();
      const updated = getAppLockConfig();
      setLockCfg(updated);
      onAppLockChange?.(false);
      setDisablePinInput('');
      setLockMessage('تم إلغاء قفل التطبيق');
    } finally {
      setLockBusy(false);
    }
  }

  async function handleEnableBiometric() {
    setLockError(null);
    setLockMessage(null);
    setLockBusy(true);
    try {
      const ok = await registerBiometricUnlock(user?.email || user?.name || 'masrofat');
      const updated = getAppLockConfig();
      setLockCfg(updated);
      if (ok) {
        setLockMessage('تم ربط Face ID / بصمة الجهاز بنجاح');
      } else {
        setLockError('لم يكتمل تسجيل البصمة');
      }
    } catch (err) {
      setLockError(err instanceof Error ? err.message : 'تعذر تفعيل البصمة');
    } finally {
      setLockBusy(false);
    }
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupMessage(null);
    setBackupError(null);

    try {
      let content = await file.text();
      if (isEncryptedBackup(content)) {
        content = await decryptBackupJson(content, backupPassword);
      }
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
      {(user?.isGuest || user?.email === 'guest@local' || user?.email?.endsWith('@guest.local')) && (
        <section className="ledger-card rounded-2xl p-5 space-y-2 border-[var(--accent)]/40">
          <div className="flex items-center gap-2">
            <ShieldCheck size={18} strokeWidth={1.5} className="text-[var(--accent)]" />
            <h2 className="text-base font-medium text-[var(--text-primary)]">
              ترقية حساب الضيف
            </h2>
          </div>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            أنت تعمل حالياً بحساب ضيف محلي. يمكنك الاحتفاظ بجميع عملياتك ومحافظك وربطها فوراً عبر إنشاء سلسلة مزامنة من 24 كلمة أدناه أو ربط رمز حساب من <bdi dir="ltr">/app/link/</bdi>.
            {!isOnline && ' (تتطلب الترقية والمزامنة السحابية اتصالاً بالإنترنت.)'}
          </p>
        </section>
      )}
      {/* Wallets + Transfer */}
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
                      className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--negative)]"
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

          <div className="space-y-2">
            <input
              type="password"
              dir="ltr"
              value={backupPassword}
              onChange={(e) => setBackupPassword(e.target.value)}
              placeholder="كلمة مرور لتشفير/فك تشفير النسخة (6+ أحرف)"
              className="ledger-input w-full h-9 px-3 rounded-lg text-xs text-end"
            />
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={handleExportEncryptedJson}
              className="ledger-btn-primary h-9 px-3.5 rounded-lg text-xs font-medium flex items-center gap-1.5"
            >
              <Lock size={15} strokeWidth={1.5} />
              <span>تصدير مشفّر AES-256</span>
            </button>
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

        {aiEnabled && (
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

            <div className="p-3.5 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-3 text-sm">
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
                  {ollamaStatus?.available ? 'متصل' : 'غير متصل'}
                </span>
              </div>

              <div className="pt-2 border-t border-[var(--hairline)] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm text-[var(--text-primary)]">
                      النموذج المدمج (<bdi dir="ltr">Qwen2.5 1.5B</bdi>)
                    </div>
                    <div className="text-xs text-[var(--text-muted)]">
                      {ollamaStatus?.embedded?.loaded
                        ? 'جاهز في الذاكرة للعمل دون إنترنت'
                        : ollamaStatus?.embedded?.present
                          ? 'مضمّن داخل التطبيق وجاهز للتشغيل'
                          : 'متاح للتحميل التلقائي عند الحاجة'}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={
                      embedProgress !== null ||
                      (!isOnline && !ollamaStatus?.embedded?.present && !ollamaStatus?.embedded?.loaded)
                    }
                    onClick={handleToggleEmbeddedModel}
                    className="ledger-btn-secondary h-8 px-3 rounded-lg text-xs font-medium disabled:opacity-50"
                  >
                    {embedProgress !== null
                      ? `جاري التحميل ${embedProgress}%`
                      : ollamaStatus?.embedded?.loaded
                        ? 'تفريغ من الذاكرة'
                        : 'تحميل وتشغيل النموذج'}
                  </button>
                </div>

                {embedProgress !== null && (
                  <div className="w-full h-1.5 rounded-full bg-[var(--bg-raised)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--accent)] transition-all"
                      style={{ width: `${embedProgress}%` }}
                    />
                  </div>
                )}
                {embedError && (
                  <div className="text-xs text-[var(--negative)]">{embedError}</div>
                )}
              </div>

              <div className="pt-2 border-t border-[var(--hairline)] grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs text-[var(--text-muted)] mb-1">
                    المزوّد المفضّل
                  </label>
                  <select
                    value={aiProvider}
                    onChange={(e) => {
                      const next = e.target.value as AIProviderPref;
                      setAiProvider(next);
                      saveAiPrefs({ provider: next });
                    }}
                    className="ledger-input w-full h-9 px-2.5 rounded-lg text-xs"
                  >
                    <option value="auto">تلقائي (Ollama ثم المدمج)</option>
                    <option value="ollama">Ollama فقط</option>
                    <option value="embedded">النموذج المدمج فقط</option>
                    <option value="local">محلي سريع فقط</option>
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

                {ollamaStatus && ollamaStatus.installedModels.length > 0 && (
                  <div>
                    <label className="block text-xs text-[var(--text-muted)] mb-1">
                      نموذج Ollama ({ollamaStatus.installedModels.length} مثبت)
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
                )}

                <div>
                  <label className="block text-xs text-[var(--text-muted)] mb-1">
                    رابط Ollama مخصّص (اختياري)
                  </label>
                  <input
                    type="url"
                    dir="ltr"
                    value={ollamaUrl}
                    onChange={(e) => {
                      setOllamaUrl(e.target.value);
                      saveAiPrefs({ ollamaUrl: e.target.value.trim() });
                    }}
                    placeholder="http://127.0.0.1:11434"
                    className="ledger-input w-full h-9 px-2.5 rounded-lg text-xs text-end"
                  />
                </div>
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                عند تشغيل Ollama على المتصفح، تأكد من تفعيل <bdi dir="ltr" className="font-mono-num">OLLAMA_ORIGINS=*</bdi>.
              </p>
            </div>

            {aiTestResult && (
              <div className="p-2.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] text-xs">
                {aiTestResult}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Smart Budget Alerts & Evening Reminder */}
      <section className="ledger-card rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Bell size={18} strokeWidth={1.5} className="text-[var(--accent)]" />
          <h2 className="text-base font-medium text-[var(--text-primary)]">
            التنبيهات الذكية والتذكير المسائي
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <label className="p-3.5 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={reminderPrefs.budgetAlertsEnabled}
              onChange={(e) =>
                setReminderPrefsState(
                  saveReminderPrefs({ budgetAlertsEnabled: e.target.checked })
                )
              }
              className="w-4 h-4 accent-[var(--accent)]"
            />
            <div>
              <div className="font-medium text-[var(--text-primary)]">
                تنبيهات تجاوز الميزانية (80% / 100%)
              </div>
              <div className="text-[var(--text-muted)]">
                إظهار تنبيه تلقائي في لوحة التحكم عند اقتراب أي ميزانية من الحد الأقصى
              </div>
            </div>
          </label>

          <div className="p-3.5 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] flex items-center justify-between gap-3">
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={reminderPrefs.eveningReminderEnabled}
                onChange={async (e) => {
                  const enabled = e.target.checked;
                  if (enabled) {
                    await requestNotificationPermissionIfNeeded();
                  }
                  setReminderPrefsState(saveReminderPrefs({ eveningReminderEnabled: enabled }));
                }}
                className="w-4 h-4 accent-[var(--accent)]"
              />
              <div>
                <div className="font-medium text-[var(--text-primary)]">تذكير مسائي يومي</div>
                <div className="text-[var(--text-muted)]">يذكّرك بتسجيل مصاريف اليوم</div>
              </div>
            </label>
            <input
              type="time"
              dir="ltr"
              value={reminderPrefs.eveningTime}
              onChange={(e) =>
                setReminderPrefsState(saveReminderPrefs({ eveningTime: e.target.value }))
              }
              className="ledger-input h-8 px-2 rounded-lg text-xs font-mono-num"
            />
          </div>
        </div>
      </section>

      {/* Security & App Lock (PIN / Face ID) */}
      <section className="ledger-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck size={18} strokeWidth={1.5} className="text-[var(--accent)]" />
            <h2 className="text-base font-medium text-[var(--text-primary)]">
              الأمان وقفل التطبيق (PIN / Face ID)
            </h2>
          </div>
          <span
            className={`text-xs px-2.5 py-1 rounded-md ${
              lockCfg.enabled
                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'bg-[var(--bg-raised)] text-[var(--text-muted)]'
            }`}
          >
            {lockCfg.enabled ? 'القفل مفعّل' : 'القفل غير مفعّل'}
          </span>
        </div>

        <div className="flex flex-wrap gap-2 text-[11px] text-[var(--text-secondary)]">
          <span className="px-2.5 py-1 rounded-md bg-[var(--bg-page)] border border-[var(--hairline)]">
            Keystore محلي غير قابل للاستخراج (AES-GCM)
          </span>
          <span className="px-2.5 py-1 rounded-md bg-[var(--bg-page)] border border-[var(--hairline)]">
            PBKDF2 210,000 دورة
          </span>
          <span className="px-2.5 py-1 rounded-md bg-[var(--bg-page)] border border-[var(--hairline)]">
            حماية حقن CSV + HSTS + CSP
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {!lockCfg.enabled ? (
            <form
              onSubmit={handleEnablePinLock}
              className="p-4 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-3"
            >
              <div className="text-sm font-medium text-[var(--text-primary)]">
                تفعيل قفل التطبيق برمز PIN
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  dir="ltr"
                  maxLength={8}
                  required
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="4 إلى 8 أرقام"
                  className="ledger-input h-9 px-3 rounded-lg text-sm font-mono-num text-center"
                />
                <select
                  value={lockCfg.autoLockMinutes}
                  onChange={(e) => {
                    const m = Number(e.target.value) as AutoLockMinutes;
                    setLockCfg((prev) => ({ ...prev, autoLockMinutes: m }));
                  }}
                  className="ledger-input h-9 px-2.5 rounded-lg text-xs"
                >
                  <option value={0}>قفل فوري عند إخفاء التطبيق</option>
                  <option value={1}>قفل بعد دقيقة واحدة</option>
                  <option value={5}>قفل بعد 5 دقائق</option>
                  <option value={15}>قفل بعد 15 دقيقة</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={lockBusy || newPin.length < 4}
                className="ledger-btn-primary h-9 px-4 rounded-lg text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
              >
                <Lock size={14} strokeWidth={1.5} />
                <span>تفعيل رمز PIN</span>
              </button>
            </form>
          ) : (
            <div className="p-4 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-medium text-[var(--text-primary)]">
                  إعدادات القفل النشط
                </div>
                <select
                  value={lockCfg.autoLockMinutes}
                  onChange={(e) => {
                    const m = Number(e.target.value) as AutoLockMinutes;
                    updateAutoLockMinutes(m);
                    setLockCfg(getAppLockConfig());
                  }}
                  className="ledger-input h-8 px-2 rounded-lg text-xs"
                >
                  <option value={0}>قفل فوري عند الخلفية</option>
                  <option value={1}>بعد دقيقة واحدة</option>
                  <option value={5}>بعد 5 دقائق</option>
                  <option value={15}>بعد 15 دقيقة</option>
                </select>
              </div>

              {bioSupported && (
                <button
                  type="button"
                  disabled={lockBusy}
                  onClick={handleEnableBiometric}
                  className="ledger-btn-secondary w-full h-9 px-3 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Fingerprint size={15} strokeWidth={1.5} />
                  <span>
                    {lockCfg.hasBiometric ? 'إعادة ربط Face ID / البصمة' : 'تفعيل الفتح عبر Face ID / البصمة'}
                  </span>
                </button>
              )}

              <form onSubmit={handleDisablePinLock} className="flex gap-2">
                <input
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  dir="ltr"
                  maxLength={8}
                  required
                  value={disablePinInput}
                  onChange={(e) => setDisablePinInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="أدخل PIN لإلغاء القفل"
                  className="ledger-input flex-1 h-9 px-3 rounded-lg text-xs font-mono-num text-center"
                />
                <button
                  type="submit"
                  disabled={lockBusy || disablePinInput.length < 4}
                  className="h-9 px-3 rounded-lg text-xs font-medium border border-[var(--hairline)] text-[var(--negative)] hover:bg-[var(--negative-soft)] disabled:opacity-50"
                >
                  تعطيل القفل
                </button>
              </form>
            </div>
          )}

          <div className="p-4 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-3">
            <div className="text-sm font-medium text-[var(--text-primary)]">
              مسح طارئ للبيانات المحلية
            </div>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              يحذف فوراً قاعدة البيانات المحلية ومفاتيح التشفير والتخزين المؤقت من هذا الجهاز دون التأثير على نسختك السحابية.
            </p>
            {!confirmWipe ? (
              <button
                type="button"
                onClick={() => setConfirmWipe(true)}
                className="h-9 px-4 rounded-lg text-xs font-medium border border-[var(--hairline)] text-[var(--negative)] hover:bg-[var(--negative-soft)]"
              >
                مسح جميع البيانات المحلية
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => emergencyWipeAllLocalData()}
                  className="h-9 px-4 rounded-lg text-xs font-medium bg-[var(--negative)] text-white"
                >
                  تأكيد المسح النهائي
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmWipe(false)}
                  className="ledger-btn-secondary h-9 px-3 rounded-lg text-xs"
                >
                  إلغاء
                </button>
              </div>
            )}
          </div>
        </div>

        {lockMessage && (
          <div className="p-2.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] text-xs">
            {lockMessage}
          </div>
        )}
        {lockError && (
          <div className="p-2.5 rounded-lg bg-[var(--negative-soft)] text-[var(--negative)] text-xs">
            {lockError}
          </div>
        )}
      </section>

      {/* Cross-Device Cloud Sync */}
      {isCloudSyncConfigured() && (
        <section className="ledger-card rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <RefreshCw size={18} strokeWidth={1.5} className="text-[var(--accent)]" />
              <h2 className="text-base font-medium text-[var(--text-primary)]">
                المزامنة بين الأجهزة
              </h2>
            </div>
            <span
              className={`text-xs px-2.5 py-1 rounded-md ${
                syncCfg.mode === 'off'
                  ? 'bg-[var(--bg-raised)] text-[var(--text-muted)]'
                  : 'bg-[var(--accent-soft)] text-[var(--accent)]'
              }`}
            >
              {syncCfg.mode === 'chain'
                ? 'سلسلة مشفّرة (24 كلمة)'
                : syncCfg.mode === 'account'
                  ? 'حساب سحابي متزامن'
                  : 'محلي فقط على هذا الجهاز'}
            </span>
          </div>

          {!isOnline && (
            <div className="p-3 rounded-xl bg-[var(--warning-soft)] text-[var(--warning)] text-xs flex items-center gap-2">
              <CloudOff size={16} strokeWidth={1.5} className="shrink-0" />
              <span>وضع عدم الاتصال نشط — تم إيقاف المزامنة وربط الأجهزة تلقائياً، وبياناتك محفوظة محلياً.</span>
            </div>
          )}

          {syncCfg.mode === 'off' ? (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-3">
                <div className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
                  <ShieldCheck size={16} strokeWidth={1.5} className="text-[var(--accent)]" />
                  <span>سلسلة مزامنة جديدة (بدون حساب)</span>
                </div>
                <p className="text-xs text-[var(--text-muted)]">
                  أنشئ عبارة من 24 كلمة لتشفير بياناتك ومزامنتها مع أجهزتك بأسلوب Brave دون تسجيل بريد.
                </p>
                <button
                  type="button"
                  disabled={!isOnline || syncBusy}
                  onClick={handleCreateChain}
                  className="ledger-btn-primary w-full h-9 px-3 rounded-lg text-xs font-medium disabled:opacity-50"
                >
                  {syncBusy ? 'جاري الإنشاء' : 'إنشاء سلسلة مزامنة (24 كلمة)'}
                </button>
              </div>

              <form
                onSubmit={handleJoinChain}
                className="p-4 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-3"
              >
                <div className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
                  <KeyRound size={16} strokeWidth={1.5} className="text-[var(--accent)]" />
                  <span>الربط بعبارة 24 كلمة</span>
                </div>
                <textarea
                  rows={2}
                  dir="ltr"
                  disabled={!isOnline || syncBusy}
                  value={joinPhrase}
                  onChange={(e) => setJoinPhrase(e.target.value)}
                  placeholder="word1 word2 ... word24"
                  className="ledger-input w-full p-2.5 rounded-lg text-xs font-mono-num text-end disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={!isOnline || syncBusy || !joinPhrase.trim()}
                  className="ledger-btn-secondary w-full h-9 px-3 rounded-lg text-xs font-medium disabled:opacity-50"
                >
                  ربط هذا الجهاز بالسلسلة
                </button>
              </form>

              <form
                onSubmit={handleClaimCode}
                className="p-4 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-3"
              >
                <div className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
                  <Smartphone size={16} strokeWidth={1.5} className="text-[var(--accent)]" />
                  <span>الربط برمز حساب سحابي</span>
                </div>
                <input
                  type="text"
                  dir="ltr"
                  maxLength={10}
                  disabled={!isOnline || syncBusy}
                  value={linkCodeInput}
                  onChange={(e) => setLinkCodeInput(e.target.value.toUpperCase())}
                  placeholder="ABCD1234"
                  className="ledger-input w-full h-9 px-3 rounded-lg text-sm font-mono-num text-center uppercase tracking-widest disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={!isOnline || syncBusy || !linkCodeInput.trim()}
                  className="ledger-btn-secondary w-full h-9 px-3 rounded-lg text-xs font-medium disabled:opacity-50"
                >
                  تأكيد رمز الربط
                </button>
              </form>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1 text-xs">
                  {syncCfg.accountEmail && (
                    <div className="text-[var(--text-primary)] font-medium">
                      الحساب: <bdi dir="ltr">{syncCfg.accountEmail}</bdi>
                    </div>
                  )}
                  <div className="text-[var(--text-muted)]">
                    آخر مزامنة:{' '}
                    {syncCfg.lastSyncAt
                      ? new Date(syncCfg.lastSyncAt).toLocaleString('ar-DZ')
                      : 'لم تتم بعد'}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!isOnline || syncBusy}
                    onClick={handleManualSyncNow}
                    className="ledger-btn-primary h-9 px-3.5 rounded-lg text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <RefreshCw size={14} strokeWidth={1.5} />
                    <span>{syncBusy ? 'جاري المزامنة' : 'مزامنة الآن'}</span>
                  </button>
                  {syncCfg.mode === 'chain' && (
                    <button
                      type="button"
                      onClick={() => setShowPhrase((v) => !v)}
                      className="ledger-btn-secondary h-9 px-3.5 rounded-lg text-xs font-medium flex items-center gap-1.5"
                    >
                      <QrCode size={14} strokeWidth={1.5} />
                      <span>{showPhrase ? 'إخفاء العبارة' : 'عرض العبارة والرمز'}</span>
                    </button>
                  )}
                  {syncCfg.mode === 'account' && (
                    <button
                      type="button"
                      disabled={!isOnline || syncBusy}
                      onClick={handleCreateDeviceCode}
                      className="ledger-btn-secondary h-9 px-3.5 rounded-lg text-xs font-medium disabled:opacity-50"
                    >
                      إنشاء رمز ربط لجهاز جديد
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleStopSync}
                    className="h-9 px-3.5 rounded-lg text-xs font-medium border border-[var(--hairline)] text-[var(--negative)] hover:bg-[var(--negative-soft)]"
                  >
                    إيقاف المزامنة
                  </button>
                </div>
              </div>

              {showPhrase && syncCfg.chainPhrase && (
                <div className="p-4 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] flex flex-col sm:flex-row items-center gap-4">
                  {phraseQrSvg && (
                    <img
                      src={phraseQrSvg}
                      alt="رمز QR لسلسلة المزامنة"
                      className="w-36 h-36 rounded-lg bg-white p-1.5 shrink-0"
                    />
                  )}
                  <div className="flex-1 space-y-2 w-full">
                    <div className="text-xs text-[var(--text-secondary)]">
                      احفظ هذه الكلمات الـ 24 في مكان آمن لربط أجهزتك الأخرى:
                    </div>
                    <div className="p-3 rounded-lg bg-[var(--bg-card)] border border-[var(--hairline)] text-xs font-mono-num leading-relaxed select-all">
                      <bdi dir="ltr">{syncCfg.chainPhrase}</bdi>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(syncCfg.chainPhrase || '');
                        setSyncNotice('تم نسخ عبارة المزامنة');
                      }}
                      className="ledger-btn-secondary h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <Copy size={14} strokeWidth={1.5} />
                      <span>نسخ العبارة</span>
                    </button>
                  </div>
                </div>
              )}

              {generatedCode && syncCfg.mode === 'account' && (
                <div className="p-4 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs text-[var(--text-muted)]">
                      أدخل هذا الرمز في التطبيق على جهازك الآخر (صالح لمدة 10 دقائق):
                    </div>
                    <div className="text-xl font-mono-num font-semibold tracking-widest mt-1">
                      <bdi dir="ltr">{generatedCode.code}</bdi>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(generatedCode.code);
                      setSyncNotice('تم نسخ رمز الربط');
                    }}
                    className="ledger-btn-secondary h-8 px-3 rounded-lg text-xs font-medium flex items-center gap-1.5"
                  >
                    <Copy size={14} strokeWidth={1.5} />
                    <span>نسخ</span>
                  </button>
                </div>
              )}

              {syncCfg.mode === 'account' && linkedDevices.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs text-[var(--text-muted)]">الأجهزة المرتبطة بالحساب:</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {linkedDevices.map((dev) => (
                      <div
                        key={dev.id}
                        className="p-3 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-[var(--text-primary)] truncate">
                            {dev.label}
                          </div>
                          <div className="text-[var(--text-muted)]">
                            تاريخ الربط: {new Date(dev.createdAt).toLocaleDateString('ar-DZ')}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={!isOnline}
                          onClick={() => handleRevokeDevice(dev.id)}
                          className="text-[var(--negative)] hover:underline shrink-0 disabled:opacity-40"
                        >
                          إلغاء
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {syncNotice && (
            <div className="p-2.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] text-xs">
              {syncNotice}
            </div>
          )}
          {syncError && (
            <div className="p-2.5 rounded-lg bg-[var(--negative-soft)] text-[var(--negative)] text-xs">
              {syncError}
            </div>
          )}
        </section>
      )}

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
              <span className="font-mono-num text-xs text-[var(--text-primary)]">{APP_VERSION}</span>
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
