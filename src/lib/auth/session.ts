import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { getDb, mapUser } from '@/lib/db';
import type { User } from '@/types';

export const SESSION_COOKIE_NAME = 'masrofat_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

let ephemeralProcessSecret: string | null = null;

function getSessionSecret(): string {
  const configured = (process.env.SESSION_SECRET || '').trim();
  if (configured) return configured;
  if (!ephemeralProcessSecret) {
    ephemeralProcessSecret = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralProcessSecret;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function signSessionId(sessionId: string): string {
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(sessionId).digest('hex');
  return `${sessionId}.${sig}`;
}

function verifySignedSessionId(cookieValue: string): string | null {
  const dotIdx = cookieValue.lastIndexOf('.');
  if (dotIdx <= 0) return null;
  const sessionId = cookieValue.slice(0, dotIdx);
  const sig = cookieValue.slice(dotIdx + 1);
  const expected = crypto.createHmac('sha256', getSessionSecret()).update(sessionId).digest('hex');
  const sigBuf = Buffer.from(sig, 'hex');
  const expBuf = Buffer.from(expected, 'hex');
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  return sessionId;
}

export function createSession(userId: string): { sessionId: string; signedToken: string; expiresAt: string } {
  const db = getDb();
  const sessionId = crypto.randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();

  db.prepare(`
    INSERT INTO sessions (id, user_id, expires_at, created_at)
    VALUES (?, ?, ?, ?)
  `).run(sessionId, userId, expiresAt, now.toISOString());

  return {
    sessionId,
    signedToken: signSessionId(sessionId),
    expiresAt,
  };
}

export function deleteSessionByCookie(cookieValue: string | undefined): void {
  if (!cookieValue) return;
  const sessionId = verifySignedSessionId(cookieValue);
  if (!sessionId) return;
  const db = getDb();
  db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
}

export function setSessionCookie(response: NextResponse, signedToken: string, expiresAt: string): void {
  response.cookies.set(SESSION_COOKIE_NAME, signedToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    expires: new Date(expiresAt),
  });
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
}

export async function getSessionUser(): Promise<User | null> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!raw) return null;

  const sessionId = verifySignedSessionId(raw);
  if (!sessionId) return null;

  const db = getDb();
  const row = db
    .prepare(
      `SELECT u.*
       FROM sessions s
       JOIN users u ON s.user_id = u.id
       WHERE s.id = ? AND s.expires_at > ?`
    )
    .get(sessionId, new Date().toISOString()) as Record<string, unknown> | undefined;

  if (!row) return null;
  return mapUser(row);
}

export async function requireUser(): Promise<
  { user: User; errorResponse?: never } | { user?: never; errorResponse: NextResponse }
> {
  const user = await getSessionUser();
  if (!user) {
    return {
      errorResponse: NextResponse.json({ error: 'غير مصرح. يرجى تسجيل الدخول.' }, { status: 401 }),
    };
  }
  return { user };
}
