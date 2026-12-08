'use client';

import React from 'react';
import {
  Calendar,
  CloudOff,
  Eye,
  EyeOff,
  Lock,
  Moon,
  Plus,
  RefreshCw,
  Sun,
  Terminal,
  Wifi,
} from 'lucide-react';
import type { PeriodKey } from './format';

interface TopBarProps {
  title: string;
  period: PeriodKey;
  onPeriodChange: (period: PeriodKey) => void;
  customFrom: string;
  customTo: string;
  onCustomFromChange: (val: string) => void;
  onCustomToChange: (val: string) => void;
  isOnline: boolean;
  pendingCount: number;
  isSyncing: boolean;
  cloudSyncLabel?: string;
  onSyncNow: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onQuickAdd: () => void;
  canLockNow?: boolean;
  onLockNow?: () => void;
  unitMode?: 'dzd' | 'centime';
  onToggleUnitMode?: () => void;
  privacyHidden?: boolean;
  onTogglePrivacy?: () => void;
  onOpenTerminal?: () => void;
}

const PERIOD_OPTIONS: Array<{ value: PeriodKey; label: string }> = [
  { value: 'this_month', label: 'هذا الشهر' },
  { value: 'last_month', label: 'الشهر الماضي' },
  { value: 'last_3_months', label: 'آخر 3 أشهر' },
  { value: 'all', label: 'الكل' },
  { value: 'custom', label: 'مخصص' },
];

