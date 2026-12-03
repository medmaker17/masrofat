import type { User } from '../../../types';
import {
  bytesToHex,
  getCrypto,
  hexToBytes,
  makeId,
  readVault,
  toPublicUser,
  writeVault,
} from './storage';
import type { StoredUser, VaultState } from './types';

const DEFAULT_EXPENSE_CATEGORIES: Array<{ name: string; icon: string; color: string }> = [
  { name: 'مأكولات ومشروبات', icon: 'utensils', color: '#E07A5F' },
  { name: 'النقل والوقود', icon: 'car', color: '#3D5A80' },
  { name: 'الفواتير', icon: 'receipt', color: '#F2CC8F' },
  { name: 'التسوق', icon: 'shopping-bag', color: '#9B5DE5' },
  { name: 'الصحة', icon: 'heart-pulse', color: '#E63946' },
  { name: 'التعليم', icon: 'graduation-cap', color: '#457B9D' },
  { name: 'الخرجات والترفيه', icon: 'coffee', color: '#F4A261' },
  { name: 'الألعاب والاشتراكات', icon: 'gamepad-2', color: '#2A9D8F' },
  { name: 'المشتريات عبر الإنترنت', icon: 'globe', color: '#577590' },
  { name: 'أخرى', icon: 'tag', color: '#6D6875' },
];

const DEFAULT_INCOME_CATEGORIES: Array<{ name: string; icon: string; color: string }> = [
  { name: 'الراتب', icon: 'briefcase', color: '#2A9D8F' },
  { name: 'العمل الحر', icon: 'laptop', color: '#43AA8B' },
  { name: 'التجارة', icon: 'store', color: '#4D908E' },
  { name: 'هدايا', icon: 'gift', color: '#F9C74F' },
  { name: 'مصادر دخل أخرى', icon: 'coins', color: '#90BE6D' },
];

const PBKDF2_ITERATIONS = 100_000;

