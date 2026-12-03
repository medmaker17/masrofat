'use client';

import React, { useEffect, useState } from 'react';
import { KeyRound, Lock, RefreshCw, ShieldCheck, Smartphone } from 'lucide-react';
import type { CloudSyncConfig } from '@/lib/local-runtime/vault';
import type { getAppLockConfig } from '@/lib/security/app-lock';
import { isVaultEncryptedAtRest } from '@/lib/security/vault-crypto';

type AppLockConfig = ReturnType<typeof getAppLockConfig>;

interface SecurityStatusCardProps {
  lockCfg: AppLockConfig;
  syncCfg: CloudSyncConfig;
  linkedDevicesCount: number;
  isOnline: boolean;
}

export function SecurityStatusCard({
  lockCfg,
  syncCfg,
  linkedDevicesCount,
  isOnline,
}: SecurityStatusCardProps) {
  const [vaultEncrypted, setVaultEncrypted] = useState<boolean | null>(null);

  useEffect(() => {
    setVaultEncrypted(isVaultEncryptedAtRest());
  }, []);

  const syncModeLabel =
    syncCfg.mode === 'chain'
      ? 'سلسلة مشفّرة (24 كلمة)'
      : syncCfg.mode === 'account'
        ? 'حساب سحابي متزامن'
        : 'محلي فقط على هذا الجهاز';

  const lockLabel = lockCfg.enabled
    ? lockCfg.hasBiometric
      ? 'PIN + البصمة مفعّل'
      : 'رمز PIN مفعّل'
    : 'غير مفعّل';

  return (
    <section className="ledger-card rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck size={18} strokeWidth={1.5} className="text-[var(--accent)]" />
          <h2 className="text-base font-medium text-[var(--text-primary)]">
            حالة الأمان والتشفير
          </h2>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-md bg-[var(--accent-soft)] text-[var(--accent)]">
          <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />
          <span>{vaultEncrypted === false ? 'حماية قياسية' : 'حماية محلية نشطة'}</span>
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
            <KeyRound size={15} strokeWidth={1.5} className="text-[var(--text-secondary)]" />
            <span>الخزنة المحلية</span>
          </div>
          <div className="text-sm font-medium text-[var(--text-primary)]">
            {vaultEncrypted === false ? (
              'غير مشفّرة بالكامل'
            ) : (
              <>
                مشفّرة (<bdi dir="ltr" className="font-mono-num">AES-GCM</bdi>)
              </>
            )}
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">
            {vaultEncrypted === false ? 'تصفح بدون مفتاح تشفير محلي' : 'مفتاح غير قابل للاستخراج'}
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
            <Lock size={15} strokeWidth={1.5} className="text-[var(--text-secondary)]" />
            <span>قفل التطبيق</span>
          </div>
          <div
            className={`text-sm font-medium ${
              lockCfg.enabled ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]'
            }`}
          >
            {lockLabel}
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">
            {lockCfg.enabled
              ? lockCfg.autoLockMinutes === 0
                ? 'قفل فوري عند الخلفية'
                : `قفل تلقائي بعد ${lockCfg.autoLockMinutes} د`
              : 'PBKDF2 210,000 دورة'}
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
            <RefreshCw size={15} strokeWidth={1.5} className="text-[var(--text-secondary)]" />
            <span>تشفير المزامنة</span>
          </div>
          <div className="text-sm font-medium text-[var(--text-primary)] truncate">
            {syncModeLabel}
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">
            {syncCfg.mode === 'off'
              ? 'لا تغادر البيانات جهازك'
              : isOnline
                ? 'اتصال مشفّر نشط'
                : 'بانتظار الاتصال'}
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
            <Smartphone size={15} strokeWidth={1.5} className="text-[var(--text-secondary)]" />
            <span>الأجهزة المرتبطة</span>
          </div>
          <div className="text-sm font-medium font-mono-num text-[var(--text-primary)]">
            {syncCfg.mode === 'account' ? linkedDevicesCount : syncCfg.mode === 'chain' ? 'سلسلة' : 1}
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">
            {syncCfg.mode === 'account'
              ? 'أجهزة مرتبطة بالحساب'
              : syncCfg.mode === 'chain'
                ? 'ربط عبر عبارة 24 كلمة'
                : 'هذا الجهاز فقط'}
          </div>
        </div>
      </div>
    </section>
  );
}
