import {
  localApplySyncRecords,
  localExportSyncRecords,
  localGetSyncConfig,
  localSetSyncConfig,
  type CloudSyncConfig,
  type SyncRecord,
} from '../local-runtime/vault';
import { sealLocalSecret, unsealLocalSecret } from '../security/keystore';
import { decryptSyncPayload, deriveChainKeys, encryptSyncPayload } from './chain';
import { buildCloudUrl, isCloudSyncConfigured } from './config';
import { isBrowserOnline } from './connectivity';

const ACCOUNT_E2EE_KEY = 'masrofat_acct_e2ee_v1';
const ACCOUNT_E2EE_SALT = 'masrofat-acct-e2ee-v1';
const ACCOUNT_E2EE_ITERATIONS = 210_000;
let memoryAccountE2eeSealed: string | null = null;

export interface CloudSyncResult {
  pulled: number;
  pushed: number;
  error?: string;
}

export interface LinkedDeviceInfo {
  id: string;
  label: string;
  createdAt: string;
  lastUsedAt?: string;
  expiresAt?: string;
}

export async function setAccountE2eePassphrase(passphrase: string | null): Promise<void> {
  const trimmed = passphrase?.trim() || '';
  if (!trimmed) {
    memoryAccountE2eeSealed = null;
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(ACCOUNT_E2EE_KEY);
    }
    return;
  }
  const sealed = (await sealLocalSecret(trimmed)) || trimmed;
  memoryAccountE2eeSealed = sealed;
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(ACCOUNT_E2EE_KEY, sealed);
  }
}

export function hasAccountE2eePassphrase(): boolean {
  if (typeof localStorage !== 'undefined') {
    return Boolean(localStorage.getItem(ACCOUNT_E2EE_KEY));
  }
  return Boolean(memoryAccountE2eeSealed);
}

async function getAccountE2eePassphrase(): Promise<string | null> {
  const raw =
    typeof localStorage !== 'undefined'
      ? localStorage.getItem(ACCOUNT_E2EE_KEY)
      : memoryAccountE2eeSealed;
  if (!raw) return null;
  const unsealed = await unsealLocalSecret(raw);
  return unsealed || null;
}

async function deriveAccountE2eeKey(passphrase: string): Promise<CryptoKey> {
  const subtle = globalThis.crypto.subtle;
  const enc = new TextEncoder();
  const baseKey = await subtle.importKey(
    'raw',
    enc.encode(passphrase) as BufferSource,
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: enc.encode(ACCOUNT_E2EE_SALT) as BufferSource,
      iterations: ACCOUNT_E2EE_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

let activeSyncPromise: Promise<CloudSyncResult> | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;

async function getAuthHeaders(cfg: CloudSyncConfig): Promise<{
  headers: Record<string, string>;
  encKey?: CryptoKey;
}> {
  if (cfg.mode === 'chain' && cfg.chainPhrase) {
    const keys = await deriveChainKeys(cfg.chainPhrase);
    return {
      headers: { 'X-Sync-Chain': keys.authToken },
      encKey: keys.encKey,
    };
  }
  if (cfg.mode === 'account' && cfg.deviceToken) {
    const passphrase = await getAccountE2eePassphrase();
    const encKey = passphrase ? await deriveAccountE2eeKey(passphrase) : undefined;
    return {
      headers: { Authorization: `Bearer ${cfg.deviceToken}` },
      encKey,
    };
  }
  return { headers: {} };
}

export async function cloudFetch(
  path: string,
  init: RequestInit = {},
  cfgOverride?: CloudSyncConfig
): Promise<Response> {
  if (!isBrowserOnline()) {
    throw new Error('لا يوجد اتصال بالإنترنت — الميزات السحابية متوقفة حالياً');
  }
  if (!isCloudSyncConfigured()) {
    throw new Error('الوضع المحلي الكامل ($0) مفعّل — تم تعطيل الاتصال السحابي لحمايتك من أي تكلفة');
  }
  const cfg = cfgOverride || (await localGetSyncConfig());
  const { headers: authHeaders } = await getAuthHeaders(cfg);
  const url = buildCloudUrl(path);
  return fetch(url, {
    ...init,
    credentials: 'include',
    headers: {
      ...(init.headers || {}),
      ...authHeaders,
    },
  });
}

export async function syncNow(): Promise<CloudSyncResult> {
  if (activeSyncPromise) return activeSyncPromise;

  activeSyncPromise = (async () => {
    if (!isBrowserOnline()) {
      return { pulled: 0, pushed: 0, error: 'دون اتصال بالإنترنت' };
    }
    if (!isCloudSyncConfigured()) {
      return { pulled: 0, pushed: 0 };
    }
    const cfg = await localGetSyncConfig();
    if (cfg.mode === 'off') {
      return { pulled: 0, pushed: 0 };
    }

    const { encKey } = await getAuthHeaders(cfg);
    let pulled = 0;
    let cursor = cfg.cursor || '';
    let hasMore = true;

    while (hasMore) {
      const qs = cursor ? `?after=${encodeURIComponent(cursor)}` : '';
      const res = await cloudFetch(`/cloud/sync/pull${qs}`, { method: 'GET' }, cfg);
      if (!res.ok) {
        throw new Error(`تعذر سحب المزامنة (${res.status})`);
      }
      const data = (await res.json()) as {
        entries: Array<{ key: string; encrypted: boolean; payload: unknown }>;
        cursor: string | null;
        hasMore: boolean;
      };

      const incomingRecords: SyncRecord[] = [];
      for (const entry of data.entries || []) {
        if (entry.encrypted) {
          if (!encKey || typeof entry.payload !== 'string') continue;
          const decrypted = await decryptSyncPayload<SyncRecord[]>(entry.payload, encKey);
          if (Array.isArray(decrypted)) {
            incomingRecords.push(...decrypted);
          }
        } else if (Array.isArray(entry.payload)) {
          incomingRecords.push(...(entry.payload as SyncRecord[]));
        }
      }

      if (incomingRecords.length > 0) {
        pulled += await localApplySyncRecords(incomingRecords);
      }

      if (data.cursor) {
        cursor = data.cursor;
      }
      hasMore = Boolean(data.hasMore);
    }

    const exportStartedAt = new Date().toISOString();
    const toPush = await localExportSyncRecords(cfg.lastPushAt || null);
    let pushed = 0;

    if (toPush.length > 0) {
      const encrypted = Boolean(encKey) && (cfg.mode === 'chain' || cfg.mode === 'account');
      const payload = encrypted && encKey ? await encryptSyncPayload(toPush, encKey) : toPush;
      const pushRes = await cloudFetch(
        '/cloud/sync/push',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ v: 1, encrypted, payload }),
        },
        cfg
      );
      if (!pushRes.ok) {
        throw new Error(`تعذر رفع المزامنة (${pushRes.status})`);
      }
      pushed = toPush.length;
    }

    await localSetSyncConfig({
      cursor,
      lastPushAt: toPush.length > 0 ? exportStartedAt : cfg.lastPushAt,
      lastSyncAt: new Date().toISOString(),
    });

    return { pulled, pushed };
  })();

  try {
    return await activeSyncPromise;
  } finally {
    activeSyncPromise = null;
  }
}

