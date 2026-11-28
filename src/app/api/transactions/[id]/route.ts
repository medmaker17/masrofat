import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/session';
import { getDb, mapTransaction } from '@/lib/db';
import { isValidIsoDate, isValidPositiveAmount } from '@/lib/db/mutations';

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
    .prepare('SELECT * FROM transactions WHERE id = ? AND user_id = ?')
    .get(id, user.id) as Record<string, unknown> | undefined;

  if (!existingRow) {
    return NextResponse.json({ error: 'المعاملة غير موجودة.' }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'بيانات غير صالحة.' }, { status: 400 });
  }

  const existing = mapTransaction(existingRow);
  const type = body.type !== undefined ? body.type : existing.type;
  if (type !== 'expense' && type !== 'income' && type !== 'transfer') {
    return NextResponse.json({ error: 'نوع المعاملة غير صالح.' }, { status: 400 });
  }

  const amount = body.amount !== undefined ? Number(body.amount) : existing.amount;
  if (!isValidPositiveAmount(amount)) {
    return NextResponse.json({ error: 'المبلغ يجب أن يكون أكبر من 0.' }, { status: 400 });
  }

  const description =
    body.description !== undefined ? String(body.description).trim() : existing.description;
  if (!description) {
    return NextResponse.json({ error: 'وصف المعاملة مطلوب.' }, { status: 400 });
  }

  const date = body.date !== undefined ? String(body.date).trim() : existing.date;
  if (!isValidIsoDate(date)) {
    return NextResponse.json({ error: 'تاريخ المعاملة غير صالح.' }, { status: 400 });
  }

  const walletId = body.walletId !== undefined ? String(body.walletId) : existing.walletId;
  const walletExists = db
    .prepare('SELECT id FROM wallets WHERE id = ? AND user_id = ?')
    .get(walletId, user.id);
  if (!walletExists) {
    return NextResponse.json({ error: 'المحفظة غير موجودة.' }, { status: 404 });
  }

  let toWalletId =
    body.toWalletId !== undefined
      ? body.toWalletId
        ? String(body.toWalletId)
        : null
      : existing.toWalletId;
  if (type !== 'transfer') {
    toWalletId = null;
  } else {
    if (!toWalletId || toWalletId === walletId) {
      return NextResponse.json({ error: 'المحفظة المستلمة غير صالحة.' }, { status: 400 });
    }
    const toExists = db
      .prepare('SELECT id FROM wallets WHERE id = ? AND user_id = ?')
      .get(toWalletId, user.id);
    if (!toExists) {
      return NextResponse.json({ error: 'المحفظة المستلمة غير موجودة.' }, { status: 404 });
    }
  }

  let categoryId =
    body.categoryId !== undefined
      ? body.categoryId
        ? String(body.categoryId)
        : null
      : existing.categoryId;
  if (type === 'transfer') {
    categoryId = null;
  } else if (categoryId) {
    const catExists = db
      .prepare('SELECT id FROM categories WHERE id = ? AND user_id = ?')
      .get(categoryId, user.id);
    if (!catExists) {
      return NextResponse.json({ error: 'الفئة غير موجودة.' }, { status: 404 });
    }
  }

  const outingId =
    body.outingId !== undefined
      ? body.outingId
        ? String(body.outingId)
        : null
      : existing.outingId;
  if (outingId) {
    const outingExists = db
      .prepare('SELECT id FROM outings WHERE id = ? AND user_id = ?')
      .get(outingId, user.id);
    if (!outingExists) {
      return NextResponse.json({ error: 'الخرجة غير موجودة.' }, { status: 404 });
    }
  }

  const notes =
    body.notes !== undefined ? (body.notes ? String(body.notes) : null) : existing.notes;
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE transactions
    SET type = ?, amount = ?, description = ?, category_id = ?, wallet_id = ?, to_wallet_id = ?, outing_id = ?, date = ?, notes = ?, updated_at = ?
    WHERE id = ? AND user_id = ?
  `).run(
    type,
    amount,
    description,
    categoryId,
    walletId,
    toWalletId,
    outingId,
    date,
    notes,
    now,
    id,
    user.id
  );

  const updated = db
    .prepare('SELECT * FROM transactions WHERE id = ? AND user_id = ?')
    .get(id, user.id) as Record<string, unknown>;

  return NextResponse.json({ transaction: mapTransaction(updated) });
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
  const result = db.prepare('DELETE FROM transactions WHERE id = ? AND user_id = ?').run(id, user.id);
  if (result.changes === 0) {
    return NextResponse.json({ error: 'المعاملة غير موجودة.' }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}
