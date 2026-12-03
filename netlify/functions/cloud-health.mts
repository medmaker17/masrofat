import type { Config } from '@netlify/functions';
import { handleOptions, jsonResponse } from '../lib/cloud.mts';

export const config: Config = {
  path: '/cloud/health',
};

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return handleOptions(req);
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return jsonResponse(req, { error: 'Method not allowed' }, 405);
  }
  return jsonResponse(req, { ok: true, ts: Date.now() }, 200);
}
