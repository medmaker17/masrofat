import crypto from 'node:crypto';
import { getStore } from '@netlify/blobs';
import { getUser } from '@netlify/identity';

const ALLOWED_ORIGIN_SET = new Set([
  'https://masrofat-dz.netlify.app',
  'https://medmaker17.github.io',
  'capacitor://localhost',
  'https://localhost',
  'http://localhost',
  'masrofat://app',
]);

export function getCorsOrigin(req: Request): string {
  const origin = (req.headers.get('origin') || '').trim();
  if (!origin) return '*';
  if (ALLOWED_ORIGIN_SET.has(origin)) return origin;
  if (origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:')) {
    return origin;
  }
  if (origin.endsWith('.netlify.app')) {
    return origin;
  }
  return 'https://masrofat-dz.netlify.app';
}

export function corsHeaders(req: Request): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': getCorsOrigin(req),
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Chain',
    'Access-Control-Allow-Credentials': 'true',
    Vary: 'Origin',
  };
}

export function handleOptions(req: Request): Response {
  return new Response(null, { status: 204, headers: corsHeaders(req) });
}

export function jsonResponse(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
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
      } | null;
      if (device && device.owner) {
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
