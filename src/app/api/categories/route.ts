import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/session';
import { getDb, mapCategory } from '@/lib/db';

export async function GET() {
  const auth = await requireUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { user } = auth;

  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM categories WHERE user_id = ? ORDER BY is_default DESC, created_at ASC')
    .all(user.id) as Array<Record<string, unknown>>;

  return NextResponse.json({ categories: rows.map(mapCategory) });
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
  const type = body.type === 'income' ? 'income' : body.type === 'expense' ? 'expense' : null;
  const icon = typeof body.icon === 'string' && body.icon.trim() ? body.icon.trim() : 'tag';
  const color = typeof body.color === 'string' && body.color.trim() ? body.color.trim() : '#6D6875';

  if (!name) {
    return NextResponse.json({ error: 'اسم الفئة مطلوب.' }, { status: 400 });
  }
  if (!type) {
    return NextResponse.json({ error: 'نوع الفئة غير صالح.' }, { status: 400 });
  }

  const db = getDb();
  const id = typeof body.id === 'string' && body.id ? body.id : crypto.randomUUID();
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO categories (id, user_id, name, type, icon, color, is_default, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?)
  `).run(id, user.id, name, type, icon, color, now);

  const row = db
    .prepare('SELECT * FROM categories WHERE id = ? AND user_id = ?')
    .get(id, user.id) as Record<string, unknown>;

  return NextResponse.json({ category: mapCategory(row) }, { status: 201 });
}
