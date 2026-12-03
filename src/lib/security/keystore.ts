const KEYSTORE_DB = 'masrofat_keystore_v1';
const KEYSTORE_STORE = 'keys';
const MASTER_KEY_ID = 'vault_master_v1';
const SEALED_PREFIX = 'sealed:v1:';

function hasBrowserKeystore(): boolean {
  return (
    typeof indexedDB !== 'undefined' &&
    typeof globalThis !== 'undefined' &&
    Boolean(globalThis.crypto?.subtle)
  );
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

function openKeystoreDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(KEYSTORE_DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KEYSTORE_STORE)) {
        db.createObjectStore(KEYSTORE_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open keystore db'));
  });
}

let cachedMasterKey: CryptoKey | null = null;

async function getOrCreateMasterKey(): Promise<CryptoKey> {
  if (cachedMasterKey) return cachedMasterKey;

  const db = await openKeystoreDb();
  try {
    const existing = await new Promise<CryptoKey | undefined>((resolve, reject) => {
      const tx = db.transaction(KEYSTORE_STORE, 'readonly');
      const req = tx.objectStore(KEYSTORE_STORE).get(MASTER_KEY_ID);
      req.onsuccess = () => resolve(req.result as CryptoKey | undefined);
      req.onerror = () => reject(req.error || new Error('Failed to read keystore key'));
    });

    if (existing) {
      cachedMasterKey = existing;
      return existing;
    }

    const generated = await globalThis.crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(KEYSTORE_STORE, 'readwrite');
      tx.objectStore(KEYSTORE_STORE).put(generated, MASTER_KEY_ID);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to persist keystore key'));
    });

    cachedMasterKey = generated;
    return generated;
  } finally {
    db.close();
  }
}

export function resetCachedKeystoreKey(): void {
  cachedMasterKey = null;
}

export async function sealSecretWithKey(plaintext: string, key: CryptoKey): Promise<string> {
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);
  const encoded = new TextEncoder().encode(plaintext);
  const encrypted = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    encoded
  );
  return `${SEALED_PREFIX}${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(encrypted))}`;
}

export async function unsealSecretWithKey(value: string, key: CryptoKey): Promise<string> {
  if (!value.startsWith(SEALED_PREFIX)) return value;
  const rest = value.slice(SEALED_PREFIX.length);
  const colonIdx = rest.indexOf(':');
  if (colonIdx <= 0) {
    throw new Error('Invalid sealed secret format');
  }
  const iv = base64ToBytes(rest.slice(0, colonIdx));
  const ct = base64ToBytes(rest.slice(colonIdx + 1));
  const decrypted = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    ct as BufferSource
  );
  return new TextDecoder().decode(decrypted);
}

export async function sealLocalSecret(value?: string): Promise<string | undefined> {
  if (!value) return value;
  if (value.startsWith(SEALED_PREFIX)) return value;
  if (!hasBrowserKeystore()) return value;

  try {
    const key = await getOrCreateMasterKey();
    return await sealSecretWithKey(value, key);
  } catch {
    return value;
  }
}

export async function unsealLocalSecret(value?: string): Promise<string | undefined> {
  if (!value) return value;
  if (!value.startsWith(SEALED_PREFIX)) return value;
  if (!hasBrowserKeystore()) return undefined;

  try {
    const key = await getOrCreateMasterKey();
    return await unsealSecretWithKey(value, key);
  } catch {
    return undefined;
  }
}

export async function wrapRawKeyWithMaster(rawKeyBytes: Uint8Array): Promise<string> {
  if (!hasBrowserKeystore()) {
    throw new Error('Browser keystore is unavailable');
  }
  const key = await getOrCreateMasterKey();
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);
  const encrypted = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    rawKeyBytes as BufferSource
  );
  return `${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(encrypted))}`;
}

export async function unwrapRawKeyWithMaster(wrapped: string): Promise<Uint8Array | null> {
  if (!hasBrowserKeystore() || !wrapped) return null;
  const colonIdx = wrapped.indexOf(':');
  if (colonIdx <= 0) return null;

  try {
    const key = await getOrCreateMasterKey();
    const iv = base64ToBytes(wrapped.slice(0, colonIdx));
    const ct = base64ToBytes(wrapped.slice(colonIdx + 1));
    const decrypted = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ct as BufferSource
    );
    return new Uint8Array(decrypted);
  } catch {
    return null;
  }
}
