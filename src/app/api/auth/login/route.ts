import { NextRequest, NextResponse } from 'next/server';
import { getDb, mapUser } from '@/lib/db';
import { createSession, setSessionCookie, verifyPassword } from '@/lib/auth/session';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'بيانات غير صالحة.' }, { status: 400 });
    }

    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !password) {
      return NextResponse.json({ error: 'البريد الإلكتروني وكلمة المرور مطلوبان.' }, { status: 400 });
    }

    const db = getDb();
    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as
      | (Record<string, unknown> & { password_hash: string })
      | undefined;

    if (!row || !verifyPassword(password, row.password_hash)) {
      return NextResponse.json({ error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' }, { status: 401 });
    }

    const user = mapUser(row);
    const { signedToken, expiresAt } = createSession(user.id);

    const response = NextResponse.json({ user });
    setSessionCookie(response, signedToken, expiresAt);
    return response;
  } catch (error) {
    console.error('Login error:', error);
    return NextResponse.json({ error: 'حدث خطأ أثناء تسجيل الدخول.' }, { status: 500 });
  }
}
