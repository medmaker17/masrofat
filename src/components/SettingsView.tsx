'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  Cpu,
  RefreshCw,
  ShieldCheck,
  Tag,
  Wallet as WalletIcon,
} from 'lucide-react';
import { isCloudSyncConfigured } from '@/lib/cloud-sync/config';
import { listLinkedDevices, type LinkedDeviceInfo } from '@/lib/cloud-sync/engine';
import { localGetSyncConfig, type CloudSyncConfig } from '@/lib/local-runtime/vault';
import {
  getAppLockConfig,
  isPlatformBiometricSupported,
} from '@/lib/security/app-lock';

type AppLockConfig = ReturnType<typeof getAppLockConfig>;
import { AI_ENABLED } from '@/lib/variant';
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
import { AiPanel } from './settings/AiPanel';
import { BackupRemindersPanel } from './settings/BackupRemindersPanel';
import { CategoriesPanel } from './settings/CategoriesPanel';
import { CloudSyncPanel } from './settings/CloudSyncPanel';
import { SecurityPanel } from './settings/SecurityPanel';
import { WalletsCurrencyPanel } from './settings/WalletsCurrencyPanel';

type SettingsTabId = 'security' | 'wallets' | 'sync' | 'ai' | 'backup' | 'categories';

export interface SettingsViewProps {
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
  const [activeTab, setActiveTab] = useState<SettingsTabId>('security');
  const [lockCfg, setLockCfg] = useState<AppLockConfig>({
    enabled: false,
    autoLockMinutes: 1,
    hasBiometric: false,
    lockedUntil: 0,
    failedAttempts: 0,
  });
  const [bioSupported, setBioSupported] = useState(false);
  const [syncCfg, setSyncCfg] = useState<CloudSyncConfig>({ mode: 'off' });
  const [linkedDevices, setLinkedDevices] = useState<LinkedDeviceInfo[]>([]);

  const refreshSyncConfig = useCallback(async () => {
    const cfg = await localGetSyncConfig();
    setSyncCfg(cfg);
    if (cfg.mode === 'account' && isCloudSyncConfigured() && isOnline) {
      const devs = await listLinkedDevices().catch(() => []);
      setLinkedDevices(devs);
    } else {
      setLinkedDevices([]);
    }
  }, [isOnline]);

  useEffect(() => {
    setLockCfg(getAppLockConfig());
    let active = true;
    isPlatformBiometricSupported()
      .then((ok) => {
        if (active) setBioSupported(ok);
      })
      .catch(() => undefined);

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

  const tabs: Array<{
    id: SettingsTabId;
    label: string;
    icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
  }> = [
    { id: 'security', label: 'الأمان والخصوصية', icon: ShieldCheck },
    { id: 'wallets', label: 'المحافظ والعملات', icon: WalletIcon },
    { id: 'sync', label: 'المزامنة والأجهزة', icon: RefreshCw },
    ...(aiEnabled ? [{ id: 'ai' as const, label: 'الذكاء الاصطناعي', icon: Cpu }] : []),
    { id: 'backup', label: 'النسخ والتنبيهات', icon: Bell },
    { id: 'categories', label: 'التصنيفات', icon: Tag },
  ];

  const effectiveTab: SettingsTabId =
    !aiEnabled && activeTab === 'ai' ? 'security' : activeTab;

  return (
    <div className="space-y-5">
      <nav
        aria-label="أقسام الإعدادات"
        className="flex flex-wrap items-center gap-1 border-b border-[var(--hairline)] pb-px"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = effectiveTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`shrink-0 inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors ${
                isActive
                  ? 'border-[var(--accent)] text-[var(--accent)] bg-[var(--accent-soft)]/40 rounded-t-lg'
                  : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-raised)]/50 rounded-t-lg'
              }`}
            >
              <Icon size={16} strokeWidth={1.5} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {effectiveTab === 'security' && (
        <SecurityPanel
          lockCfg={lockCfg}
          onLockCfgChange={setLockCfg}
          bioSupported={bioSupported}
          syncCfg={syncCfg}
          linkedDevicesCount={linkedDevices.length}
          isOnline={isOnline}
          onAppLockChange={onAppLockChange}
          user={user}
        />
      )}

      {effectiveTab === 'wallets' && (
        <WalletsCurrencyPanel
          wallets={wallets}
          onCreateWallet={onCreateWallet}
          onDeleteWallet={onDeleteWallet}
          onTransferBetweenWallets={onTransferBetweenWallets}
        />
      )}

      {effectiveTab === 'sync' && (
        <CloudSyncPanel
          syncCfg={syncCfg}
          linkedDevices={linkedDevices}
          isOnline={isOnline}
          onRefreshSyncConfig={refreshSyncConfig}
          onReloadBootstrap={onReloadBootstrap}
        />
      )}

      {aiEnabled && effectiveTab === 'ai' && <AiPanel isOnline={isOnline} />}

      {effectiveTab === 'backup' && (
        <BackupRemindersPanel
          wallets={wallets}
          categories={categories}
          transactions={transactions}
          budgets={budgets}
          outings={outings}
          recurringExpenses={recurringExpenses}
          onImportBackup={onImportBackup}
        />
      )}

      {effectiveTab === 'categories' && (
        <CategoriesPanel
          categories={categories}
          onCreateCategory={onCreateCategory}
          onDeleteCategory={onDeleteCategory}
        />
      )}
    </div>
  );
}
