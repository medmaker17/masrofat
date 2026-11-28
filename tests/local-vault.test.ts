import { beforeEach, describe, expect, it } from 'vitest';
import {
  localCreateCategory,
  localCreateOuting,
  localCreateRecurring,
  localCreateWallet,
  localDeleteCategory,
  localDeleteOuting,
  localDeleteRecurring,
  localDeleteTransaction,
  localDeleteWallet,
  localGenerateInsights,
  localGetBootstrap,
  localGetCurrentUser,
  localGetSyncServerUrl,
  localImportBackup,
  localLearnCategoryRule,
  localLogin,
  localLogout,
  localParseDarija,
  localProcessDueRecurring,
  localRegister,
  localSaveBudget,
  localSaveTransactions,
  localSetSyncServerUrl,
  localToggleRecurring,
  localUpdateOuting,
  localUpdateTransaction,
  resetLocalVaultForTests,
} from '../src/lib/local-runtime/vault';
import { isStandaloneMode, setDetectedStaticExport } from '../src/lib/local-runtime/client';

describe('local-runtime vault & client', () => {
  beforeEach(async () => {
    await resetLocalVaultForTests();
    setDetectedStaticExport(false);
  });

  it('registers user with 15 default categories, default الكاش wallet, and zero fake transactions', async () => {
    const user = await localRegister('أمين', 'amine@example.com', 'secret123');
    expect(user.name).toBe('أمين');
    expect(user.email).toBe('amine@example.com');

    const boot = await localGetBootstrap();
    expect(boot).not.toBeNull();
    expect(boot!.categories).toHaveLength(15);
    expect(boot!.categories.filter((c) => c.type === 'expense')).toHaveLength(10);
    expect(boot!.categories.filter((c) => c.type === 'income')).toHaveLength(5);
    expect(boot!.wallets).toHaveLength(1);
    expect(boot!.wallets[0].name).toBe('الكاش');
    expect(boot!.wallets[0].computedBalance).toBe(0);
    expect(boot!.transactions).toHaveLength(0);

    await expect(localRegister('أمين 2', 'amine@example.com', 'secret123')).rejects.toThrow();
  });

  it('authenticates with PBKDF2-SHA256 and supports logout/login', async () => {
    await localRegister('سارة', 'sara@example.com', 'pass1234');
    expect((await localGetCurrentUser())?.email).toBe('sara@example.com');

    await localLogout();
    expect(await localGetCurrentUser()).toBeNull();
    expect(await localGetBootstrap()).toBeNull();

    await expect(localLogin('sara@example.com', 'wrongpass')).rejects.toThrow();
    const loggedIn = await localLogin('sara@example.com', 'pass1234');
    expect(loggedIn.email).toBe('sara@example.com');
  });

  it('supports transactions CRUD and computes wallet balances accurately', async () => {
    await localRegister('ياسين', 'yacine@example.com', 'pass1234');
    const boot1 = (await localGetBootstrap())!;
    const cashWallet = boot1.wallets[0];
    const ccpWallet = await localCreateWallet({
      name: 'CCP',
      type: 'ccp',
      initialBalance: 10000,
    });
    const foodCat = boot1.categories.find((c) => c.name === 'مأكولات ومشروبات')!;

    await localSaveTransactions([
      {
        type: 'income',
        amount: 5000,
        description: 'منحة',
        categoryId: boot1.categories.find((c) => c.type === 'income')!.id,
        walletId: cashWallet.id,
        toWalletId: null,
        date: '2026-11-10',
        source: 'manual',
      },
      {
        type: 'expense',
        amount: 1200,
        description: 'غداء',
        categoryId: foodCat.id,
        walletId: cashWallet.id,
        toWalletId: null,
        date: '2026-11-11',
        source: 'ai',
      },
      {
        type: 'transfer',
        amount: 2000,
        description: 'تحويل',
        categoryId: null,
        walletId: ccpWallet.id,
        toWalletId: cashWallet.id,
        date: '2026-11-12',
        source: 'manual',
      },
    ]);

    const boot2 = (await localGetBootstrap())!;
    expect(boot2.transactions).toHaveLength(3);
    const updatedCash = boot2.wallets.find((w) => w.id === cashWallet.id)!;
    const updatedCcp = boot2.wallets.find((w) => w.id === ccpWallet.id)!;
    expect(updatedCash.computedBalance).toBe(5800);
    expect(updatedCcp.computedBalance).toBe(8000);

    const expenseTx = boot2.transactions.find((t) => t.description === 'غداء')!;
    await localUpdateTransaction(expenseTx.id, { amount: 1500 });
    const boot3 = (await localGetBootstrap())!;
    expect(boot3.wallets.find((w) => w.id === cashWallet.id)!.computedBalance).toBe(5500);

    await localDeleteTransaction(expenseTx.id);
    const boot4 = (await localGetBootstrap())!;
    expect(boot4.transactions).toHaveLength(2);
    expect(boot4.wallets.find((w) => w.id === cashWallet.id)!.computedBalance).toBe(7000);
  });

  it('computes outings stats and excludes outings with includeInMonthlyBudget=false from monthly budgets', async () => {
    await localRegister('كريم', 'karim@example.com', 'pass1234');
    const boot1 = (await localGetBootstrap())!;
    const cashWallet = boot1.wallets[0];
    const outing = await localCreateOuting({
      name: 'رحلة تيبازة',
      budgetAmount: 5000,
      date: '2026-11-15',
      includeInMonthlyBudget: false,
      notes: null,
    });

    await localSaveBudget({
      month: '2026-11',
      categoryId: null,
      amount: 20000,
    });

    await localSaveTransactions([
      {
        type: 'expense',
        amount: 3000,
        description: 'مصاريف الرحلة',
        categoryId: null,
        walletId: cashWallet.id,
        toWalletId: null,
        outingId: outing.id,
        date: '2026-11-15',
        source: 'manual',
      },
      {
        type: 'expense',
        amount: 2000,
        description: 'خبز وحليب',
        categoryId: null,
        walletId: cashWallet.id,
        toWalletId: null,
        date: '2026-11-16',
        source: 'manual',
      },
    ]);

    const boot2 = (await localGetBootstrap())!;
    expect(boot2.outings[0].spent).toBe(3000);
    expect(boot2.outings[0].remaining).toBe(2000);
    expect(boot2.budgets[0].spent).toBe(2000);
    expect(boot2.budgets[0].remaining).toBe(18000);

    await localUpdateOuting(outing.id, { status: 'completed' });
    await localDeleteOuting(outing.id);
    const boot3 = (await localGetBootstrap())!;
    expect(boot3.outings).toHaveLength(0);
  });

  it('processes due recurring expenses and supports wallets/categories/backup', async () => {
    await localRegister('نور', 'nour@example.com', 'pass1234');
    const boot1 = (await localGetBootstrap())!;
    const cashWallet = boot1.wallets[0];

    const yesterday = new Date(Date.now() - 86400_000).toISOString().slice(0, 10);
    const rec = await localCreateRecurring({
      name: 'اشتراك أنترنت',
      amount: 2000,
      type: 'expense',
      categoryId: null,
      walletId: cashWallet.id,
      frequency: 'monthly',
      nextDueDate: yesterday,
    });

    const processed = await localProcessDueRecurring();
    expect(processed).toBe(1);

    await localToggleRecurring(rec.id, false);
    await localDeleteRecurring(rec.id);

    const customCat = await localCreateCategory({
      name: 'قهوة خاصة',
      type: 'expense',
      color: '#15803d',
    });
    await localDeleteCategory(customCat.id);

    const extraWallet = await localCreateWallet({
      name: 'بنك',
      type: 'bank',
      initialBalance: 0,
    });
    await localDeleteWallet(extraWallet.id);

    const csv = 'التاريخ,النوع,المبلغ,الوصف,التصنيف,المحفظة\n2026-11-01,مصروف,500,مشتريات,أخرى,الكاش';
    await localImportBackup(csv, 'csv');
    const boot2 = (await localGetBootstrap())!;
    expect(boot2.transactions.length).toBeGreaterThanOrEqual(2);
  });

  it('runs Darija AI parser, rule learning, insights, sync URL, and standalone detection locally', async () => {
    await localRegister('مراد', 'mourad@example.com', 'pass1234');
    const boot1 = (await localGetBootstrap())!;
    const foodCat = boot1.categories.find((c) => c.name === 'مأكولات ومشروبات')!;

    await localLearnCategoryRule('كاسكروط', foodCat.id, 'expense');
    const parsed = await localParseDarija('شريت كاسكروط ب 250 دج', '2026-11-20');
    expect(parsed.provider).toBe('local-darija');
    expect(parsed.items.length).toBe(1);
    expect(parsed.items[0].amount).toBe(250);
    expect(parsed.items[0].categoryId).toBe(foodCat.id);

    await localSaveTransactions([
      {
        type: 'expense',
        amount: 250,
        description: 'كاسكروط',
        categoryId: foodCat.id,
        walletId: boot1.wallets[0].id,
        toWalletId: null,
        date: '2026-11-20',
        source: 'ai',
      },
    ]);

    const report = await localGenerateInsights('2026-11');
    expect(report.totalExpense).toBe(250);
    expect(report.topCategory?.name).toBe('مأكولات ومشروبات');

    await localSetSyncServerUrl('https://sync.example.com');
    expect(await localGetSyncServerUrl()).toBe('https://sync.example.com');

    expect(isStandaloneMode()).toBe(false);
    setDetectedStaticExport(true);
    expect(isStandaloneMode()).toBe(true);
  });
});
