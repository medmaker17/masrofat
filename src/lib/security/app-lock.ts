import {
  lockVaultMemoryKey,
  unlockDekWithPin,
  unwrapDekToKeystore,
  wrapDekWithPin,
} from './vault-crypto';

const APP_LOCK_STORAGE_KEY = 'masrofat_app_lock_v1';
const PBKDF2_ITERATIONS = 210_000;
const MAX_PIN_FAILS = 5;
const LOCKOUT_MS = 60_000;

export type AutoLockMinutes = 0 | 1 | 5 | 15;

interface StoredAppLockRecord {
  enabled: boolean;
  pinHash: string;
  autoLockMinutes: AutoLockMinutes;
  hasBiometric: boolean;
  biometricCredId?: string;
  failedAttempts: number;
  lockedUntil: number;
}

export interface AppLockPublicConfig {
  enabled: boolean;
  autoLockMinutes: AutoLockMinutes;
  hasBiometric: boolean;
  lockedUntil: number;
  failedAttempts: number;
}

const memoryLockStore = new Map<string, string>();

function readStorage(key: string): string | null {
  if (typeof localStorage !== 'undefined') {
    try {
      return localStorage.getItem(key);
    } catch {
      return memoryLockStore.get(key) ?? null;
    }
  }
  return memoryLockStore.get(key) ?? null;
}

function writeStorage(key: string, value: string): void {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(key, value);
      return;
    } catch {
      // fallback
    }
  }
  memoryLockStore.set(key, value);
}

function removeStorage(key: string): void {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(key);
    } catch {
      // ignore
    }
  }
  memoryLockStore.delete(key);
}

function readRecord(): StoredAppLockRecord | null {
  const raw = readStorage(APP_LOCK_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredAppLockRecord>;
    if (!parsed || typeof parsed !== 'object' || !parsed.pinHash) return null;
    const mins = parsed.autoLockMinutes;
    const autoLockMinutes: AutoLockMinutes =
      mins === 0 || mins === 1 || mins === 5 || mins === 15 ? mins : 1;
    return {
      enabled: Boolean(parsed.enabled),
      pinHash: String(parsed.pinHash),
      autoLockMinutes,
      hasBiometric: Boolean(parsed.hasBiometric && parsed.biometricCredId),
      biometricCredId: parsed.biometricCredId,
      failedAttempts: Number(parsed.failedAttempts) || 0,
      lockedUntil: Number(parsed.lockedUntil) || 0,
    };
  } catch {
    return null;
  }
}