export function cancelScheduledCloudSync(): void {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
}

export function scheduleCloudSync(onPulled?: (res: CloudSyncResult) => void): void {
  if (!isBrowserOnline()) {
    cancelScheduledCloudSync();
    return;
  }
  if (debounceTimer) {
    clearTimeout(debounceTimer);
  }
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    if (!isBrowserOnline()) return;
    syncNow()
      .then((res) => {
        if (res.pulled > 0 && onPulled) {
          onPulled(res);
        }
      })
      .catch(() => undefined);
  }, 2000);
}

export async function claimLinkCode(code: string, deviceLabel: string): Promise<{
  deviceToken: string;
  email: string;
  name: string;
}> {
  if (!isBrowserOnline()) {
    throw new Error('لا يوجد اتصال بالإنترنت — الميزات السحابية متوقفة حالياً');
  }
  const res = await fetch(buildCloudUrl('/cloud/link/claim'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, deviceLabel }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'تعذر تفعيل رمز الربط');
  }
  return data as { deviceToken: string; email: string; name: string };
}

export async function createLinkCode(): Promise<{ code: string; expiresAt: string }> {
  if (!isBrowserOnline()) {
    throw new Error('لا يوجد اتصال بالإنترنت — الميزات السحابية متوقفة حالياً');
  }
  const res = await cloudFetch('/cloud/link/create', { method: 'POST' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'تعذر إنشاء رمز الربط');
  }
  return data as { code: string; expiresAt: string };
}

export async function listLinkedDevices(): Promise<LinkedDeviceInfo[]> {
  if (!isBrowserOnline()) {
    throw new Error('لا يوجد اتصال بالإنترنت — الميزات السحابية متوقفة حالياً');
  }
  const res = await cloudFetch('/cloud/devices', { method: 'GET' });
  if (!res.ok) return [];
  const data = (await res.json().catch(() => ({}))) as { devices?: LinkedDeviceInfo[] };
  return data.devices || [];
}

export async function revokeLinkedDevice(id: string): Promise<void> {
  if (!isBrowserOnline()) {
    throw new Error('لا يوجد اتصال بالإنترنت — الميزات السحابية متوقفة حالياً');
  }
  const res = await cloudFetch(`/cloud/devices?id=${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    throw new Error('تعذر إلغاء ربط الجهاز');
  }
}

export async function cloudAuthSignup(params: {
  name: string;
  email: string;
  password: string;
}): Promise<{ ok: boolean; needsConfirmation: boolean; email: string }> {
  if (!isBrowserOnline()) {
    throw new Error('لا يوجد اتصال بالإنترنت — الميزات السحابية متوقفة حالياً');
  }
  const res = await fetch(buildCloudUrl('/cloud/auth'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'signup', ...params }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    ok?: boolean;
    needsConfirmation?: boolean;
    email?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'تعذر إنشاء الحساب السحابي');
  }
  return {
    ok: Boolean(data.ok),
    needsConfirmation: Boolean(data.needsConfirmation ?? true),
    email: data.email || params.email,
  };
}

export async function cloudAuthLogin(params: {
  email: string;
  password: string;
  deviceLabel?: string;
}): Promise<{
  user: { id: string; email: string; name: string };
  deviceToken: string;
}> {
  if (!isBrowserOnline()) {
    throw new Error('لا يوجد اتصال بالإنترنت — الميزات السحابية متوقفة حالياً');
  }
  const res = await fetch(buildCloudUrl('/cloud/auth'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'login', ...params }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    user?: { id: string; email: string; name: string };
    deviceToken?: string;
  };
  if (!res.ok || !data.user || !data.deviceToken) {
    throw new Error(data.error || 'تعذر تسجيل الدخول السحابي');
  }
  return {
    user: data.user,
    deviceToken: data.deviceToken,
  };
}
