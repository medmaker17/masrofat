import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/session';
import { getDb, mapTransaction } from '@/lib/db';
import { validateAndInsertTransaction, type CreateTransactionInput } from '@/lib/db/mutations';
import type { Transaction } from '@/types';

export async function GET(request: NextRequest) {
  const auth = await requireUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { user } = auth;

  const { searchParams } = new URL(request.url);
  const type = searchParams.get('type');
  const categoryId = searchParams.get('categoryId');
  const walletId = searchParams.get('walletId');
  const outingId = searchParams.get('outingId');
  const month = searchParams.get('month');
  const from = searchParams.get('from');
  const to = searchParams.get('to');
  const search = searchParams.get('search');

  const conditions: string[] = ['user_id = ?'];
  const params: Array<string | number> = [user.id];

  if (type && (type === 'expense' || type === 'income' || type === 'transfer')) {
    conditions.push('type = ?');
    params.push(type);
  }
  if (categoryId) {
    conditions.push('category_id = ?');
    params.push(categoryId);
  }
  if (walletId) {
    conditions.push('(wallet_id = ? OR to_wallet_id = ?)');
    params.push(walletId, walletId);
  }
  if (outingId) {
    conditions.push('outing_id = ?');
    params.push(outingId);
  }
  if (month) {
    conditions.push('substr(date, 1, 7) = ?');
    params.push(month);
  }
  if (from) {
    conditions.push('date >= ?');
    params.push(from);
  }
  if (to) {
    conditions.push('date <= ?');
    params.push(to);
  }
  if (search && search.trim()) {
    conditions.push('(description LIKE ? OR notes LIKE ?)');
    const pattern = `%${search.trim()}%`;
    params.push(pattern, pattern);
  }

  const db = getDb();
  const rows = db
    .prepare(`SELECT * FROM transactions WHERE ${conditions.join(' AND ')} ORDER BY date DESC, created_at DESC`)
    .all(...params) as Array<Record<string, unknown>>;

  return NextResponse.json({ transactions: rows.map(mapTransaction) });
}

export async function POST(request: NextRequest) {
  const auth = await requireUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { user } = auth;

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'بيانات غير صالحة.' }, { status: 400 });
  }

  const items: CreateTransactionInput[] = Array.isArray(body.items)
    ? body.items
    : [body as CreateTransactionInput];

  if (items.length === 0) {
    return NextResponse.json({ error: 'يجب إرسال معاملة واحدة على الأقل.' }, { status: 400 });
  }

  const db = getDb();
  const created: Transaction[] = [];

  db.exec('BEGIN');
  try {
    for (const item of items) {
      const result = validateAndInsertTransaction(db, user.id, item);
      if (result.error || !result.transaction) {
        db.exec('ROLLBACK');
        return NextResponse.json({ error: result.error }, { status: result.status ?? 400 });
      }
      created.push(result.transaction);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    console.error('Create transaction error:', err);
    return NextResponse.json({ error: 'حدث خطأ أثناء حفظ المعاملة.' }, { status: 500 });
  }

  return NextResponse.json(
    {
      transaction: created[0],
      transactions: created,
    },
    { status: 201 }
  );
}
