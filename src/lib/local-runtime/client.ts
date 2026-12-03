import {
  cacheBootstrapData,
  clearAllOfflineData,
  getCachedSnapshot,
} from '../offline/idb';
import {
  enqueueMutation,
  flushSyncQueue,
  getPendingCount,
} from '../offline/sync-queue';
import type { InsightsReport } from '../ai/insights-engine';
import { AI_ENABLED } from '../variant';
import {
  EMBEDDED_MODEL_FILE,
  embeddedChat,
  embeddedGenerateJson,
  isBundledModelPresent,
  isEmbeddedModelLoaded,
} from '../ai/embedded-llm';
import {
  chatWithFinancialAI,
  checkOllamaStatus,
  parseWithLocalAI,
  type AIMode,
  type AIProviderPref,
  type FinancialChatContext,
  type FinancialChatReply,
  type OllamaStatus,
} from '../ai/ollama-provider';
import type {
  AIParseResult,
  BootstrapData,
  CategoryType,
  DebtDirection,
  DebtItem,
  OutingStatus,
  RecurringFrequency,
  SavingsGoal,
  SplitParticipant,
  Transaction,
  TransactionType,
  User,
  WalletType,
} from '../../types';
import {
  localContributeSavingsGoal,
  localCreateCategory,
  localCreateDebt,
  localCreateOuting,
  localCreateRecurring,
  localCreateSavingsGoal,
  localCreateWallet,
  localDeleteCategory,
  localDeleteDebt,
  localDeleteOuting,
  localDeleteRecurring,
  localDeleteSavingsGoal,
  localDeleteTransaction,
  localDeleteWallet,
  localGenerateInsights,
  localGetBootstrap,
  localGetCurrentUser,
  localGetSyncServerUrl,
  localImportBackup,
  localLearnCategoryRule,
  localLogin,
  localLoginAsGuest,
  localLogout,
  localParseDarija,
  localProcessDueRecurring,
  localRecordDebtPayment,
  localRegister,
  localSaveBudget,
  localSaveTransactions,
  localSetSyncServerUrl,
  localToggleRecurring,
  localUpdateOuting,
  localUpdateTransaction,
  type LocalTransactionInput,
} from './vault';

let detectedStaticExport = false;

export function setDetectedStaticExport(value: boolean): void {
  detectedStaticExport = value;
}

export function isStandaloneMode(): boolean {
  if (process.env.NEXT_PUBLIC_APP_MODE === 'standalone') {
    return true;
  }
  if (detectedStaticExport) {
    return true;
  }
  if (typeof window !== 'undefined') {
    if (window.location.protocol === 'masrofat:') {
      return true;
    }
    const win = window as unknown as {
      Capacitor?: { isNativePlatform?: () => boolean };
    };
    if (win.Capacitor?.isNativePlatform?.()) {
      return true;
    }
  }
  return false;
}

export async function loginUser(email: string, password: string): Promise<User> {
  if (isStandaloneMode()) {
    return localLogin(email, password);
  }

  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });

  if (res.status === 404) {
    setDetectedStaticExport(true);
    return localLogin(email, password);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'تعذر تسجيل الدخول');
  }
  return data.user as User;
}

export async function registerUser(
  name: string,
  email: string,
  password: string,
  currency = 'DZD'
): Promise<User> {
  if (isStandaloneMode()) {
    return localRegister(name, email, password, currency);
  }

  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email, password, currency }),
  });

  if (res.status === 404) {
    setDetectedStaticExport(true);
    return localRegister(name, email, password, currency);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'تعذر إنشاء الحساب');
  }
  return data.user as User;
}

export async function loginAsGuest(): Promise<User> {
  if (isStandaloneMode()) {
    return localLoginAsGuest();
  }
  try {
    const res = await fetch('/api/auth/guest', { method: 'POST' });
    if (res.status === 404) {
      setDetectedStaticExport(true);
      return localLoginAsGuest();
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'تعذر الدخول كضيف');
    }
    return data.user as User;
  } catch {
    return localLoginAsGuest();
  }
}

export async function getCurrentUser(): Promise<User | null> {
  if (isStandaloneMode()) {
    return localGetCurrentUser();
  }
  try {
    const res = await fetch('/api/auth/me', { cache: 'no-store' });
    if (res.status === 404) {
      setDetectedStaticExport(true);
      return localGetCurrentUser();
    }
    if (!res.ok) return null;
    const data = await res.json().catch(() => ({}));
    return (data.user as User) || null;
  } catch {
    return null;
  }
}

