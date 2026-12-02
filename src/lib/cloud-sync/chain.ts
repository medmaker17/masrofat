import { generateMnemonic, mnemonicToEntropy, validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';

export interface DerivedChainKeys {
  authToken: string;
  encKey: CryptoKey;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function normalizeSyncPhrase(phrase: string): string {
  return phrase.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function generateSyncPhrase(): string {
  return generateMnemonic(wordlist, 256); // 24 words
}

export function validateSyncPhrase(phrase: string): boolean {
  const normalized = normalizeSyncPhrase(phrase);
  if (normalized.split(' ').length !== 24) return false;
  return validateMnemonic(normalized, wordlist);
}

export async function deriveChainKeys(phrase: string): Promise<DerivedChainKeys> {
  const normalized = normalizeSyncPhrase(phrase);
  if (!validateSyncPhrase(normalized)) {
    throw new Error('عبارة المزامنة غير صالحة (يجب أن تتكون من 24 كلمة صحيحة)');
  }

  const entropy = mnemonicToEntropy(normalized, wordlist);
  const subtle = globalThis.crypto.subtle;
  const baseKey = await subtle.importKey('raw', entropy as BufferSource, 'HKDF', false, [
    'deriveBits',
    'deriveKey',
  ]);

  const enc = new TextEncoder();
  const authBits = await subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new Uint8Array(32),
      info: enc.encode('masrofat-sync-auth'),
    },
    baseKey,
    256
  );

  const encKey = await subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new Uint8Array(32),
      info: enc.encode('masrofat-sync-enc'),
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );

  return {
    authToken: bytesToHex(new Uint8Array(authBits)),
    encKey,
  };
}

export async function encryptSyncPayload(data: unknown, encKey: CryptoKey): Promise<string> {
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);
  const encoded = new TextEncoder().encode(JSON.stringify(data));
  const ciphertext = new Uint8Array(
    await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, encKey, encoded)
  );
  return `${bytesToBase64(iv)}.${bytesToBase64(ciphertext)}`;
}

export async function decryptSyncPayload<T = unknown>(
  packed: string,
  encKey: CryptoKey
): Promise<T> {
  const dot = packed.indexOf('.');
  if (dot <= 0) {
    throw new Error('Malformed encrypted payload');
  }
  const iv = base64ToBytes(packed.slice(0, dot));
  const ciphertext = base64ToBytes(packed.slice(dot + 1));
  const plainBuf = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    encKey,
    ciphertext as BufferSource
  );
  const text = new TextDecoder().decode(plainBuf);
  return JSON.parse(text) as T;
}
