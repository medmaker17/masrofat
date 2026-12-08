'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { registerOnlineSyncListener } from '@/lib/offline/sync-queue';
import { AI_ENABLED, resolveRuntimeAiEnabled } from '@/lib/variant';
import { normalizeSyncPhrase, validateSyncPhrase } from '@/lib/cloud-sync/chain';
import { isCloudOrigin, isCloudSyncConfigured } from '@/lib/cloud-sync/config';
import { isBrowserOnline } from '@/lib/cloud-sync/connectivity';
import { cancelScheduledCloudSync, scheduleCloudSync, syncNow } from '@/lib/cloud-sync/engine';
import { getIdentityUser, handleIdentityCallback, identityLogout } from '@/lib/cloud-sync/identity';
import {
  localGetSyncConfig,
  localLoginExternal,
  localSetSyncConfig,
  type CreateHabitInput,
  type CreateProjectInput,
  type CreateTaskInput,
  type LogFocusSessionInput,
} from '@/lib/local-runtime/vault';
import {
  contributeSavingsGoal,
  createCategory,
  createDebt,
  createLifeHabit,
  createLifeProject,
  createLifeTask,
  createOuting,
  createRecurring,
  createSavingsGoal,
  createWallet,
  deleteCategory,
  deleteDebt,
  deleteFocusSession,
  deleteLifeHabit,
  deleteLifeProject,
  deleteLifeTask,
  deleteOuting,
  deleteRecurring,
  deleteSavingsGoal,
  deleteTransaction,
  deleteWallet,
  getBootstrapData,
  getPendingSyncCount,
  importBackup,
  isStandaloneMode,
  logFocusSession,
  logoutUser,
  processDueRecurring,
  recordDebtPayment,
  saveBudget,
  saveTransactions,
  syncPendingMutations,
  toggleLifeHabitDate,
  toggleLifeTask,
  toggleRecurring,
  updateLifeProject,
  updateLifeTask,
  updateOuting,
  updateTransaction,
} from '@/lib/local-runtime/client';
import type {
  BootstrapData,
  Category,
  CategoryType,
  DebtDirection,
  DebtItem,
  FocusSession,
  LifeHabit,
  LifeProject,
  LifeTask,
  Outing,
  RecurringExpense,
  RecurringFrequency,
  SavingsGoal,
  SplitParticipant,
  Transaction,
  TransactionType,
  User,
  UserCategoryRule,
  Wallet,
  WalletType,
} from '@/types';
import { AiAssistantView } from '@/components/AiAssistantView';
import { AppLockGate } from '@/components/AppLockGate';
import { isVaultKeyUnlocked } from '@/lib/security/vault-crypto';
import { AuthScreen } from '@/components/AuthScreen';
import { CommandTerminalModal } from '@/components/CommandTerminalModal';
import { CostGuardView } from '@/components/CostGuardView';
import {
  computePeriodRange,
  getCurrentMonthISO,
  getDisplayPrefs,
  getTodayISO,
  subscribeDisplayPrefs,
  updateDisplayPrefs,
  type DisplayPrefs,
  type PeriodKey,
} from '@/components/format';
import { FinanceHubView } from '@/components/life/FinanceHubView';
import { HabitsFocusView } from '@/components/life/HabitsFocusView';
import { LifeDashboardView } from '@/components/life/LifeDashboardView';
import { ProjectsView } from '@/components/life/ProjectsView';
import { TodoBestView } from '@/components/life/TodoBestView';
import { checkEveningExpenseReminder } from '@/lib/notifications/reminders';
import { DesktopSidebar, MobileBottomNav, NAV_ITEMS, type NavTab } from '@/components/Navigation';
import { QuickAddModal } from '@/components/QuickAddModal';
import { SettingsView } from '@/components/SettingsView';
import { TopBar } from '@/components/TopBar';

const DEFAULT_DISPLAY_PREFS: DisplayPrefs = {
  unitMode: 'dzd',
  privacyHidden: false,
  eurRateDzd: 245,
  usdRateDzd: 230,
};

