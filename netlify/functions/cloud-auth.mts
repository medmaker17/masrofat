import crypto from 'node:crypto';
import type { Config } from '@netlify/functions';
import { verifyEmailDomainHasMx } from '../../src/lib/auth/email-mx';
import {
  checkCloudRateLimit,
  clearCloudRateLimit,
  getClientIp,
  getSyncStore,
  handleOptions,
  jsonResponse,
  recordCloudRateLimit,
  sha256Hex,
} from '../lib/cloud.mts';

export const config: Config = {
  path: '/cloud/auth',
};

const SITE_URL = (process.env.URL || 'https://masrofat-dz.netlify.app').replace(/\/+$/, '');

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return handleOptions(req);
  if (req.method !== 'POST') {
    return jsonResponse(req, { error: 'Method not allowed' }, 405);
  }

  let body: {
    action?: string;
    name?: string;
    email?: string;
    password?: string;
    deviceLabel?: string;
  } = {};

  try {
    body = (await req.json()) as typeof body;
  } catch {
    return jsonResponse(req, { error: 'بيانات الطلب غير صالحة.' }, 400);
  }

  const email = (body.email || '').trim().toLowerCase();
  const password = body.password || '';
  const name = (body.name || '').trim();
  const ip = getClientIp(req);
  const windowMs = 15 * 60 * 1000;

  if (body.action === 'signup') {
    const rate = await checkCloudRateLimit('auth-signup', ip, 5, windowMs);
    if (rate.blocked) {
      return jsonResponse(req, { error: 'تم تجاوز الحد المسموح به، حاول بعد قليل' }, 429);
    }
    await recordCloudRateLimit('auth-signup', ip, windowMs);

    if (name.length < 2) {
      return jsonResponse(req, { error: 'الاسم مطلوب (حرفان على الأقل).' }, 400);
    }
    if (password.length < 6) {
      return jsonResponse(req, { error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.' }, 400);
    }

    const emailCheck = await verifyEmailDomainHasMx(email);
    if (!emailCheck.valid) {
      return jsonResponse(req, { error: emailCheck.error }, 400);
    }

    const res = await fetch(`${SITE_URL}/.netlify/identity/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password,
        data: { full_name: name },
      }),
    });

    const data = (await res.json().catch(() => ({}))) as { msg?: string; error_description?: string };
    if (!res.ok) {
      const msg = (data.msg || data.error_description || '').toLowerCase();
      if (res.status === 400 && (msg.includes('already') || msg.includes('registered') || msg.includes('exists'))) {
        return jsonResponse(req, { error: 'هذا البريد الإلكتروني مسجل بالفعل' }, 409);
      }
      return jsonResponse(
        req,
        { error: data.msg || data.error_description || 'تعذر إنشاء الحساب السحابي' },
        res.status >= 400 ? res.status : 400
      );
    }

    return jsonResponse(
      req,
      {
        ok: true,
        needsConfirmation: true,
        email,
      },
      201
    );
  }

  if (body.action === 'login') {
    const rate = await checkCloudRateLimit('auth-login', ip, 10, windowMs);
    if (rate.blocked) {
      return jsonResponse(req, { error: 'تم تجاوز الحد المسموح به، حاول بعد قليل' }, 429);
    }

    if (!email || !password) {
      return jsonResponse(req, { error: 'البريد الإلكتروني وكلمة المرور مطلوبان' }, 400);
    }

    const form = new URLSearchParams({
      grant_type: 'password',
      username: email,
      password,
    });

    const tokenRes = await fetch(`${SITE_URL}/.netlify/identity/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });

    const tokenData = (await tokenRes.json().catch(() => ({}))) as {
      access_token?: string;
      error_description?: string;
      msg?: string;
    };

    if (!tokenRes.ok || !tokenData.access_token) {
      await recordCloudRateLimit('auth-login', ip, windowMs);
      const errMsg = (tokenData.error_description || tokenData.msg || '').toLowerCase();
      if (errMsg.includes('not confirmed') || errMsg.includes('confirm')) {
        return jsonResponse(
          req,
          {
            error: 'يرجى تأكيد بريدك الإلكتروني أولاً عبر رابط التفعيل المرسل إلى صندوق الوارد',
            needsConfirmation: true,
          },
          403
        );
      }
      return jsonResponse(req, { error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة' }, 401);
    }

    await clearCloudRateLimit('auth-login', ip);

    const userRes = await fetch(`${SITE_URL}/.netlify/identity/user`, {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    if (!userRes.ok) {
      return jsonResponse(req, { error: 'تعذر قراءة بيانات الحساب السحابي' }, 502);
    }
    const idUser = (await userRes.json()) as {
      id?: string;
      email?: string;
      user_metadata?: { full_name?: string; name?: string };
    };
    if (!idUser.id || !idUser.email) {
      return jsonResponse(req, { error: 'بيانات الحساب غير مكتملة' }, 502);
    }

    const displayName =
      idUser.user_metadata?.full_name ||
      idUser.user_metadata?.name ||
      idUser.email.split('@')[0] ||
      'مستخدم';

    const owner = `acct-${idUser.id}`;
    const deviceToken = `mdt_${crypto.randomBytes(24).toString('hex')}`;
    const tokenHash = sha256Hex(deviceToken);
    const createdAt = new Date().toISOString();
    const label = (body.deviceLabel || 'جهاز مصروفات').trim().slice(0, 60);

    const store = getSyncStore();
    await store.setJSON(`devices/${tokenHash}`, {
      owner,
      email: idUser.email,
      name: displayName,
      label,
      createdAt,
    });
    await store.setJSON(`ownerdev/${owner}/${tokenHash}`, {
      id: tokenHash,
      label,
      createdAt,
    });

    return jsonResponse(req, {
      ok: true,
      user: {
        id: idUser.id,
        email: idUser.email,
        name: displayName,
      },
      deviceToken,
    });
  }

  return jsonResponse(req, { error: 'إجراء غير معروف' }, 400);
}
