import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getDb, mapUser, seedUserDefaults } from '@/lib/db';
import { createSession, hashPassword, setSessionCookie } from '@/lib/auth/session';

export async function POST() {
  try {
    const db = getDb();
    const userId = crypto.randomUUID();
    const email = `guest-${crypto.randomBytes(4).toString('hex')}@guest.local`;
    const now = new Date().toISOString();
    const passwordHash = hashPassword(crypto.randomBytes(16).toString('hex'));

    db.exec('BEGIN');
    try {
      db.prepare(`
        INSERT INTO users (id, name, email, password_hash, currency, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(userId, 'ضيف', email, passwordHash, 'DZD', now);

      seedUserDefaults(db, userId);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
    const user = { ...mapUser(userRow), isGuest: true };
    const { signedToken, expiresAt } = createSession(user.id);

    const response = NextResponse.json({ user }, { status: 201 });
    setSessionCookie(response, signedToken, expiresAt);
    return response;
  } catch (error) {
    console.error('Guest login error:', error);
    return NextResponse.json({ error: 'تعذر إنشاء حساب الضيف.' }, { status: 500 });
  }
}
