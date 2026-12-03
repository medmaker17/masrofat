import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { verifySameOrigin } from '@/lib/auth/csrf';
import { requireUser } from '@/lib/auth/session';
import {
  getBudgetsWithStats,
  getDb,
  getOutingsWithStats,
  getWalletsWithBalances,
  mapCategory,
  mapRecurringExpense,
  mapTransaction,
  mapUserCategoryRule,
} from '@/lib/db';
import { isValidIsoDate, isValidPositiveAmount, resolveDefaultWalletId } from '@/lib/db/mutations';

const MAX_BACKUP_BODY_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_BACKUP_TRANSACTIONS = 25_000;

function escapeCsvField(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export async function GET(request: NextRequest) {
  const auth = await requireUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { user } = auth;

  const { searchParams } = new URL(request.url);
  const format = searchParams.get('format') === 'csv' ? 'csv' : 'json';

  const db = getDb();

  const categories = (
    db.prepare('SELECT * FROM categories WHERE user_id = ?').all(user.id) as Array<Record<string, unknown>>
  ).map(mapCategory);
  const wallets = getWalletsWithBalances(db, user.id);
  const transactions = (
    db
      .prepare('SELECT * FROM transactions WHERE user_id = ? ORDER BY date DESC, created_at DESC')
      .all(user.id) as Array<Record<string, unknown>>
  ).map(mapTransaction);

  if (format === 'csv') {
    const categoryMap = new Map(categories.map((c) => [c.id, c.name]));
    const walletMap = new Map(wallets.map((w) => [w.id, w.name]));

    const header = ['التاريخ', 'النوع', 'المبلغ', 'الوصف', 'الفئة', 'المحفظة', 'ملاحظات'].join(',');
    const lines = transactions.map((tx) => {
      const typeLabel = tx.type === 'income' ? 'دخل' : tx.type === 'transfer' ? 'تحويل' : 'مصروف';
      return [
        escapeCsvField(tx.date),
        escapeCsvField(typeLabel),
        String(tx.amount),
        escapeCsvField(tx.description),
        escapeCsvField(tx.categoryId ? categoryMap.get(tx.categoryId) || '' : ''),
        escapeCsvField(walletMap.get(tx.walletId) || ''),
        escapeCsvField(tx.notes || ''),
      ].join(',');
    });

    const csv = `\uFEFF${[header, ...lines].join('\r\n')}`;
    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="masrofat-transactions.csv"',
      },
    });
  }

  const budgets = getBudgetsWithStats(db, user.id);
  const outings = getOutingsWithStats(db, user.id);
  const recurringExpenses = (
    db
      .prepare('SELECT * FROM recurring_expenses WHERE user_id = ?')
      .all(user.id) as Array<Record<string, unknown>>
  ).map(mapRecurringExpense);
  const userCategoryRules = (
    db
      .prepare('SELECT * FROM user_category_rules WHERE user_id = ?')
      .all(user.id) as Array<Record<string, unknown>>
  ).map(mapUserCategoryRule);

  const snapshot = {
    version: 1,
    exportedAt: new Date().toISOString(),
    user: { name: user.name, email: user.email, currency: user.currency },
    categories,
    wallets,
    transactions,
    budgets,
    outings,
    recurringExpenses,
    userCategoryRules,
  };

  return new NextResponse(JSON.stringify(snapshot, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': 'attachment; filename="masrofat-backup.json"',
    },
  });
}

