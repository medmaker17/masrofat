import { unwrapRawKeyWithMaster, wrapRawKeyWithMaster } from './keystore';

const VAULT_DEK_STORAGE_KEY = 'masrofat_vault_dek_v2';
const PBKDF2_ITERATIONS = 210_000;

export interface EncryptedVaultEnvelope {
  __masrofatVaultV2: true;
  iv: string;
  ct: string;
}

interface KeystoreDekRecord {
  mode: 'keystore';
  wrappedDek: string;
}

interface PinDekRecord {
  mode: 'pin';
  salt: string;
  iterations: number;
  iv: string;
  wrappedDek: string;
}

type StoredDekRecord = KeystoreDekRecord | PinDekRecord;

const memoryDekStore = new Map<string, string>();
let memoryDek: CryptoKey | null = null;
let memoryDekBytes: Uint8Array | null = null;

function hasBrowserKeystore(): boolean {
  return (
    typeof indexedDB !== 'undefined' &&
    typeof globalThis !== 'undefined' &&
    Boolean(globalThis.crypto?.subtle)
  );
}

function readStorage(key: string): string | null {
  if (typeof localStorage !== 'undefined') {
    try {
      return localStorage.getItem(key);
    } catch {
      return memoryDekStore.get(key) ?? null;
    }
  }
  return memoryDekStore.get(key) ?? null;
}

function writeStorage(key: string, value: string): void {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(key, value);
      return;
    } catch {
      // fallback to in-memory store
    }
  }
  memoryDekStore.set(key, value);
}

function removeStorage(key: string): void {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(key);
    } catch {
      // ignore
    }
  }
  memoryDekStore.delete(key);
}

function readDekRecord(): StoredDekRecord | null {
  const raw = readStorage(VAULT_DEK_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredDekRecord>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.mode === 'keystore' && typeof parsed.wrappedDek === 'string') {
      return { mode: 'keystore', wrappedDek: parsed.wrappedDek };
    }
    if (
      parsed.mode === 'pin' &&
      typeof parsed.salt === 'string' &&
      typeof parsed.iterations === 'number' &&
      typeof parsed.iv === 'string' &&
      typeof parsed.wrappedDek === 'string'
    ) {
      return {
        mode: 'pin',
        salt: parsed.salt,
        iterations: parsed.iterations,
        iv: parsed.iv,
        wrappedDek: parsed.wrappedDek,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function writeDekRecord(record: StoredDekRecord): void {
  writeStorage(VAULT_DEK_STORAGE_KEY, JSON.stringify(record));
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function importDekKey(rawBytes: Uint8Array): Promise<CryptoKey> {
  return globalThis.crypto.subtle.importKey(
    'raw',
    rawBytes as BufferSource,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function derivePinKek(
  pin: string,
  salt: Uint8Array,
  iterations: number
): Promise<CryptoKey> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API is unavailable');
  }
  const keyMaterial = await subtle.importKey(
    'raw',
    new TextEncoder().encode(pin),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

function setMemoryDek(rawBytes: Uint8Array, key: CryptoKey): void {
  if (memoryDekBytes) {
    memoryDekBytes.fill(0);
  }
  memoryDekBytes = new Uint8Array(rawBytes);
  memoryDek = key;
}

async function createAndStoreKeystoreDek(): Promise<CryptoKey> {
  const rawBytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(rawBytes);
  const wrappedDek = await wrapRawKeyWithMaster(rawBytes);
  writeDekRecord({ mode: 'keystore', wrappedDek });
  const key = await importDekKey(rawBytes);
  setMemoryDek(rawBytes, key);
  rawBytes.fill(0);
  return key;
}

async function ensureUnlockedDek(createIfMissing: boolean): Promise<CryptoKey | null> {
  if (memoryDek) return memoryDek;
  if (!globalThis.crypto?.subtle) return null;

  const record = readDekRecord();
  if (record?.mode === 'pin') {
    throw new Error('Vault is locked');
  }

  if (record?.mode === 'keystore' && hasBrowserKeystore()) {
    const unwrapped = await unwrapRawKeyWithMaster(record.wrappedDek);
    if (unwrapped && unwrapped.length === 32) {
      const key = await importDekKey(unwrapped);
      setMemoryDek(unwrapped, key);
      unwrapped.fill(0);
      return key;
    }
    if (createIfMissing) {
      return createAndStoreKeystoreDek();
    }
    return null;
  }

  if (createIfMissing && hasBrowserKeystore()) {
    return createAndStoreKeystoreDek();
  }

  return null;
}

function isEncryptedVaultEnvelope(raw: unknown): raw is EncryptedVaultEnvelope {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const obj = raw as Record<string, unknown>;
  return (
    obj.__masrofatVaultV2 === true &&
    typeof obj.iv === 'string' &&
    typeof obj.ct === 'string'
  );
}

/**
 * Encrypts a vault payload using the active AES-256-GCM DEK.
 * In Node/Vitest without indexedDB and without an active PIN/memory DEK,
 * returns the payload as-is so offline unit tests run without browser storage.
 */
export async function encryptVaultPayload(
  data: unknown
): Promise<EncryptedVaultEnvelope | unknown> {
  if (!globalThis.crypto?.subtle) return data;

  const dek = await ensureUnlockedDek(true);
  if (!dek) return data;

  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);
  const encoded = new TextEncoder().encode(JSON.stringify(data));
  const encrypted = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    dek,
    encoded
  );

  return {
    __masrofatVaultV2: true,
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(encrypted)),
  };
}

/**
 * Decrypts an EncryptedVaultEnvelope or passes through legacy unencrypted v1
 * vault objects with `migrated: true` so zero user data is lost.
 */
export async function decryptVaultPayload<T>(
  raw: unknown
): Promise<{ data: T; migrated: boolean }> {
  if (!isEncryptedVaultEnvelope(raw)) {
    return { data: raw as T, migrated: true };
  }

  const dek = await ensureUnlockedDek(false);
  if (!dek) {
    throw new Error('Vault decryption key is unavailable');
  }

  const iv = base64ToBytes(raw.iv);
  const ct = base64ToBytes(raw.ct);
  const decrypted = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    dek,
    ct as BufferSource
  );
  const data = JSON.parse(new TextDecoder().decode(decrypted)) as T;
  return { data, migrated: false };
}

export function isVaultEncryptedAtRest(): boolean {
  const record = readDekRecord();
  if (record !== null) return true;
  if (memoryDek !== null) return true;
  return hasBrowserKeystore();
}

export function isVaultKeyUnlocked(): boolean {
  const record = readDekRecord();
  if (record?.mode === 'pin') {
    return memoryDek !== null;
  }
  return true;
}

export function lockVaultMemoryKey(): void {
  if (memoryDekBytes) {
    memoryDekBytes.fill(0);
    memoryDekBytes = null;
  }
  memoryDek = null;
}

/**
 * Wraps the vault DEK with a PBKDF2-SHA256 KEK derived from the user's PIN
 * and keeps the unwrapped DEK in memory while unlocked.
 */
export async function wrapDekWithPin(pin: string): Promise<void> {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Web Crypto API is unavailable');
  }

  let dekBytes: Uint8Array | null = memoryDekBytes
    ? new Uint8Array(memoryDekBytes)
    : null;

  if (!dekBytes) {
    const existing = readDekRecord();
    if (existing?.mode === 'keystore' && hasBrowserKeystore()) {
      dekBytes = await unwrapRawKeyWithMaster(existing.wrappedDek);
    }
  }

  if (!dekBytes || dekBytes.length !== 32) {
    dekBytes = new Uint8Array(32);
    globalThis.crypto.getRandomValues(dekBytes);
  }

  const salt = new Uint8Array(16);
  globalThis.crypto.getRandomValues(salt);
  const kek = await derivePinKek(pin, salt, PBKDF2_ITERATIONS);

  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);
  const encryptedDek = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    kek,
    dekBytes as BufferSource
  );

  writeDekRecord({
    mode: 'pin',
    salt: bytesToBase64(salt),
    iterations: PBKDF2_ITERATIONS,
    iv: bytesToBase64(iv),
    wrappedDek: bytesToBase64(new Uint8Array(encryptedDek)),
  });

  const dekKey = await importDekKey(dekBytes);
  setMemoryDek(dekBytes, dekKey);
  dekBytes.fill(0);
}

