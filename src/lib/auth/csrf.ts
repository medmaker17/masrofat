import { NextRequest, NextResponse } from 'next/server';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Verifies that state-changing requests with an Origin or Referer header
 * match the request's Host header. Requests without Origin/Referer (e.g. CLI
 * or server-side test clients) are permitted.
 */
export function verifySameOrigin(req: NextRequest): NextResponse | null {
  if (SAFE_METHODS.has(req.method.toUpperCase())) {
    return null;
  }

  const origin = (req.headers.get('origin') || '').trim();
  const referer = (req.headers.get('referer') || '').trim();

  if (!origin && !referer) {
    return null;
  }

  const host = (req.headers.get('host') || '').trim().toLowerCase();
  if (!host) {
    return NextResponse.json({ error: 'طلب غير مصرح به.' }, { status: 403 });
  }

  const candidate = origin || referer;
  try {
    const parsed = new URL(candidate);
    if (parsed.host.toLowerCase() !== host) {
      return NextResponse.json({ error: 'طلب غير مصرح به.' }, { status: 403 });
    }
  } catch {
    return NextResponse.json({ error: 'طلب غير مصرح به.' }, { status: 403 });
  }

  return null;
}
