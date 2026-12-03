'use client';

import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CloudOff,
  KeyRound,
  LogIn,
  MailCheck,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sun,
  UserRound,
  Wallet,
} from 'lucide-react';
import { validateEmailSyntaxAndDomain } from '@/lib/auth/email-validation';
import { normalizeSyncPhrase, validateSyncPhrase } from '@/lib/cloud-sync/chain';
import { CLOUD_URL, isCloudOrigin, isCloudSyncConfigured } from '@/lib/cloud-sync/config';
import {
  isBrowserOnline,
  probeCloudReachable,
  subscribeOnlineStatus,
} from '@/lib/cloud-sync/connectivity';
import {
  claimLinkCode,
  cloudAuthLogin,
  cloudAuthSignup,
  syncNow,
} from '@/lib/cloud-sync/engine';
import { getIdentitySettings, identityOAuthGoogle } from '@/lib/cloud-sync/identity';
import { isStandaloneMode, loginAsGuest, loginUser, registerUser } from '@/lib/local-runtime/client';
import { localLoginExternal, localSetSyncConfig } from '@/lib/local-runtime/vault';
import type { User } from '@/types';

interface AuthScreenProps {
  onSuccess: (user: User) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export function AuthScreen({ onSuccess, theme, onToggleTheme }: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [standalone, setStandalone] = useState(false);
  const [onCloud, setOnCloud] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [isOnline, setIsOnline] = useState(() => isBrowserOnline());
  const [checkingConnection, setCheckingConnection] = useState(false);
  const [showCodeForm, setShowCodeForm] = useState(false);
  const [linkCode, setLinkCode] = useState('');
  const [showChainForm, setShowChainForm] = useState(false);
  const [chainPhrase, setChainPhrase] = useState('');
  const [pendingConfirmationEmail, setPendingConfirmationEmail] = useState<string | null>(null);

  useEffect(() => {
    const st = isStandaloneMode();
    const cloud = isCloudOrigin();
    setStandalone(st);
    setOnCloud(cloud);
    const currentOnline = isBrowserOnline();
    setIsOnline(currentOnline);

    let active = true;
    const loadGoogleSettings = () => {
      if (cloud && isCloudSyncConfigured() && isBrowserOnline()) {
        getIdentitySettings()
          .then((s) => {
            if (active) setGoogleEnabled(Boolean(s?.providers?.google ?? s?.external?.google));
          })
          .catch(() => undefined);
      }
    };

    if (currentOnline) {
      loadGoogleSettings();
      if ((st || cloud) && isCloudSyncConfigured()) {
        probeCloudReachable().then((reachable) => {
          if (active && !reachable) {
            setIsOnline(false);
          }
        });
      }
    }

    const unsubscribe = subscribeOnlineStatus((online) => {
      if (!active) return;
      setIsOnline(online);
      setError(null);
      if (online) {
        loadGoogleSettings();
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  async function handleRecheckConnection() {
    setError(null);
    setCheckingConnection(true);
    try {
      const reachable = await probeCloudReachable();
      setIsOnline(reachable);
      if (!reachable) {
        setError('لا يزال الجهاز دون اتصال بالإنترنت');
      } else if (onCloud && isCloudSyncConfigured()) {
        getIdentitySettings()
          .then((s) => setGoogleEnabled(Boolean(s?.providers?.google ?? s?.external?.google)))
          .catch(() => undefined);
      }
    } finally {
      setCheckingConnection(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!isOnline || !isBrowserOnline()) {
      setError('لا يوجد اتصال بالإنترنت — تسجيل الدخول بحساب جوجل أو البريد غير متاح دون اتصال، يمكنك الدخول كضيف فقط');
      return;
    }
    setError(null);
    setLoading(true);

    try {
      const online = typeof navigator === 'undefined' ? true : navigator.onLine;
      const useCloudAuth = (standalone || onCloud) && isCloudSyncConfigured() && online;

      if (mode === 'register') {
        const emailCheck = validateEmailSyntaxAndDomain(email);
        if (!emailCheck.valid) {
          setError(emailCheck.error || 'يرجى إدخال بريد إلكتروني حقيقي');
          return;
        }
        if (useCloudAuth) {
          const res = await cloudAuthSignup({
            name: name.trim(),
            email: emailCheck.normalized,
            password,
          });
          if (res.needsConfirmation) {
            setPendingConfirmationEmail(res.email);
            return;
          }
        }
        const user = await registerUser(name, emailCheck.normalized, password, 'DZD');
        onSuccess(user);
        return;
      }

      if (useCloudAuth) {
        try {
          const res = await cloudAuthLogin({
            email: email.trim().toLowerCase(),
            password,
            deviceLabel: 'جهاز مصروفات',
          });
          const user = await localLoginExternal({
            email: res.user.email,
            name: res.user.name,
            provider: 'cloud',
          });
          await localSetSyncConfig({
            mode: 'account',
            deviceToken: res.deviceToken,
            accountEmail: res.user.email,
            cursor: undefined,
            lastPushAt: undefined,
          });
          await syncNow().catch(() => undefined);
          onSuccess(user);
          return;
        } catch (cloudErr) {
          if (cloudErr instanceof Error && cloudErr.message.includes('تأكيد بريدك')) {
            throw cloudErr;
          }
          // Fall back to local vault if user registered locally offline
          try {
            const localUser = await loginUser(email, password);
            onSuccess(localUser);
            return;
          } catch {
            throw cloudErr;
          }
        }
      }

      const user = await loginUser(email, password);
      onSuccess(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إتمام العملية');
    } finally {
      setLoading(false);
    }
  }

  async function handleGuestLogin() {
    setError(null);
    setLoading(true);
    try {
      const user = await loginAsGuest();
      onSuccess(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر الدخول كضيف');
    } finally {
      setLoading(false);
    }
  }

  function handleGoogleClick() {
    if (!isOnline || !isBrowserOnline()) {
      setError('لا يوجد اتصال بالإنترنت — تسجيل الدخول بحساب جوجل أو البريد غير متاح دون اتصال، يمكنك الدخول كضيف فقط');
      return;
    }
    if (onCloud) {
      identityOAuthGoogle();
      return;
    }
    window.open(`${CLOUD_URL}/app/link/`, '_blank', 'noopener');
    setShowCodeForm(true);
  }

  async function handleClaimCodeSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!isOnline || !isBrowserOnline()) {
      setError('لا يوجد اتصال بالإنترنت — تسجيل الدخول بحساب جوجل أو البريد غير متاح دون اتصال، يمكنك الدخول كضيف فقط');
      return;
    }
    setError(null);
    const cleaned = linkCode.trim().toUpperCase();
    if (cleaned.length < 6) {
      setError('أدخل رمز الربط المكوّن من 8 أحرف');
      return;
    }
    setLoading(true);
    try {
      const res = await claimLinkCode(cleaned, 'جهاز مصروفات');
      const user = await localLoginExternal({
        email: res.email,
        name: res.name,
        provider: 'google',
      });
      await localSetSyncConfig({
        mode: 'account',
        deviceToken: res.deviceToken,
        accountEmail: res.email,
        cursor: undefined,
        lastPushAt: undefined,
      });
      await syncNow().catch(() => undefined);
      onSuccess(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر التحقق من رمز الربط');
    } finally {
      setLoading(false);
    }
  }

  async function handleChainSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!isOnline || !isBrowserOnline()) {
      setError('لا يوجد اتصال بالإنترنت — تسجيل الدخول بحساب جوجل أو البريد غير متاح دون اتصال، يمكنك الدخول كضيف فقط');
      return;
    }
    setError(null);
    const cleaned = normalizeSyncPhrase(chainPhrase);
    if (!validateSyncPhrase(cleaned)) {
      setError('عبارة المزامنة غير صالحة، تأكد من إدخال 24 كلمة صحيحة');
      return;
    }
    setLoading(true);
    try {
      const user = await localLoginExternal({
        email: 'chain@local',
        name: 'مستخدم مصروفات',
        provider: 'cloud',
      });
      await localSetSyncConfig({
        mode: 'chain',
        chainPhrase: cleaned,
        cursor: undefined,
        lastPushAt: undefined,
      });
      await syncNow().catch(() => undefined);
      onSuccess(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر ربط السلسلة');
    } finally {
      setLoading(false);
    }
  }

  const showCloudOptions = (standalone || onCloud) && isCloudSyncConfigured();
  const showGoogleBtn = showCloudOptions && (!onCloud || googleEnabled);

  return (
    <div className="min-h-dvh safe-top safe-bottom flex flex-col justify-between bg-[var(--bg-page)] text-[var(--text-primary)] p-4 sm:p-6">
      <header className="max-w-5xl w-full mx-auto flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] flex items-center justify-center">
            <Wallet size={18} strokeWidth={1.5} />
          </div>
          <div>
            <div className="text-base font-semibold leading-tight">مصروفات</div>
            <div className="text-xs text-[var(--text-muted)]">دفتر الحسابات اليومي</div>
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          className="ledger-btn-secondary h-9 px-3 rounded-lg flex items-center gap-2 text-sm"
          aria-label="تبديل المظهر"
        >
          {theme === 'dark' ? (
            <Sun size={18} strokeWidth={1.5} className="text-[var(--text-secondary)]" />
          ) : (
            <Moon size={18} strokeWidth={1.5} className="text-[var(--text-secondary)]" />
          )}
          <span>{theme === 'dark' ? 'الوضع النهاري' : 'الوضع الليلي'}</span>
        </button>
      </header>

      <main className="w-full max-w-md mx-auto my-12">
        <div className="ledger-card rounded-2xl p-6 sm:p-8">
          {!isOnline ? (
            <div className="space-y-5">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-[var(--warning-soft)] text-[var(--warning)] flex items-center justify-center shrink-0">
                  <CloudOff size={18} strokeWidth={1.5} />
                </div>
                <div>
                  <h1 className="text-xl font-medium text-[var(--text-primary)] mb-1">
                    وضع عدم الاتصال
                  </h1>
                  <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                    لا يوجد اتصال بالإنترنت حالياً. تم إيقاف تسجيل الدخول عبر جوجل والبريد الإلكتروني والمزامنة السحابية مؤقتاً. يمكنك المتابعة كضيف فقط، وتُحفظ بياناتك محلياً على هذا الجهاز.
                  </p>
                </div>
              </div>

              {error && (
                <div className="p-3 rounded-lg bg-[var(--negative-soft)] text-[var(--negative)] text-sm">
                  {error}
                </div>
              )}

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleGuestLogin}
                  className="ledger-btn-primary w-full h-11 rounded-lg text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  <UserRound size={18} strokeWidth={1.5} />
                  <span>{loading ? 'جاري الدخول' : 'الدخول كضيف (وضع عدم الاتصال)'}</span>
                </button>

                <button
                  type="button"
                  disabled={checkingConnection}
                  onClick={handleRecheckConnection}
                  className="ledger-btn-secondary w-full h-10 rounded-lg text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  <RefreshCw size={16} strokeWidth={1.5} className={checkingConnection ? 'animate-spin' : ''} />
                  <span>{checkingConnection ? 'جاري فحص الاتصال' : 'إعادة فحص الاتصال'}</span>
                </button>
              </div>

              <div className="pt-3 border-t border-[var(--hairline)] flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
                <ShieldCheck size={16} strokeWidth={1.5} className="text-[var(--accent)] shrink-0" />
                <span>تخزين محلي آمن على الجهاز</span>
              </div>
            </div>
          ) : (
            <>
              <div className="mb-6">
            <h1 className="text-2xl font-medium text-[var(--text-primary)] mb-1">
              {mode === 'login' ? 'تسجيل الدخول' : 'إنشاء حساب جديد'}
            </h1>
            <p className="text-sm text-[var(--text-secondary)]">
              {mode === 'login'
                ? 'أدخل بريدك الإلكتروني وكلمة المرور لمتابعة دفتر حساباتك'
                : 'أنشئ حساباً جديداً لتنظيم مصاريفك ومحافظك بالدارجة والعربية'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[var(--bg-raised)] mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`h-9 rounded-md text-sm font-medium transition-colors ${
                mode === 'login'
                  ? 'bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--hairline)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              دخول
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`h-9 rounded-md text-sm font-medium transition-colors ${
                mode === 'register'
                  ? 'bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--hairline)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              حساب جديد
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label className="block text-sm text-[var(--text-secondary)] mb-1.5" htmlFor="auth-name">
                  الاسم
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="مثال: أمين"
                  className="ledger-input w-full h-10 px-3 rounded-lg text-sm"
                />
              </div>
            )}

            <div>
              <label className="block text-sm text-[var(--text-secondary)] mb-1.5" htmlFor="auth-email">
                البريد الإلكتروني
              </label>
              <input
                id="auth-email"
                type="email"
                dir="ltr"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="ledger-input w-full h-10 px-3 rounded-lg text-sm text-end"
              />
            </div>

            <div>
              <label className="block text-sm text-[var(--text-secondary)] mb-1.5" htmlFor="auth-password">
                كلمة المرور
              </label>
              <input
                id="auth-password"
                type="password"
                dir="ltr"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••"
                className="ledger-input w-full h-10 px-3 rounded-lg text-sm text-end"
              />
            </div>

            {error && (
              <div className="p-3 rounded-lg bg-[var(--negative-soft)] text-[var(--negative)] text-sm">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="ledger-btn-primary w-full h-11 rounded-lg text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <span>{loading ? 'جاري التنفيذ' : mode === 'login' ? 'دخول إلى الحساب' : 'إنشاء الحساب'}</span>
              <ArrowLeft size={18} strokeWidth={1.5} className="rtl:scale-x-100" />
            </button>
          </form>

          {pendingConfirmationEmail && (
            <div className="mt-4 p-4 rounded-xl bg-[var(--bg-page)] border border-[var(--accent)]/40 space-y-2.5 text-xs">
              <div className="flex items-center gap-2 text-sm font-medium text-[var(--accent)]">
                <MailCheck size={18} strokeWidth={1.5} />
                <span>تحقّق من بريدك الإلكتروني</span>
              </div>
              <p className="text-[var(--text-secondary)] leading-relaxed">
                أرسلنا رابط تفعيل حقيقي إلى{' '}
                <bdi dir="ltr" className="font-mono-num text-[var(--text-primary)]">
                  {pendingConfirmationEmail}
                </bdi>
                . افتح صندوق الوارد واضغط على رابط التفعيل، ثم سجّل الدخول من هنا.
              </p>
              <button
                type="button"
                onClick={() => {
                  setPendingConfirmationEmail(null);
                  setMode('login');
                  setError(null);
                }}
                className="ledger-btn-secondary w-full h-9 rounded-lg text-xs font-medium"
              >
                فعّلت البريد — الانتقال لتسجيل الدخول
              </button>
            </div>
          )}

          <div className="mt-4 pt-4 border-t border-[var(--hairline)] space-y-2">
            <button
              type="button"
              disabled={loading}
              onClick={handleGuestLogin}
              className="ledger-btn-secondary w-full h-10 rounded-lg text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <UserRound size={17} strokeWidth={1.5} />
              <span>الدخول كضيف (بدون حساب)</span>
            </button>
            <p className="text-[11px] text-center text-[var(--text-muted)]">
              تُحفظ بيانات الضيف محلياً على هذا الجهاز ويمكنك ترقيته لحساب حقيقي لاحقاً.
            </p>
          </div>

          {showCloudOptions && (
            <div className="mt-5 space-y-3">
              <div className="flex items-center gap-3 text-xs text-[var(--text-muted)]">
                <span className="flex-1 h-px bg-[var(--hairline)]" />
                <span>أو</span>
                <span className="flex-1 h-px bg-[var(--hairline)]" />
              </div>

              {showGoogleBtn && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleGoogleClick}
                  className="ledger-btn-secondary w-full h-11 rounded-lg text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  <LogIn size={18} strokeWidth={1.5} />
                  <span>المتابعة باستخدام جوجل</span>
                </button>
              )}

              {!onCloud && (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setShowCodeForm((v) => !v)}
                    className="w-full text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] py-1"
                  >
                    لديك رمز ربط؟
                  </button>
                  {showCodeForm && (
                    <form onSubmit={handleClaimCodeSubmit} className="flex gap-2">
                      <input
                        type="text"
                        dir="ltr"
                        maxLength={10}
                        value={linkCode}
                        onChange={(e) => setLinkCode(e.target.value.toUpperCase())}
                        placeholder="ABCD1234"
                        className="ledger-input flex-1 h-9 px-3 rounded-lg text-xs font-mono-num text-center uppercase tracking-widest"
                      />
                      <button
                        type="submit"
                        disabled={loading || !linkCode.trim()}
                        className="ledger-btn-primary h-9 px-3.5 rounded-lg text-xs font-medium disabled:opacity-50"
                      >
                        ربط
                      </button>
                    </form>
                  )}
                </div>
              )}

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setShowChainForm((v) => !v)}
                  className="w-full text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] py-1 flex items-center justify-center gap-1.5"
                >
                  <KeyRound size={14} strokeWidth={1.5} />
                  <span>الدخول بعبارة مزامنة 24 كلمة</span>
                </button>
                {showChainForm && (
                  <form onSubmit={handleChainSubmit} className="space-y-2">
                    <textarea
                      rows={2}
                      dir="ltr"
                      value={chainPhrase}
                      onChange={(e) => setChainPhrase(e.target.value)}
                      placeholder="word1 word2 ... word24"
                      className="ledger-input w-full p-2.5 rounded-lg text-xs font-mono-num text-end"
                    />
                    <button
                      type="submit"
                      disabled={loading || !chainPhrase.trim()}
                      className="ledger-btn-secondary w-full h-9 rounded-lg text-xs font-medium disabled:opacity-50"
                    >
                      ربط السلسلة والدخول
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}

          {standalone && (
            <div className="mt-5 pt-4 border-t border-[var(--hairline)] flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
              <ShieldCheck size={16} strokeWidth={1.5} className="text-[var(--accent)] shrink-0" />
              <span>تخزين محلي آمن على الجهاز</span>
            </div>
          )}
            </>
          )}
        </div>
      </main>

      <footer className="max-w-5xl w-full mx-auto text-center text-xs text-[var(--text-muted)]">
        مصروفات — دفتر مالي شخصي يعمل دون اتصال بالإنترنت
      </footer>
    </div>
  );
}