export function MasrofatApp() {
  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [categories, setCategories] = useState<Category[]>([]);
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [budgets, setBudgets] = useState<BootstrapData['budgets']>([]);
  const [outings, setOutings] = useState<Outing[]>([]);
  const [recurringExpenses, setRecurringExpenses] = useState<RecurringExpense[]>([]);
  const [userRules, setUserRules] = useState<UserCategoryRule[]>([]);
  const [debts, setDebts] = useState<DebtItem[]>([]);
  const [savingsGoals, setSavingsGoals] = useState<SavingsGoal[]>([]);
  const [tasks, setTasks] = useState<LifeTask[]>([]);
  const [habits, setHabits] = useState<LifeHabit[]>([]);
  const [projects, setProjects] = useState<LifeProject[]>([]);
  const [focusSessions, setFocusSessions] = useState<FocusSession[]>([]);
  const [displayPrefs, setDisplayPrefs] = useState<DisplayPrefs>(DEFAULT_DISPLAY_PREFS);
  const [eveningReminderBanner, setEveningReminderBanner] = useState(false);

  const [activeTab, setActiveTab] = useState<NavTab>('today');
  const [period, setPeriod] = useState<PeriodKey>('this_month');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [isOnline, setIsOnline] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [cloudSyncLabel, setCloudSyncLabel] = useState<string | undefined>(undefined);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [focusTaskId, setFocusTaskId] = useState<string | null>(null);
  const [aiEnabled, setAiEnabled] = useState<boolean>(AI_ENABLED);
  const [lockTrigger, setLockTrigger] = useState(0);
  const [appLockEnabled, setAppLockEnabled] = useState(false);
  const lastSyncAtRef = useRef<number>(0);

  const periodRange = useMemo(
    () => computePeriodRange(period, customFrom, customTo),
    [period, customFrom, customTo]
  );

  const refreshPendingCount = useCallback(async () => {
    try {
      const count = await getPendingSyncCount();
      setPendingCount(count);
    } catch {
      // ignore
    }
  }, []);

  const loadBootstrap = useCallback(async () => {
    try {
      if (!isVaultKeyUnlocked()) {
        setAuthChecked(true);
        return;
      }
      const { data } = await getBootstrapData();
      if (!data) {
        setUser(null);
        setAuthChecked(true);
        return;
      }
      setUser(data.user);
      setCategories(data.categories);
      setWallets(data.wallets);
      setTransactions(data.transactions);
      setBudgets(data.budgets);
      setOutings(data.outings);
      setRecurringExpenses(data.recurringExpenses);
      setUserRules(data.userCategoryRules || []);
      setDebts(data.debts || []);
      setSavingsGoals(data.savingsGoals || []);
      setTasks(data.tasks || []);
      setHabits(data.habits || []);
      setProjects(data.projects || []);
      setFocusSessions(data.focusSessions || []);
      const todayISO = getTodayISO();
      const hasExpenseToday = data.transactions.some(
        (tx) => tx.type === 'expense' && tx.date === todayISO
      );
      if (checkEveningExpenseReminder(hasExpenseToday)) {
        setEveningReminderBanner(true);
      }
    } finally {
      setAuthChecked(true);
    }
  }, []);

  const handleSyncNow = useCallback(async () => {
    if (!isBrowserOnline()) return;
    if (isStandaloneMode()) {
      if (!isCloudSyncConfigured()) return;
      const cfg = await localGetSyncConfig();
      if (cfg.mode === 'off') return;
      setIsSyncing(true);
      setCloudSyncLabel('جاري المزامنة');
      try {
        const res = await syncNow();
        if (res.pulled > 0) {
          await loadBootstrap();
        }
        setCloudSyncLabel(res.error ? 'تعذرت المزامنة' : 'متزامن');
      } finally {
        setIsSyncing(false);
      }
      return;
    }
    setIsSyncing(true);
    try {
      const remaining = await syncPendingMutations();
      setPendingCount(remaining);
      await loadBootstrap();
    } finally {
      setIsSyncing(false);
    }
  }, [loadBootstrap]);

  const triggerCloudSyncAfterMutation = useCallback(() => {
    if (!isStandaloneMode() || !isCloudSyncConfigured() || !isBrowserOnline()) return;
    scheduleCloudSync((res) => {
      setCloudSyncLabel(res.error ? 'تعذرت المزامنة' : 'متزامن');
      if (res.pulled > 0) {
        loadBootstrap();
      }
    });
  }, [loadBootstrap]);

  useEffect(() => {
    setAiEnabled(resolveRuntimeAiEnabled());
    setDisplayPrefs(getDisplayPrefs());
    setCustomFrom((prev) => prev || `${getCurrentMonthISO()}-01`);
    setCustomTo((prev) => prev || getTodayISO());
    const unsubPrefs = subscribeDisplayPrefs(() => {
      setDisplayPrefs(getDisplayPrefs());
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setTerminalOpen((prev) => !prev);
        return;
      }
      if (e.altKey && (e.key === 'h' || e.key === 'H')) {
        e.preventDefault();
        const current = getDisplayPrefs();
        updateDisplayPrefs({ privacyHidden: !current.privacyHidden });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const currentTheme = document.documentElement.getAttribute('data-theme');
    if (currentTheme === 'dark' || currentTheme === 'light') {
      setTheme(currentTheme);
    }
    const onlineNow = isBrowserOnline();
    setIsOnline(onlineNow);
    if (!onlineNow) {
      setCloudSyncLabel('السحابة متوقفة');
    }

    const onOnline = () => {
      setIsOnline(true);
      setCloudSyncLabel(undefined);
      handleSyncNow();
    };
    const onOffline = () => {
      cancelScheduledCloudSync();
      setIsOnline(false);
      setIsSyncing(false);
      setCloudSyncLabel('السحابة متوقفة');
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const unregister = registerOnlineSyncListener(async () => {
      await refreshPendingCount();
      await loadBootstrap();
    });

    let active = true;
    (async () => {
      if (isCloudOrigin() && isCloudSyncConfigured() && isBrowserOnline()) {
        const cb = await handleIdentityCallback().catch(() => ({ user: null }));
        const idUser = cb.user || (await getIdentityUser().catch(() => null));
        if (active && idUser) {
          await localLoginExternal({
            email: idUser.email,
            name: idUser.name,
            provider: 'cloud',
          });
          await localSetSyncConfig({
            mode: 'account',
            accountEmail: idUser.email,
          });
        }
      }

      if (typeof window !== 'undefined' && window.location.hash.includes('sync-chain=')) {
        const rawHash = window.location.hash.slice(1);
        const params = new URLSearchParams(rawHash);
        const rawPhrase = params.get('sync-chain');
        if (rawPhrase) {
          const phrase = normalizeSyncPhrase(decodeURIComponent(rawPhrase));
          if (validateSyncPhrase(phrase)) {
            await localSetSyncConfig({
              mode: 'chain',
              chainPhrase: phrase,
              cursor: undefined,
              lastPushAt: undefined,
            });
            window.history.replaceState(null, '', window.location.pathname + window.location.search);
          }
        }
      }

      if (!active) return;
      await refreshPendingCount();
      await loadBootstrap();
      if (isStandaloneMode() && isCloudSyncConfigured() && isBrowserOnline()) {
        const cfg = await localGetSyncConfig();
        if (cfg.mode !== 'off') {
          setCloudSyncLabel('متزامن');
          const res = await syncNow().catch(() => ({ pulled: 0, pushed: 0 }));
          if (active && res.pulled > 0) {
            await loadBootstrap();
          }
        }
      } else if (!isCloudSyncConfigured()) {
        setCloudSyncLabel('أوفلاين 100% ($0)');
      }
    })();

    const maybeThrottledSync = () => {
      if (!isStandaloneMode() || !isCloudSyncConfigured() || !isBrowserOnline()) return;
      if (Date.now() - lastSyncAtRef.current < 5 * 60_000) return;
      localGetSyncConfig().then((cfg) => {
        if (cfg.mode !== 'off') {
          lastSyncAtRef.current = Date.now();
          syncNow()
            .then((res) => {
              setCloudSyncLabel(res.error ? 'تعذرت المزامنة' : 'متزامن');
              if (res.pulled > 0) loadBootstrap();
            })
            .catch(() => undefined);
        }
      });
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        maybeThrottledSync();
      }
    };
    const onOnlineSyncCheck = () => {
      maybeThrottledSync();
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('online', onOnlineSyncCheck);

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('online', onOnlineSyncCheck);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('keydown', onKeyDown);
      unsubPrefs();
      unregister();
    };
  }, [handleSyncNow, loadBootstrap, refreshPendingCount]);

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.setAttribute('data-theme', next);
    try {
      localStorage.setItem('masrofat_theme', next);
    } catch {
      // ignore
    }
  }

  async function handleLogout() {
    cancelScheduledCloudSync();
    await localSetSyncConfig({
      mode: 'off',
      chainPhrase: undefined,
      deviceToken: undefined,
      accountEmail: undefined,
      cursor: undefined,
      lastPushAt: undefined,
    }).catch(() => undefined);
    if (isCloudOrigin() && isBrowserOnline()) {
      await identityLogout().catch(() => undefined);
    }
    await logoutUser();
    setCloudSyncLabel(undefined);
    setUser(null);
    setTransactions([]);
    setWallets([]);
    setCategories([]);
    setBudgets([]);
    setOutings([]);
    setRecurringExpenses([]);
    setUserRules([]);
  }

  async function handleSaveTransactions(
    items: Array<{
      type: TransactionType;
      amount: number;
      description: string;
      categoryId: string | null;
      walletId: string;
      toWalletId: string | null;
      outingId?: string | null;
      date: string;
      notes?: string | null;
      source: 'ai' | 'manual';
    }>,
    learnedCorrections: Array<{
      keyword: string;
      categoryId: string;
      type: 'expense' | 'income';
    }> = []
  ) {
    const res = await saveTransactions(items, learnedCorrections, user?.id || '');
    if (res.offlineQueued && res.optimisticTransactions) {
      setTransactions((prev) => [...res.optimisticTransactions!, ...prev]);
      await refreshPendingCount();
      return;
    }
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleUpdateTransaction(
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
  ) {
    const res = await updateTransaction(id, payload);
    if (res.offlineQueued) {
      setTransactions((prev) => prev.map((t) => (t.id === id ? { ...t, ...payload } : t)));
      await refreshPendingCount();
      return;
    }
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleDeleteTransaction(id: string) {
    const res = await deleteTransaction(id);
    if (res.offlineQueued) {
      setTransactions((prev) => prev.filter((t) => t.id !== id));
      await refreshPendingCount();
      return;
    }
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleCreateOuting(payload: {
    name: string;
    budgetAmount: number;
    date: string;
    includeInMonthlyBudget: boolean;
    notes: string | null;
  }) {
    const res = await createOuting(payload);
    if (res.offlineQueued) {
      await refreshPendingCount();
      return;
    }
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleUpdateOuting(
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
  ) {
    const res = await updateOuting(id, payload);
    if (res.offlineQueued) {
      setOutings((prev) => prev.map((o) => (o.id === id ? { ...o, ...payload } : o)));
      await refreshPendingCount();
      return;
    }
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleDeleteOuting(id: string) {
    const res = await deleteOuting(id);
    if (res.offlineQueued) {
      setOutings((prev) => prev.filter((o) => o.id !== id));
      await refreshPendingCount();
      return;
    }
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleSaveBudget(payload: {
    month: string;
    categoryId: string | null;
    amount: number;
  }) {
    const res = await saveBudget(payload);
    if (res.offlineQueued) {
      await refreshPendingCount();
      return;
    }
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleCreateRecurring(payload: {
    name: string;
    amount: number;
    type: 'expense' | 'income';
    categoryId: string | null;
    walletId: string;
    frequency: RecurringFrequency;
    nextDueDate: string;
  }) {
    const res = await createRecurring(payload);
    if (res.offlineQueued) {
      await refreshPendingCount();
      return;
    }
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleToggleRecurring(id: string, isActive: boolean) {
    const res = await toggleRecurring(id, isActive);
    if (res.offlineQueued) {
      await refreshPendingCount();
      return;
    }
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleDeleteRecurring(id: string) {
    const res = await deleteRecurring(id);
    if (res.offlineQueued) {
      await refreshPendingCount();
      return;
    }
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleProcessDueRecurring(): Promise<number> {
    const count = await processDueRecurring();
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
    return count;
  }

  async function handleCreateWallet(payload: {
    name: string;
    type: WalletType;
    initialBalance: number;
    currency?: string;
  }) {
    const res = await createWallet(payload);
    if (res.offlineQueued) {
      await refreshPendingCount();
      return;
    }
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleDeleteWallet(id: string) {
    const res = await deleteWallet(id);
    if (res.offlineQueued) {
      await refreshPendingCount();
      return;
    }
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleCreateCategory(payload: {
    name: string;
    type: CategoryType;
    color: string;
  }) {
    const res = await createCategory(payload);
    if (res.offlineQueued) {
      await refreshPendingCount();
      return;
    }
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleDeleteCategory(id: string) {
    const res = await deleteCategory(id);
    if (res.offlineQueued) {
      await refreshPendingCount();
      return;
    }
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleCreateDebt(payload: {
    personName: string;
    direction: DebtDirection;
    totalAmount: number;
    dueDate?: string | null;
    walletId?: string | null;
    notes?: string | null;
  }) {
    await createDebt(payload);
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleRecordDebtPayment(id: string, amount: number, walletId?: string | null) {
    await recordDebtPayment(id, amount, walletId);
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleDeleteDebt(id: string) {
    await deleteDebt(id);
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleCreateGoal(payload: {
    name: string;
    targetAmount: number;
    savedAmount?: number;
    targetDate?: string | null;
    walletId?: string | null;
    color?: string;
  }) {
    await createSavingsGoal(payload);
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleContributeGoal(id: string, deltaAmount: number, walletId?: string | null) {
    await contributeSavingsGoal(id, deltaAmount, walletId);
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleDeleteGoal(id: string) {
    await deleteSavingsGoal(id);
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleImportBackup(rawText: string, format: 'json' | 'csv') {
    await importBackup(rawText, format);
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  // Life OS handlers
  async function handleCreateTask(payload: CreateTaskInput) {
    await createLifeTask(payload);
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleUpdateTask(
    id: string,
    patch: Partial<Omit<LifeTask, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>
  ) {
    await updateLifeTask(id, patch);
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleToggleTask(id: string) {
    await toggleLifeTask(id);
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleDeleteTask(id: string) {
    await deleteLifeTask(id);
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleCreateHabit(payload: CreateHabitInput) {
    await createLifeHabit(payload);
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleToggleHabitDate(id: string, dateISO: string) {
    await toggleLifeHabitDate(id, dateISO);
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleDeleteHabit(id: string) {
    await deleteLifeHabit(id);
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleCreateProject(payload: CreateProjectInput) {
    await createLifeProject(payload);
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleUpdateProject(
    id: string,
    patch: Partial<Omit<LifeProject, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>
  ) {
    await updateLifeProject(id, patch);
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleDeleteProject(id: string) {
    await deleteLifeProject(id);
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleLogFocusSession(payload: LogFocusSessionInput) {
    await logFocusSession(payload);
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  async function handleDeleteFocusSession(id: string) {
    await deleteFocusSession(id);
    await loadBootstrap();
    triggerCloudSyncAfterMutation();
  }

  const effectiveTab: NavTab = !aiEnabled && activeTab === 'assistant' ? 'today' : activeTab;
  const activeNavItem = NAV_ITEMS.find((n) => n.id === effectiveTab) || NAV_ITEMS[0];
  const isGuestUser = Boolean(
    user && (user.isGuest || user.email === 'guest@local' || user.email.endsWith('@guest.local'))
  );

  return (
    <AppLockGate
      lockTrigger={lockTrigger}
      onConfigSync={setAppLockEnabled}
      onUnlocked={loadBootstrap}
    >
      {!authChecked ? (
        <div className="min-h-dvh flex items-center justify-center bg-[var(--bg-page)] text-[var(--text-muted)] text-sm">
          جاري التحميل
        </div>
      ) : !user ? (
        <AuthScreen
          theme={theme}
          onToggleTheme={toggleTheme}
          onSuccess={(loggedInUser) => {
            setUser(loggedInUser);
            loadBootstrap();
          }}
        />
      ) : (
        <div className="min-h-dvh flex bg-[var(--bg-page)] text-[var(--text-primary)] overflow-x-hidden">
        <DesktopSidebar
          activeTab={effectiveTab}
          onSelectTab={setActiveTab}
          user={user}
          onLogout={handleLogout}
          aiEnabled={aiEnabled}
        />

        <div className="flex-1 min-w-0 flex flex-col pb-24 md:pb-8">
          <TopBar
            title={activeNavItem.label}
            period={period}
            onPeriodChange={setPeriod}
            customFrom={customFrom}
            customTo={customTo}
            onCustomFromChange={setCustomFrom}
            onCustomToChange={setCustomTo}
            isOnline={isOnline}
            pendingCount={pendingCount}
            isSyncing={isSyncing}
            cloudSyncLabel={cloudSyncLabel}
            onSyncNow={handleSyncNow}
            theme={theme}
            onToggleTheme={toggleTheme}
            onQuickAdd={() => setQuickAddOpen(true)}
            canLockNow={appLockEnabled}
            onLockNow={() => setLockTrigger((n) => n + 1)}
            unitMode={displayPrefs.unitMode}
            onToggleUnitMode={() =>
              updateDisplayPrefs({
                unitMode: displayPrefs.unitMode === 'centime' ? 'dzd' : 'centime',
              })
            }
            privacyHidden={displayPrefs.privacyHidden}
            onTogglePrivacy={() =>
              updateDisplayPrefs({ privacyHidden: !displayPrefs.privacyHidden })
            }
            onOpenTerminal={() => setTerminalOpen(true)}
          />

        <main className="flex-1 px-3 sm:px-6 lg:px-8 py-4 sm:py-6">
          <div className="max-w-[1440px] mx-auto space-y-5 sm:space-y-6">
            {eveningReminderBanner && (
              <div className="p-3 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/30 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[var(--text-primary)]">
                  تذكير مسائي: لم تسجّل أي مصروف لليوم بعد — أضف مصاريفك في ثوانٍ من الشريط أعلاه.
                </span>
                <button
                  type="button"
                  onClick={() => setEveningReminderBanner(false)}
                  className="ledger-btn-secondary h-7 px-2.5 rounded-lg text-xs"
                >
                  حسناً
                </button>
              </div>
            )}
            {isGuestUser && effectiveTab !== 'settings' && (
              <div className="p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--hairline)] flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[var(--text-secondary)]">
                  أنت تستخدم <strong className="text-[var(--text-primary)]">حساب ضيف</strong> محفوظاً على هذا الجهاز فقط.
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTab('settings')}
                  className="ledger-btn-secondary h-8 px-3 rounded-lg text-xs font-medium"
                >
                  ترقية إلى حساب حقيقي
                </button>
              </div>
            )}
            {effectiveTab === 'today' && (
              <LifeDashboardView
                userName={user.name}
                tasks={tasks}
                habits={habits}
                projects={projects}
                focusSessions={focusSessions}
                onCreateTask={handleCreateTask}
                onToggleTask={handleToggleTask}
                onCreateHabit={handleCreateHabit}
                onToggleHabitDate={handleToggleHabitDate}
                onNavigate={setActiveTab}
                onOpenTerminal={() => setTerminalOpen(true)}
                onStartFocusTask={(taskId) => {
                  setFocusTaskId(taskId ?? null);
                  setActiveTab('habits');
                }}
              />
            )}

            {effectiveTab === 'todo' && (
              <TodoBestView
                tasks={tasks}
                projects={projects}
                onCreateTask={handleCreateTask}
                onUpdateTask={handleUpdateTask}
                onToggleTask={handleToggleTask}
                onDeleteTask={handleDeleteTask}
                onStartFocusTask={(taskId) => {
                  setFocusTaskId(taskId);
                  setActiveTab('habits');
                }}
              />
            )}

            {effectiveTab === 'habits' && (
              <HabitsFocusView
                habits={habits}
                tasks={tasks}
                focusSessions={focusSessions}
                initialFocusTaskId={focusTaskId}
                onCreateHabit={handleCreateHabit}
                onToggleHabitDate={handleToggleHabitDate}
                onDeleteHabit={handleDeleteHabit}
                onLogFocusSession={handleLogFocusSession}
                onDeleteFocusSession={handleDeleteFocusSession}
              />
            )}

            {effectiveTab === 'projects' && (
              <ProjectsView
                projects={projects}
                tasks={tasks}
                onCreateProject={handleCreateProject}
                onUpdateProject={handleUpdateProject}
                onDeleteProject={handleDeleteProject}
              />
            )}

            {effectiveTab === 'cost-guard' && <CostGuardView />}

            {effectiveTab === 'finance' && (
              <FinanceHubView
                userName={user.name}
                wallets={wallets}
                categories={categories}
                transactions={transactions}
                budgets={budgets}
                outings={outings}
                recurringExpenses={recurringExpenses}
                userRules={userRules}
                debts={debts}
                savingsGoals={savingsGoals}
                periodRange={periodRange}
                isOnline={isOnline}
                aiEnabled={aiEnabled}
                onSaveTransactions={handleSaveTransactions}
                onUpdateTransaction={handleUpdateTransaction}
                onDeleteTransaction={handleDeleteTransaction}
                onCreateOuting={handleCreateOuting}
                onUpdateOuting={handleUpdateOuting}
                onDeleteOuting={handleDeleteOuting}
                onSaveBudget={handleSaveBudget}
                onCreateRecurring={handleCreateRecurring}
                onToggleRecurring={handleToggleRecurring}
                onDeleteRecurring={handleDeleteRecurring}
                onProcessDueRecurring={handleProcessDueRecurring}
                onCreateDebt={handleCreateDebt}
                onRecordDebtPayment={handleRecordDebtPayment}
                onDeleteDebt={handleDeleteDebt}
                onCreateGoal={handleCreateGoal}
                onContributeGoal={handleContributeGoal}
                onDeleteGoal={handleDeleteGoal}
              />
            )}

            {aiEnabled && effectiveTab === 'assistant' && (
              <AiAssistantView
                wallets={wallets}
                categories={categories}
                transactions={transactions}
                budgets={budgets}
                outings={outings}
                isOnline={isOnline}
              />
            )}

            {effectiveTab === 'settings' && (
              <SettingsView
                wallets={wallets}
                categories={categories}
                transactions={transactions}
                budgets={budgets}
                outings={outings}
                recurringExpenses={recurringExpenses}
                isOnline={isOnline}
                onCreateWallet={handleCreateWallet}
                onDeleteWallet={handleDeleteWallet}
                onTransferBetweenWallets={(item) =>
                  handleSaveTransactions([{ ...item, categoryId: null }], [])
                }
                onCreateCategory={handleCreateCategory}
                onDeleteCategory={handleDeleteCategory}
                onImportBackup={handleImportBackup}
                onReloadBootstrap={loadBootstrap}
                onAppLockChange={setAppLockEnabled}
                aiEnabled={aiEnabled}
                user={user}
              />
            )}
          </div>
        </main>
      </div>

      <MobileBottomNav activeTab={effectiveTab} onSelectTab={setActiveTab} aiEnabled={aiEnabled} />

      <QuickAddModal
        open={quickAddOpen}
        onClose={() => setQuickAddOpen(false)}
        categories={categories}
        wallets={wallets}
        outings={outings}
        onSave={(item) => handleSaveTransactions([item], [])}
      />

      <CommandTerminalModal
        open={terminalOpen}
        onClose={() => setTerminalOpen(false)}
        tasks={tasks}
        habits={habits}
        onCreateTask={handleCreateTask}
        onToggleTask={handleToggleTask}
        onCreateHabit={handleCreateHabit}
        onToggleHabitDate={handleToggleHabitDate}
        onLogFocusSession={handleLogFocusSession}
        onNavigate={setActiveTab}
        onToggleTheme={toggleTheme}
        onTogglePrivacy={() =>
          updateDisplayPrefs({ privacyHidden: !displayPrefs.privacyHidden })
        }
      />
        </div>
      )}
    </AppLockGate>
  );
}
