import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { verifySameOrigin } from '@/lib/auth/csrf';
import { requireUser } from '@/lib/auth/session';
import { getDb } from '@/lib/db';
import { validateAndInsertTransaction, type CreateTransactionInput } from '@/lib/db/mutations';
import type { SyncMutation } from '@/types';

interface SyncResultItem {
  clientMutationId: string;
  status: 'applied' | 'duplicate' | 'error';
  entityId?: string;
  error?: string;
}

const MAX_SYNC_MUTATIONS = 500;

export async function POST(request: NextRequest) {
  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const auth = await requireUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { user } = auth;

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'بيانات المزامنة غير صالحة.' }, { status: 400 });
  }

  const mutations: SyncMutation[] = Array.isArray(body.mutations)
    ? body.mutations
    : body.clientMutationId
      ? [body as SyncMutation]
      : [];

  if (mutations.length === 0) {
    return NextResponse.json({ results: [], syncedCount: 0, duplicateCount: 0 });
  }

  if (mutations.length > MAX_SYNC_MUTATIONS) {
    return NextResponse.json(
      { error: 'عدد التعديلات يتجاوز الحد الأقصى المسموح به (500 تعديل).' },
      { status: 413 }
    );
  }

  const db = getDb();
  const results: SyncResultItem[] = [];
  let syncedCount = 0;
  let duplicateCount = 0;

  for (const mutation of mutations) {
    if (!mutation || !mutation.clientMutationId || !mutation.entity || !mutation.action) {
      results.push({
        clientMutationId: mutation?.clientMutationId || 'unknown',
        status: 'error',
        error: 'بنية التعديل غير مكتملة.',
      });
      continue;
    }

    const alreadySynced = db
      .prepare('SELECT entity_id FROM sync_log WHERE user_id = ? AND client_mutation_id = ?')
      .get(user.id, mutation.clientMutationId) as { entity_id: string | null } | undefined;

    if (alreadySynced) {
      duplicateCount += 1;
      results.push({
        clientMutationId: mutation.clientMutationId,
        status: 'duplicate',
        entityId: alreadySynced.entity_id ?? undefined,
      });
      continue;
    }

    const payload = mutation.payload || {};
    const now = new Date().toISOString();

    db.exec('BEGIN');
    try {
      let entityId: string | null = typeof payload.id === 'string' ? payload.id : null;

      if (mutation.entity === 'transaction') {
        if (mutation.action === 'create') {
          const res = validateAndInsertTransaction(db, user.id, {
            ...(payload as unknown as CreateTransactionInput),
            id: entityId ?? undefined,
          });
          if (res.error || !res.transaction) {
            throw new Error(res.error || 'فشل إنشاء المعاملة.');
          }
          entityId = res.transaction.id;
        } else if (mutation.action === 'update' && entityId) {
          const fields: string[] = [];
          const vals: Array<string | number | null> = [];
          if (payload.amount !== undefined) {
            const amt = Number(payload.amount);
            if (!Number.isFinite(amt) || amt <= 0) throw new Error('المبلغ غير صالح.');
            fields.push('amount = ?');
            vals.push(amt);
          }
          if (payload.description !== undefined) {
            fields.push('description = ?');
            vals.push(String(payload.description).trim());
          }
          if (payload.categoryId !== undefined) {
            if (payload.categoryId) {
              const catId = String(payload.categoryId);
              const validCat = db
                .prepare('SELECT id FROM categories WHERE id = ? AND user_id = ?')
                .get(catId, user.id);
              if (!validCat) {
                throw new Error('التصنيف المحدد غير صالح.');
              }
              fields.push('category_id = ?');
              vals.push(catId);
            } else {
              fields.push('category_id = ?');
              vals.push(null);
            }
          }
          if (payload.date !== undefined) {
            fields.push('date = ?');
            vals.push(String(payload.date));
          }
          if (payload.notes !== undefined) {
            fields.push('notes = ?');
            vals.push(payload.notes ? String(payload.notes) : null);
          }
          if (fields.length > 0) {
            fields.push('updated_at = ?');
            vals.push(now, entityId, user.id);
            db.prepare(`UPDATE transactions SET ${fields.join(', ')} WHERE id = ? AND user_id = ?`).run(
              ...vals
            );
          }
        } else if (mutation.action === 'delete' && entityId) {
          db.prepare('DELETE FROM transactions WHERE id = ? AND user_id = ?').run(entityId, user.id);
        }
      } else if (mutation.entity === 'category') {
        if (mutation.action === 'create') {
          entityId = entityId || crypto.randomUUID();
          db.prepare(`
            INSERT OR IGNORE INTO categories (id, user_id, name, type, icon, color, is_default, created_at)
            VALUES (?, ?, ?, ?, ?, ?, 0, ?)
          `).run(
            entityId,
            user.id,
            String(payload.name || 'أخرى'),
            payload.type === 'income' ? 'income' : 'expense',
            String(payload.icon || 'tag'),
            String(payload.color || '#6D6875'),
            now
          );
        } else if (mutation.action === 'update' && entityId) {
          db.prepare('UPDATE categories SET name = COALESCE(?, name) WHERE id = ? AND user_id = ?').run(
            payload.name ? String(payload.name) : null,
            entityId,
            user.id
          );
        } else if (mutation.action === 'delete' && entityId) {
          db.prepare('DELETE FROM categories WHERE id = ? AND user_id = ?').run(entityId, user.id);
        }
      } else if (mutation.entity === 'wallet') {
        if (mutation.action === 'create') {
          entityId = entityId || crypto.randomUUID();
          db.prepare(`
            INSERT OR IGNORE INTO wallets (id, user_id, name, type, initial_balance, currency, color, is_default, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
          `).run(
            entityId,
            user.id,
            String(payload.name || 'محفظة'),
            String(payload.type || 'cash'),
            Number(payload.initialBalance || 0),
            String(payload.currency || user.currency),
            String(payload.color || '#2A9D8F'),
            now
          );
        } else if (mutation.action === 'delete' && entityId) {
          db.prepare('DELETE FROM wallets WHERE id = ? AND user_id = ?').run(entityId, user.id);
        }
      } else if (mutation.entity === 'outing') {
        if (mutation.action === 'create') {
          entityId = entityId || crypto.randomUUID();
          db.prepare(`
            INSERT OR IGNORE INTO outings (id, user_id, name, budget_amount, date, include_in_monthly_budget, status, notes, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)
          `).run(
            entityId,
            user.id,
            String(payload.name || 'خرجة'),
            Number(payload.budgetAmount || 0),
            String(payload.date || now.slice(0, 10)),
            payload.includeInMonthlyBudget === false ? 0 : 1,
            payload.notes ? String(payload.notes) : null,
            now,
            now
          );
        } else if (mutation.action === 'delete' && entityId) {
          db.prepare('DELETE FROM outings WHERE id = ? AND user_id = ?').run(entityId, user.id);
        }
      } else if (mutation.entity === 'budget') {
        if (mutation.action === 'create' || mutation.action === 'update') {
          const month = String(payload.month || now.slice(0, 7));
          const categoryId = payload.categoryId ? String(payload.categoryId) : null;
          const amount = Number(payload.amount || 0);
          const existing = (
            categoryId
              ? db
                  .prepare('SELECT id FROM budgets WHERE user_id = ? AND month = ? AND category_id = ?')
                  .get(user.id, month, categoryId)
              : db
                  .prepare('SELECT id FROM budgets WHERE user_id = ? AND month = ? AND category_id IS NULL')
                  .get(user.id, month)
          ) as { id: string } | undefined;

          if (existing) {
            entityId = existing.id;
            db.prepare('UPDATE budgets SET amount = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(
              amount,
              now,
              entityId,
              user.id
            );
          } else {
            entityId = entityId || crypto.randomUUID();
            db.prepare(`
              INSERT INTO budgets (id, user_id, month, category_id, amount, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?)
            `).run(entityId, user.id, month, categoryId, amount, now, now);
          }
        }
      } else if (mutation.entity === 'recurring') {
        if (mutation.action === 'delete' && entityId) {
          db.prepare('DELETE FROM recurring_expenses WHERE id = ? AND user_id = ?').run(entityId, user.id);
        }
      }

      db.prepare(`
        INSERT INTO sync_log (client_mutation_id, user_id, entity, action, entity_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(mutation.clientMutationId, user.id, mutation.entity, mutation.action, entityId, now);

      db.exec('COMMIT');
      syncedCount += 1;
      results.push({
        clientMutationId: mutation.clientMutationId,
        status: 'applied',
        entityId: entityId ?? undefined,
      });
    } catch (err) {
      db.exec('ROLLBACK');
      results.push({
        clientMutationId: mutation.clientMutationId,
        status: 'error',
        error: err instanceof Error ? err.message : 'خطأ في المزامنة.',
      });
    }
  }

  return NextResponse.json({
    results,
    syncedCount,
    duplicateCount,
  });
}
