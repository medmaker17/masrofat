import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth/session';
import { getDb, getOutingsWithStats } from '@/lib/db';
import { isValidIsoDate } from '@/lib/db/mutations';

export async function GET() {
  const auth = await requireUser();
  if (auth.errorResponse) return auth.errorResponse;
  const { user } = auth;

  const db = getDb();
  const outings = getOutingsWithStats(db, user.id);
  return NextResponse.json({ outings });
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
  const budgetAmount = body.budgetAmount !== undefined ? Number(body.budgetAmount) : 0;
  const date = body.date ? String(body.date).trim() : new Date().toISOString().slice(0, 10);
  const includeInMonthlyBudget =
    body.includeInMonthlyBudget !== undefined ? Boolean(body.includeInMonthlyBudget) : true;
  const notes = body.notes ? String(body.notes) : null;

  if (!name) {
    return NextResponse.json({ error: 'اسم الخرجة مطلوب.' }, { status: 400 });
  }
  if (!Number.isFinite(budgetAmount) || budgetAmount < 0) {
    return NextResponse.json({ error: 'ميزانية الخرجة غير صالحة.' }, { status: 400 });
  }
  if (!isValidIsoDate(date)) {
    return NextResponse.json({ error: 'تاريخ الخرجة غير صالح.' }, { status: 400 });
  }

  const db = getDb();
  const id = typeof body.id === 'string' && body.id ? body.id : crypto.randomUUID();
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO outings (id, user_id, name, budget_amount, date, include_in_monthly_budget, status, notes, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)
  `).run(id, user.id, name, budgetAmount, date, includeInMonthlyBudget ? 1 : 0, notes, now, now);

  const outings = getOutingsWithStats(db, user.id);
  const outing = outings.find((o) => o.id === id);
  return NextResponse.json({ outing }, { status: 201 });
}