function writeRecord(rec: StoredAppLockRecord): void {
  writeStorage(APP_LOCK_STORAGE_KEY, JSON.stringify(rec));
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  const b64 =
    typeof Buffer !== 'undefined'
      ? Buffer.from(bytes).toString('base64')
      : btoa(String.fromCharCode(...bytes));
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64u: string): Uint8Array {
  const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64u.length / 4) * 4, '=');
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function hashPin(pin: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('Web Crypto API is unavailable');
  const salt = new Uint8Array(16);
  globalThis.crypto.getRandomValues(salt);
  const keyMaterial = await subtle.importKey(
    'raw',
    new TextEncoder().encode(pin),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(bits))}`;
}

async function verifyPinHash(pin: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false;
  const iterations = Number(parts[1]);
  const salt = hexToBytes(parts[2]);
  const expected = hexToBytes(parts[3]);
  if (!Number.isFinite(iterations) || salt.length !== 16 || expected.length !== 32) {
    return false;
  }
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return false;
  const keyMaterial = await subtle.importKey(
    'raw',
    new TextEncoder().encode(pin),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = new Uint8Array(
    await subtle.deriveBits(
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
  for (let i = 0; i < derived.length; i += 1) {
    diff |= derived[i] ^ expected[i];
  }
  return diff === 0;
}

export function getAppLockConfig(): AppLockPublicConfig {
  const rec = readRecord();
  if (!rec) {
    return {
      enabled: false,
      autoLockMinutes: 1,
      hasBiometric: false,
      lockedUntil: 0,
      failedAttempts: 0,
    };
  }
  return {
    enabled: rec.enabled,
    autoLockMinutes: rec.autoLockMinutes,
    hasBiometric: rec.hasBiometric,
    lockedUntil: rec.lockedUntil,
    failedAttempts: rec.failedAttempts,
  };
}

export async function setupAppLockPin(
  pin: string,
  autoLockMinutes: AutoLockMinutes = 1
): Promise<void> {
  if (!/^\d{4,8}$/.test(pin)) {
    throw new Error('رمز القفل يجب أن يتكوّن من 4 إلى 8 أرقام');
  }
  const prev = readRecord();
  const pinHash = await hashPin(pin);
  writeRecord({
    enabled: true,
    pinHash,
    autoLockMinutes,
    hasBiometric: prev?.hasBiometric || false,
    biometricCredId: prev?.biometricCredId,
    failedAttempts: 0,
    lockedUntil: 0,
  });
  await wrapDekWithPin(pin);
}

export async function verifyAppLockPin(
  pin: string
): Promise<{ ok: boolean; lockedUntil?: number; remainingAttempts?: number }> {
  const rec = readRecord();
  if (!rec || !rec.enabled) {
    return { ok: true };
  }
  const now = Date.now();
  if (rec.lockedUntil > now) {
    return { ok: false, lockedUntil: rec.lockedUntil, remainingAttempts: 0 };
  }

  const matched = await verifyPinHash(pin, rec.pinHash);
  if (matched) {
    writeRecord({
      ...rec,
      failedAttempts: 0,
      lockedUntil: 0,
    });
    await unlockDekWithPin(pin);
    return { ok: true };
  }

  const nextFails = (rec.failedAttempts || 0) + 1;
  if (nextFails >= MAX_PIN_FAILS) {
    const lockedUntil = now + LOCKOUT_MS;
    writeRecord({
      ...rec,
      failedAttempts: 0,
      lockedUntil,
    });
    return { ok: false, lockedUntil, remainingAttempts: 0 };
  }

  writeRecord({
    ...rec,
    failedAttempts: nextFails,
    lockedUntil: 0,
  });
  return {
    ok: false,
    remainingAttempts: MAX_PIN_FAILS - nextFails,
  };
}

export function updateAutoLockMinutes(minutes: AutoLockMinutes): void {
  const rec = readRecord();
  if (!rec) return;
  writeRecord({ ...rec, autoLockMinutes: minutes });
}

export async function disableAppLock(): Promise<void> {
  removeStorage(APP_LOCK_STORAGE_KEY);
  await unwrapDekToKeystore();
}

export function lockAppNow(): void {
  lockVaultMemoryKey();
}

export async function isPlatformBiometricSupported(): Promise<boolean> {
  if (
    typeof window === 'undefined' ||
    typeof PublicKeyCredential === 'undefined' ||
    typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function'
  ) {
    return false;
  }
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export async function registerBiometricUnlock(userLabel: string): Promise<boolean> {
  const rec = readRecord();
  if (!rec || !rec.enabled) {
    throw new Error('يرجى تفعيل رمز PIN أولاً قبل ربط البصمة');
  }
  if (typeof navigator === 'undefined' || !navigator.credentials?.create) {
    return false;
  }
  const challenge = new Uint8Array(32);
  const userId = new Uint8Array(16);
  globalThis.crypto.getRandomValues(challenge);
  globalThis.crypto.getRandomValues(userId);

  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: { name: 'مصروفات' },
      user: {
        id: userId,
        name: userLabel || 'masrofat-user',
        displayName: userLabel || 'مستخدم مصروفات',
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred',
      },
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null;

  if (!cred || !cred.rawId) return false;
  const credId = bytesToBase64Url(new Uint8Array(cred.rawId));
  writeRecord({
    ...rec,
    hasBiometric: true,
    biometricCredId: credId,
  });
  return true;
}

export async function verifyBiometricUnlock(): Promise<boolean> {
  const rec = readRecord();
  if (!rec || !rec.enabled || !rec.hasBiometric || !rec.biometricCredId) {
    return false;
  }
  if (typeof navigator === 'undefined' || !navigator.credentials?.get) {
    return false;
  }
  try {
    const challenge = new Uint8Array(32);
    globalThis.crypto.getRandomValues(challenge);
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge,
        allowCredentials: [
          {
            type: 'public-key',
            id: base64UrlToBytes(rec.biometricCredId) as BufferSource,
          },
        ],
        userVerification: 'required',
        timeout: 60_000,
      },
    });
    if (!assertion) return false;
    writeRecord({
      ...rec,
      failedAttempts: 0,
      lockedUntil: 0,
    });
    return true;
  } catch {
    return false;
  }
}

export async function emergencyWipeAllLocalData(): Promise<void> {
  removeStorage(APP_LOCK_STORAGE_KEY);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.clear();
    } catch {
      // ignore
    }
  }
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.clear();
    } catch {
      // ignore
    }
  }
  if (typeof indexedDB !== 'undefined') {
    const dbNames = ['masrofat_vault_v1', 'masrofat_keystore_v1', 'masrofat_offline'];
    await Promise.all(
      dbNames.map(
        (name) =>
          new Promise<void>((resolve) => {
            try {
              const req = indexedDB.deleteDatabase(name);
              req.onsuccess = () => resolve();
              req.onerror = () => resolve();
              req.onblocked = () => resolve();
            } catch {
              resolve();
            }
          })
      )
    );
  }
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister().catch(() => false)));
    } catch {
      // ignore
    }
  }
  if (typeof caches !== 'undefined') {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    } catch {
      // ignore
    }
  }
  if (typeof window !== 'undefined') {
    window.location.reload();
  }
}