export async function POST(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const auth = await requireUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { user } = auth;

  const rawText = await request.text().catch(() => '');
  if (Buffer.byteLength(rawText, 'utf8') > MAX_BACKUP_BODY_BYTES) {
    return NextResponse.json(
      { error: 'حجم النسخة الاحتياطية يتجاوز الحد المسموح به (10 ميغابايت).' },
      { status: 413 }
    );
  }

  let body: Record<string, unknown> | null = null;
  try {
    body = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    body = null;
  }
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'ملف النسخة الاحتياطية غير صالح.' }, { status: 400 });
  }

  if (Array.isArray(body.transactions) && body.transactions.length > MAX_BACKUP_TRANSACTIONS) {
    return NextResponse.json(
      { error: 'عدد المعاملات يتجاوز الحد الأقصى المسموح به (25,000 معاملة).' },
      { status: 413 }
    );
  }

  const db = getDb();
  const now = new Date().toISOString();
  const defaultWalletId = resolveDefaultWalletId(db, user.id);
  let importedTransactions = 0;
  let importedCategories = 0;
  let importedWallets = 0;

  db.exec('BEGIN');
  try {
    if (Array.isArray(body.categories)) {
      const insertCat = db.prepare(`
        INSERT OR IGNORE INTO categories (id, user_id, name, type, icon, color, is_default, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const c of body.categories) {
        if (!c || typeof c.name !== 'string' || !c.name.trim()) continue;
        const id = typeof c.id === 'string' && c.id ? c.id : crypto.randomUUID();
        const type = c.type === 'income' ? 'income' : 'expense';
        const res = insertCat.run(
          id,
          user.id,
          c.name.trim(),
          type,
          typeof c.icon === 'string' ? c.icon : 'tag',
          typeof c.color === 'string' ? c.color : '#6D6875',
          c.isDefault ? 1 : 0,
          typeof c.createdAt === 'string' ? c.createdAt : now
        );
        if (res.changes > 0) importedCategories += 1;
      }
    }

    if (Array.isArray(body.wallets)) {
      const insertWallet = db.prepare(`
        INSERT OR IGNORE INTO wallets (id, user_id, name, type, initial_balance, currency, color, is_default, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
      `);
      for (const w of body.wallets) {
        if (!w || typeof w.name !== 'string' || !w.name.trim()) continue;
        const id = typeof w.id === 'string' && w.id ? w.id : crypto.randomUUID();
        const initialBalance = Number.isFinite(Number(w.initialBalance)) ? Number(w.initialBalance) : 0;
        const res = insertWallet.run(
          id,
          user.id,
          w.name.trim(),
          typeof w.type === 'string' ? w.type : 'cash',
          initialBalance,
          typeof w.currency === 'string' ? w.currency : user.currency,
          typeof w.color === 'string' ? w.color : '#2A9D8F',
          typeof w.createdAt === 'string' ? w.createdAt : now
        );
        if (res.changes > 0) importedWallets += 1;
      }
    }

    if (Array.isArray(body.outings)) {
      const insertOuting = db.prepare(`
        INSERT OR IGNORE INTO outings (id, user_id, name, budget_amount, date, include_in_monthly_budget, status, notes, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const o of body.outings) {
        if (!o || typeof o.name !== 'string' || !o.name.trim()) continue;
        const id = typeof o.id === 'string' && o.id ? o.id : crypto.randomUUID();
        const date = isValidIsoDate(o.date) ? o.date : now.slice(0, 10);
        insertOuting.run(
          id,
          user.id,
          o.name.trim(),
          Number.isFinite(Number(o.budgetAmount)) ? Number(o.budgetAmount) : 0,
          date,
          o.includeInMonthlyBudget === false ? 0 : 1,
          o.status === 'completed' ? 'completed' : 'active',
          o.notes ? String(o.notes) : null,
          now,
          now
        );
      }
    }

    if (Array.isArray(body.transactions)) {
      const insertTx = db.prepare(`
        INSERT OR IGNORE INTO transactions (id, user_id, type, amount, description, category_id, wallet_id, to_wallet_id, outing_id, date, notes, source, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'import', ?, ?)
      `);
      for (const t of body.transactions) {
        if (!t || typeof t !== 'object') continue;
        const amount = Number(t.amount);
        if (!isValidPositiveAmount(amount)) continue;
        const description = typeof t.description === 'string' ? t.description.trim() : '';
        if (!description) continue;
        const date = isValidIsoDate(t.date) ? t.date : now.slice(0, 10);
        const type = t.type === 'income' || t.type === 'transfer' ? t.type : 'expense';
        const walletId =
          typeof t.walletId === 'string' &&
          db.prepare('SELECT id FROM wallets WHERE id = ? AND user_id = ?').get(t.walletId, user.id)
            ? t.walletId
            : defaultWalletId;
        if (!walletId) continue;

        const categoryId =
          typeof t.categoryId === 'string' &&
          db.prepare('SELECT id FROM categories WHERE id = ? AND user_id = ?').get(t.categoryId, user.id)
            ? t.categoryId
            : null;
        const toWalletId =
          type === 'transfer' &&
          typeof t.toWalletId === 'string' &&
          db.prepare('SELECT id FROM wallets WHERE id = ? AND user_id = ?').get(t.toWalletId, user.id)
            ? t.toWalletId
            : null;
        const outingId =
          typeof t.outingId === 'string' &&
          db.prepare('SELECT id FROM outings WHERE id = ? AND user_id = ?').get(t.outingId, user.id)
            ? t.outingId
            : null;

        const id = typeof t.id === 'string' && t.id ? t.id : crypto.randomUUID();
        const res = insertTx.run(
          id,
          user.id,
          type,
          amount,
          description,
          categoryId,
          walletId,
          toWalletId,
          outingId,
          date,
          t.notes ? String(t.notes) : null,
          now,
          now
        );
        if (res.changes > 0) importedTransactions += 1;
      }
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    console.error('Import backup error:', err);
    return NextResponse.json({ error: 'حدث خطأ أثناء استيراد النسخة الاحتياطية.' }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    imported: {
      categories: importedCategories,
      wallets: importedWallets,
      transactions: importedTransactions,
    },
  });
}
