import { describe, it, expect, vi, afterEach } from 'vitest';
import { parseDarijaTransaction } from '../src/lib/ai/darija-engine';
import {
  chatWithFinancialAI,
  checkOllamaStatus,
  clearOllamaCacheForTests,
  parseWithLocalAI,
} from '../src/lib/ai/ollama-provider';
import { generateArabicInsights } from '../src/lib/ai/insights-engine';

describe('Algerian Darija & Arabic NLP Parser (Tier 1)', () => {
  it('parses «10 دج مية» correctly', () => {
    const res = parseDarijaTransaction('10 دج مية');
    expect(res.needsClarification).toBe(false);
    expect(res.items).toHaveLength(1);
    expect(res.items[0]).toMatchObject({
      amount: 10,
      description: 'ماء',
      categoryName: 'مأكولات ومشروبات',
      type: 'expense',
    });
  });

  it('parses «شريت خبز بـ 20 دج» correctly', () => {
    const res = parseDarijaTransaction('شريت خبز بـ 20 دج');
    expect(res.needsClarification).toBe(false);
    expect(res.items).toHaveLength(1);
    expect(res.items[0]).toMatchObject({
      amount: 20,
      description: 'خبز',
      categoryName: 'مأكولات ومشروبات',
      type: 'expense',
    });
  });

  it('parses «خلصت 500 دج بنزين» correctly', () => {
    const res = parseDarijaTransaction('خلصت 500 دج بنزين');
    expect(res.needsClarification).toBe(false);
    expect(res.items).toHaveLength(1);
    expect(res.items[0]).toMatchObject({
      amount: 500,
      description: 'بنزين',
      categoryName: 'النقل والوقود',
      type: 'expense',
    });
  });

  it('parses «خرجت مع صحابي وصرفت 1200 دج» correctly', () => {
    const res = parseDarijaTransaction('خرجت مع صحابي وصرفت 1200 دج');
    expect(res.needsClarification).toBe(false);
    expect(res.items).toHaveLength(1);
    expect(res.items[0]).toMatchObject({
      amount: 1200,
      description: 'خرجة مع الأصدقاء',
      categoryName: 'الخرجات والترفيه',
      type: 'expense',
    });
  });

  it('parses «دخلتلي 50000 دج من الخدمة» as income', () => {
    const res = parseDarijaTransaction('دخلتلي 50000 دج من الخدمة');
    expect(res.needsClarification).toBe(false);
    expect(res.items).toHaveLength(1);
    expect(res.items[0]).toMatchObject({
      amount: 50000,
      description: 'دخل من العمل',
      categoryName: 'الراتب',
      type: 'income',
    });
  });

  it('parses «دخلتلي 50000 دج» without source as income without asking expense clarification', () => {
    const res = parseDarijaTransaction('دخلتلي 50000 دج');
    expect(res.needsClarification).toBe(false);
    expect(res.items).toHaveLength(1);
    expect(res.items[0]).toMatchObject({
      amount: 50000,
      description: 'دخل',
      categoryName: 'مصادر دخل أخرى',
      type: 'income',
    });
  });

  it('parses compound sentence «شريت قهوة بـ 100 وحلوى بـ 80» into 2 items', () => {
    const res = parseDarijaTransaction('شريت قهوة بـ 100 وحلوى بـ 80');
    expect(res.needsClarification).toBe(false);
    expect(res.items).toHaveLength(2);
    expect(res.items[0]).toMatchObject({
      amount: 100,
      description: 'قهوة',
      categoryName: 'مأكولات ومشروبات',
      type: 'expense',
    });
    expect(res.items[1]).toMatchObject({
      amount: 80,
      description: 'حلوى',
      categoryName: 'مأكولات ومشروبات',
      type: 'expense',
    });
  });

  it('parses spaced compound sentence «300 دج قهوة و 2000 دج انترنت» into 2 items', () => {
    const res = parseDarijaTransaction('300 دج قهوة و 2000 دج انترنت');
    expect(res.needsClarification).toBe(false);
    expect(res.items).toHaveLength(2);
    expect(res.items[0]).toMatchObject({
      amount: 300,
      description: 'قهوة',
      categoryName: 'مأكولات ومشروبات',
      type: 'expense',
    });
    expect(res.items[1]).toMatchObject({
      amount: 2000,
      description: 'انترنت',
      categoryName: 'الفواتير',
      type: 'expense',
    });
  });

  it('parses mixed income and expense «دخلتلي 65000 دج راتب و 800 دج غداء» into 2 items', () => {
    const res = parseDarijaTransaction('دخلتلي 65000 دج راتب و 800 دج غداء');
    expect(res.needsClarification).toBe(false);
    expect(res.items).toHaveLength(2);
    expect(res.items[0]).toMatchObject({
      amount: 65000,
      description: 'دخل من العمل',
      categoryName: 'الراتب',
      type: 'income',
    });
    expect(res.items[1]).toMatchObject({
      amount: 800,
      description: 'غداء',
      categoryName: 'مأكولات ومشروبات',
      type: 'expense',
    });
  });

  it('parses «3200 دج قضيان الدار و 2000 دج فاتورة النت» into 2 items', () => {
    const res = parseDarijaTransaction('3200 دج قضيان الدار و 2000 دج فاتورة النت');
    expect(res.needsClarification).toBe(false);
    expect(res.items).toHaveLength(2);
    expect(res.items[0]).toMatchObject({
      amount: 3200,
      categoryName: 'مأكولات ومشروبات',
      type: 'expense',
    });
    expect(res.items[1]).toMatchObject({
      amount: 2000,
      categoryName: 'الفواتير',
      type: 'expense',
    });
  });

  it('keeps «خلصت كراء مليون و نص» as 1 item of 15000 دج', () => {
    const res = parseDarijaTransaction('خلصت كراء مليون و نص');
    expect(res.needsClarification).toBe(false);
    expect(res.items).toHaveLength(1);
    expect(res.items[0]).toMatchObject({
      amount: 15000,
      categoryName: 'الفواتير',
      type: 'expense',
    });
  });

  it('parses wallet transfer «حولت 2000 دج من CCP للكاش»', () => {
    const res = parseDarijaTransaction('حولت 2000 دج من CCP للكاش');
    expect(res.needsClarification).toBe(false);
    expect(res.items).toHaveLength(1);
    expect(res.items[0]).toMatchObject({
      type: 'transfer',
      amount: 2000,
      fromWalletName: 'CCP',
      toWalletName: 'الكاش',
    });
  });

  describe('Algerian currency units', () => {
    it('converts سنتيم to دج', () => {
      const res = parseDarijaTransaction('شريت خبز بـ 5000 سنتيم');
      expect(res.needsClarification).toBe(false);
      expect(res.items[0].amount).toBe(50);
    });

    it('converts مليون and مليون سنتيم to 10000 دج', () => {
      const r1 = parseDarijaTransaction('خلصت كراء مليون');
      const r2 = parseDarijaTransaction('خلصت كراء مليون سنتيم');
      expect(r1.items[0].amount).toBe(10000);
      expect(r2.items[0].amount).toBe(10000);
    });

    it('converts 3 ملاين to 30000 دج', () => {
      const res = parseDarijaTransaction('شريت تليفون بـ 3 ملاين');
      expect(res.needsClarification).toBe(false);
      expect(res.items[0].amount).toBe(30000);
    });

    it('converts نص مليون to 5000 دج', () => {
      const res = parseDarijaTransaction('شريت صباط بـ نص مليون');
      expect(res.needsClarification).toBe(false);
      expect(res.items[0].amount).toBe(5000);
    });

    it('converts مية ألف to 1000 دج', () => {
      const res = parseDarijaTransaction('خلصت مية ألف بنزين');
      expect(res.needsClarification).toBe(false);
      expect(res.items[0].amount).toBe(1000);
    });
  });

  describe('Ambiguity detection', () => {
    it('requests clarification when amount is missing («شريت خبز»)', () => {
      const res = parseDarijaTransaction('شريت خبز');
      expect(res.needsClarification).toBe(true);
      expect(res.clarificationQuestion).toBeTruthy();
      expect(res.clarificationOptions?.length).toBeGreaterThan(0);
    });

    it('requests clarification when description is missing («صرفت 500 دج»)', () => {
      const res = parseDarijaTransaction('صرفت 500 دج');
      expect(res.needsClarification).toBe(true);
      expect(res.clarificationQuestion).toBeTruthy();
      expect(res.clarificationOptions?.length).toBeGreaterThan(0);
    });

    it('requests clarification for ambiguous «100 ألف» without context', () => {
      const res = parseDarijaTransaction('100 ألف');
      expect(res.needsClarification).toBe(true);
      expect(res.clarificationQuestion).toBeTruthy();
      expect(res.clarificationOptions?.some((o) => o.amount === 1000)).toBe(true);
    });
  });

  describe('Learned user category rules', () => {
    it('prioritizes user_category_rules over default rules', () => {
      const res = parseDarijaTransaction('شريت قهوة بـ 100 دج', {
        userRules: [{ keyword: 'قهوة', categoryName: 'الخرجات والترفيه', type: 'expense' }],
      });
      expect(res.needsClarification).toBe(false);
      expect(res.items[0].categoryName).toBe('الخرجات والترفيه');
    });
  });
});

