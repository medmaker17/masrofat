import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/session';
import { getDb, getWalletsWithBalances } from '@/lib/db';
import type { WalletType } from '@/types';

const VALID_WALLET_TYPES = new Set<WalletType>(['cash', 'ccp', 'bank', 'card', 'other']);

export async function GET() {
  const auth = await requireUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { user } = auth;

  const db = getDb();
  const wallets = getWalletsWithBalances(db, user.id);
  return NextResponse.json({ wallets });
}

export async function POST(request: NextRequest) {
  const auth = await requireUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { user } = auth;

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'بيانات غير صالحة.' }, { status: 400 });
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const type = (typeof body.type === 'string' ? body.type : 'cash') as WalletType;
  const initialBalance = body.initialBalance !== undefined ? Number(body.initialBalance) : 0;
  const currency = typeof body.currency === 'string' && body.currency.trim() ? body.currency.trim() : user.currency;
  const color = typeof body.color === 'string' && body.color.trim() ? body.color.trim() : '#2A9D8F';

  if (!name) {
    return NextResponse.json({ error: 'اسم المحفظة مطلوب.' }, { status: 400 });
  }
  if (!VALID_WALLET_TYPES.has(type)) {
    return NextResponse.json({ error: 'نوع المحفظة غير صالح.' }, { status: 400 });
  }
  if (!Number.isFinite(initialBalance)) {
    return NextResponse.json({ error: 'الرصيد الابتدائي غير صالح.' }, { status: 400 });
  }

  const db = getDb();
  const id = typeof body.id === 'string' && body.id ? body.id : crypto.randomUUID();
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO wallets (id, user_id, name, type, initial_balance, currency, color, is_default, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(id, user.id, name, type, initialBalance, currency, color, now);

  const wallets = getWalletsWithBalances(db, user.id);
  const wallet = wallets.find((w) => w.id === id);

  return NextResponse.json({ wallet }, { status: 201 });
}
