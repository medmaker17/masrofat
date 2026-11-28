import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/session';
import { getBudgetsWithStats, getDb } from '@/lib/db';
import { generateArabicInsights } from '@/lib/ai/insights-engine';

export async function GET(req: NextRequest) {
  const auth = await requireUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { user } = auth;

  const { searchParams } = new URL(req.url);
  const monthParam = searchParams.get('month');
  const month =
    monthParam && /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : new Date().toISOString().slice(0, 7);

  const db = getDb();

  const txRows = db
    .prepare(
      `SELECT t.type, t.amount, t.description, t.date, c.name AS category_name
       FROM transactions t
       LEFT JOIN categories c ON t.category_id = c.id
       LEFT JOIN outings o ON t.outing_id = o.id
       WHERE t.user_id = ?
         AND substr(t.date, 1, 7) = ?
         AND (t.outing_id IS NULL OR COALESCE(o.include_in_monthly_budget, 1) = 1)`
    )
    .all(user.id, month) as Array<{
    type: 'expense' | 'income' | 'transfer';
    amount: number;
    description: string;
    date: string;
    category_name: string | null;
  }>;

  const budgets = getBudgetsWithStats(db, user.id, month);
  const catRows = db
    .prepare('SELECT id, name FROM categories WHERE user_id = ?')
    .all(user.id) as Array<{ id: string; name: string }>;
  const catMap = new Map(catRows.map((c) => [c.id, c.name]));

  const report = generateArabicInsights(
    txRows.map((t) => ({
      type: t.type,
      amount: Number(t.amount),
      description: t.description,
      categoryName: t.category_name || undefined,
      date: t.date,
    })),
    budgets.map((b) => ({
      amount: b.amount,
      categoryName: b.categoryId ? catMap.get(b.categoryId) || null : null,
    })),
    month
  );

  return NextResponse.json(report);
}
