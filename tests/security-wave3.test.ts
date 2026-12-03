import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';

const blobMemoryStore = new Map<string, string>();
const deletedKeys: string[] = [];

vi.mock('@netlify/blobs', () => ({
  getStore: () => ({
    async get(key: string, opts?: { type?: string }) {
      const raw = blobMemoryStore.get(key);
      if (raw === undefined) return null;
      if (opts?.type === 'json') return JSON.parse(raw);
      return raw;
    },
    async setJSON(key: string, value: unknown) {
      blobMemoryStore.set(key, JSON.stringify(value));
    },
    async delete(key: string) {
      deletedKeys.push(key);
      blobMemoryStore.delete(key);
    },
  }),
}));

vi.mock('@netlify/identity', () => ({
  getUser: async () => null,
}));

import {
  decryptVaultPayload,
  encryptVaultPayload,
  isVaultKeyUnlocked,
  lockVaultMemoryKey,
  resetVaultCryptoForTests,
  unlockDekWithPin,
  wrapDekWithPin,
  type EncryptedVaultEnvelope,
} from '../src/lib/security/vault-crypto';
import {
  setupAppLockPin,
  verifyAppLockPin,
} from '../src/lib/security/app-lock';
import { verifySameOrigin } from '../src/lib/auth/csrf';
import { parseAndValidateImport } from '../src/lib/offline/backup';
import {
  localGetBootstrap,
  localImportBackup,
  localRegister,
  resetLocalVaultForTests,
} from '../src/lib/local-runtime/vault';
const cloudModPath = '../netlify/lib/cloud.mts';
const syncPushModPath = '../netlify/functions/cloud-sync-push.mts';

async function loadCloudMod() {
  return (await import(/* @vite-ignore */ cloudModPath)) as {
    resolveOwner: (req: Request) => Promise<unknown>;
    sha256Hex: (input: string) => string;
  };
}

async function loadSyncPushHandler() {
  const mod = (await import(/* @vite-ignore */ syncPushModPath)) as {
    default: (req: Request) => Promise<Response>;
  };
  return mod.default;
}

