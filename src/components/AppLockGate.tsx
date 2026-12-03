'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Fingerprint, Lock, ShieldCheck } from 'lucide-react';
import {
  getAppLockConfig,
  lockAppNow,
  verifyAppLockPin,
  verifyBiometricUnlock,
} from '@/lib/security/app-lock';

interface AppLockGateProps {
  children: React.ReactNode;
  lockTrigger?: number;
  onConfigSync?: (enabled: boolean) => void;
  onUnlocked?: () => void;
}

export function AppLockGate({
  children,
  lockTrigger = 0,
  onConfigSync,
  onUnlocked,
}: AppLockGateProps) {
  const [isLocked, setIsLocked] = useState<boolean>(false);
  const [hasBiometric, setHasBiometric] = useState<boolean>(false);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [lockedUntil, setLockedUntil] = useState<number>(0);
  const [secondsLeft, setSecondsLeft] = useState(0);

  const hiddenAtRef = useRef<number | null>(null);
  const lastActivityRef = useRef<number>(0);
  const bioAttemptedRef = useRef(false);
  const onConfigSyncRef = useRef(onConfigSync);
  onConfigSyncRef.current = onConfigSync;
  const onUnlockedRef = useRef(onUnlocked);
  onUnlockedRef.current = onUnlocked;

  const triggerBiometric = useCallback(async () => {
    const cfg = getAppLockConfig();
    if (!cfg.enabled || !cfg.hasBiometric) return;
    setBusy(true);
    try {
      const ok = await verifyBiometricUnlock();
      if (ok) {
        setIsLocked(false);
        setPin('');
        setError(null);
        lastActivityRef.current = Date.now();
        onUnlockedRef.current?.();
      }
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    lastActivityRef.current = Date.now();
    const cfg = getAppLockConfig();
    setIsLocked(cfg.enabled);
    setHasBiometric(cfg.hasBiometric);
    setLockedUntil(cfg.lockedUntil);
    onConfigSyncRef.current?.(cfg.enabled);
    if (cfg.enabled && cfg.hasBiometric && !bioAttemptedRef.current) {
      bioAttemptedRef.current = true;
      triggerBiometric();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (lockTrigger > 0) {
      const cfg = getAppLockConfig();
      if (cfg.enabled) {
        lockAppNow();
        setIsLocked(true);
        setHasBiometric(cfg.hasBiometric);
        setPin('');
        setError(null);
      }
    }
  }, [lockTrigger]);

  useEffect(() => {
    if (!isLocked || lockedUntil <= Date.now()) {
      setSecondsLeft(0);
      return;
    }
    const tick = () => {
      const diff = Math.max(0, Math.ceil((lockedUntil - Date.now()) / 1000));
      setSecondsLeft(diff);
      if (diff === 0) {
        setLockedUntil(0);
        setError(null);
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [isLocked, lockedUntil]);

  useEffect(() => {
    const touch = () => {
      lastActivityRef.current = Date.now();
    };
    const onVisibility = () => {
      const cfg = getAppLockConfig();
      onConfigSyncRef.current?.(cfg.enabled);
      if (!cfg.enabled) return;
      if (document.visibilityState === 'hidden') {
        hiddenAtRef.current = Date.now();
        if (cfg.autoLockMinutes === 0) {
          lockAppNow();
          setIsLocked(true);
        }
      } else if (document.visibilityState === 'visible') {
        const hiddenMs = hiddenAtRef.current ? Date.now() - hiddenAtRef.current : 0;
        hiddenAtRef.current = null;
        if (cfg.autoLockMinutes === 0 || hiddenMs >= cfg.autoLockMinutes * 60_000) {
          lockAppNow();
          setIsLocked(true);
          setHasBiometric(cfg.hasBiometric);
        }
      }
    };

    const idleTimer = setInterval(() => {
      const cfg = getAppLockConfig();
      onConfigSyncRef.current?.(cfg.enabled);
      if (!cfg.enabled || cfg.autoLockMinutes <= 0) return;
      if (Date.now() - lastActivityRef.current >= cfg.autoLockMinutes * 60_000) {
        lockAppNow();
        setIsLocked(true);
        setHasBiometric(cfg.hasBiometric);
      }
    }, 15_000);

    window.addEventListener('pointerdown', touch, { passive: true });
    window.addEventListener('keydown', touch, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(idleTimer);
      window.removeEventListener('pointerdown', touch);
      window.removeEventListener('keydown', touch);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  async function handlePinSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (secondsLeft > 0) return;
    setBusy(true);
    setError(null);
    try {
      const res = await verifyAppLockPin(pin);
      if (res.ok) {
        setIsLocked(false);
        setPin('');
        lastActivityRef.current = Date.now();
        onUnlockedRef.current?.();
        return;
      }
      if (res.lockedUntil && res.lockedUntil > Date.now()) {
        setLockedUntil(res.lockedUntil);
        setError('تم قفل المحاولات مؤقتاً لمدة 60 ثانية');
      } else {
        setError(
          res.remainingAttempts !== undefined
            ? `رمز PIN غير صحيح (المتبقي ${res.remainingAttempts} محاولات)`
            : 'رمز PIN غير صحيح'
        );
      }
      setPin('');
    } finally {
      setBusy(false);
    }
  }

  if (!isLocked) {
    return <>{children}</>;
  }

  return (
    <div className="min-h-dvh safe-top safe-bottom flex items-center justify-center bg-[var(--bg-page)] text-[var(--text-primary)] p-4">
      <div className="ledger-card rounded-2xl p-6 sm:p-8 w-full max-w-sm space-y-5 text-center">
        <div className="w-12 h-12 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center mx-auto">
          <Lock size={22} strokeWidth={1.5} />
        </div>

        <div className="space-y-1">
          <h1 className="text-xl font-medium text-[var(--text-primary)]">التطبيق مقفل</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            أدخل رمز PIN لفتح دفتر حساباتك بأمان
          </p>
        </div>

        <form onSubmit={handlePinSubmit} className="space-y-3">
          <input
            type="password"
            inputMode="numeric"
            pattern="[0-9]*"
            dir="ltr"
            autoFocus
            maxLength={8}
            value={pin}
            disabled={busy || secondsLeft > 0}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            placeholder="••••"
            className="ledger-input w-full h-11 px-4 rounded-xl text-center text-lg font-mono-num tracking-[0.4em]"
          />

          {error && (
            <div className="p-2.5 rounded-lg bg-[var(--negative-soft)] text-[var(--negative)] text-xs">
              {error}
              {secondsLeft > 0 ? ` (${secondsLeft} ث)` : ''}
            </div>
          )}

          <button
            type="submit"
            disabled={busy || secondsLeft > 0 || pin.length < 4}
            className="ledger-btn-primary w-full h-11 rounded-xl text-sm font-medium disabled:opacity-50"
          >
            {busy ? 'جاري التحقق' : secondsLeft > 0 ? `انتظر ${secondsLeft} ثانية` : 'فتح التطبيق'}
          </button>
        </form>

        {hasBiometric && (
          <button
            type="button"
            disabled={busy}
            onClick={triggerBiometric}
            className="ledger-btn-secondary w-full h-10 rounded-xl text-xs font-medium flex items-center justify-center gap-2"
          >
            <Fingerprint size={17} strokeWidth={1.5} />
            <span>الفتح عبر Face ID / البصمة</span>
          </button>
        )}

        <div className="pt-2 border-t border-[var(--hairline)] flex items-center justify-center gap-1.5 text-[11px] text-[var(--text-muted)]">
          <ShieldCheck size={14} strokeWidth={1.5} className="text-[var(--accent)]" />
          <span>حماية محلية PBKDF2-SHA256</span>
        </div>
      </div>
    </div>
  );
}
