import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/session';
import {
  getBudgetsWithStats,
  getDb,
  getOutingsWithStats,
  getWalletsWithBalances,
  mapCategory,
  mapRecurringExpense,
  mapTransaction,
  mapUserCategoryRule,
} from '@/lib/db';
import type { BootstrapData } from '@/types';

export async function GET() {
  const auth = await requireUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { user } = auth;

  const db = getDb();

  const categories = (
    db
      .prepare('SELECT * FROM categories WHERE user_id = ? ORDER BY is_default DESC, created_at ASC')
      .all(user.id) as Array<Record<string, unknown>>
  ).map(mapCategory);

  const wallets = getWalletsWithBalances(db, user.id);

  const transactions = (
    db
      .prepare('SELECT * FROM transactions WHERE user_id = ? ORDER BY date DESC, created_at DESC')
      .all(user.id) as Array<Record<string, unknown>>
  ).map(mapTransaction);

  const budgets = getBudgetsWithStats(db, user.id);
  const outings = getOutingsWithStats(db, user.id);

  const recurringExpenses = (
    db
      .prepare('SELECT * FROM recurring_expenses WHERE user_id = ? ORDER BY next_due_date ASC')
      .all(user.id) as Array<Record<string, unknown>>
  ).map(mapRecurringExpense);

  const userCategoryRules = (
    db
      .prepare(
        `SELECT r.*, c.name AS category_name
         FROM user_category_rules r
         LEFT JOIN categories c ON r.category_id = c.id
         WHERE r.user_id = ?
         ORDER BY r.hit_count DESC, r.updated_at DESC`
      )
      .all(user.id) as Array<Record<string, unknown>>
  ).map(mapUserCategoryRule);

  const data: BootstrapData = {
    user,
    categories,
    wallets,
    transactions,
    budgets,
    outings,
    recurringExpenses,
    userCategoryRules,
  };

  return NextResponse.json(data);
}
