import crypto from 'node:crypto';
import { getStore } from '@netlify/blobs';
import { getUser } from '@netlify/identity';

const ALLOWED_ORIGIN_SET = new Set([
  'https://masrofat-dz.netlify.app',
  'https://masrofat-admin-dz.netlify.app',
  'https://medmaker17.github.io',
  'capacitor://localhost',
  'https://localhost',
  'http://localhost',
  'masrofat://app',
]);

const DEPLOY_PREVIEW_RE = /^https:\/\/[a-z0-9-]+--masrofat-dz\.netlify\.app$/;
const LOCALHOST_PORT_RE = /^http:\/\/(localhost|127\.0\.0\.1):\d{1,5}$/;

export function isAllowedCorsOrigin(origin: string): boolean {
  const clean = (origin || '').trim();
  if (!clean) return false;
  if (ALLOWED_ORIGIN_SET.has(clean)) return true;
  if (LOCALHOST_PORT_RE.test(clean)) return true;
  if (DEPLOY_PREVIEW_RE.test(clean)) return true;
  return false;
}

export function getCorsOrigin(req: Request): string | null {
  const origin = (req.headers.get('origin') || '').trim();
  if (!origin) return null;
  return isAllowedCorsOrigin(origin) ? origin : null;
}

export function corsHeaders(req: Request): Record<string, string> {
  const allowedOrigin = getCorsOrigin(req);
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Chain',
    Vary: 'Origin',
  };
  if (allowedOrigin) {
    headers['Access-Control-Allow-Origin'] = allowedOrigin;
    headers['Access-Control-Allow-Credentials'] = 'true';
  }
  return headers;
}

export function handleOptions(req: Request): Response {
  return new Response(null, { status: 204, headers: corsHeaders(req) });
}

export function jsonResponse(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...corsHeaders(req),
    },
  });
}

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function getSyncStore() {
  return getStore({ name: 'masrofat-sync', consistency: 'strong' });
}

export const DEVICE_TOKEN_TTL_MS = 90 * 24 * 60 * 60 * 1000;

function resolveAtRestKey(secretOverride?: string): Buffer | null {
  const raw = (secretOverride !== undefined ? secretOverride : process.env.SYNC_ENCRYPTION_KEY || '').trim();
  if (!raw) return null;
  if (/^[a-f0-9]{64}$/i.test(raw)) {
    return Buffer.from(raw, 'hex');
  }
  return crypto.createHash('sha256').update(raw, 'utf8').digest();
}

export function isServerEncryptionConfigured(): boolean {
  return resolveAtRestKey() !== null;
}

export function encryptAtRest(data: unknown, secretOverride?: string): string | null {
  const key = resolveAtRestKey(secretOverride);
  if (!key) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(data), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptAtRest(sealed: string, secretOverride?: string): unknown {
  const key = resolveAtRestKey(secretOverride);
  if (!key) {
    throw new Error('SYNC_ENCRYPTION_KEY is not configured');
  }
  const parts = sealed.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Invalid sealed payload format');
  }
  const iv = Buffer.from(parts[1], 'base64url');
  const tag = Buffer.from(parts[2], 'base64url');
  const ciphertext = Buffer.from(parts[3], 'base64url');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8'));
}

