import type { User } from '../../../types';
import { clearAllOfflineData } from '../../offline/idb';
import {
  localGetCurrentUser,
  localLogin,
  localLoginAsGuest,
  localLogout,
  localRegister,
} from '../vault';
import { isStandaloneMode, setDetectedStaticExport } from './transport';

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
