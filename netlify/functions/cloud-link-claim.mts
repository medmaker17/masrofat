import crypto from 'node:crypto';
import type { Config } from '@netlify/functions';
import { getSyncStore, handleOptions, jsonResponse, sha256Hex } from '../lib/cloud.mts';

export const config: Config = {
  path: '/cloud/link/claim',
};

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return handleOptions(req);
  if (req.method !== 'POST') {
    return jsonResponse(req, { error: 'Method not allowed' }, 405);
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
    return jsonResponse(req, { error: 'رمز الربط غير موجود أو مستخدم مسبقاً' }, 404);
  }

  await store.delete(pairKey);

  if (new Date(pair.expiresAt).getTime() < Date.now()) {
    return jsonResponse(req, { error: 'انتهت صلاحية رمز الربط' }, 410);
  }

  const deviceToken = `mdt_${crypto.randomBytes(32).toString('hex')}`;
  const tokenHash = sha256Hex(deviceToken);
  const createdAt = new Date().toISOString();

  await store.setJSON(`devices/${tokenHash}`, {
    owner: pair.owner,
    email: pair.email || '',
    name: pair.name || '',
    label: deviceLabel,
    createdAt,
  });

  await store.setJSON(`ownerdev/${pair.owner}/${tokenHash}`, {
    id: tokenHash,
    label: deviceLabel,
    createdAt,
  });

  return jsonResponse(req, {
    deviceToken,
    email: pair.email || '',
    name: pair.name || '',
  });
}