export async function logoutUser(): Promise<void> {
  if (isStandaloneMode()) {
    await localLogout();
    return;
  }
  try {
    await fetch('/api/auth/logout', { method: 'POST' });
  } catch {
    // ignore
  }
  await clearAllOfflineData().catch(() => undefined);
}

export async function getBootstrapData(): Promise<{
  data: BootstrapData | null;
  fromOfflineCache: boolean;
}> {
  if (isStandaloneMode()) {
    const data = await localGetBootstrap();
    return { data, fromOfflineCache: false };
  }

  try {
    const res = await fetch('/api/bootstrap', { cache: 'no-store' });
    if (res.status === 404) {
      setDetectedStaticExport(true);
      const data = await localGetBootstrap();
      return { data, fromOfflineCache: false };
    }
    if (res.status === 401) {
      return { data: null, fromOfflineCache: false };
    }
    if (!res.ok) {
      throw new Error('Bootstrap failed');
    }
    const data: BootstrapData = await res.json();
    await cacheBootstrapData(data);
    return { data, fromOfflineCache: false };
  } catch {
    try {
      const snap = await getCachedSnapshot();
      if (snap.categories.length > 0 || snap.wallets.length > 0) {
        return {
          data: {
            user: {
              id: 'offline-user',
              name: 'مستخدم دون اتصال',
              email: '',
              currency: 'DZD',
              createdAt: '',
            },
            categories: snap.categories,
            wallets: snap.wallets,
            transactions: snap.transactions,
            budgets: snap.budgets,
            outings: snap.outings,
            recurringExpenses: snap.recurringExpenses,
            userCategoryRules: [],
          },
          fromOfflineCache: true,
        };
      }
    } catch {
      // ignore
    }
    return { data: null, fromOfflineCache: true };
  }
}

export async function saveTransactions(
  items: LocalTransactionInput[],
  learnedCorrections: Array<{ keyword: string; categoryId: string; type: CategoryType }> = [],
  currentUserId = ''
): Promise<{ offlineQueued: boolean; optimisticTransactions?: Transaction[] }> {
  if (isStandaloneMode()) {
    await localSaveTransactions(items, learnedCorrections);
    return { offlineQueued: false };
  }

  if (typeof navigator === 'undefined' || navigator.onLine) {
    const res = await fetch('/api/transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'تعذر حفظ العمليات');
    }
    for (const correction of learnedCorrections) {
      await fetch('/api/ai/learn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(correction),
      }).catch(() => undefined);
    }
    return { offlineQueued: false };
  }

  const now = new Date().toISOString();
  const optimisticTransactions: Transaction[] = [];
  for (const item of items) {
    const id = crypto.randomUUID();
    await enqueueMutation({
      entity: 'transaction',
      action: 'create',
      payload: { id, ...item },
    });
    optimisticTransactions.push({
      id,
      userId: currentUserId,
      type: item.type,
      amount: item.amount,
      description: item.description,
      categoryId: item.categoryId,
      walletId: item.walletId,
      toWalletId: item.toWalletId,
      outingId: item.outingId ?? null,
      date: item.date,
      notes: item.notes ?? null,
      source: item.source || 'manual',
      createdAt: now,
      updatedAt: now,
    });
  }
  return { offlineQueued: true, optimisticTransactions };
}