describe('Local Ollama Provider + Fallback (Tier 2)', () => {
  afterEach(() => {
    clearOllamaCacheForTests();
    vi.restoreAllMocks();
  });

  it('falls back seamlessly to Tier 1 when Ollama is unreachable', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('ECONNREFUSED'));
    const res = await parseWithLocalAI('شريت حاجة غريبة بـ 450 دج');
    expect(res.needsClarification).toBe(false);
    expect(res.provider).toBe('local-darija');
    expect(res.items[0].amount).toBe(450);
  });

  it('auto-selects installed Ollama model and uses Ollama response when available', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/tags')) {
        return new Response(
          JSON.stringify({ models: [{ name: 'qwen2.5-coder:1.5b' }, { name: 'qwen3.5:27b' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          response: JSON.stringify({
            needsClarification: false,
            items: [
              {
                type: 'expense',
                amount: 450,
                description: 'لوازم منزلية',
                categoryName: 'التسوق',
              },
            ],
          }),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const status = await checkOllamaStatus(undefined, true);
    expect(status.available).toBe(true);
    expect(status.installedModels).toContain('qwen2.5-coder:1.5b');

    const res = await parseWithLocalAI('شريت حاجة غريبة بـ 450 دج', { mode: 'ollama-first' });
    expect(res.provider).toBe('ollama');
    expect(res.items[0].categoryName).toBe('التسوق');
  });

  it('answers financial assistant questions locally when Ollama is offline', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('ECONNREFUSED'));
    const reply = await chatWithFinancialAI(
      'وين راه يروح مصروفي هاد الشهر؟',
      {
        totalBalance: 45000,
        month: '2026-11',
        monthlyIncome: 50000,
        monthlyExpense: 5000,
        topCategories: [{ name: 'مأكولات ومشروبات', amount: 3500 }],
        budgets: [{ categoryName: 'مأكولات ومشروبات', limit: 10000, spent: 3500 }],
        activeOutings: [],
        recentTransactions: [],
      },
      { mode: 'auto' }
    );
    expect(reply.provider).toBe('local-darija');
    expect(reply.reply).toContain('مأكولات ومشروبات');
  });
});

describe('Arabic Financial Insights Engine', () => {
  it('generates top category and budget insights in Arabic', () => {
    const report = generateArabicInsights(
      [
        { type: 'expense', amount: 3000, categoryName: 'مأكولات ومشروبات', date: '2026-11-05' },
        { type: 'expense', amount: 1000, categoryName: 'النقل والوقود', date: '2026-11-06' },
        { type: 'income', amount: 50000, categoryName: 'الراتب', date: '2026-11-01' },
      ],
      [{ amount: 10000, categoryName: null }],
      '2026-11'
    );

    expect(report.totalExpense).toBe(4000);
    expect(report.totalIncome).toBe(50000);
    expect(report.topCategory?.name).toBe('مأكولات ومشروبات');
    expect(report.insights.some((i) => i.message.includes('أكثر شيء صرفت عليه هذا الشهر هو مأكولات ومشروبات'))).toBe(
      true
    );
  });
});