describe('Wave 3 Security, Vault Encryption, CSRF & Backup Restoration', () => {
  beforeEach(() => {
    blobMemoryStore.clear();
    deletedKeys.length = 0;
    resetVaultCryptoForTests();
    resetLocalVaultForTests();
  });

  afterEach(() => {
    delete process.env.NETLIFY;
    delete process.env.CONTEXT;
    delete process.env.SYNC_ENCRYPTION_KEY;
    resetVaultCryptoForTests();
    resetLocalVaultForTests();
  });

  it('vault-crypto: encrypts with PIN-wrapped DEK, rejects wrong PIN, clears key on lock, and migrates v1->v2', async () => {
    await wrapDekWithPin('1234');
    expect(isVaultKeyUnlocked()).toBe(true);

    const payload = { secret: 'الرصيد 50000 دج', count: 3 };
    const encrypted = (await encryptVaultPayload(payload)) as EncryptedVaultEnvelope;
    expect(encrypted.__masrofatVaultV2).toBe(true);
    expect(typeof encrypted.iv).toBe('string');
    expect(typeof encrypted.ct).toBe('string');

    const decrypted = await decryptVaultPayload<typeof payload>(encrypted);
    expect(decrypted.migrated).toBe(false);
    expect(decrypted.data).toEqual(payload);

    // Lock clears memory key and blocks decryption
    lockVaultMemoryKey();
    expect(isVaultKeyUnlocked()).toBe(false);
    await expect(decryptVaultPayload(encrypted)).rejects.toThrow();

    // Wrong PIN is rejected
    expect(await unlockDekWithPin('9999')).toBe(false);
    expect(isVaultKeyUnlocked()).toBe(false);

    // Correct PIN unlocks and decrypts
    expect(await unlockDekWithPin('1234')).toBe(true);
    expect(isVaultKeyUnlocked()).toBe(true);
    const afterUnlock = await decryptVaultPayload<typeof payload>(encrypted);
    expect(afterUnlock.data).toEqual(payload);

    // Silent v1 -> v2 migration of legacy unencrypted object
    const legacyV1 = { users: [{ id: 'u1', name: 'علي' }], version: 1 };
    const migratedRes = await decryptVaultPayload<typeof legacyV1>(legacyV1);
    expect(migratedRes.migrated).toBe(true);
    expect(migratedRes.data).toEqual(legacyV1);
  });

  it('cloud-sync-push: returns 503 Fail-Closed when !encrypted and SYNC_ENCRYPTION_KEY is missing in production', async () => {
    process.env.NETLIFY = 'true';
    delete process.env.SYNC_ENCRYPTION_KEY;

    const chainToken = 'a'.repeat(64);
    const req = new Request('https://masrofat-dz.netlify.app/cloud/sync/push', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-sync-chain': chainToken,
      },
      body: JSON.stringify({
        v: 1,
        encrypted: false,
        payload: { transactions: [] },
      }),
    });

    const syncPushHandler = await loadSyncPushHandler();
    const res = await syncPushHandler(req);
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toBeTruthy();
  });

  it('cloud.mts: resolveOwner rejects expired 90-day mdt_* device tokens and cleans them up', async () => {
    const { resolveOwner, sha256Hex } = await loadCloudMod();
    const token = 'mdt_' + 'b'.repeat(32);
    const tokenHash = sha256Hex(token);
    const owner = 'acct-user-123';
    const expiredAt = new Date(Date.now() - 60_000).toISOString();

    blobMemoryStore.set(
      `devices/${tokenHash}`,
      JSON.stringify({
        owner,
        email: 'test@masrofat.dz',
        expiresAt: expiredAt,
      })
    );
    blobMemoryStore.set(
      `ownerdev/${owner}/${tokenHash}`,
      JSON.stringify({ id: tokenHash, expiresAt: expiredAt })
    );

    const req = new Request('https://masrofat-dz.netlify.app/cloud/sync/pull', {
      method: 'GET',
      headers: { authorization: `Bearer ${token}` },
    });

    const resolved = await resolveOwner(req);
    expect(resolved).toBeNull();
    expect(deletedKeys).toContain(`devices/${tokenHash}`);
    expect(deletedKeys).toContain(`ownerdev/${owner}/${tokenHash}`);
    expect(blobMemoryStore.has(`devices/${tokenHash}`)).toBe(false);
    expect(blobMemoryStore.has(`ownerdev/${owner}/${tokenHash}`)).toBe(false);
  });

  it('csrf: verifySameOrigin rejects cross-origin Origin/Referer and allows same-origin or missing headers', () => {
    const crossOriginReq = new NextRequest('https://masrofat.dz/api/sync', {
      method: 'POST',
      headers: {
        host: 'masrofat.dz',
        origin: 'https://evil.example',
      },
    });
    expect(verifySameOrigin(crossOriginReq)?.status).toBe(403);

    const crossRefererReq = new NextRequest('https://masrofat.dz/api/sync', {
      method: 'POST',
      headers: {
        host: 'masrofat.dz',
        referer: 'https://evil.example/phish',
      },
    });
    expect(verifySameOrigin(crossRefererReq)?.status).toBe(403);

    const sameOriginReq = new NextRequest('https://masrofat.dz/api/sync', {
      method: 'POST',
      headers: {
        host: 'masrofat.dz',
        origin: 'https://masrofat.dz',
      },
    });
    expect(verifySameOrigin(sameOriginReq)).toBeNull();

    const noOriginReq = new NextRequest('https://masrofat.dz/api/sync', {
      method: 'POST',
      headers: {
        host: 'masrofat.dz',
      },
    });
    expect(verifySameOrigin(noOriginReq)).toBeNull();
  });

  it('backup & localImportBackup: validates and restores debts and savingsGoals cleanly', async () => {
    await localRegister('أمين', 'amin@masrofat.dz', 'Password123!');

    const backupJson = JSON.stringify({
      version: '1.0',
      debts: [
        {
          id: 'debt-1',
          personName: 'كريم',
          direction: 'owed_to_me',
          totalAmount: 4000,
          paidAmount: 1500,
          dueDate: '2026-12-20',
          status: 'open',
          notes: 'سلف قديم',
        },
      ],
      savingsGoals: [
        {
          id: 'goal-1',
          name: 'صندوق الطوارئ',
          targetAmount: 100000,
          savedAmount: 35000,
          targetDate: '2027-06-01',
          color: '#15803d',
        },
      ],
    });

    const parsed = parseAndValidateImport(backupJson, 'json');
    expect(parsed.valid).toBe(true);
    expect(parsed.summary?.debts).toBe(1);
    expect(parsed.summary?.savingsGoals).toBe(1);
    expect(parsed.data?.debts).toHaveLength(1);
    expect(parsed.data?.savingsGoals).toHaveLength(1);

    await localImportBackup(backupJson, 'json');
    const boot = await localGetBootstrap();
    expect(boot?.debts?.some((d) => d.personName === 'كريم' && d.paidAmount === 1500)).toBe(true);
    expect(boot?.savingsGoals?.some((g) => g.name === 'صندوق الطوارئ' && g.savedAmount === 35000)).toBe(true);
  });

  it('netlify.toml: Permissions-Policy includes microphone=(self)', () => {
    const toml = fs.readFileSync(path.resolve(process.cwd(), 'netlify.toml'), 'utf8');
    expect(toml).toMatch(/Permissions-Policy\s*=\s*"[^"]*microphone=\(self\)/);
  });

  it('app-lock + vault regression: PIN lock/unlock preserves user data and unlocks vault cleanly', async () => {
    await localRegister('سارة', 'sara@masrofat.dz', 'Password123!');
    await setupAppLockPin('1234', 1);

    lockVaultMemoryKey();
    expect(isVaultKeyUnlocked()).toBe(false);

    const unlockRes = await verifyAppLockPin('1234');
    expect(unlockRes.ok).toBe(true);
    expect(isVaultKeyUnlocked()).toBe(true);

    const boot = await localGetBootstrap();
    expect(boot).not.toBeNull();
    expect(boot?.user.email).toBe('sara@masrofat.dz');
    expect(boot?.wallets.some((w) => w.name === 'الكاش')).toBe(true);
  });
});
