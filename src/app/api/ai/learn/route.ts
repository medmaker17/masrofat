import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/session';
import { getDb, mapUserCategoryRule } from '@/lib/db';
import { normalizeArabic } from '@/lib/ai/darija-engine';

export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { user } = auth;

  let body: {
    keyword?: string;
    categoryId?: string;
    categoryName?: string;
    type?: 'expense' | 'income';
  };

  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'بيانات الطلب غير صالحة' }, { status: 400 });
  }

  const keyword = typeof body.keyword === 'string' ? body.keyword.trim() : '';
  if (!keyword) {
    return NextResponse.json({ error: 'الكلمة المفتاحية مطلوبة' }, { status: 400 });
  }

  const db = getDb();
  let categoryRow: { id: string; name: string; type: 'expense' | 'income' } | undefined;

  if (body.categoryId) {
    categoryRow = db
      .prepare('SELECT id, name, type FROM categories WHERE id = ? AND user_id = ?')
      .get(body.categoryId, user.id) as { id: string; name: string; type: 'expense' | 'income' } | undefined;
  } else if (body.categoryName) {
    const allCats = db
      .prepare('SELECT id, name, type FROM categories WHERE user_id = ?')
      .all(user.id) as Array<{ id: string; name: string; type: 'expense' | 'income' }>;
    const normName = normalizeArabic(body.categoryName).toLowerCase();
    categoryRow = allCats.find((c) => normalizeArabic(c.name).toLowerCase() === normName);
  }

  if (!categoryRow) {
    return NextResponse.json({ error: 'التصنيف غير موجود' }, { status: 404 });
  }

  const ruleType: 'expense' | 'income' = body.type === 'income' || body.type === 'expense' ? body.type : categoryRow.type;
  const now = new Date().toISOString();
  const id = crypto.randomUUID();

  db.prepare(
    `INSERT INTO user_category_rules (id, user_id, keyword, category_id, type, hit_count, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?)
     ON CONFLICT(user_id, keyword, type)
     DO UPDATE SET
       category_id = excluded.category_id,
       hit_count = user_category_rules.hit_count + 1,
       updated_at = excluded.updated_at`
  ).run(id, user.id, keyword, categoryRow.id, ruleType, now, now);

  const saved = db
    .prepare(
      `SELECT r.*, c.name AS category_name
       FROM user_category_rules r
       JOIN categories c ON r.category_id = c.id
       WHERE r.user_id = ? AND r.keyword = ? AND r.type = ?`
    )
    .get(user.id, keyword, ruleType) as Record<string, unknown>;

  return NextResponse.json({ rule: mapUserCategoryRule(saved) });
}
