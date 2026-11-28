import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { mapTransaction } from '@/lib/db';
import type { Transaction, TransactionSource, TransactionType } from '@/types';

export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim()) return false;
  // Accept YYYY-MM-DD or full ISO datetime
  if (!/^\d{4}-\d{2}-\d{2}(T.*)?$/.test(value.trim())) return false;
  const parsed = Date.parse(value);
  return !Number.isNaN(parsed);
}

export function isValidPositiveAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export interface CreateTransactionInput {
  id?: string;
  type: TransactionType;
  amount: number;
  description: string;
  categoryId?: string | null;
  walletId?: string | null;
  toWalletId?: string | null;
  outingId?: string | null;
  date?: string;
  notes?: string | null;
  source?: TransactionSource;
}

export function resolveDefaultWalletId(db: DatabaseSync, userId: string): string | null {
  const row = db
    .prepare('SELECT id FROM wallets WHERE user_id = ? ORDER BY is_default DESC, created_at ASC LIMIT 1')
    .get(userId) as { id: string } | undefined;
  return row?.id ?? null;
}

export function validateAndInsertTransaction(
  db: DatabaseSync,
  userId: string,
  input: CreateTransactionInput
): { transaction?: Transaction; error?: string; status?: number } {
  const type = input.type;
  if (type !== 'expense' && type !== 'income' && type !== 'transfer') {
    return { error: 'نوع المعاملة غير صالح.', status: 400 };
  }

  const amount = Number(input.amount);
  if (!isValidPositiveAmount(amount)) {
    return { error: 'المبلغ يجب أن يكون أكبر من 0.', status: 400 };
  }

  const description = typeof input.description === 'string' ? input.description.trim() : '';
  if (!description) {
    return { error: 'وصف المعاملة مطلوب.', status: 400 };
  }

  const date = input.date ? String(input.date).trim() : new Date().toISOString().slice(0, 10);
  if (!isValidIsoDate(date)) {
    return { error: 'تاريخ المعاملة غير صالح.', status: 400 };
  }

  const walletId = input.walletId ? String(input.walletId) : resolveDefaultWalletId(db, userId);
  if (!walletId) {
    return { error: 'لا توجد محفظة صالحة.', status: 400 };
  }

  const walletRow = db
    .prepare('SELECT id FROM wallets WHERE id = ? AND user_id = ?')
    .get(walletId, userId);
  if (!walletRow) {
    return { error: 'المحفظة غير موجودة.', status: 404 };
  }

  let toWalletId: string | null = null;
  if (type === 'transfer') {
    if (!input.toWalletId) {
      return { error: 'المحفظة المستلمة مطلوبة للتحويل.', status: 400 };
    }
    toWalletId = String(input.toWalletId);
    if (toWalletId === walletId) {
      return { error: 'لا يمكن التحويل إلى نفس المحفظة.', status: 400 };
    }
    const toWalletRow = db
      .prepare('SELECT id FROM wallets WHERE id = ? AND user_id = ?')
      .get(toWalletId, userId);
    if (!toWalletRow) {
      return { error: 'المحفظة المستلمة غير موجودة.', status: 404 };
    }
  }

  let categoryId: string | null = input.categoryId ? String(input.categoryId) : null;
  if (type === 'transfer') {
    categoryId = null;
  } else if (categoryId) {
    const catRow = db
      .prepare('SELECT id FROM categories WHERE id = ? AND user_id = ?')
      .get(categoryId, userId);
    if (!catRow) {
      return { error: 'الفئة غير موجودة.', status: 404 };
    }
  }

  let outingId: string | null = input.outingId ? String(input.outingId) : null;
  if (outingId) {
    const outingRow = db
      .prepare('SELECT id FROM outings WHERE id = ? AND user_id = ?')
      .get(outingId, userId);
    if (!outingRow) {
      return { error: 'الخرجة غير موجودة.', status: 404 };
    }
  }

  const id = input.id && typeof input.id === 'string' ? input.id : crypto.randomUUID();
  const now = new Date().toISOString();
  const notes = input.notes ? String(input.notes) : null;
  const source: TransactionSource = input.source ?? 'manual';

  db.prepare(`
    INSERT INTO transactions (
      id, user_id, type, amount, description, category_id, wallet_id, to_wallet_id, outing_id, date, notes, source, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    userId,
    type,
    amount,
    description,
    categoryId,
    walletId,
    toWalletId,
    outingId,
    date,
    notes,
    source,
    now,
    now
  );

  const row = db
    .prepare('SELECT * FROM transactions WHERE id = ? AND user_id = ?')
    .get(id, userId) as Record<string, unknown>;

  return { transaction: mapTransaction(row) };
}
