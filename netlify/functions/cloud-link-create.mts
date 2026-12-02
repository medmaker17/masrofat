import crypto from 'node:crypto';
import type { Config } from '@netlify/functions';
import { getSyncStore, handleOptions, jsonResponse, resolveOwner } from '../lib/cloud.mts';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PAIR_TTL_MS = 10 * 60 * 1000; // 10 minutes

export const config: Config = {
  path: '/cloud/link/create',
};

function generatePairCode(): string {
  const bytes = crypto.randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return handleOptions(req);
  if (req.method !== 'POST') {
    return jsonResponse(req, { error: 'Method not allowed' }, 405);
  }

  const owner = await resolveOwner(req);
  if (!owner || owner.ownerType !== 'account') {
    return jsonResponse(req, { error: 'Identity account required' }, 401);
  }

  const code = generatePairCode();
  const expiresAt = new Date(Date.now() + PAIR_TTL_MS).toISOString();

  const store = getSyncStore();
  await store.setJSON(`pair/${code}`, {
    owner: owner.owner,
    email: owner.email || '',
    name: owner.name || '',
    expiresAt,
  });

  return jsonResponse(req, { code, expiresAt });
}