/**
 * Unlocks the PIN-wrapped DEK into memory. Returns false on wrong PIN.
 */
export async function unlockDekWithPin(pin: string): Promise<boolean> {
  if (!globalThis.crypto?.subtle) return false;
  const record = readDekRecord();
  if (!record || record.mode !== 'pin') return false;

  try {
    const salt = base64ToBytes(record.salt);
    const iv = base64ToBytes(record.iv);
    const wrapped = base64ToBytes(record.wrappedDek);
    const kek = await derivePinKek(pin, salt, record.iterations);
    const decrypted = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      kek,
      wrapped as BufferSource
    );
    const rawDek = new Uint8Array(decrypted);
    if (rawDek.length !== 32) return false;
    const dekKey = await importDekKey(rawDek);
    setMemoryDek(rawDek, dekKey);
    rawDek.fill(0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Transitions from PIN-locked DEK back to keystore-wrapped DEK (when PIN lock
 * is disabled). Clears PIN wrapping if browser keystore is unavailable.
 */
export async function unwrapDekToKeystore(pin?: string): Promise<void> {
  const record = readDekRecord();
  if (!record || record.mode !== 'pin') return;

  if (!memoryDekBytes && pin) {
    await unlockDekWithPin(pin);
  }

  if (memoryDekBytes && hasBrowserKeystore()) {
    const wrappedDek = await wrapRawKeyWithMaster(memoryDekBytes);
    writeDekRecord({ mode: 'keystore', wrappedDek });
    return;
  }

  removeStorage(VAULT_DEK_STORAGE_KEY);
  lockVaultMemoryKey();
}

export function resetVaultCryptoForTests(): void {
  lockVaultMemoryKey();
  removeStorage(VAULT_DEK_STORAGE_KEY);
}
