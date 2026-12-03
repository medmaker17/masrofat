import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  decryptSyncPayload,
  deriveChainKeys,
  encryptSyncPayload,
  generateSyncPhrase,
  validateSyncPhrase,
} from '../src/lib/cloud-sync/chain';
import {
  localApplySyncRecords,
  localDeleteTransaction,
  localExportSyncRecords,
  localGetBootstrap,
  localLoginAsGuest,
  localRegister,
  localSaveTransactions,
  localUpgradeGuestToAccount,
  resetLocalVaultForTests,
} from '../src/lib/local-runtime/vault';
import { validateEmailSyntaxAndDomain } from '../src/lib/auth/email-validation';
import {
  corsHeaders,
  decryptAtRest,
  encryptAtRest,
  isAllowedCorsOrigin,
} from '../netlify/lib/cloud.mjs';
import {
  cancelScheduledCloudSync,
  scheduleCloudSync,
  syncNow,
} from '../src/lib/cloud-sync/engine';
import { localSetSyncConfig } from '../src/lib/local-runtime/vault';

describe('cloud-sync chain & vault LWW', () => {
  beforeEach(async () => {
    await resetLocalVaultForTests();
  });

  it('generates and validates a 24-word BIP39 sync phrase', () => {
    const phrase = generateSyncPhrase();
    expect(phrase.split(' ')).toHaveLength(24);
    expect(validateSyncPhrase(phrase)).toBe(true);
    expect(validateSyncPhrase('invalid phrase words only')).toBe(false);
  });

  it('derives identical keys from the same phrase and round-trips AES-GCM payload', async () => {
    const phrase = generateSyncPhrase();
    const keysA = await deriveChainKeys(phrase);
    const keysB = await deriveChainKeys(phrase);

    expect(keysA.authToken).toBe(keysB.authToken);

    const sample = { records: [{ id: 'tx-1', amount: 450, description: 'قهوة' }] };
    const encrypted = await encryptSyncPayload(sample, keysA.encKey);
    expect(typeof encrypted).toBe('string');
    expect(encrypted).not.toContain('قهوة');

    const decrypted = await decryptSyncPayload<typeof sample>(encrypted, keysB.encKey);
    expect(decrypted).toEqual(sample);
  });

  it('exports mutations, applies LWW updates, and propagates tombstones', async () => {
    await localRegister('أمين', 'sync@example.com', 'secret123');
    const boot1 = await localGetBootstrap();
    const walletId = boot1!.wallets[0].id;
    const catId = boot1!.categories.find((c) => c.type === 'expense')!.id;

    const saved = await localSaveTransactions([
      {
        type: 'expense',
        amount: 250,
        description: 'غداء',
        categoryId: catId,
        walletId,
        toWalletId: null,
        date: '2026-11-29',
        source: 'manual',
      },
    ]);
    const tx = saved[0];

    const exported = await localExportSyncRecords(null);
    const txRecord = exported.find((r) => r.entity === 'transaction' && r.id === tx.id);
    expect(txRecord).toBeDefined();
    expect(txRecord?.deleted).toBeFalsy();

    // Apply newer LWW update from another device
    const newerIso = new Date(Date.now() + 60_000).toISOString();
    const appliedUpdate = await localApplySyncRecords([
      {
        ...txRecord!,
        updatedAt: newerIso,
        data: { ...(txRecord!.data as Record<string, unknown>), amount: 900, description: 'عشاء' },
      },
    ]);
    expect(appliedUpdate).toBe(1);

    const bootAfterUpdate = await localGetBootstrap();
    const updatedTx = bootAfterUpdate!.transactions.find((t) => t.id === tx.id);
    expect(updatedTx?.amount).toBe(900);
    expect(updatedTx?.description).toBe('عشاء');

    // Delete locally -> tombstone exported -> applied on peer deletes record
    await localDeleteTransaction(tx.id);
    const exportedAfterDelete = await localExportSyncRecords(null);
    const tombstone = exportedAfterDelete.find((r) => r.entity === 'transaction' && r.id === tx.id);
    expect(tombstone?.deleted).toBe(true);
  });

  it('filters out assistant tab when NEXT_PUBLIC_AI_VARIANT=lite', async () => {
    const prev = process.env.NEXT_PUBLIC_AI_VARIANT;
    process.env.NEXT_PUBLIC_AI_VARIANT = 'lite';
    vi.resetModules();
    try {
      const { AI_ENABLED } = await import('../src/lib/variant');
      const { NAV_ITEMS } = await import('../src/components/Navigation');
      expect(AI_ENABLED).toBe(false);
      expect(NAV_ITEMS.some((item) => item.id === 'assistant')).toBe(false);
    } finally {
      if (prev === undefined) {
        delete process.env.NEXT_PUBLIC_AI_VARIANT;
      } else {
        process.env.NEXT_PUBLIC_AI_VARIANT = prev;
      }
      vi.resetModules();
    }
  });

  it('normalizes @netlify/identity providers.google settings cleanly', async () => {
    vi.doMock('@netlify/identity', () => ({
      getSettings: async () => ({
        autoconfirm: false,
        disableSignup: false,
        providers: { google: true, email: true, github: false },
      }),
    }));
    vi.resetModules();
    try {
      const { getIdentitySettings } = await import('../src/lib/cloud-sync/identity');
      const info = await getIdentitySettings();
      expect(info?.providers?.google).toBe(true);
      expect(info?.external?.google).toBe(true);
    } finally {
      vi.doUnmock('@netlify/identity');
      vi.resetModules();
    }
  });

  it('rejects fake and disposable email domains while accepting real ones', () => {
    expect(validateEmailSyntaxAndDomain('user@mailinator.com').valid).toBe(false);
    expect(validateEmailSyntaxAndDomain('fake@yopmail.com').valid).toBe(false);
    expect(validateEmailSyntaxAndDomain('abc@test.invalid').valid).toBe(false);
    expect(validateEmailSyntaxAndDomain('bad..email@gmail.com').valid).toBe(false);
    expect(validateEmailSyntaxAndDomain('real.user@gmail.com').valid).toBe(true);
  });

  it('creates guest account and preserves transactions on upgrade', async () => {
    const guest = await localLoginAsGuest();
    expect(guest.isGuest).toBe(true);
    expect(guest.email).toBe('guest@local');

    const boot = await localGetBootstrap();
    expect(boot?.categories.length).toBe(15);
    expect(boot?.wallets.some((w) => w.name === 'الكاش')).toBe(true);

    const walletId = boot!.wallets[0].id;
    const catId = boot!.categories.find((c) => c.type === 'expense')!.id;
    await localSaveTransactions([
      {
        type: 'expense',
        amount: 320,
        description: 'قهوة الضيف',
        categoryId: catId,
        walletId,
        toWalletId: null,
        date: '2026-12-03',
        source: 'manual',
      },
    ]);

    const upgraded = await localUpgradeGuestToAccount({
      email: 'realuser@gmail.com',
      name: 'أمين',
    });
    expect(upgraded.isGuest).toBeFalsy();
    expect(upgraded.email).toBe('realuser@gmail.com');

    const bootAfter = await localGetBootstrap();
    expect(bootAfter?.transactions.some((t) => t.description === 'قهوة الضيف')).toBe(true);
  });

  it('restricts CORS origins strictly and never allows wildcard netlify subdomains', () => {
    expect(isAllowedCorsOrigin('https://masrofat-dz.netlify.app')).toBe(true);
    expect(isAllowedCorsOrigin('https://masrofat-admin-dz.netlify.app')).toBe(true);
    expect(isAllowedCorsOrigin('https://medmaker17.github.io')).toBe(true);
    expect(isAllowedCorsOrigin('masrofat://app')).toBe(true);
    expect(isAllowedCorsOrigin('capacitor://localhost')).toBe(true);
    expect(isAllowedCorsOrigin('https://deploy-preview-42--masrofat-dz.netlify.app')).toBe(true);
    expect(isAllowedCorsOrigin('http://localhost:3000')).toBe(true);

    expect(isAllowedCorsOrigin('https://evil.netlify.app')).toBe(false);
    expect(isAllowedCorsOrigin('https://masrofat-dz.netlify.app.evil.com')).toBe(false);
    expect(isAllowedCorsOrigin('https://attacker.org')).toBe(false);
    expect(isAllowedCorsOrigin('')).toBe(false);

    const evilHeaders = corsHeaders(
      new Request('https://masrofat-dz.netlify.app/cloud/health', {
        headers: { origin: 'https://evil.netlify.app' },
      })
    );
    expect(evilHeaders['Access-Control-Allow-Origin']).toBeUndefined();
    expect(evilHeaders['Access-Control-Allow-Credentials']).toBeUndefined();

    const noOriginHeaders = corsHeaders(
      new Request('https://masrofat-dz.netlify.app/cloud/health')
    );
    expect(noOriginHeaders['Access-Control-Allow-Origin']).toBeUndefined();

    const goodHeaders = corsHeaders(
      new Request('https://masrofat-dz.netlify.app/cloud/health', {
        headers: { origin: 'https://masrofat-dz.netlify.app' },
      })
    );
    expect(goodHeaders['Access-Control-Allow-Origin']).toBe('https://masrofat-dz.netlify.app');
    expect(goodHeaders['Access-Control-Allow-Credentials']).toBe('true');
  });

  it('encrypts and decrypts at-rest payloads with AES-256-GCM and rejects tampering', () => {
    const key = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    expect(encryptAtRest([{ id: '1' }], '')).toBeNull();

    const sample = [{ id: 'tx-99', amount: 1200, description: 'قهوة' }];
    const sealed = encryptAtRest(sample, key);
    expect(typeof sealed).toBe('string');
    expect(sealed).not.toContain('قهوة');
    expect(decryptAtRest(sealed!, key)).toEqual(sample);

    const parts = sealed!.split('.');
    parts[3] = `${parts[3].slice(0, -2)}AA`;
    expect(() => decryptAtRest(parts.join('.'), key)).toThrow();
  });

  it('short-circuits cloud sync with zero fetch calls when offline', async () => {
    await localSetSyncConfig({ mode: 'account', deviceToken: 'mdt_' + 'a'.repeat(40) });
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const originalNav = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: false },
      configurable: true,
    });
    try {
      const res = await syncNow();
      expect(res.pulled).toBe(0);
      expect(res.pushed).toBe(0);
      expect(res.error).toContain('دون اتصال');
      expect(fetchSpy).not.toHaveBeenCalled();

      scheduleCloudSync();
      cancelScheduledCloudSync();
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(globalThis, 'navigator', {
        value: originalNav,
        configurable: true,
      });
      fetchSpy.mockRestore();
    }
  });
});
