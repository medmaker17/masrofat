import crypto from 'node:crypto';
import type { Config } from '@netlify/functions';
import {
  checkCloudRateLimit,
  encryptAtRest,
  getClientIp,
  getSyncStore,
  handleOptions,
  jsonResponse,
  recordCloudRateLimit,
  resolveOwner,
} from '../lib/cloud.mts';

const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB

export const config: Config = {
  path: '/cloud/sync/push',
};

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return handleOptions(req);
  if (req.method !== 'POST') {
    return jsonResponse(req, { error: 'Method not allowed' }, 405);
  }

  const ip = getClientIp(req);
  const windowMs = 5 * 60 * 1000;
  const rate = await checkCloudRateLimit('sync-push', ip, 60, windowMs);
  if (rate.blocked) {
    return jsonResponse(req, { error: 'تم تجاوز الحد المسموح به للمزامنة، حاول بعد قليل' }, 429);
  }
  await recordCloudRateLimit('sync-push', ip, windowMs);

  const owner = await resolveOwner(req);
  if (!owner) {
    return jsonResponse(req, { error: 'Unauthorized' }, 401);
  }

  const rawText = await req.text();
  if (Buffer.byteLength(rawText, 'utf8') > MAX_BODY_BYTES) {
    return jsonResponse(req, { error: 'Payload exceeds 2 MB limit' }, 413);
  }

  let parsed: { v?: number; encrypted?: boolean; payload?: unknown } | null = null;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return jsonResponse(req, { error: 'Invalid JSON body' }, 400);
  }

  if (!parsed || parsed.v !== 1 || typeof parsed.encrypted !== 'boolean' || parsed.payload === undefined) {
    return jsonResponse(req, { error: 'Invalid sync envelope' }, 400);
  }

  const ts = String(Date.now()).padStart(13, '0');
  const rand = crypto.randomBytes(4).toString('hex');
  const key = `log/${owner.owner}/${ts}-${rand}`;

  const store = getSyncStore();
  if (!parsed.encrypted) {
    const sealed = encryptAtRest(parsed.payload);
    if (sealed) {
      await store.setJSON(key, {
        v: 1,
        encrypted: false,
        serverEncrypted: true,
        payload: sealed,
      });
      return jsonResponse(req, { key });
    }
    if (process.env.NETLIFY === 'true' || process.env.CONTEXT === 'production') {
      return jsonResponse(req, { error: 'خادم المزامنة غير مهيأ للتشفير حالياً' }, 503);
    }
  }

  await store.setJSON(key, {
    v: 1,
    encrypted: parsed.encrypted,
    payload: parsed.payload,
  });

  return jsonResponse(req, { key });
}