export function TopBar({
  title,
  period,
  onPeriodChange,
  customFrom,
  customTo,
  onCustomFromChange,
  onCustomToChange,
  isOnline,
  pendingCount,
  isSyncing,
  cloudSyncLabel,
  onSyncNow,
  theme,
  onToggleTheme,
  onQuickAdd,
  canLockNow,
  onLockNow,
  unitMode = 'dzd',
  onToggleUnitMode,
  privacyHidden = false,
  onTogglePrivacy,
  onOpenTerminal,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 safe-top bg-[var(--bg-page)]/95 backdrop-blur-sm border-b border-[var(--hairline)] px-3 sm:px-6 lg:px-8 py-2.5 sm:py-3">
      <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2 sm:gap-3">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0">
          <h1 className="text-base sm:text-xl font-medium text-[var(--text-primary)] truncate">
            {title}
          </h1>

          <div className="flex items-center gap-1.5 sm:gap-2 bg-[var(--bg-card)] border border-[var(--hairline)] rounded-lg px-2 sm:px-2.5 h-9">
            <Calendar size={16} strokeWidth={1.5} className="text-[var(--text-muted)] shrink-0" />
            <select
              value={period}
              onChange={(e) => onPeriodChange(e.target.value as PeriodKey)}
              aria-label="تحديد الفترة الزمنية"
              className="bg-transparent text-sm text-[var(--text-primary)] focus:outline-none cursor-pointer"
            >
              {PERIOD_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value} className="bg-[var(--bg-card)] text-[var(--text-primary)]">
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {period === 'custom' && (
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={customFrom}
                onChange={(e) => onCustomFromChange(e.target.value)}
                aria-label="من تاريخ"
                className="ledger-input h-9 px-2.5 rounded-lg text-xs font-mono-num"
              />
              <span className="text-xs text-[var(--text-muted)]">إلى</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => onCustomToChange(e.target.value)}
                aria-label="إلى تاريخ"
                className="ledger-input h-9 px-2.5 rounded-lg text-xs font-mono-num"
              />
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 h-9 px-2.5 rounded-lg bg-[var(--bg-card)] border border-[var(--hairline)] text-xs">
            {isOnline ? (
              <Wifi size={16} strokeWidth={1.5} className="text-[var(--accent)] shrink-0" />
            ) : (
              <CloudOff size={16} strokeWidth={1.5} className="text-[var(--warning)] shrink-0" />
            )}
            <span className="text-[var(--text-secondary)] hidden sm:inline">
              {isOnline ? 'متصل' : 'دون اتصال'}
            </span>
            {pendingCount > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-[var(--warning-soft)] text-[var(--warning)] font-mono-num">
                {pendingCount} معلق
              </span>
            )}
            {(!isOnline || cloudSyncLabel) && (
              <span className="hidden lg:inline text-[11px] text-[var(--text-muted)] px-1.5 py-0.5 rounded bg-[var(--bg-raised)]">
                {!isOnline ? 'السحابة متوقفة' : cloudSyncLabel}
              </span>
            )}
            <button
              type="button"
              onClick={onSyncNow}
              disabled={!isOnline || isSyncing}
              title={isOnline ? 'مزامنة الآن' : 'السحابة متوقفة دون اتصال'}
              className="ms-1 p-1 rounded hover:bg-[var(--bg-raised)] text-[var(--text-secondary)] disabled:opacity-40 transition-colors"
            >
              <RefreshCw
                size={15}
                strokeWidth={1.5}
                className={isSyncing ? 'animate-spin' : ''}
              />
            </button>
          </div>

          {onToggleUnitMode && (
            <button
              type="button"
              onClick={onToggleUnitMode}
              className="ledger-btn-secondary h-9 px-2.5 rounded-lg text-xs font-medium shrink-0"
              title="تبديل العرض بين الدينار والسنتيم"
            >
              {unitMode === 'centime' ? 'سنتيم' : 'دج'}
            </button>
          )}

          {onTogglePrivacy && (
            <button
              type="button"
              onClick={onTogglePrivacy}
              className="ledger-btn-secondary w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
              aria-label={privacyHidden ? 'إظهار الأرقام' : 'إخفاء الأرقام'}
              title={privacyHidden ? 'إظهار الأرقام (Alt+H)' : 'إخفاء الأرقام (Alt+H)'}
            >
              {privacyHidden ? (
                <EyeOff size={17} strokeWidth={1.5} className="text-[var(--warning)]" />
              ) : (
                <Eye size={17} strokeWidth={1.5} className="text-[var(--text-secondary)]" />
              )}
            </button>
          )}

          {canLockNow && onLockNow && (
            <button
              type="button"
              onClick={onLockNow}
              className="ledger-btn-secondary w-9 h-9 rounded-lg flex items-center justify-center"
              aria-label="قفل التطبيق الآن"
              title="قفل التطبيق الآن"
            >
              <Lock size={17} strokeWidth={1.5} className="text-[var(--text-secondary)]" />
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            className="ledger-btn-secondary w-9 h-9 rounded-lg flex items-center justify-center"
            aria-label={theme === 'dark' ? 'التبديل إلى الوضع النهاري' : 'التبديل إلى الوضع الليلي'}
            title={theme === 'dark' ? 'الوضع النهاري' : 'الوضع الليلي'}
          >
            {theme === 'dark' ? (
              <Sun size={18} strokeWidth={1.5} className="text-[var(--text-secondary)]" />
            ) : (
              <Moon size={18} strokeWidth={1.5} className="text-[var(--text-secondary)]" />
            )}
          </button>

          {onOpenTerminal && (
            <button
              type="button"
              onClick={onOpenTerminal}
              className="ledger-btn-secondary h-9 px-2.5 rounded-lg flex items-center gap-1.5 text-xs font-medium shrink-0"
              aria-label="الطرفية السريعة"
              title="الطرفية السريعة (Ctrl+K)"
            >
              <Terminal size={16} strokeWidth={1.5} className="text-[var(--text-secondary)]" />
              <span className="hidden md:inline">الطرفية</span>
              <kbd className="kbd-cap hidden lg:inline-flex">Ctrl+K</kbd>
            </button>
          )}

          <button
            type="button"
            onClick={onQuickAdd}
            className="ledger-btn-primary min-w-[40px] h-9 px-2.5 sm:px-3 rounded-lg flex items-center justify-center gap-1.5 text-sm font-medium shrink-0"
            aria-label="إضافة سريعة"
          >
            <Plus size={18} strokeWidth={1.5} />
            <span className="hidden sm:inline">إضافة سريعة</span>
          </button>
        </div>
      </div>
    </header>
  );
}
