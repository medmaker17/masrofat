import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/session';
import { getDb, mapCategory } from '@/lib/db';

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
    .prepare('SELECT * FROM categories WHERE id = ? AND user_id = ?')
    .get(id, user.id) as Record<string, unknown> | undefined;

  if (!existingRow) {
    return NextResponse.json({ error: 'الفئة غير موجودة.' }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'بيانات غير صالحة.' }, { status: 400 });
  }

  const existing = mapCategory(existingRow);
  const name = body.name !== undefined ? String(body.name).trim() : existing.name;
  if (!name) {
    return NextResponse.json({ error: 'اسم الفئة مطلوب.' }, { status: 400 });
  }

  const icon = body.icon !== undefined ? String(body.icon).trim() || existing.icon : existing.icon;
  const color = body.color !== undefined ? String(body.color).trim() || existing.color : existing.color;

  db.prepare('UPDATE categories SET name = ?, icon = ?, color = ? WHERE id = ? AND user_id = ?').run(
    name,
    icon,
    color,
    id,
    user.id
  );

  const updated = db
    .prepare('SELECT * FROM categories WHERE id = ? AND user_id = ?')
    .get(id, user.id) as Record<string, unknown>;

  return NextResponse.json({ category: mapCategory(updated) });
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
  const result = db.prepare('DELETE FROM categories WHERE id = ? AND user_id = ?').run(id, user.id);
  if (result.changes === 0) {
    return NextResponse.json({ error: 'الفئة غير موجودة.' }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}
