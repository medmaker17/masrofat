import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  exportToCsv,
  parseAndValidateImport,
} from '../src/lib/offline/backup';
import {
  decryptBackupJson,
  encryptBackupJson,
  isEncryptedBackup,
} from '../src/lib/offline/backup-crypto';
import {
  disableAppLock,
  getAppLockConfig,
  setupAppLockPin,
  verifyAppLockPin,
} from '../src/lib/security/app-lock';
import {
  sealSecretWithKey,
  unsealSecretWithKey,
} from '../src/lib/security/keystore';

describe('Wave 2 security & free iOS support', () => {
  beforeEach(() => {
    disableAppLock();
  });

  it('seals and unseals secrets with a non-extractable AES-GCM CryptoKey', async () => {
    const key = await globalThis.crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
    expect(key.extractable).toBe(false);

    const secret = 'mdt_' + '9f'.repeat(24);
    const sealed = await sealSecretWithKey(secret, key);
    expect(sealed.startsWith('sealed:v1:')).toBe(true);
    expect(sealed).not.toContain(secret);

    const unsealed = await unsealSecretWithKey(sealed, key);
    expect(unsealed).toBe(secret);
  });

  it('enforces PBKDF2 PIN app lock and triggers 60s lockout after 5 failures', async () => {
    await setupAppLockPin('2580', 5);
    expect(getAppLockConfig().enabled).toBe(true);
    expect(getAppLockConfig().autoLockMinutes).toBe(5);

    const okRes = await verifyAppLockPin('2580');
    expect(okRes.ok).toBe(true);

    for (let i = 1; i <= 4; i += 1) {
      const fail = await verifyAppLockPin('0000');
      expect(fail.ok).toBe(false);
      expect(fail.remainingAttempts).toBe(5 - i);
    }

    const fifth = await verifyAppLockPin('0000');
    expect(fifth.ok).toBe(false);
    expect(fifth.remainingAttempts).toBe(0);
    expect(fifth.lockedUntil).toBeGreaterThan(Date.now());

    // Even the right PIN is blocked during cooldown
    const blocked = await verifyAppLockPin('2580');
    expect(blocked.ok).toBe(false);
    expect(blocked.lockedUntil).toBeGreaterThan(Date.now());
  });

  it('encrypts and decrypts backup snapshots with AES-256-GCM and rejects wrong passwords', async () => {
    const plain = JSON.stringify({
      transactions: [{ type: 'expense', amount: 150, description: 'قهوة', date: '2026-12-03' }],
    });
    const encrypted = await encryptBackupJson(plain, 'StrongPass#2026', 10_000);
    expect(isEncryptedBackup(encrypted)).toBe(true);
    expect(encrypted).not.toContain('قهوة');

    const decrypted = await decryptBackupJson(encrypted, 'StrongPass#2026');
    expect(decrypted).toBe(plain);

    await expect(decryptBackupJson(encrypted, 'WrongPass#1')).rejects.toThrow();
  });

  it('neutralizes CSV formula injection and enforces import size limit', () => {
    const csv = exportToCsv([
      {
        id: 'tx-1',
        userId: 'u-1',
        type: 'expense',
        amount: 500,
        description: '=CMD|"/C calc"!A0',
        categoryId: null,
        walletId: 'w-1',
        toWalletId: null,
        outingId: null,
        date: '2026-12-03',
        notes: '+SUM(1,2)',
        source: 'manual',
        createdAt: '2026-12-03T10:00:00.000Z',
        updatedAt: '2026-12-03T10:00:00.000Z',
      },
    ]);

    expect(csv).toContain("'=CMD|");
    expect(csv).toContain("'+SUM(1,2)");

    const parsed = parseAndValidateImport(csv, 'csv');
    expect(parsed.valid).toBe(true);
    expect(parsed.data?.transactions[0]?.description).toBe('=CMD|"/C calc"!A0');
    expect(parsed.data?.transactions[0]?.notes).toBe('+SUM(1,2)');

    const oversized = 'x'.repeat(10 * 1024 * 1024 + 10);
    const rejected = parseAndValidateImport(oversized, 'json');
    expect(rejected.valid).toBe(false);
    expect(rejected.errors[0]).toContain('10 ميغابايت');
  });

  it('generates valid AI and Lite iOS .mobileconfig profiles with embedded icon', () => {
    const aiPath = path.resolve(process.cwd(), 'public/downloads/Masrofat-AI-iOS.mobileconfig');
    const litePath = path.resolve(process.cwd(), 'public/downloads/Masrofat-Lite-iOS.mobileconfig');
    expect(fs.existsSync(aiPath)).toBe(true);
    expect(fs.existsSync(litePath)).toBe(true);

    const aiXml = fs.readFileSync(aiPath, 'utf8');
    const liteXml = fs.readFileSync(litePath, 'utf8');
    expect(aiXml).toContain('com.apple.webClip.managed');
    expect(aiXml).toContain('<key>FullScreen</key>');
    expect(aiXml).toContain('<data>');
    expect(aiXml).toContain('https://medmaker17.github.io/masrofat/app/?variant=ai');
    expect(liteXml).toContain('https://medmaker17.github.io/masrofat/app/?variant=lite');
  });
});