async function hashPasswordLocal(password: string): Promise<string> {
  const c = getCrypto();
  const salt = new Uint8Array(16);
  c.getRandomValues(salt);

  const enc = new TextEncoder();
  const keyMaterial = await c.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const derived = await c.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );

  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(derived))}`;
}

async function verifyPasswordLocal(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false;

  const iterations = Number(parts[1]);
  const salt = hexToBytes(parts[2]);
  const expected = hexToBytes(parts[3]);
  if (!Number.isFinite(iterations) || salt.length !== 16 || expected.length !== 32) {
    return false;
  }

  const c = getCrypto();
  const enc = new TextEncoder();
  const keyMaterial = await c.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const derived = new Uint8Array(
    await c.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: salt as BufferSource,
        iterations,
        hash: 'SHA-256',
      },
      keyMaterial,
      256
    )
  );

  if (derived.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < derived.length; i++) {
    diff |= derived[i] ^ expected[i];
  }
  return diff === 0;
}

function seedDefaultsForUser(vault: VaultState, userId: string, now: string): void {
  for (const cat of DEFAULT_EXPENSE_CATEGORIES) {
    vault.categories.push({
      id: makeId(),
      userId,
      name: cat.name,
      type: 'expense',
      icon: cat.icon,
      color: cat.color,
      isDefault: true,
      createdAt: now,
    });
  }

  for (const cat of DEFAULT_INCOME_CATEGORIES) {
    vault.categories.push({
      id: makeId(),
      userId,
      name: cat.name,
      type: 'income',
      icon: cat.icon,
      color: cat.color,
      isDefault: true,
      createdAt: now,
    });
  }

  vault.wallets.push({
    id: makeId(),
    userId,
    name: 'الكاش',
    type: 'cash',
    initialBalance: 0,
    currency: 'DZD',
    color: '#2A9D8F',
    isDefault: true,
    createdAt: now,
  });
}

export async function localRegister(
  name: string,
  email: string,
  password: string,
  currency = 'DZD'
): Promise<User> {
  const trimmedName = name.trim();
  const normalizedEmail = email.trim().toLowerCase();

  if (!trimmedName) throw new Error('الاسم مطلوب');
  if (!normalizedEmail || !normalizedEmail.includes('@')) {
    throw new Error('البريد الإلكتروني غير صالح');
  }
  if (!password || password.length < 6) {
    throw new Error('كلمة المرور يجب أن تكون 6 أحرف على الأقل');
  }

  const vault = await readVault();
  if (vault.users.some((u) => u.email === normalizedEmail)) {
    throw new Error('البريد الإلكتروني مستخدم بالفعل');
  }

  const now = new Date().toISOString();
  const passwordHash = await hashPasswordLocal(password);
  const newUser: StoredUser = {
    id: makeId(),
    name: trimmedName,
    email: normalizedEmail,
    currency: currency || 'DZD',
    passwordHash,
    createdAt: now,
  };

  vault.users.push(newUser);
  seedDefaultsForUser(vault, newUser.id, now);
  vault.currentUserId = newUser.id;
  await writeVault(vault);

  return toPublicUser(newUser);
}

export async function localLogin(email: string, password: string): Promise<User> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || !password) {
    throw new Error('البريد الإلكتروني وكلمة المرور مطلوبان');
  }

  const vault = await readVault();
  const user = vault.users.find((u) => u.email === normalizedEmail);
  if (!user) {
    throw new Error('بيانات الدخول غير صحيحة');
  }
  if (!user.passwordHash) {
    throw new Error('هذا الحساب يستخدم تسجيل الدخول السحابي');
  }

  const ok = await verifyPasswordLocal(password, user.passwordHash);
  if (!ok) {
    throw new Error('بيانات الدخول غير صحيحة');
  }

  vault.currentUserId = user.id;
  await writeVault(vault);
  return toPublicUser(user);
}

export async function localLoginExternal(params: {
  email: string;
  name?: string;
  provider?: 'google' | 'cloud';
}): Promise<User> {
  const normalizedEmail = params.email.trim().toLowerCase();
  if (!normalizedEmail) {
    throw new Error('البريد الإلكتروني مطلوب');
  }

  const vault = await readVault();
  let user = vault.users.find((u) => u.email === normalizedEmail);
  if (!user) {
    const now = new Date().toISOString();
    user = {
      id: makeId(),
      name: (params.name || normalizedEmail.split('@')[0] || 'مستخدم').trim(),
      email: normalizedEmail,
      passwordHash: '',
      currency: 'DZD',
      createdAt: now,
    };
    vault.users.push(user);
    seedDefaultsForUser(vault, user.id, now);
  }
  vault.currentUserId = user.id;
  await writeVault(vault);
  return toPublicUser(user);
}

export async function localLoginAsGuest(): Promise<User> {
  const vault = await readVault();
  let guest = vault.users.find((u) => u.isGuest || u.email === 'guest@local');
  if (!guest) {
    const now = new Date().toISOString();
    guest = {
      id: makeId(),
      name: 'ضيف',
      email: 'guest@local',
      passwordHash: '',
      currency: 'DZD',
      createdAt: now,
      isGuest: true,
    };
    vault.users.push(guest);
    seedDefaultsForUser(vault, guest.id, now);
  }
  vault.currentUserId = guest.id;
  await writeVault(vault);
  return toPublicUser(guest);
}

export async function localUpgradeGuestToAccount(params: {
  email: string;
  name?: string;
}): Promise<User> {
  const normalizedEmail = params.email.trim().toLowerCase();
  if (!normalizedEmail) {
    throw new Error('البريد الإلكتروني مطلوب');
  }
  const vault = await readVault();
  const current = vault.users.find((u) => u.id === vault.currentUserId);
  if (
    current &&
    (current.isGuest || current.email === 'guest@local' || current.email.endsWith('@guest.local'))
  ) {
    current.email = normalizedEmail;
    if (params.name && params.name.trim()) {
      current.name = params.name.trim();
    }
    current.isGuest = false;
    await writeVault(vault);
    return toPublicUser(current);
  }
  return localLoginExternal({ email: normalizedEmail, name: params.name, provider: 'cloud' });
}

export async function localGetCurrentUser(): Promise<User | null> {
  const vault = await readVault();
  if (!vault.currentUserId) return null;
  const user = vault.users.find((u) => u.id === vault.currentUserId);
  return user ? toPublicUser(user) : null;
}

export async function localLogout(): Promise<void> {
  const vault = await readVault();
  vault.currentUserId = null;
  await writeVault(vault);
}
