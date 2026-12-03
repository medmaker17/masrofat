import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  convertToDZD,
  formatCurrencyAmount,
  formatDZD,
  resetDisplayPrefsForTests,
  updateDisplayPrefs,
} from '../src/components/format';
import {
  computeMonthlyForecast,
  computeSplitBillSettlements,
  formatSplitBillWhatsappText,
} from '../src/lib/ai/forecast';
import {
  localApplySyncRecords,
  localContributeSavingsGoal,
  localCreateDebt,
  localCreateSavingsGoal,
  localCreateWallet,
  localDeleteDebt,
  localDeleteSavingsGoal,
  localExportSyncRecords,
  localGetBootstrap,
  localLoginAsGuest,
  localRecordDebtPayment,
  resetLocalVaultForTests,
} from '../src/lib/local-runtime/vault';
import type { Budget, Transaction } from '../src/types';

describe('All 12 Masrofat features', () => {
  beforeEach(async () => {
    await resetLocalVaultForTests();
    resetDisplayPrefsForTests();
  });

  afterEach(() => {
    resetDisplayPrefsForTests();
  });

  it('tracks debts with partial/full repayment, wallet update, and LWW sync', async () => {
    await localLoginAsGuest();
    const boot1 = await localGetBootstrap();
    const wallet = boot1!.wallets[0];

    const debt = await localCreateDebt({
      personName: 'أمين',
      direction: 'owed_to_me',
      totalAmount: 2000,
      dueDate: '2026-12-20',
      notes: 'سلف قهوة',
    });
    expect(debt.status).toBe('open');

    const afterPartial = await localRecordDebtPayment(debt.id, 800, wallet.id);
    expect(afterPartial.paidAmount).toBe(800);
    expect(afterPartial.status).toBe('open');

    const afterFull = await localRecordDebtPayment(debt.id, 1200, wallet.id);
    expect(afterFull.paidAmount).toBe(2000);
    expect(afterFull.status).toBe('settled');

    const boot2 = await localGetBootstrap();
    expect(boot2!.wallets[0].computedBalance).toBe(2000);
    expect(boot2!.debts?.length).toBe(1);

    const exported = await localExportSyncRecords(null);
    const debtRec = exported.find((r) => r.entity === 'debt' && r.id === debt.id);
    expect(debtRec).toBeDefined();

    await localDeleteDebt(debt.id);
    const afterDel = await localGetBootstrap();
    expect(afterDel!.debts?.length).toBe(0);

    const applied = await localApplySyncRecords([
      {
        ...debtRec!,
        updatedAt: new Date(Date.now() + 60_000).toISOString(),
      },
    ]);
    expect(applied).toBe(1);
    const restored = await localGetBootstrap();
    expect(restored!.debts?.length).toBe(1);
  });

  it('tracks savings goals with deposits, withdrawals, and LWW sync', async () => {
    await localLoginAsGuest();
    const boot1 = await localGetBootstrap();
    const wallet = boot1!.wallets[0];

    const goal = await localCreateSavingsGoal({
      name: 'هاتف جديد',
      targetAmount: 50_000,
      savedAmount: 5_000,
      targetDate: '2027-06-01',
    });
    expect(goal.savedAmount).toBe(5_000);

    const deposited = await localContributeSavingsGoal(goal.id, 10_000, wallet.id);
    expect(deposited.savedAmount).toBe(15_000);

    const withdrawn = await localContributeSavingsGoal(goal.id, -2_000);
    expect(withdrawn.savedAmount).toBe(13_000);

    const exported = await localExportSyncRecords(null);
    const goalRec = exported.find((r) => r.entity === 'goal' && r.id === goal.id);
    expect(goalRec).toBeDefined();

    await localDeleteSavingsGoal(goal.id);
    expect((await localGetBootstrap())!.savingsGoals?.length).toBe(0);
  });

  it('supports Dinar/Centime toggle, Privacy Blur, and EUR/USD multi-currency wallets', async () => {
    await localLoginAsGuest();
    const eurWallet = await localCreateWallet({
      name: 'حساب يورو',
      type: 'bank',
      initialBalance: 100,
      currency: 'EUR',
    });
    expect(eurWallet.currency).toBe('EUR');

    updateDisplayPrefs({ eurRateDzd: 245, usdRateDzd: 230 });
    expect(convertToDZD(100, 'EUR')).toBe(24_500);
    expect(convertToDZD(50, 'USD')).toBe(11_500);
    expect(formatCurrencyAmount(100, 'EUR')).toContain('EUR');

    expect(formatDZD(1500)).toContain('دج');
    updateDisplayPrefs({ unitMode: 'centime' });
    expect(formatDZD(1500)).toContain('سنتيم');
    expect(formatDZD(1500)).toContain('150');

    updateDisplayPrefs({ privacyHidden: true });
    expect(formatDZD(1500)).toContain('•••••');
    expect(formatCurrencyAmount(100, 'EUR')).toBe('••••• EUR');
  });

  it('computes Split Bill minimal settlements and WhatsApp summary', () => {
    const participants = [
      { id: '1', name: 'أمين', paid: 3000 },
      { id: '2', name: 'كريم', paid: 0 },
      { id: '3', name: 'ياسين', paid: 0 },
    ];
    const split = computeSplitBillSettlements(participants);
    expect(split.totalSpent).toBe(3000);
    expect(split.perPerson).toBe(1000);
    expect(split.transfers).toEqual([
      { from: 'كريم', to: 'أمين', amount: 1000 },
      { from: 'ياسين', to: 'أمين', amount: 1000 },
    ]);

    const msg = formatSplitBillWhatsappText('عشاء تيبازة', participants);
    expect(msg).toContain('عشاء تيبازة');
    expect(msg).toContain('كريم يدفع لـ أمين');
  });

  it('computes monthly forecast and same-day pace comparison vs last month', () => {
    const txs: Transaction[] = [
      {
        id: 't1',
        userId: 'u1',
        type: 'expense',
        amount: 6000,
        description: 'مصاريف هذا الشهر',
        categoryId: null,
        walletId: 'w1',
        toWalletId: null,
        outingId: null,
        date: '2026-12-02',
        notes: null,
        source: 'manual',
        createdAt: '2026-12-02T10:00:00Z',
        updatedAt: '2026-12-02T10:00:00Z',
      },
      {
        id: 't2',
        userId: 'u1',
        type: 'expense',
        amount: 4000,
        description: 'مصاريف الشهر الماضي',
        categoryId: null,
        walletId: 'w1',
        toWalletId: null,
        outingId: null,
        date: '2026-11-02',
        notes: null,
        source: 'manual',
        createdAt: '2026-11-02T10:00:00Z',
        updatedAt: '2026-11-02T10:00:00Z',
      },
    ];
    const budgets: Budget[] = [
      {
        id: 'b1',
        userId: 'u1',
        month: '2026-12',
        categoryId: null,
        amount: 40_000,
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ];

    const res = computeMonthlyForecast({
      transactions: txs,
      budgets,
      totalBalanceDzd: 50_000,
      monthISO: '2026-12',
      todayISO: '2026-12-03',
    });

    expect(res.dayOfMonth).toBe(3);
    expect(res.thisMonthSameDaySpend).toBe(6000);
    expect(res.lastMonthSameDaySpend).toBe(4000);
    expect(res.paceDeltaPercent).toBe(50);
    expect(res.dailyBurnRate).toBe(2000);
    expect(res.projectedMonthExpense).toBe(62_000);
    expect(res.projectedBudgetDiff).toBe(-22_000);
  });
});
