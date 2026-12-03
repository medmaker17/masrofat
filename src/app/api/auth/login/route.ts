import { NextRequest, NextResponse } from 'next/server';
import { getDb, mapUser } from '@/lib/db';
import { createSession, setSessionCookie, verifyPassword } from '@/lib/auth/session';

const DUMMY_PASSWORD_HASH =
  '00112233445566778899aabbccddeeff:' + '0'.repeat(128);
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILS = 10;
const loginFailuresByIp = new Map<string, { count: number; firstFailAt: number }>();

function getIp(request: NextRequest): string {
  return (
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip')?.trim() ||
    'local'
  );
}

export async function POST(request: NextRequest) {
  try {
    const ip = getIp(request);
    const now = Date.now();
    const rec = loginFailuresByIp.get(ip);
    if (rec) {
      if (now - rec.firstFailAt > LOGIN_WINDOW_MS) {
        loginFailuresByIp.delete(ip);
      } else if (rec.count >= LOGIN_MAX_FAILS) {
        return NextResponse.json(
          { error: 'تم تجاوز الحد المسموح لمحاولات الدخول، يرجى الانتظار 15 دقيقة.' },
          { status: 429 }
        );
      }
    }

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

    const valid = row
      ? verifyPassword(password, row.password_hash)
      : (verifyPassword(password, DUMMY_PASSWORD_HASH), false);

    if (!row || !valid) {
      const prev = loginFailuresByIp.get(ip);
      if (!prev || now - prev.firstFailAt > LOGIN_WINDOW_MS) {
        loginFailuresByIp.set(ip, { count: 1, firstFailAt: now });
      } else {
        loginFailuresByIp.set(ip, { count: prev.count + 1, firstFailAt: prev.firstFailAt });
      }
      return NextResponse.json({ error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' }, { status: 401 });
    }

    loginFailuresByIp.delete(ip);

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
