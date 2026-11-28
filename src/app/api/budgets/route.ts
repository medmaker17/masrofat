import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/session';
import { getBudgetsWithStats, getDb } from '@/lib/db';

async function upsertBudget(request: NextRequest) {
  const auth = await requireUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { user } = auth;

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'بيانات غير صالحة.' }, { status: 400 });
  }

  const month =
    typeof body.month === 'string' && body.month.trim()
      ? body.month.trim()
      : new Date().toISOString().slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json({ error: 'صيغة الشهر غير صالحة (YYYY-MM).' }, { status: 400 });
  }

  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount < 0) {
    return NextResponse.json({ error: 'مبلغ الميزانية غير صالح.' }, { status: 400 });
  }

  const categoryId = body.categoryId ? String(body.categoryId) : null;
  const db = getDb();

  if (categoryId) {
    const cat = db
      .prepare('SELECT id FROM categories WHERE id = ? AND user_id = ?')
      .get(categoryId, user.id);
    if (!cat) {
      return NextResponse.json({ error: 'الفئة غير موجودة.' }, { status: 404 });
    }
  }

  const now = new Date().toISOString();
  const existing = (
    categoryId
      ? db
          .prepare('SELECT id FROM budgets WHERE user_id = ? AND month = ? AND category_id = ?')
          .get(user.id, month, categoryId)
      : db
          .prepare('SELECT id FROM budgets WHERE user_id = ? AND month = ? AND category_id IS NULL')
          .get(user.id, month)
  ) as { id: string } | undefined;

  let budgetId: string;
  if (existing) {
    budgetId = existing.id;
    db.prepare('UPDATE budgets SET amount = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(
      amount,
      now,
      budgetId,
      user.id
    );
  } else {
    budgetId = typeof body.id === 'string' && body.id ? body.id : crypto.randomUUID();
    db.prepare(`
      INSERT INTO budgets (id, user_id, month, category_id, amount, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(budgetId, user.id, month, categoryId, amount, now, now);
  }

  const budgets = getBudgetsWithStats(db, user.id, month);
  const budget = budgets.find((b) => b.id === budgetId);
  return NextResponse.json({ budget, budgets });
}

export async function GET(request: NextRequest) {
  const auth = await requireUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { user } = auth;

  const { searchParams } = new URL(request.url);
  const month = searchParams.get('month') || undefined;

  const db = getDb();
  const budgets = getBudgetsWithStats(db, user.id, month);
  return NextResponse.json({ budgets });
}

export async function POST(request: NextRequest) {
  return upsertBudget(request);
}

export async function PUT(request: NextRequest) {
  return upsertBudget(request);
}

export async function DELETE(request: NextRequest) {
  const auth = await requireUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { user } = auth;

  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id');
  if (!id) {
    return NextResponse.json({ error: 'معرف الميزانية مطلوب.' }, { status: 400 });
  }

  const db = getDb();
  const result = db.prepare('DELETE FROM budgets WHERE id = ? AND user_id = ?').run(id, user.id);
  if (result.changes === 0) {
    return NextResponse.json({ error: 'الميزانية غير موجودة.' }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}
