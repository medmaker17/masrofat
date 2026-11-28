import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/session';
import { getDb, mapRecurringExpense } from '@/lib/db';
import { isValidIsoDate, isValidPositiveAmount } from '@/lib/db/mutations';
import type { RecurringFrequency } from '@/types';

const VALID_FREQUENCIES = new Set<RecurringFrequency>(['daily', 'weekly', 'monthly', 'yearly']);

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
    .prepare('SELECT * FROM recurring_expenses WHERE id = ? AND user_id = ?')
    .get(id, user.id) as Record<string, unknown> | undefined;

  if (!existingRow) {
    return NextResponse.json({ error: 'المصروف المتكرر غير موجود.' }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'بيانات غير صالحة.' }, { status: 400 });
  }

  const existing = mapRecurringExpense(existingRow);
  const name = body.name !== undefined ? String(body.name).trim() : existing.name;
  if (!name) {
    return NextResponse.json({ error: 'الاسم مطلوب.' }, { status: 400 });
  }

  const amount = body.amount !== undefined ? Number(body.amount) : existing.amount;
  if (!isValidPositiveAmount(amount)) {
    return NextResponse.json({ error: 'المبلغ يجب أن يكون أكبر من 0.' }, { status: 400 });
  }

  const type = body.type !== undefined ? (body.type === 'income' ? 'income' : 'expense') : existing.type;
  const frequency = (body.frequency !== undefined ? String(body.frequency) : existing.frequency) as RecurringFrequency;
  if (!VALID_FREQUENCIES.has(frequency)) {
    return NextResponse.json({ error: 'التكرار غير صالح.' }, { status: 400 });
  }

  const nextDueDate = body.nextDueDate !== undefined ? String(body.nextDueDate).trim() : existing.nextDueDate;
  if (!isValidIsoDate(nextDueDate)) {
    return NextResponse.json({ error: 'تاريخ الاستحقاق غير صالح.' }, { status: 400 });
  }

  const walletId = body.walletId !== undefined ? String(body.walletId) : existing.walletId;
  const walletExists = db
    .prepare('SELECT id FROM wallets WHERE id = ? AND user_id = ?')
    .get(walletId, user.id);
  if (!walletExists) {
    return NextResponse.json({ error: 'المحفظة غير موجودة.' }, { status: 404 });
  }

  const categoryId =
    body.categoryId !== undefined
      ? body.categoryId
        ? String(body.categoryId)
        : null
      : existing.categoryId;
  const isActive = body.isActive !== undefined ? Boolean(body.isActive) : existing.isActive;
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE recurring_expenses
    SET name = ?, amount = ?, type = ?, category_id = ?, wallet_id = ?, frequency = ?, next_due_date = ?, is_active = ?, updated_at = ?
    WHERE id = ? AND user_id = ?
  `).run(
    name,
    amount,
    type,
    categoryId,
    walletId,
    frequency,
    nextDueDate.slice(0, 10),
    isActive ? 1 : 0,
    now,
    id,
    user.id
  );

  const updated = db
    .prepare('SELECT * FROM recurring_expenses WHERE id = ? AND user_id = ?')
    .get(id, user.id) as Record<string, unknown>;

  return NextResponse.json({ recurringExpense: mapRecurringExpense(updated) });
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
  const result = db
    .prepare('DELETE FROM recurring_expenses WHERE id = ? AND user_id = ?')
    .run(id, user.id);

  if (result.changes === 0) {
    return NextResponse.json({ error: 'المصروف المتكرر غير موجود.' }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}
