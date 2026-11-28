import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/session';
import { getDb, getWalletsWithBalances, mapWallet } from '@/lib/db';
import type { WalletType } from '@/types';

const VALID_WALLET_TYPES = new Set<WalletType>(['cash', 'ccp', 'bank', 'card', 'other']);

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
    .prepare('SELECT * FROM wallets WHERE id = ? AND user_id = ?')
    .get(id, user.id) as Record<string, unknown> | undefined;

  if (!existingRow) {
    return NextResponse.json({ error: 'المحفظة غير موجودة.' }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'بيانات غير صالحة.' }, { status: 400 });
  }

  const existing = mapWallet(existingRow);
  const name = body.name !== undefined ? String(body.name).trim() : existing.name;
  if (!name) {
    return NextResponse.json({ error: 'اسم المحفظة مطلوب.' }, { status: 400 });
  }

  const type = (body.type !== undefined ? String(body.type) : existing.type) as WalletType;
  if (!VALID_WALLET_TYPES.has(type)) {
    return NextResponse.json({ error: 'نوع المحفظة غير صالح.' }, { status: 400 });
  }

  const initialBalance =
    body.initialBalance !== undefined ? Number(body.initialBalance) : existing.initialBalance;
  if (!Number.isFinite(initialBalance)) {
    return NextResponse.json({ error: 'الرصيد الابتدائي غير صالح.' }, { status: 400 });
  }

  const color = body.color !== undefined ? String(body.color).trim() || existing.color : existing.color;
  const isDefault = body.isDefault !== undefined ? Boolean(body.isDefault) : existing.isDefault;

  db.exec('BEGIN');
  try {
    if (isDefault) {
      db.prepare('UPDATE wallets SET is_default = 0 WHERE user_id = ?').run(user.id);
    }
    db.prepare(
      'UPDATE wallets SET name = ?, type = ?, initial_balance = ?, color = ?, is_default = ? WHERE id = ? AND user_id = ?'
    ).run(name, type, initialBalance, color, isDefault ? 1 : 0, id, user.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const wallets = getWalletsWithBalances(db, user.id);
  const wallet = wallets.find((w) => w.id === id);
  return NextResponse.json({ wallet });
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
  const countRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM wallets WHERE user_id = ?')
    .get(user.id) as { cnt: number };
  if (countRow.cnt <= 1) {
    return NextResponse.json({ error: 'لا يمكن حذف المحفظة الوحيدة.' }, { status: 400 });
  }

  const result = db.prepare('DELETE FROM wallets WHERE id = ? AND user_id = ?').run(id, user.id);
  if (result.changes === 0) {
    return NextResponse.json({ error: 'المحفظة غير موجودة.' }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}
