import dns from 'node:dns/promises';
import { validateEmailSyntaxAndDomain } from './email-validation';

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('DNS timeout')), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export async function verifyEmailDomainHasMx(
  email: string
): Promise<{ valid: boolean; error?: string }> {
  const syntax = validateEmailSyntaxAndDomain(email);
  if (!syntax.valid) {
    return { valid: false, error: syntax.error };
  }

  if (process.env.SKIP_EMAIL_MX_CHECK === '1') {
    return { valid: true };
  }

  try {
    const mxRecords = await withTimeout(dns.resolveMx(syntax.domain), 3500);
    if (Array.isArray(mxRecords) && mxRecords.length > 0 && mxRecords.some((r) => r.exchange)) {
      return { valid: true };
    }
  } catch {
    // Fall back to RFC 5321 implicit MX (A record)
  }

  try {
    const aRecords = await withTimeout(dns.resolve4(syntax.domain), 2500);
    if (Array.isArray(aRecords) && aRecords.length > 0) {
      return { valid: true };
    }
  } catch {
    // No MX and no A record
  }

  return {
    valid: false,
    error: 'نطاق البريد الإلكتروني غير حقيقي أو لا يستقبل رسائل بريد',
  };
}
