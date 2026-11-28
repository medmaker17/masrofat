import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/session';
import { getDb, mapRecurringExpense } from '@/lib/db';
import { isValidIsoDate, isValidPositiveAmount, resolveDefaultWalletId, validateAndInsertTransaction } from '@/lib/db/mutations';
import type { RecurringFrequency, Transaction } from '@/types';

const VALID_FREQUENCIES = new Set<RecurringFrequency>(['daily', 'weekly', 'monthly', 'yearly']);

function advanceDate(dateStr: string, frequency: RecurringFrequency): string {
  const date = new Date(`${dateStr.slice(0, 10)}T00:00:00.000Z`);
  if (frequency === 'daily') date.setUTCDate(date.getUTCDate() + 1);
  else if (frequency === 'weekly') date.setUTCDate(date.getUTCDate() + 7);
  else if (frequency === 'monthly') date.setUTCMonth(date.getUTCMonth() + 1);
  else if (frequency === 'yearly') date.setUTCFullYear(date.getUTCFullYear() + 1);
  return date.toISOString().slice(0, 10);
}

export async function GET() {
  const auth = await requireUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { user } = auth;

  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM recurring_expenses WHERE user_id = ? ORDER BY next_due_date ASC')
    .all(user.id) as Array<Record<string, unknown>>;

  return NextResponse.json({ recurringExpenses: rows.map(mapRecurringExpense) });
}

export async function POST(request: NextRequest) {
  const auth = await requireUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { user } = auth;

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'بيانات غير صالحة.' }, { status: 400 });
  }

  const db = getDb();

  if (body.action === 'process') {
    const today = new Date().toISOString().slice(0, 10);
    const dueRows = db
      .prepare(
        `SELECT * FROM recurring_expenses
         WHERE user_id = ? AND is_active = 1 AND next_due_date <= ?`
      )
      .all(user.id, today) as Array<Record<string, unknown>>;

    const createdTransactions: Transaction[] = [];
    const now = new Date().toISOString();

    db.exec('BEGIN');
    try {
      for (const row of dueRows) {
        const rec = mapRecurringExpense(row);
        let due = rec.nextDueDate.slice(0, 10);
        let safety = 0;

        while (due <= today && safety < 24) {
          const inserted = validateAndInsertTransaction(db, user.id, {
            type: rec.type,
            amount: rec.amount,
            description: rec.name,
            categoryId: rec.categoryId,
            walletId: rec.walletId,
            date: due,
            source: 'recurring',
          });
          if (inserted.transaction) {
            createdTransactions.push(inserted.transaction);
          }
          due = advanceDate(due, rec.frequency);
          safety += 1;
        }

        db.prepare(
          `UPDATE recurring_expenses
           SET next_due_date = ?, last_processed_at = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`
        ).run(due, now, now, rec.id, user.id);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      console.error('Process recurring error:', err);
      return NextResponse.json({ error: 'حدث خطأ أثناء معالجة المصاريف المتكررة.' }, { status: 500 });
    }

    const updatedRows = db
      .prepare('SELECT * FROM recurring_expenses WHERE user_id = ? ORDER BY next_due_date ASC')
      .all(user.id) as Array<Record<string, unknown>>;

    return NextResponse.json({
      processedCount: createdTransactions.length,
      createdTransactions,
      recurringExpenses: updatedRows.map(mapRecurringExpense),
    });
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const amount = Number(body.amount);
  const type = body.type === 'income' ? 'income' : 'expense';
  const frequency = (typeof body.frequency === 'string' ? body.frequency : 'monthly') as RecurringFrequency;
  const nextDueDate = body.nextDueDate ? String(body.nextDueDate).trim() : new Date().toISOString().slice(0, 10);
  const walletId = body.walletId ? String(body.walletId) : resolveDefaultWalletId(db, user.id);
  const categoryId = body.categoryId ? String(body.categoryId) : null;
  const isActive = body.isActive !== undefined ? Boolean(body.isActive) : true;

  if (!name) {
    return NextResponse.json({ error: 'اسم المصروف المتكرر مطلوب.' }, { status: 400 });
  }
  if (!isValidPositiveAmount(amount)) {
    return NextResponse.json({ error: 'المبلغ يجب أن يكون أكبر من 0.' }, { status: 400 });
  }
  if (!VALID_FREQUENCIES.has(frequency)) {
    return NextResponse.json({ error: 'التكرار غير صالح.' }, { status: 400 });
  }
  if (!isValidIsoDate(nextDueDate)) {
    return NextResponse.json({ error: 'تاريخ الاستحقاق غير صالح.' }, { status: 400 });
  }
  if (!walletId) {
    return NextResponse.json({ error: 'المحفظة مطلوبة.' }, { status: 400 });
  }

  const walletExists = db
    .prepare('SELECT id FROM wallets WHERE id = ? AND user_id = ?')
    .get(walletId, user.id);
  if (!walletExists) {
    return NextResponse.json({ error: 'المحفظة غير موجودة.' }, { status: 404 });
  }

  if (categoryId) {
    const catExists = db
      .prepare('SELECT id FROM categories WHERE id = ? AND user_id = ?')
      .get(categoryId, user.id);
    if (!catExists) {
      return NextResponse.json({ error: 'الفئة غير موجودة.' }, { status: 404 });
    }
  }

  const id = typeof body.id === 'string' && body.id ? body.id : crypto.randomUUID();
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO recurring_expenses (id, user_id, name, amount, type, category_id, wallet_id, frequency, next_due_date, is_active, last_processed_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
  `).run(
    id,
    user.id,
    name,
    amount,
    type,
    categoryId,
    walletId,
    frequency,
    nextDueDate.slice(0, 10),
    isActive ? 1 : 0,
    now,
    now
  );

  const row = db
    .prepare('SELECT * FROM recurring_expenses WHERE id = ? AND user_id = ?')
    .get(id, user.id) as Record<string, unknown>;

  return NextResponse.json({ recurringExpense: mapRecurringExpense(row) }, { status: 201 });
}
