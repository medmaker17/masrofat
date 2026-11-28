import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Category, Outing, Transaction, Wallet } from '../src/types';
import {
  UTF8_BOM,
  exportToCsv,
  exportToJson,
  parseAndValidateImport,
} from '../src/lib/offline/backup';
import {
  deduplicateMutations,
  enqueueMutation,
  flushSyncQueue,
  getPendingCount,
  getPendingMutations,
  memorySyncQueueStorage,
} from '../src/lib/offline/sync-queue';

describe('Offline Sync Queue', () => {
  beforeEach(async () => {
    await memorySyncQueueStorage.clear();
  });

  it('maintains chronological FIFO ordering and assigns unique UUIDs', async () => {
    const m1 = await enqueueMutation(
      {
        entity: 'transaction',
        action: 'create',
        payload: { id: 'tx-1', amount: 150, description: 'قهوة' },
        createdAt: '2026-11-28T10:00:00.000Z',
      },
      memorySyncQueueStorage
    );
    const m2 = await enqueueMutation(
      {
        entity: 'transaction',
        action: 'create',
        payload: { id: 'tx-2', amount: 500, description: 'بنزين' },
        createdAt: '2026-11-28T10:05:00.000Z',
      },
      memorySyncQueueStorage
    );
    const m0 = await enqueueMutation(
      {
        entity: 'wallet',
        action: 'create',
        payload: { id: 'w-1', name: 'CCP' },
        createdAt: '2026-11-28T09:55:00.000Z',
      },
      memorySyncQueueStorage
    );

    expect(m1.clientMutationId).not.toBe(m2.clientMutationId);
    expect(m1.clientMutationId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );

    const pending = await getPendingMutations(memorySyncQueueStorage);
    expect(pending.map((p) => p.clientMutationId)).toEqual([
      m0.clientMutationId,
      m1.clientMutationId,
      m2.clientMutationId,
    ]);
    expect(await getPendingCount(memorySyncQueueStorage)).toBe(3);
  });

  it('deduplicates identical clientMutationIds and coalesces create+update / create+delete', async () => {
    const deduped = deduplicateMutations([
      {
        clientMutationId: 'dup-1',
        entity: 'transaction',
        action: 'create',
        payload: { id: 'tx-a', amount: 100, description: 'ماء' },
        createdAt: '2026-11-28T10:00:00.000Z',
      },
      {
        clientMutationId: 'dup-1',
        entity: 'transaction',
        action: 'create',
        payload: { id: 'tx-a', amount: 100, description: 'ماء' },
        createdAt: '2026-11-28T10:00:00.000Z',
      },
      {
        clientMutationId: 'upd-a',
        entity: 'transaction',
        action: 'update',
        payload: { id: 'tx-a', amount: 120 },
        createdAt: '2026-11-28T10:01:00.000Z',
      },
      {
        clientMutationId: 'crt-b',
        entity: 'transaction',
        action: 'create',
        payload: { id: 'tx-b', amount: 200, description: 'مؤقت' },
        createdAt: '2026-11-28T10:02:00.000Z',
      },
      {
        clientMutationId: 'del-b',
        entity: 'transaction',
        action: 'delete',
        payload: { id: 'tx-b' },
        createdAt: '2026-11-28T10:03:00.000Z',
      },
    ]);

    expect(deduped).toHaveLength(1);
    expect(deduped[0].action).toBe('create');
    expect(deduped[0].payload).toMatchObject({
      id: 'tx-a',
      amount: 120,
      description: 'ماء',
    });
  });

  it('flushes queue to POST /api/sync and handles idempotent skips and conflicts cleanly', async () => {
    await enqueueMutation(
      {
        clientMutationId: 'm-apply',
        entity: 'transaction',
        action: 'create',
        payload: { id: 'tx-1', amount: 100 },
        createdAt: '2026-11-28T10:00:00.000Z',
      },
      memorySyncQueueStorage
    );
    await enqueueMutation(
      {
        clientMutationId: 'm-skip',
        entity: 'transaction',
        action: 'create',
        payload: { id: 'tx-2', amount: 200 },
        createdAt: '2026-11-28T10:01:00.000Z',
      },
      memorySyncQueueStorage
    );
    await enqueueMutation(
      {
        clientMutationId: 'm-conflict',
        entity: 'budget',
        action: 'update',
        payload: { id: 'b-1', amount: 5000 },
        createdAt: '2026-11-28T10:02:00.000Z',
      },
      memorySyncQueueStorage
    );

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        results: [
          { clientMutationId: 'm-apply', status: 'applied' },
          { clientMutationId: 'm-skip', status: 'skipped' },
          { clientMutationId: 'm-conflict', status: 'conflict' },
        ],
      }),
    });

    const result = await flushSyncQueue({
      storage: memorySyncQueueStorage,
      fetcher: mockFetch as unknown as typeof fetch,
      isOnline: () => true,
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      flushed: 1,
      skipped: 1,
      conflicts: 1,
      remaining: 0,
      offline: false,
    });
    expect(await getPendingCount(memorySyncQueueStorage)).toBe(0);
  });

  it('preserves queue when offline or when network fails', async () => {
    await enqueueMutation(
      {
        entity: 'transaction',
        action: 'create',
        payload: { id: 'tx-offline', amount: 300 },
      },
      memorySyncQueueStorage
    );

    const offlineResult = await flushSyncQueue({
      storage: memorySyncQueueStorage,
      isOnline: () => false,
    });
    expect(offlineResult.offline).toBe(true);
    expect(offlineResult.remaining).toBe(1);

    const failingFetch = vi.fn().mockRejectedValue(new Error('Network down'));
    const failedResult = await flushSyncQueue({
      storage: memorySyncQueueStorage,
      fetcher: failingFetch as unknown as typeof fetch,
      isOnline: () => true,
    });
    expect(failedResult.remaining).toBe(1);
    expect(failedResult.error).toContain('Network down');
  });
});