export async function updateTransaction(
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
): Promise<{ offlineQueued: boolean }> {
  if (isStandaloneMode()) {
    await localUpdateTransaction(id, payload);
    return { offlineQueued: false };
  }
  if (typeof navigator === 'undefined' || navigator.onLine) {
    const res = await fetch(`/api/transactions/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error('تعذر تعديل العملية');
    return { offlineQueued: false };
  }
  await enqueueMutation({
    entity: 'transaction',
    action: 'update',
    payload: { id, ...payload },
  });
  return { offlineQueued: true };
}

export async function deleteTransaction(id: string): Promise<{ offlineQueued: boolean }> {
  if (isStandaloneMode()) {
    await localDeleteTransaction(id);
    return { offlineQueued: false };
  }
  if (typeof navigator === 'undefined' || navigator.onLine) {
    await fetch(`/api/transactions/${id}`, { method: 'DELETE' });
    return { offlineQueued: false };
  }
  await enqueueMutation({
    entity: 'transaction',
    action: 'delete',
    payload: { id },
  });
  return { offlineQueued: true };
}

export async function createOuting(payload: {
  name: string;
  budgetAmount: number;
  date: string;
  includeInMonthlyBudget: boolean;
  notes: string | null;
}): Promise<{ offlineQueued: boolean }> {
  if (isStandaloneMode()) {
    await localCreateOuting(payload);
    return { offlineQueued: false };
  }
  if (typeof navigator === 'undefined' || navigator.onLine) {
    const res = await fetch('/api/outings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error('تعذر إنشاء الخرجة');
    return { offlineQueued: false };
  }
  const id = crypto.randomUUID();
  await enqueueMutation({
    entity: 'outing',
    action: 'create',
    payload: { id, ...payload },
  });
  return { offlineQueued: true };
}

export async function updateOuting(
  id: string,
  payload: Partial<{
    name: string;
    budgetAmount: number;
    date: string;
    includeInMonthlyBudget: boolean;
    status: OutingStatus;
    notes: string | null;
    splitParticipants: SplitParticipant[];
  }>
): Promise<{ offlineQueued: boolean }> {
  if (isStandaloneMode()) {
    await localUpdateOuting(id, payload);
    return { offlineQueued: false };
  }
  if (typeof navigator === 'undefined' || navigator.onLine) {
    await fetch(`/api/outings/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return { offlineQueued: false };
  }
  await enqueueMutation({
    entity: 'outing',
    action: 'update',
    payload: { id, ...payload },
  });
  return { offlineQueued: true };
}

export async function deleteOuting(id: string): Promise<{ offlineQueued: boolean }> {
  if (isStandaloneMode()) {
    await localDeleteOuting(id);
    return { offlineQueued: false };
  }
  if (typeof navigator === 'undefined' || navigator.onLine) {
    await fetch(`/api/outings/${id}`, { method: 'DELETE' });
    return { offlineQueued: false };
  }
  await enqueueMutation({
    entity: 'outing',
    action: 'delete',
    payload: { id },
  });
  return { offlineQueued: true };
}

export async function saveBudget(payload: {
  month: string;
  categoryId: string | null;
  amount: number;
}): Promise<{ offlineQueued: boolean }> {
  if (isStandaloneMode()) {
    await localSaveBudget(payload);
    return { offlineQueued: false };
  }
  if (typeof navigator === 'undefined' || navigator.onLine) {
    await fetch('/api/budgets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return { offlineQueued: false };
  }
  await enqueueMutation({
    entity: 'budget',
    action: 'create',
    payload,
  });
  return { offlineQueued: true };
}

export async function createRecurring(payload: {
  name: string;
  amount: number;
  type: 'expense' | 'income';
  categoryId: string | null;
  walletId: string;
  frequency: RecurringFrequency;
  nextDueDate: string;
}): Promise<{ offlineQueued: boolean }> {
  if (isStandaloneMode()) {
    await localCreateRecurring(payload);
    return { offlineQueued: false };
  }
  if (typeof navigator === 'undefined' || navigator.onLine) {
    await fetch('/api/recurring', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return { offlineQueued: false };
  }
  await enqueueMutation({
    entity: 'recurring',
    action: 'create',
    payload,
  });
  return { offlineQueued: true };
}

export async function toggleRecurring(id: string, isActive: boolean): Promise<{ offlineQueued: boolean }> {
  if (isStandaloneMode()) {
    await localToggleRecurring(id, isActive);
    return { offlineQueued: false };
  }
  if (typeof navigator === 'undefined' || navigator.onLine) {
    await fetch(`/api/recurring/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive }),
    });
    return { offlineQueued: false };
  }
  await enqueueMutation({
    entity: 'recurring',
    action: 'update',
    payload: { id, isActive },
  });
  return { offlineQueued: true };
}

export async function deleteRecurring(id: string): Promise<{ offlineQueued: boolean }> {
  if (isStandaloneMode()) {
    await localDeleteRecurring(id);
    return { offlineQueued: false };
  }
  if (typeof navigator === 'undefined' || navigator.onLine) {
    await fetch(`/api/recurring/${id}`, { method: 'DELETE' });
    return { offlineQueued: false };
  }
  await enqueueMutation({
    entity: 'recurring',
    action: 'delete',
    payload: { id },
  });
  return { offlineQueued: true };
}

export async function processDueRecurring(): Promise<number> {
  if (isStandaloneMode()) {
    return localProcessDueRecurring();
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) return 0;
  const res = await fetch('/api/recurring', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'process' }),
  });
  if (!res.ok) return 0;
  const data = await res.json();
  return Number(data.processedCount || 0);
}

export async function createWallet(payload: {
  name: string;
  type: WalletType;
  initialBalance: number;
  currency?: string;
}): Promise<{ offlineQueued: boolean }> {
  if (isStandaloneMode()) {
    await localCreateWallet(payload);
    return { offlineQueued: false };
  }
  if (typeof navigator === 'undefined' || navigator.onLine) {
    await fetch('/api/wallets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return { offlineQueued: false };
  }
  await enqueueMutation({
    entity: 'wallet',
    action: 'create',
    payload,
  });
  return { offlineQueued: true };
}

export async function createDebt(payload: {
  personName: string;
  direction: DebtDirection;
  totalAmount: number;
  dueDate?: string | null;
  walletId?: string | null;
  notes?: string | null;
}): Promise<DebtItem> {
  return localCreateDebt(payload);
}

export async function recordDebtPayment(
  id: string,
  amount: number,
  walletId?: string | null
): Promise<DebtItem> {
  return localRecordDebtPayment(id, amount, walletId);
}

export async function deleteDebt(id: string): Promise<void> {
  return localDeleteDebt(id);
}

export async function createSavingsGoal(payload: {
  name: string;
  targetAmount: number;
  savedAmount?: number;
  targetDate?: string | null;
  walletId?: string | null;
  color?: string;
}): Promise<SavingsGoal> {
  return localCreateSavingsGoal(payload);
}

export async function contributeSavingsGoal(
  id: string,
  deltaAmount: number,
  walletId?: string | null
): Promise<SavingsGoal> {
  return localContributeSavingsGoal(id, deltaAmount, walletId);
}

export async function deleteSavingsGoal(id: string): Promise<void> {
  return localDeleteSavingsGoal(id);
}

export async function deleteWallet(id: string): Promise<{ offlineQueued: boolean }> {
  if (isStandaloneMode()) {
    await localDeleteWallet(id);
    return { offlineQueued: false };
  }
  if (typeof navigator === 'undefined' || navigator.onLine) {
    await fetch(`/api/wallets/${id}`, { method: 'DELETE' });
    return { offlineQueued: false };
  }
  await enqueueMutation({
    entity: 'wallet',
    action: 'delete',
    payload: { id },
  });
  return { offlineQueued: true };
}

export async function createCategory(payload: {
  name: string;
  type: CategoryType;
  color: string;
}): Promise<{ offlineQueued: boolean }> {
  if (isStandaloneMode()) {
    await localCreateCategory(payload);
    return { offlineQueued: false };
  }
  if (typeof navigator === 'undefined' || navigator.onLine) {
    await fetch('/api/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return { offlineQueued: false };
  }
  await enqueueMutation({
    entity: 'category',
    action: 'create',
    payload,
  });
  return { offlineQueued: true };
}

export async function deleteCategory(id: string): Promise<{ offlineQueued: boolean }> {
  if (isStandaloneMode()) {
    await localDeleteCategory(id);
    return { offlineQueued: false };
  }
  if (typeof navigator === 'undefined' || navigator.onLine) {
    await fetch(`/api/categories/${id}`, { method: 'DELETE' });
    return { offlineQueued: false };
  }
  await enqueueMutation({
    entity: 'category',
    action: 'delete',
    payload: { id },
  });
  return { offlineQueued: true };
}

export async function importBackup(rawText: string, format: 'json' | 'csv'): Promise<void> {
  if (isStandaloneMode()) {
    await localImportBackup(rawText, format);
    return;
  }

  if (format === 'json' && (typeof navigator === 'undefined' || navigator.onLine)) {
    const parsed = JSON.parse(rawText);
    const res = await fetch('/api/backup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(parsed),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'تعذر استيراد النسخة الاحتياطية');
    }
    return;
  }

  await localImportBackup(rawText, format);
}

export interface SavedAiPrefs {
  mode: AIMode;
  model: string;
  provider: AIProviderPref;
  ollamaUrl: string;
}

export function getSavedAiPrefs(): SavedAiPrefs {
  if (typeof window === 'undefined') {
    return { mode: 'auto', model: '', provider: 'auto', ollamaUrl: '' };
  }
  try {
    const modeRaw = localStorage.getItem('masrofat_ai_mode');
    const mode: AIMode =
      modeRaw === 'ollama-first' || modeRaw === 'local-only' || modeRaw === 'auto'
        ? modeRaw
        : 'auto';
    const providerRaw = localStorage.getItem('masrofat_ai_provider');
    const provider: AIProviderPref =
      providerRaw === 'ollama' ||
      providerRaw === 'embedded' ||
      providerRaw === 'local' ||
      providerRaw === 'auto'
        ? providerRaw
        : 'auto';
    const model = localStorage.getItem('masrofat_ai_model') || '';
    const ollamaUrl = localStorage.getItem('masrofat_ollama_url') || '';
    return { mode, model, provider, ollamaUrl };
  } catch {
    return { mode: 'auto', model: '', provider: 'auto', ollamaUrl: '' };
  }
}

export function saveAiPrefs(prefs: Partial<SavedAiPrefs>): void {
  if (typeof window === 'undefined') return;
  try {
    if (prefs.mode) localStorage.setItem('masrofat_ai_mode', prefs.mode);
    if (prefs.model !== undefined) localStorage.setItem('masrofat_ai_model', prefs.model);
    if (prefs.provider) localStorage.setItem('masrofat_ai_provider', prefs.provider);
    if (prefs.ollamaUrl !== undefined) localStorage.setItem('masrofat_ollama_url', prefs.ollamaUrl);
  } catch {
    // ignore
  }
}

export type ExtendedAiStatus = OllamaStatus & {
  embedded?: {
    present: boolean;
    loaded: boolean;
    modelFile: string;
  };
};

export async function parseSmartInput(
  text: string,
  date?: string,
  options?: { mode?: AIMode; model?: string; provider?: AIProviderPref }
): Promise<AIParseResult | null> {
  if (!AI_ENABLED) {
    return localParseDarija(text, date);
  }

  const saved = getSavedAiPrefs();
  const mode = options?.mode || saved.mode;
  const model = options?.model !== undefined ? options.model : saved.model;
  const provider = options?.provider || saved.provider;
  const customBaseUrl = saved.ollamaUrl || undefined;

  if (isStandaloneMode()) {
    if (mode !== 'local-only' && provider !== 'local') {
      try {
        if (provider === 'embedded') {
          if (isEmbeddedModelLoaded()) {
            const res = await parseWithLocalAI(text, {
              mode,
              preferredModel: EMBEDDED_MODEL_FILE,
              generate: embeddedGenerateJson,
            });
            return {
              ...res,
              clarificationOptions: res.clarificationOptions?.map((o) =>
                typeof o === 'string' ? o : o.label || o.value
              ),
              rawInput: res.rawText,
            };
          }
          return localParseDarija(text, date);
        }

        if (provider === 'ollama') {
          const res = await parseWithLocalAI(text, {
            mode,
            preferredModel: model || undefined,
            customBaseUrl,
          });
          return {
            ...res,
            clarificationOptions: res.clarificationOptions?.map((o) =>
              typeof o === 'string' ? o : o.label || o.value
            ),
            rawInput: res.rawText,
          };
        }

        // provider === 'auto': prefer local Ollama if reachable, else embedded GGUF if loaded, else local Darija
        const ollamaStatus = await checkOllamaStatus(model || undefined, false, customBaseUrl);
        if (ollamaStatus.available) {
          const res = await parseWithLocalAI(text, {
            mode,
            preferredModel: ollamaStatus.model || model || undefined,
            customBaseUrl,
          });
          return {
            ...res,
            clarificationOptions: res.clarificationOptions?.map((o) =>
              typeof o === 'string' ? o : o.label || o.value
            ),
            rawInput: res.rawText,
          };
        }

        if (isEmbeddedModelLoaded()) {
          const res = await parseWithLocalAI(text, {
            mode,
            preferredModel: EMBEDDED_MODEL_FILE,
            generate: embeddedGenerateJson,
          });
          return {
            ...res,
            clarificationOptions: res.clarificationOptions?.map((o) =>
              typeof o === 'string' ? o : o.label || o.value
            ),
            rawInput: res.rawText,
          };
        }
      } catch {
        // fallback to local Darija
      }
    }
    return localParseDarija(text, date);
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return localParseDarija(text, date);
  }

  try {
    const res = await fetch('/api/ai/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, date, mode, model: model || undefined }),
    });
    if (res.status === 404) {
      setDetectedStaticExport(true);
      return localParseDarija(text, date);
    }
    if (!res.ok) return null;
    return (await res.json()) as AIParseResult;
  } catch {
    return localParseDarija(text, date);
  }
}

export async function learnCategoryRule(
  keyword: string,
  categoryId: string,
  type: CategoryType
): Promise<void> {
  if (isStandaloneMode()) {
    await localLearnCategoryRule(keyword, categoryId, type);
    return;
  }
  await fetch('/api/ai/learn', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ keyword, categoryId, type }),
  }).catch(() => undefined);
}

export async function getInsights(month?: string): Promise<InsightsReport> {
  if (isStandaloneMode()) {
    return localGenerateInsights(month);
  }
  const url = month ? `/api/ai/insights?month=${encodeURIComponent(month)}` : '/api/ai/insights';
  const res = await fetch(url, { cache: 'no-store' });
  if (res.status === 404) {
    setDetectedStaticExport(true);
    return localGenerateInsights(month);
  }
  if (!res.ok) {
    return localGenerateInsights(month);
  }
  return (await res.json()) as InsightsReport;
}

export async function getAiStatus(preferredModel?: string): Promise<ExtendedAiStatus> {
  if (!AI_ENABLED) {
    return {
      available: false,
      baseUrl: '',
      model: '',
      configuredModel: '',
      installedModels: [],
      localEngineActive: true,
      embedded: {
        present: false,
        loaded: false,
        modelFile: EMBEDDED_MODEL_FILE,
      },
    };
  }

  const saved = getSavedAiPrefs();
  const modelArg = preferredModel || saved.model || undefined;
  const customBaseUrl = saved.ollamaUrl || undefined;

  if (isStandaloneMode()) {
    const [status, present] = await Promise.all([
      checkOllamaStatus(modelArg, true, customBaseUrl),
      isBundledModelPresent(),
    ]);
    return {
      ...status,
      embedded: {
        present,
        loaded: isEmbeddedModelLoaded(),
        modelFile: EMBEDDED_MODEL_FILE,
      },
    };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      available: false,
      baseUrl: 'http://127.0.0.1:11434',
      model: modelArg || 'qwen2.5-coder:1.5b',
      configuredModel: 'qwen2.5-coder:1.5b',
      installedModels: [],
      localEngineActive: true,
    };
  }
  try {
    const qs = modelArg ? `?model=${encodeURIComponent(modelArg)}` : '';
    const res = await fetch(`/api/ai/status${qs}`, { cache: 'no-store' });
    if (res.status === 404) {
      setDetectedStaticExport(true);
      const [status, present] = await Promise.all([
        checkOllamaStatus(modelArg, true, customBaseUrl),
        isBundledModelPresent(),
      ]);
      return {
        ...status,
        embedded: {
          present,
          loaded: isEmbeddedModelLoaded(),
          modelFile: EMBEDDED_MODEL_FILE,
        },
      };
    }
    if (!res.ok) throw new Error('status failed');
    return (await res.json()) as ExtendedAiStatus;
  } catch {
    return {
      available: false,
      baseUrl: 'http://127.0.0.1:11434',
      model: modelArg || 'qwen2.5-coder:1.5b',
      configuredModel: 'qwen2.5-coder:1.5b',
      installedModels: [],
      localEngineActive: true,
    };
  }
}

export async function testAiConnection(model?: string): Promise<{
  status: ExtendedAiStatus;
  sample: { input: string; provider: string; modelUsed: string; latencyMs: number; itemsCount: number };
}> {
  const saved = getSavedAiPrefs();
  const modelArg = model || saved.model || undefined;
  const customBaseUrl = saved.ollamaUrl || undefined;
  const sampleText = 'اليوم شريت قهوة بـ 100 دج وخبز بـ 20 دج';

  if (isStandaloneMode()) {
    const [ollamaStatus, present] = await Promise.all([
      checkOllamaStatus(modelArg, true, customBaseUrl),
      isBundledModelPresent(),
    ]);
    const status: ExtendedAiStatus = {
      ...ollamaStatus,
      embedded: {
        present,
        loaded: isEmbeddedModelLoaded(),
        modelFile: EMBEDDED_MODEL_FILE,
      },
    };
    const parsed = ollamaStatus.available
      ? await parseWithLocalAI(sampleText, {
          mode: 'ollama-first',
          preferredModel: ollamaStatus.model,
          customBaseUrl,
        })
      : isEmbeddedModelLoaded()
        ? await parseWithLocalAI(sampleText, {
            mode: 'ollama-first',
            preferredModel: EMBEDDED_MODEL_FILE,
            generate: embeddedGenerateJson,
          })
        : await localParseDarija(sampleText);

    return {
      status,
      sample: {
        input: sampleText,
        provider: parsed.provider,
        modelUsed: ('modelUsed' in parsed && parsed.modelUsed) || status.model || EMBEDDED_MODEL_FILE,
        latencyMs: ('latencyMs' in parsed && parsed.latencyMs) || 0,
        itemsCount: parsed.items.length,
      },
    };
  }

  const res = await fetch('/api/ai/status', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: modelArg, text: sampleText }),
  });
  if (!res.ok) {
    throw new Error('تعذر اختبار الاتصال بخادم Ollama');
  }
  return res.json();
}

export async function askFinancialAssistant(
  question: string,
  fallbackContext: FinancialChatContext,
  options?: { model?: string; mode?: AIMode; provider?: AIProviderPref }
): Promise<FinancialChatReply> {
  if (!AI_ENABLED) {
    return chatWithFinancialAI(question, fallbackContext, { mode: 'local-only' });
  }

  const saved = getSavedAiPrefs();
  const mode = options?.mode || saved.mode;
  const model = options?.model !== undefined ? options.model : saved.model;
  const provider = options?.provider || saved.provider;
  const customBaseUrl = saved.ollamaUrl || undefined;

  if (isStandaloneMode() || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    if (mode === 'local-only' || provider === 'local') {
      return chatWithFinancialAI(question, fallbackContext, { mode: 'local-only' });
    }
    if (provider === 'embedded') {
      if (isEmbeddedModelLoaded()) {
        return chatWithFinancialAI(question, fallbackContext, {
          preferredModel: EMBEDDED_MODEL_FILE,
          mode,
          chatGenerate: embeddedChat,
        });
      }
      return chatWithFinancialAI(question, fallbackContext, { mode: 'local-only' });
    }
    if (provider === 'ollama') {
      return chatWithFinancialAI(question, fallbackContext, {
        preferredModel: model || undefined,
        mode,
        customBaseUrl,
      });
    }
    // auto: Ollama -> Embedded -> Local
    const ollamaStatus = await checkOllamaStatus(model || undefined, false, customBaseUrl);
    if (ollamaStatus.available) {
      return chatWithFinancialAI(question, fallbackContext, {
        preferredModel: ollamaStatus.model || model || undefined,
        mode,
        customBaseUrl,
      });
    }
    if (isEmbeddedModelLoaded()) {
      return chatWithFinancialAI(question, fallbackContext, {
        preferredModel: EMBEDDED_MODEL_FILE,
        mode,
        chatGenerate: embeddedChat,
      });
    }
    return chatWithFinancialAI(question, fallbackContext, { mode: 'local-only' });
  }

  try {
    const res = await fetch('/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question,
        month: fallbackContext.month,
        model: model || undefined,
        mode,
      }),
    });
    if (res.status === 404) {
      setDetectedStaticExport(true);
      return chatWithFinancialAI(question, fallbackContext, {
        preferredModel: model || undefined,
        mode,
      });
    }
    if (!res.ok) {
      throw new Error('Chat failed');
    }
    return (await res.json()) as FinancialChatReply;
  } catch {
    return chatWithFinancialAI(question, fallbackContext, {
      preferredModel: model || undefined,
      mode: 'local-only',
    });
  }
}

export async function syncPendingMutations(): Promise<number> {
  if (isStandaloneMode()) return 0;
  await flushSyncQueue();
  return getPendingCount();
}

export async function getPendingSyncCount(): Promise<number> {
  if (isStandaloneMode()) return 0;
  return getPendingCount();
}

export async function getSyncServerUrl(): Promise<string> {
  return localGetSyncServerUrl();
}

export async function setSyncServerUrl(url: string): Promise<void> {
  return localSetSyncServerUrl(url);
}
