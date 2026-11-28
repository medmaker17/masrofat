import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/session';
import { getDb, getOutingsWithStats, mapOuting, mapTransaction } from '@/lib/db';
import { isValidIsoDate } from '@/lib/db/mutations';

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { user } = auth;
  const { id } = await context.params;

  const db = getDb();
  const outings = getOutingsWithStats(db, user.id);
  const outing = outings.find((o) => o.id === id);
  if (!outing) {
    return NextResponse.json({ error: 'الخرجة غير موجودة.' }, { status: 404 });
  }

  const txRows = db
    .prepare('SELECT * FROM transactions WHERE user_id = ? AND outing_id = ? ORDER BY date DESC, created_at DESC')
    .all(user.id, id) as Array<Record<string, unknown>>;

  return NextResponse.json({
    outing,
    transactions: txRows.map(mapTransaction),
  });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { user } = auth;
  const { id } = await context.params;

  const db = getDb();
  const existingRow = db
    .prepare('SELECT * FROM outings WHERE id = ? AND user_id = ?')
    .get(id, user.id) as Record<string, unknown> | undefined;

  if (!existingRow) {
    return NextResponse.json({ error: 'الخرجة غير موجودة.' }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'بيانات غير صالحة.' }, { status: 400 });
  }

  const existing = mapOuting(existingRow);
  const name = body.name !== undefined ? String(body.name).trim() : existing.name;
  if (!name) {
    return NextResponse.json({ error: 'اسم الخرجة مطلوب.' }, { status: 400 });
  }

  const budgetAmount =
    body.budgetAmount !== undefined ? Number(body.budgetAmount) : existing.budgetAmount;
  if (!Number.isFinite(budgetAmount) || budgetAmount < 0) {
    return NextResponse.json({ error: 'ميزانية الخرجة غير صالحة.' }, { status: 400 });
  }

  const date = body.date !== undefined ? String(body.date).trim() : existing.date;
  if (!isValidIsoDate(date)) {
    return NextResponse.json({ error: 'تاريخ الخرجة غير صالح.' }, { status: 400 });
  }

  const includeInMonthlyBudget =
    body.includeInMonthlyBudget !== undefined
      ? Boolean(body.includeInMonthlyBudget)
      : existing.includeInMonthlyBudget;

  const status = body.status !== undefined ? body.status : existing.status;
  if (status !== 'active' && status !== 'completed') {
    return NextResponse.json({ error: 'حالة الخرجة غير صالحة.' }, { status: 400 });
  }

  const notes =
    body.notes !== undefined ? (body.notes ? String(body.notes) : null) : existing.notes;
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE outings
    SET name = ?, budget_amount = ?, date = ?, include_in_monthly_budget = ?, status = ?, notes = ?, updated_at = ?
    WHERE id = ? AND user_id = ?
  `).run(
    name,
    budgetAmount,
    date,
    includeInMonthlyBudget ? 1 : 0,
    status,
    notes,
    now,
    id,
    user.id
  );

  const outings = getOutingsWithStats(db, user.id);
  const outing = outings.find((o) => o.id === id);
  return NextResponse.json({ outing });
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { user } = auth;
  const { id } = await context.params;

  const db = getDb();
  const result = db.prepare('DELETE FROM outings WHERE id = ? AND user_id = ?').run(id, user.id);
  if (result.changes === 0) {
    return NextResponse.json({ error: 'الخرجة غير موجودة.' }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}
