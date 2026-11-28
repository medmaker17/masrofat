import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/session';
import {
  getBudgetsWithStats,
  getDb,
  getOutingsWithStats,
  getWalletsWithBalances,
} from '@/lib/db';
import {
  chatWithFinancialAI,
  type AIMode,
  type FinancialChatContext,
} from '@/lib/ai/ollama-provider';

export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { user } = auth;

  const body = (await req.json().catch(() => null)) as {
    question?: string;
    month?: string;
    model?: string;
    mode?: AIMode;
  } | null;

  const question = typeof body?.question === 'string' ? body.question.trim() : '';
  if (!question) {
    return NextResponse.json({ error: 'يرجى كتابة سؤالك أولاً' }, { status: 400 });
  }

  const month =
    typeof body?.month === 'string' && /^\d{4}-\d{2}$/.test(body.month)
      ? body.month
      : new Date().toISOString().slice(0, 7);

  const db = getDb();
  const wallets = getWalletsWithBalances(db, user.id);
  const totalBalance = wallets.reduce((s, w) => s + Number(w.computedBalance ?? w.initialBalance), 0);

  const monthTxs = db
    .prepare(
      `SELECT t.type, t.amount, t.description, t.date, COALESCE(c.name, 'أخرى') AS category_name
       FROM transactions t
       LEFT JOIN categories c ON t.category_id = c.id
       WHERE t.user_id = ? AND t.date LIKE ?
       ORDER BY t.date DESC, t.created_at DESC`
    )
    .all(user.id, `${month}%`) as Array<{
    type: string;
    amount: number;
    description: string;
    date: string;
    category_name: string;
  }>;

  let monthlyIncome = 0;
  let monthlyExpense = 0;
  const catTotals = new Map<string, number>();

  for (const tx of monthTxs) {
    if (tx.type === 'income') {
      monthlyIncome += Number(tx.amount);
    } else if (tx.type === 'expense') {
      monthlyExpense += Number(tx.amount);
      catTotals.set(tx.category_name, (catTotals.get(tx.category_name) || 0) + Number(tx.amount));
    }
  }

  const topCategories = Array.from(catTotals.entries())
    .map(([name, amount]) => ({ name, amount }))
    .sort((a, b) => b.amount - a.amount);

  const budgetsRaw = getBudgetsWithStats(db, user.id, month);
  const categories = db
    .prepare('SELECT id, name FROM categories WHERE user_id = ?')
    .all(user.id) as Array<{ id: string; name: string }>;
  const catNameById = new Map(categories.map((c) => [c.id, c.name]));

  const budgets = budgetsRaw.map((b) => ({
    categoryName: b.categoryId ? catNameById.get(b.categoryId) || 'تصنيف' : 'الميزانية العامة للشهر',
    limit: b.amount,
    spent: b.spent ?? 0,
  }));

  const outings = getOutingsWithStats(db, user.id)
    .filter((o) => o.status === 'active')
    .map((o) => ({
      name: o.name,
      budget: o.budgetAmount,
      spent: o.spent ?? 0,
    }));

  const context: FinancialChatContext = {
    totalBalance,
    month,
    monthlyIncome,
    monthlyExpense,
    topCategories,
    budgets,
    activeOutings: outings,
    recentTransactions: monthTxs.slice(0, 15).map((tx) => ({
      date: tx.date,
      type: tx.type,
      amount: Number(tx.amount),
      description: tx.description,
      categoryName: tx.category_name,
    })),
  };

  const result = await chatWithFinancialAI(question, context, {
    preferredModel: typeof body?.model === 'string' ? body.model : undefined,
    mode: body?.mode || 'auto',
  });

  return NextResponse.json(result);
}
