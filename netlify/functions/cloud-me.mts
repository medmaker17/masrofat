import type { Config } from '@netlify/functions';
import { handleOptions, jsonResponse, resolveOwner } from '../lib/cloud.mts';

export const config: Config = {
  path: '/cloud/me',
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

  return jsonResponse(req, {
    ownerType: owner.ownerType,
    email: owner.email,
    name: owner.name,
  });
}