describe('Offline Backup Export & Import', () => {
  const sampleCategories: Category[] = [
    {
      id: 'cat-1',
      userId: 'u-1',
      name: 'مأكولات ومشروبات',
      type: 'expense',
      icon: 'utensils',
      color: '#15803d',
      isDefault: true,
      createdAt: '2026-11-01T00:00:00.000Z',
    },
  ];
  const sampleWallets: Wallet[] = [
    {
      id: 'w-1',
      userId: 'u-1',
      name: 'الكاش',
      type: 'cash',
      initialBalance: 10000,
      currency: 'DZD',
      color: '#15803d',
      isDefault: true,
      createdAt: '2026-11-01T00:00:00.000Z',
    },
  ];
  const sampleOutings: Outing[] = [
    {
      id: 'out-1',
      userId: 'u-1',
      name: 'خرجة البحر',
      budgetAmount: 5000,
      date: '2026-11-15',
      includeInMonthlyBudget: true,
      status: 'active',
      notes: null,
      createdAt: '2026-11-15T00:00:00.000Z',
      updatedAt: '2026-11-15T00:00:00.000Z',
    },
  ];
  const sampleTransactions: Transaction[] = [
    {
      id: 'tx-1',
      userId: 'u-1',
      type: 'expense',
      amount: 250,
      description: 'فطور، قهوة وكرواسون',
      categoryId: 'cat-1',
      walletId: 'w-1',
      toWalletId: null,
      outingId: 'out-1',
      date: '2026-11-28',
      notes: 'ملاحظة "خاصة"',
      source: 'ai',
      createdAt: '2026-11-28T08:00:00.000Z',
      updatedAt: '2026-11-28T08:00:00.000Z',
    },
  ];

  it('exports JSON snapshot and parses/validates it cleanly', () => {
    const json = exportToJson({
      categories: sampleCategories,
      wallets: sampleWallets,
      transactions: sampleTransactions,
      budgets: [],
      outings: sampleOutings,
      recurringExpenses: [],
    });

    const result = parseAndValidateImport(json, 'json');
    expect(result.valid).toBe(true);
    expect(result.format).toBe('json');
    expect(result.summary.transactions).toBe(1);
    expect(result.data?.transactions[0]).toMatchObject({
      type: 'expense',
      amount: 250,
      description: 'فطور، قهوة وكرواسون',
      date: '2026-11-28',
    });
  });

  it('exports CSV with UTF-8 BOM and Arabic headers and re-imports it cleanly', () => {
    const csv = exportToCsv(
      sampleTransactions,
      sampleCategories,
      sampleWallets,
      sampleOutings
    );

    expect(csv.startsWith(UTF8_BOM)).toBe(true);
    expect(csv).toContain('التاريخ,النوع,المبلغ,الوصف,التصنيف,المحفظة');
    expect(csv).toContain('فطور، قهوة وكرواسون');
    expect(csv).toContain('"ملاحظة ""خاصة"""');

    const result = parseAndValidateImport(csv, 'csv');
    expect(result.valid).toBe(true);
    expect(result.format).toBe('csv');
    expect(result.data?.transactions[0]).toMatchObject({
      date: '2026-11-28',
      type: 'expense',
      amount: 250,
      description: 'فطور، قهوة وكرواسون',
      categoryName: 'مأكولات ومشروبات',
      walletName: 'الكاش',
      outingName: 'خرجة البحر',
      notes: 'ملاحظة "خاصة"',
    });
  });

  it('rejects invalid JSON and invalid CSV rows with descriptive errors', () => {
    const badJson = parseAndValidateImport('{broken', 'json');
    expect(badJson.valid).toBe(false);
    expect(badJson.errors.length).toBeGreaterThan(0);

    const badCsv = parseAndValidateImport(
      'التاريخ,النوع,المبلغ,الوصف\nnot-a-date,مصروف,-50,',
      'csv'
    );
    expect(badCsv.valid).toBe(false);
    expect(badCsv.errors.length).toBeGreaterThan(0);
  });
});
