import type { Config } from '@netlify/functions';
import { getSyncStore, handleOptions, jsonResponse, resolveOwner } from '../lib/cloud.mts';

export const config: Config = {
  path: '/cloud/devices',
};

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return handleOptions(req);

  const owner = await resolveOwner(req);
  if (!owner || (owner.ownerType !== 'account' && owner.ownerType !== 'device')) {
    return jsonResponse(req, { error: 'Unauthorized' }, 401);
  }

  const store = getSyncStore();
  const prefix = `ownerdev/${owner.owner}/`;

  if (req.method === 'GET') {
    const { blobs } = await store.list({ prefix });
    const devices: Array<{
      id: string;
      label: string;
      createdAt: string;
      lastUsedAt?: string;
      expiresAt?: string;
    }> = [];
    const nowMs = Date.now();
    for (const b of blobs) {
      const item = (await store.get(b.key, { type: 'json' })) as {
        id?: string;
        label?: string;
        createdAt?: string;
        lastUsedAt?: string;
        expiresAt?: string;
      } | null;
      if (item && item.id) {
        if (item.expiresAt) {
          const expMs = new Date(item.expiresAt).getTime();
          if (Number.isFinite(expMs) && expMs <= nowMs) {
            try {
              await Promise.all([store.delete(b.key), store.delete(`devices/${item.id}`)]);
            } catch {
              // non-fatal cleanup
            }
            continue;
          }
        }
        devices.push({
          id: item.id,
          label: item.label || 'جهاز',
          createdAt: item.createdAt || '',
          ...(item.lastUsedAt ? { lastUsedAt: item.lastUsedAt } : {}),
          ...(item.expiresAt ? { expiresAt: item.expiresAt } : {}),
        });
      }
    }
    return jsonResponse(req, { devices });
  }

  if (req.method === 'DELETE') {
    const url = new URL(req.url);
    const id = (url.searchParams.get('id') || '').trim();
    if (!id || !/^[a-f0-9]{64}$/i.test(id)) {
      return jsonResponse(req, { error: 'Invalid device id' }, 400);
    }

    const indexKey = `${prefix}${id}`;
    const existing = await store.get(indexKey, { type: 'json' });
    if (!existing) {
      return jsonResponse(req, { error: 'Device not found' }, 404);
    }

    await store.delete(indexKey);
    await store.delete(`devices/${id}`);
    return jsonResponse(req, { ok: true });
  }

  return jsonResponse(req, { error: 'Method not allowed' }, 405);
}
