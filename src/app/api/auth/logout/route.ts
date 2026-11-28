import { NextRequest, NextResponse } from 'next/server';
import { clearSessionCookie, deleteSessionByCookie, SESSION_COOKIE_NAME } from '@/lib/auth/session';

export async function POST(request: NextRequest) {
  const cookieValue = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  deleteSessionByCookie(cookieValue);
  const response = NextResponse.json({ ok: true });
  clearSessionCookie(response);
  return response;
}
