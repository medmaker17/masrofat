const DEFAULT_ITERATIONS = 210_000;

interface EncryptedBackupEnvelope {
  masrofatEncrypted: true;
  v: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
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
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function deriveBackupAesKey(
  password: string,
  salt: Uint8Array,
  iterations: number,
  usage: 'encrypt' | 'decrypt'
): Promise<CryptoKey> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('تشفير Web Crypto غير متاح في هذا المتصفح');
  }
  const keyMaterial = await subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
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
    [usage]
  );
}

export async function encryptBackupJson(
  plainJson: string,
  password: string,
  iterations = DEFAULT_ITERATIONS
): Promise<string> {
  if (!password || password.length < 6) {
    throw new Error('كلمة مرور النسخة الاحتياطية يجب أن تكون 6 أحرف على الأقل');
  }
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(salt);
  globalThis.crypto.getRandomValues(iv);

  const key = await deriveBackupAesKey(password, salt, iterations, 'encrypt');
  const ct = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    new TextEncoder().encode(plainJson)
  );

  const envelope: EncryptedBackupEnvelope = {
    masrofatEncrypted: true,
    v: 1,
    kdf: 'PBKDF2-SHA256',
    iterations,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(ct)),
  };
  return JSON.stringify(envelope, null, 2);
}

export function isEncryptedBackup(rawText: string): boolean {
  try {
    const parsed = JSON.parse(rawText.replace(/^\uFEFF/, '').trim()) as Partial<EncryptedBackupEnvelope>;
    return Boolean(
      parsed &&
        typeof parsed === 'object' &&
        parsed.masrofatEncrypted === true &&
        typeof parsed.ciphertext === 'string'
    );
  } catch {
    return false;
  }
}

export async function decryptBackupJson(rawText: string, password: string): Promise<string> {
  if (!password) {
    throw new Error('يرجى إدخال كلمة مرور النسخة الاحتياطية المشفرة');
  }
  let parsed: Partial<EncryptedBackupEnvelope>;
  try {
    parsed = JSON.parse(rawText.replace(/^\uFEFF/, '').trim()) as Partial<EncryptedBackupEnvelope>;
  } catch {
    throw new Error('ملف النسخة الاحتياطية غير صالح');
  }
  if (
    !parsed ||
    parsed.masrofatEncrypted !== true ||
    !parsed.salt ||
    !parsed.iv ||
    !parsed.ciphertext
  ) {
    throw new Error('بنية النسخة الاحتياطية المشفرة غير صالحة');
  }

  try {
    const iterations = Number(parsed.iterations) || DEFAULT_ITERATIONS;
    const salt = base64ToBytes(parsed.salt);
    const iv = base64ToBytes(parsed.iv);
    const ct = base64ToBytes(parsed.ciphertext);
    const key = await deriveBackupAesKey(password, salt, iterations, 'decrypt');
    const plain = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ct as BufferSource
    );
    return new TextDecoder().decode(plain);
  } catch {
    throw new Error('كلمة مرور النسخة الاحتياطية غير صحيحة أو الملف تالف');
  }
}
