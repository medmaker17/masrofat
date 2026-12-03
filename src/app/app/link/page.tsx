'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { CloudOff, Copy, KeyRound, LogIn, LogOut, RefreshCw, ShieldCheck, Wallet } from 'lucide-react';
import QRCode from 'qrcode';
import { validateEmailSyntaxAndDomain } from '@/lib/auth/email-validation';
import { isBrowserOnline, subscribeOnlineStatus } from '@/lib/cloud-sync/connectivity';
import { createLinkCode } from '@/lib/cloud-sync/engine';
import {
  getIdentitySettings,
  getIdentityUser,
  handleIdentityCallback,
  identityLogin,
  identityLogout,
  identityOAuthGoogle,
  identitySignup,
  type IdentityUserInfo,
} from '@/lib/cloud-sync/identity';

export default function LinkDevicePage() {
  const [checking, setChecking] = useState(true);
  const [isOnline, setIsOnline] = useState(() => isBrowserOnline());
  const [user, setUser] = useState<IdentityUserInfo | null>(null);
  const [googleEnabled, setGoogleEnabled] = useState(false);

  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [codeInfo, setCodeInfo] = useState<{ code: string; expiresAt: string } | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [copied, setCopied] = useState(false);
  const [creatingCode, setCreatingCode] = useState(false);

  useEffect(() => {
    let active = true;
    const loadSession = async () => {
      if (!isBrowserOnline()) {
        if (active) setChecking(false);
        return;
      }
      try {
        const [cb, settings] = await Promise.all([
          handleIdentityCallback(),
          getIdentitySettings(),
        ]);
        if (!active) return;
        setGoogleEnabled(Boolean(settings?.providers?.google ?? settings?.external?.google));
        const resolved = cb.user || (await getIdentityUser());
        if (active) setUser(resolved);
      } finally {
        if (active) setChecking(false);
      }
    };

    loadSession();
    const unsubscribe = subscribeOnlineStatus((online) => {
      if (!active) return;
      setIsOnline(online);
      if (online) {
        setChecking(true);
        loadSession();
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!codeInfo) {
      setQrDataUrl('');
      setSecondsLeft(0);
      return;
    }
    QRCode.toDataURL(codeInfo.code, { margin: 1, width: 176 })
      .then((url) => setQrDataUrl(url))
      .catch(() => setQrDataUrl(''));

    const updateTimer = () => {
      const diff = Math.max(
        0,
        Math.floor((new Date(codeInfo.expiresAt).getTime() - Date.now()) / 1000)
      );
      setSecondsLeft(diff);
    };
    updateTimer();
    const timer = setInterval(updateTimer, 1000);
    return () => clearInterval(timer);
  }, [codeInfo]);

  async function handleEmailSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!isOnline || !isBrowserOnline()) {
      setError('لا يوجد اتصال بالإنترنت — تسجيل الدخول وربط الأجهزة يتطلبان اتصالاً بالإنترنت');
      return;
    }
    setError(null);
    setAuthBusy(true);
    try {
      if (authMode === 'signup') {
        const check = validateEmailSyntaxAndDomain(email);
        if (!check.valid) {
          setError(check.error || 'يرجى إدخال بريد إلكتروني حقيقي');
          return;
        }
        const logged = await identitySignup(check.normalized, password, name);
        setUser(logged);
        return;
      }
      const logged = await identityLogin(email, password);
      setUser(logged);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleCreateCode() {
    setError(null);
    setCreatingCode(true);
    setCopied(false);
    try {
      const res = await createLinkCode();
      setCodeInfo(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء رمز الربط');
    } finally {
      setCreatingCode(false);
    }
  }

  async function handleLogout() {
    await identityLogout();
    setUser(null);
    setCodeInfo(null);
  }

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');

  return (
    <div className="min-h-dvh safe-top safe-bottom flex flex-col justify-between bg-[var(--bg-page)] text-[var(--text-primary)] p-4 sm:p-6">
      <header className="max-w-3xl w-full mx-auto flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] flex items-center justify-center">
            <Wallet size={18} strokeWidth={1.5} />
          </div>
          <div>
            <div className="text-base font-semibold leading-tight">مصروفات</div>
            <div className="text-xs text-[var(--text-muted)]">ربط جهاز جديد بالحساب</div>
          </div>
        </div>
        <Link
          href="/app/"
          className="ledger-btn-secondary h-9 px-3.5 rounded-lg text-xs font-medium flex items-center"
        >
          فتح التطبيق
        </Link>
      </header>

      <main className="w-full max-w-md mx-auto my-10">
        <div className="ledger-card rounded-2xl p-6 sm:p-8 space-y-5">
          {!isOnline ? (
            <div className="space-y-4 text-center py-2">
              <div className="w-11 h-11 rounded-xl bg-[var(--warning-soft)] text-[var(--warning)] flex items-center justify-center mx-auto">
                <CloudOff size={20} strokeWidth={1.5} />
              </div>
              <div className="space-y-1.5">
                <h1 className="text-lg font-medium text-[var(--text-primary)]">
                  لا يوجد اتصال بالإنترنت
                </h1>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  ربط الأجهزة وتسجيل الدخول بحساب جوجل يتطلب اتصالاً بالإنترنت. يمكنك العودة إلى التطبيق واستخدام حساب الضيف محلياً.
                </p>
              </div>
              <Link
                href="/app/"
                className="ledger-btn-primary w-full h-10 rounded-lg text-sm font-medium flex items-center justify-center"
              >
                العودة إلى التطبيق (وضع الضيف)
              </Link>
            </div>
          ) : checking ? (
            <div className="text-center text-sm text-[var(--text-muted)] py-8">
              جاري التحقق من الجلسة
            </div>
          ) : !user ? (
            <>
              <div>
                <h1 className="text-xl font-medium text-[var(--text-primary)] mb-1">
                  تسجيل الدخول لربط الجهاز
                </h1>
                <p className="text-xs text-[var(--text-secondary)]">
                  سجّل الدخول بحسابك لإنشاء رمز ربط مؤقت تستخدمه في تطبيق الهاتف أو الحاسوب.
                </p>
              </div>

              {googleEnabled && (
                <button
                  type="button"
                  onClick={() => identityOAuthGoogle()}
                  className="ledger-btn-secondary w-full h-11 rounded-lg text-sm font-medium flex items-center justify-center gap-2"
                >
                  <LogIn size={18} strokeWidth={1.5} />
                  <span>تسجيل الدخول بجوجل</span>
                </button>
              )}

              <div className="flex items-center gap-3 text-xs text-[var(--text-muted)]">
                <span className="flex-1 h-px bg-[var(--hairline)]" />
                <span>أو بالبريد الإلكتروني</span>
                <span className="flex-1 h-px bg-[var(--hairline)]" />
              </div>

              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[var(--bg-raised)]">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setError(null);
                  }}
                  className={`h-8 rounded-md text-xs font-medium ${
                    authMode === 'login'
                      ? 'bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--hairline)]'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  دخول
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('signup');
                    setError(null);
                  }}
                  className={`h-8 rounded-md text-xs font-medium ${
                    authMode === 'signup'
                      ? 'bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--hairline)]'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  حساب جديد
                </button>
              </div>

              <form onSubmit={handleEmailSubmit} className="space-y-3">
                {authMode === 'signup' && (
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="الاسم"
                    className="ledger-input w-full h-10 px-3 rounded-lg text-sm"
                  />
                )}
                <input
                  type="email"
                  dir="ltr"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="ledger-input w-full h-10 px-3 rounded-lg text-sm text-end"
                />
                <input
                  type="password"
                  dir="ltr"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="كلمة المرور"
                  className="ledger-input w-full h-10 px-3 rounded-lg text-sm text-end"
                />
                {error && (
                  <div className="p-2.5 rounded-lg bg-[var(--negative-soft)] text-[var(--negative)] text-xs">
                    {error}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={authBusy}
                  className="ledger-btn-primary w-full h-10 rounded-lg text-sm font-medium disabled:opacity-50"
                >
                  {authBusy ? 'جاري التنفيذ' : authMode === 'login' ? 'دخول' : 'إنشاء الحساب'}
                </button>
              </form>
            </>
          ) : (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--hairline)]">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[var(--text-primary)] truncate">
                    <bdi>{user.name}</bdi>
                  </div>
                  <div className="text-xs text-[var(--text-muted)] truncate">
                    <bdi dir="ltr">{user.email}</bdi>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="ledger-btn-secondary h-8 px-2.5 rounded-lg text-xs flex items-center gap-1"
                >
                  <LogOut size={14} strokeWidth={1.5} />
                  <span>خروج</span>
                </button>
              </div>

              <button
                type="button"
                disabled={creatingCode}
                onClick={handleCreateCode}
                className="ledger-btn-primary w-full h-11 rounded-lg text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <KeyRound size={18} strokeWidth={1.5} />
                <span>{creatingCode ? 'جاري التوليد' : 'إنشاء رمز ربط'}</span>
              </button>

              {error && (
                <div className="p-2.5 rounded-lg bg-[var(--negative-soft)] text-[var(--negative)] text-xs">
                  {error}
                </div>
              )}

              {codeInfo && (
                <div className="p-4 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-4 text-center">
                  <div className="text-xs text-[var(--text-muted)]">
                    أدخل هذا الرمز في شاشة الدخول أو الإعدادات على جهازك الآخر
                  </div>
                  <div className="text-2xl font-mono-num font-semibold tracking-widest text-[var(--text-primary)]">
                    <bdi dir="ltr">{codeInfo.code}</bdi>
                  </div>
                  <div className="text-xs font-mono-num text-[var(--text-secondary)]">
                    صالح لمدة <bdi dir="ltr">{mm}:{ss}</bdi>
                  </div>
                  {qrDataUrl && (
                    <img
                      src={qrDataUrl}
                      alt="رمز QR للربط"
                      className="w-40 h-40 mx-auto rounded-lg bg-white p-2"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(codeInfo.code);
                      setCopied(true);
                    }}
                    className="ledger-btn-secondary h-9 px-4 rounded-lg text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <Copy size={14} strokeWidth={1.5} />
                    <span>{copied ? 'تم النسخ' : 'نسخ الرمز'}</span>
                  </button>
                </div>
              )}

              <div className="flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
                <ShieldCheck size={15} strokeWidth={1.5} className="text-[var(--accent)]" />
                <span>الرمز يُستخدم مرة واحدة وينتهي تلقائياً</span>
              </div>
            </div>
          )}
        </div>
      </main>

      <footer className="max-w-3xl w-full mx-auto text-center text-xs text-[var(--text-muted)] flex items-center justify-center gap-1.5">
        <RefreshCw size={12} strokeWidth={1.5} />
        <span>مصروفات — مزامنة سحابية آمنة</span>
      </footer>
    </div>
  );
}
