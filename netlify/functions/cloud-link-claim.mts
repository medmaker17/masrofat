import crypto from 'node:crypto';
import type { Config } from '@netlify/functions';
import {
  checkCloudRateLimit,
  clearCloudRateLimit,
  DEVICE_TOKEN_TTL_MS,
  getClientIp,
  getSyncStore,
  handleOptions,
  jsonResponse,
  recordCloudRateLimit,
  sha256Hex,
} from '../lib/cloud.mts';

export const config: Config = {
  path: '/cloud/link/claim',
};

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return handleOptions(req);
  if (req.method !== 'POST') {
    return jsonResponse(req, { error: 'Method not allowed' }, 405);
  }

  const ip = getClientIp(req);
  const windowMs = 15 * 60 * 1000;
  const rate = await checkCloudRateLimit('link-claim', ip, 10, windowMs);
  if (rate.blocked) {
    return jsonResponse(req, { error: 'تم تجاوز الحد المسموح به، حاول بعد قليل' }, 429);
  }

  let body: { code?: string; deviceLabel?: string } | null = null;
  try {
    body = await req.json();
  } catch {
    return jsonResponse(req, { error: 'Invalid JSON' }, 400);
  }

  const code = (body?.code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const deviceLabel = (body?.deviceLabel || 'جهاز مصروفات').trim().slice(0, 64);

  if (code.length !== 8) {
    await recordCloudRateLimit('link-claim', ip, windowMs);
    return jsonResponse(req, { error: 'رمز الربط غير صالح' }, 400);
  }

  const store = getSyncStore();
  const pairKey = `pair/${code}`;
  const pair = (await store.get(pairKey, { type: 'json' })) as {
    owner?: string;
    email?: string;
    name?: string;
    expiresAt?: string;
  } | null;

  if (!pair || !pair.owner || !pair.expiresAt) {
    await recordCloudRateLimit('link-claim', ip, windowMs);
    return jsonResponse(req, { error: 'رمز الربط غير موجود أو مستخدم مسبقاً' }, 404);
  }

  await store.delete(pairKey);

  if (new Date(pair.expiresAt).getTime() < Date.now()) {
    await recordCloudRateLimit('link-claim', ip, windowMs);
    return jsonResponse(req, { error: 'انتهت صلاحية رمز الربط' }, 410);
  }

  await clearCloudRateLimit('link-claim', ip);

  const deviceToken = `mdt_${crypto.randomBytes(32).toString('hex')}`;
  const tokenHash = sha256Hex(deviceToken);
  const createdAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + DEVICE_TOKEN_TTL_MS).toISOString();

  await store.setJSON(`devices/${tokenHash}`, {
    owner: pair.owner,
    email: pair.email || '',
    name: pair.name || '',
    label: deviceLabel,
    createdAt,
    lastUsedAt: createdAt,
    expiresAt,
  });

  await store.setJSON(`ownerdev/${pair.owner}/${tokenHash}`, {
    id: tokenHash,
    label: deviceLabel,
    createdAt,
    lastUsedAt: createdAt,
    expiresAt,
  });

  return jsonResponse(req, {
    deviceToken,
    email: pair.email || '',
    name: pair.name || '',
  });
}
