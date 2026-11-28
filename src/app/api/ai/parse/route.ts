import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/session';
import { getDb } from '@/lib/db';
import { parseWithLocalAI } from '@/lib/ai/ollama-provider';
import { normalizeArabic } from '@/lib/ai/darija-engine';

export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { user } = auth;

  let body: { text?: string; date?: string; mode?: 'auto' | 'ollama-first' | 'local-only'; model?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'بيانات الطلب غير صالحة' }, { status: 400 });
  }

  const text = typeof body.text === 'string' ? body.text.trim() : '';
  const mode =
    body.mode === 'ollama-first' || body.mode === 'local-only' || body.mode === 'auto'
      ? body.mode
      : 'auto';
  const preferredModel = typeof body.model === 'string' && body.model.trim() ? body.model.trim() : undefined;
  if (!text) {
    return NextResponse.json({ error: 'يرجى إدخال نص المعاملة' }, { status: 400 });
  }

  const defaultDate =
    typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
      ? body.date
      : new Date().toISOString().slice(0, 10);

  const db = getDb();

  // 1. Load user's learned category rules first
  const ruleRows = db
    .prepare(
      `SELECT r.keyword, r.type, c.name AS category_name
       FROM user_category_rules r
       JOIN categories c ON r.category_id = c.id
       WHERE r.user_id = ?
       ORDER BY r.hit_count DESC, r.updated_at DESC`
    )
    .all(user.id) as Array<{ keyword: string; type: 'expense' | 'income'; category_name: string }>;

  const userRules = ruleRows.map((r) => ({
    keyword: r.keyword,
    categoryName: r.category_name,
    type: r.type,
  }));

  // 2. Load user's categories & wallets for ID resolution
  const categoryRows = db
    .prepare('SELECT id, name, type FROM categories WHERE user_id = ?')
    .all(user.id) as Array<{ id: string; name: string; type: 'expense' | 'income' }>;

  const walletRows = db
    .prepare('SELECT id, name, is_default FROM wallets WHERE user_id = ? ORDER BY is_default DESC, created_at ASC')
    .all(user.id) as Array<{ id: string; name: string; is_default: number }>;

  const defaultWallet = walletRows.find((w) => w.is_default === 1) || walletRows[0] || null;

  const findCategoryId = (name: string | null, type: string): string | null => {
    if (!name) return null;
    const normTarget = normalizeArabic(name).toLowerCase();
    const exact = categoryRows.find(
      (c) => normalizeArabic(c.name).toLowerCase() === normTarget && (type === 'transfer' || c.type === type)
    );
    if (exact) return exact.id;
    const partial = categoryRows.find((c) => {
      const normCat = normalizeArabic(c.name).toLowerCase();
      return (
        (type === 'transfer' || c.type === type) &&
        (normCat.includes(normTarget) || normTarget.includes(normCat))
      );
    });
    if (partial) return partial.id;
    const anyType = categoryRows.find((c) => normalizeArabic(c.name).toLowerCase() === normTarget);
    return anyType ? anyType.id : null;
  };

  const findWalletId = (name: string | undefined): string | null => {
    if (!name) return defaultWallet?.id ?? null;
    const normTarget = normalizeArabic(name).toLowerCase();
    const match = walletRows.find((w) => normalizeArabic(w.name).toLowerCase() === normTarget);
    return match ? match.id : defaultWallet?.id ?? null;
  };

  const result = await parseWithLocalAI(text, {
    userRules,
    knownWallets: walletRows.map((w) => w.name),
    knownCategories: categoryRows.map((c) => c.name),
    mode,
    preferredModel,
  });

  const enrichedItems = result.items.map((item) => ({
    ...item,
    categoryId: item.type === 'transfer' ? null : findCategoryId(item.categoryName, item.type),
    walletName: item.walletName || defaultWallet?.name || 'الكاش',
    walletId: item.type === 'transfer' ? findWalletId(item.fromWalletName) : findWalletId(item.walletName),
    fromWalletId: item.type === 'transfer' ? findWalletId(item.fromWalletName) : null,
    toWalletId: item.type === 'transfer' ? findWalletId(item.toWalletName) : null,
    date: defaultDate,
  }));

  return NextResponse.json({
    ...result,
    rawInput: result.rawText,
    items: enrichedItems,
  });
}