export function getClientIp(req: Request): string {
  return (
    req.headers.get('x-nf-client-connection-ip') ||
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

export async function checkCloudRateLimit(
  bucket: string,
  ip: string,
  maxAttempts: number,
  windowMs: number
): Promise<{ blocked: boolean; retryAfterSec?: number }> {
  try {
    const store = getSyncStore();
    const key = `ratelimit/${bucket}/${sha256Hex(ip)}`;
    const rec = (await store.get(key, { type: 'json' })) as {
      count?: number;
      firstFailAt?: number;
    } | null;
    if (!rec || !rec.firstFailAt) return { blocked: false };
    const elapsed = Date.now() - rec.firstFailAt;
    if (elapsed > windowMs) {
      await store.delete(key);
      return { blocked: false };
    }
    if ((rec.count || 0) >= maxAttempts) {
      return {
        blocked: true,
        retryAfterSec: Math.max(1, Math.ceil((windowMs - elapsed) / 1000)),
      };
    }
    return { blocked: false };
  } catch {
    return { blocked: false };
  }
}

export async function recordCloudRateLimit(
  bucket: string,
  ip: string,
  windowMs: number
): Promise<void> {
  try {
    const store = getSyncStore();
    const key = `ratelimit/${bucket}/${sha256Hex(ip)}`;
    const rec = (await store.get(key, { type: 'json' })) as {
      count?: number;
      firstFailAt?: number;
    } | null;
    const now = Date.now();
    if (!rec || !rec.firstFailAt || now - rec.firstFailAt > windowMs) {
      await store.setJSON(key, { count: 1, firstFailAt: now });
    } else {
      await store.setJSON(key, { count: (rec.count || 0) + 1, firstFailAt: rec.firstFailAt });
    }
  } catch {
    // non-fatal
  }
}

export async function clearCloudRateLimit(bucket: string, ip: string): Promise<void> {
  try {
    const store = getSyncStore();
    const key = `ratelimit/${bucket}/${sha256Hex(ip)}`;
    await store.delete(key);
  } catch {
    // non-fatal
  }
}

export interface ResolvedOwner {
  owner: string;
  ownerType: 'chain' | 'device' | 'account';
  email?: string;
  name?: string;
}

export async function resolveOwner(req: Request): Promise<ResolvedOwner | null> {
  const chainToken = (req.headers.get('x-sync-chain') || '').trim();
  if (chainToken && /^[a-f0-9]{64}$/i.test(chainToken)) {
    return {
      owner: `chain-${sha256Hex(chainToken.toLowerCase())}`,
      ownerType: 'chain',
    };
  }

  const authHeader = (req.headers.get('authorization') || '').trim();
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token.startsWith('mdt_') && token.length >= 20) {
      const store = getSyncStore();
      const tokenHash = sha256Hex(token);
      const device = (await store.get(`devices/${tokenHash}`, { type: 'json' })) as {
        owner?: string;
        email?: string;
        name?: string;
        label?: string;
        createdAt?: string;
        expiresAt?: string;
        lastUsedAt?: string;
      } | null;
      if (device && device.owner) {
        if (device.expiresAt) {
          const expiresMs = new Date(device.expiresAt).getTime();
          if (Number.isFinite(expiresMs) && expiresMs <= Date.now()) {
            try {
              await Promise.all([
                store.delete(`devices/${tokenHash}`),
                store.delete(`ownerdev/${device.owner}/${tokenHash}`),
              ]);
            } catch {
              // non-fatal cleanup
            }
            return null;
          }
        }

        const lastUsedMs = device.lastUsedAt ? new Date(device.lastUsedAt).getTime() : NaN;
        if (!device.lastUsedAt || !Number.isFinite(lastUsedMs) || Date.now() - lastUsedMs > 60 * 60 * 1000) {
          const nowIso = new Date().toISOString();
          try {
            const ownerDevKey = `ownerdev/${device.owner}/${tokenHash}`;
            const existingOwnerDev = (await store.get(ownerDevKey, { type: 'json' })) as Record<
              string,
              unknown
            > | null;
            await Promise.all([
              store.setJSON(`devices/${tokenHash}`, {
                ...device,
                lastUsedAt: nowIso,
              }),
              store.setJSON(ownerDevKey, {
                id: tokenHash,
                label: device.label || 'جهاز',
                createdAt: device.createdAt || nowIso,
                ...(device.expiresAt ? { expiresAt: device.expiresAt } : {}),
                ...(existingOwnerDev || {}),
                lastUsedAt: nowIso,
              }),
            ]);
          } catch {
            // non-fatal
          }
        }

        return {
          owner: device.owner,
          ownerType: 'device',
          email: device.email,
          name: device.name,
        };
      }
    }
  }

  try {
    const user = await getUser();
    if (user && user.id) {
      const u = user as {
        id: string;
        email?: string;
        name?: string;
        userMetadata?: { full_name?: string; name?: string };
        user_metadata?: { full_name?: string; name?: string };
      };
      const meta = u.userMetadata || u.user_metadata || {};
      return {
        owner: `acct-${u.id}`,
        ownerType: 'account',
        email: u.email,
        name: u.name || meta.full_name || meta.name || u.email?.split('@')[0] || 'مستخدم',
      };
    }
  } catch {
    // Identity not available or unauthenticated
  }

  return null;
}
