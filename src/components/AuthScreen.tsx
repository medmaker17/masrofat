'use client';

import React, { useEffect, useState } from 'react';
import { ArrowLeft, Moon, ShieldCheck, Sun, Wallet } from 'lucide-react';
import { isStandaloneMode, loginUser, registerUser } from '@/lib/local-runtime/client';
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

  useEffect(() => {
    setStandalone(isStandaloneMode());
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const user =
        mode === 'login'
          ? await loginUser(email, password)
          : await registerUser(name, email, password, 'DZD');
      onSuccess(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إتمام العملية');
    } finally {
      setLoading(false);
    }
  }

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

          {standalone && (
            <div className="mt-5 pt-4 border-t border-[var(--hairline)] flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
              <ShieldCheck size={16} strokeWidth={1.5} className="text-[var(--accent)] shrink-0" />
              <span>تخزين محلي آمن على الجهاز</span>
            </div>
          )}
        </div>
      </main>

      <footer className="max-w-5xl w-full mx-auto text-center text-xs text-[var(--text-muted)]">
        مصروفات — دفتر مالي شخصي يعمل دون اتصال بالإنترنت
      </footer>
    </div>
  );
}
