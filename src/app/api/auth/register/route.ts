import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getDb, mapUser, seedUserDefaults } from '@/lib/db';
import { createSession, hashPassword, setSessionCookie } from '@/lib/auth/session';
import { verifyEmailDomainHasMx } from '@/lib/auth/email-mx';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'بيانات غير صالحة.' }, { status: 400 });
    }

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const currency = typeof body.currency === 'string' && body.currency.trim() ? body.currency.trim() : 'DZD';

    if (!name || name.length < 2) {
      return NextResponse.json({ error: 'الاسم مطلوب (حرفان على الأقل).' }, { status: 400 });
    }
    if (!email || !email.includes('@')) {
      return NextResponse.json({ error: 'البريد الإلكتروني غير صالح.' }, { status: 400 });
    }
    const mxCheck = await verifyEmailDomainHasMx(email);
    if (!mxCheck.valid) {
      return NextResponse.json(
        { error: mxCheck.error || 'يرجى إدخال بريد إلكتروني حقيقي.' },
        { status: 400 }
      );
    }
    if (password.length < 6) {
      return NextResponse.json({ error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.' }, { status: 400 });
    }

    const db = getDb();
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      return NextResponse.json({ error: 'هذا البريد الإلكتروني مسجل بالفعل.' }, { status: 409 });
    }

    const userId = crypto.randomUUID();
    const now = new Date().toISOString();
    const passwordHash = hashPassword(password);

    db.exec('BEGIN');
    try {
      db.prepare(`
        INSERT INTO users (id, name, email, password_hash, currency, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(userId, name, email, passwordHash, currency, now);

      seedUserDefaults(db, userId);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
    const user = mapUser(userRow);
    const { signedToken, expiresAt } = createSession(user.id);

    const response = NextResponse.json({ user }, { status: 201 });
    setSessionCookie(response, signedToken, expiresAt);
    return response;
  } catch (error) {
    console.error('Register error:', error);
    return NextResponse.json({ error: 'حدث خطأ أثناء إنشاء الحساب.' }, { status: 500 });
  }
}
