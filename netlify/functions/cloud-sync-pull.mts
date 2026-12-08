import type { Config } from '@netlify/functions';
import {
  decryptAtRest,
  getSyncStore,
  handleOptions,
  jsonResponse,
  resolveOwner,
} from '../lib/cloud.mts';

const MAX_ENTRIES = 200;
const BLOB_BATCH_SIZE = 20;

export const config: Config = {
  path: '/cloud/sync/pull',
};

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return handleOptions(req);
  if (req.method !== 'GET') {
    return jsonResponse(req, { error: 'Method not allowed' }, 405);
  }

  const owner = await resolveOwner(req);
  if (!owner) {
    return jsonResponse(req, { error: 'Unauthorized' }, 401);
  }

  const url = new URL(req.url);
  const after = (url.searchParams.get('after') || '').trim();
  const prefix = `log/${owner.owner}/`;

  const store = getSyncStore();
  const { blobs } = await store.list({ prefix });

  const sortedKeys = blobs
    .map((b) => b.key)
    .filter((k) => !after || k > after)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  const slice = sortedKeys.slice(0, MAX_ENTRIES);
  const hasMore = sortedKeys.length > MAX_ENTRIES;

  const entries: Array<{ key: string; encrypted: boolean; payload: unknown }> = [];
  for (let i = 0; i < slice.length; i += BLOB_BATCH_SIZE) {
    const batchKeys = slice.slice(i, i + BLOB_BATCH_SIZE);
    const batchItems = await Promise.all(
      batchKeys.map(
        (key) =>
          store.get(key, { type: 'json' }) as Promise<{
            encrypted?: boolean;
            serverEncrypted?: boolean;
            payload?: unknown;
          } | null>
      )
    );

    for (let j = 0; j < batchKeys.length; j++) {
      const key = batchKeys[j];
      const item = batchItems[j];
      if (!item || item.payload === undefined) continue;

      if (item.serverEncrypted && typeof item.payload === 'string') {
        try {
          const decrypted = decryptAtRest(item.payload);
          entries.push({
            key,
            encrypted: false,
            payload: decrypted,
          });
        } catch {
          // Skip entries that fail integrity check or cannot be decrypted
        }
        continue;
      }

      entries.push({
        key,
        encrypted: Boolean(item.encrypted),
        payload: item.payload,
      });
    }
  }

  const cursor = slice.length > 0 ? slice[slice.length - 1] : after || null;
  return jsonResponse(req, { entries, cursor, hasMore });
}
