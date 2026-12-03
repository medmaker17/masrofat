'use client';

import React, { useState } from 'react';
import { Fingerprint, Lock, ShieldCheck } from 'lucide-react';
import type { CloudSyncConfig } from '@/lib/local-runtime/vault';
import {
  disableAppLock,
  emergencyWipeAllLocalData,
  getAppLockConfig,
  registerBiometricUnlock,
  setupAppLockPin,
  updateAutoLockMinutes,
  verifyAppLockPin,
  type AutoLockMinutes,
} from '@/lib/security/app-lock';

type AppLockConfig = ReturnType<typeof getAppLockConfig>;
import { SecurityStatusCard } from './SecurityStatusCard';

interface SecurityPanelProps {
  lockCfg: AppLockConfig;
  onLockCfgChange: (cfg: AppLockConfig) => void;
  bioSupported: boolean;
  syncCfg: CloudSyncConfig;
  linkedDevicesCount: number;
  isOnline: boolean;
  onAppLockChange?: (enabled: boolean) => void;
  user?: { name: string; email: string; isGuest?: boolean };
}

export function SecurityPanel({
  lockCfg,
  onLockCfgChange,
  bioSupported,
  syncCfg,
  linkedDevicesCount,
  isOnline,
  onAppLockChange,
  user,
}: SecurityPanelProps) {
  const [newPin, setNewPin] = useState('');
  const [disablePinInput, setDisablePinInput] = useState('');
  const [lockBusy, setLockBusy] = useState(false);
  const [lockMessage, setLockMessage] = useState<string | null>(null);
  const [lockError, setLockError] = useState<string | null>(null);
  const [confirmWipe, setConfirmWipe] = useState(false);

  const isGuestUser = Boolean(
    user?.isGuest || user?.email === 'guest@local' || user?.email?.endsWith('@guest.local')
  );

  async function handleEnablePinLock(e: React.FormEvent) {
    e.preventDefault();
    setLockError(null);
    setLockMessage(null);
    setLockBusy(true);
    try {
      await setupAppLockPin(newPin, lockCfg.autoLockMinutes);
      const updated = getAppLockConfig();
      onLockCfgChange(updated);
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
      onLockCfgChange(updated);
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
      onLockCfgChange(updated);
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

  return (
    <div className="space-y-5">
      <SecurityStatusCard
        lockCfg={lockCfg}
        syncCfg={syncCfg}
        linkedDevicesCount={linkedDevicesCount}
        isOnline={isOnline}
      />

      {isGuestUser && (
        <section className="ledger-card rounded-2xl p-5 space-y-2 border-[var(--accent)]/40">
          <div className="flex items-center gap-2">
            <ShieldCheck size={18} strokeWidth={1.5} className="text-[var(--accent)]" />
            <h2 className="text-base font-medium text-[var(--text-primary)]">
              ترقية حساب الضيف
            </h2>
          </div>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            أنت تعمل حالياً بحساب ضيف محلي. يمكنك الاحتفاظ بجميع عملياتك ومحافظك وربطها عبر تبويب المزامنة والأجهزة بإنشاء سلسلة مزامنة من 24 كلمة أو ربط رمز حساب من <bdi dir="ltr">/app/link/</bdi>.
            {!isOnline && ' (تتطلب الترقية والمزامنة السحابية اتصالاً بالإنترنت.)'}
          </p>
        </section>
      )}

      <section className="ledger-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Lock size={18} strokeWidth={1.5} className="text-[var(--accent)]" />
            <h2 className="text-base font-medium text-[var(--text-primary)]">
              قفل التطبيق (PIN / Face ID)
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
                    onLockCfgChange({ ...lockCfg, autoLockMinutes: m });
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
                    onLockCfgChange(getAppLockConfig());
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
                    {lockCfg.hasBiometric
                      ? 'إعادة ربط Face ID / البصمة'
                      : 'تفعيل الفتح عبر Face ID / البصمة'}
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
                  className="h-9 px-3 rounded-lg text-xs font-medium border border-[var(--hairline)] text-[var(--negative)] hover:bg-[var(--negative-soft)] transition-colors disabled:opacity-50"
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
                className="h-9 px-4 rounded-lg text-xs font-medium border border-[var(--hairline)] text-[var(--negative)] hover:bg-[var(--negative-soft)] transition-colors"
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
    </div>
  );
}
