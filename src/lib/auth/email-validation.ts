export const DISPOSABLE_EMAIL_DOMAINS: ReadonlySet<string> = new Set([
  'mailinator.com',
  'guerrillamail.com',
  'guerrillamail.org',
  'guerrillamail.net',
  'sharklasers.com',
  '10minutemail.com',
  '10minutemail.net',
  'tempmail.com',
  'temp-mail.org',
  'temp-mail.io',
  'yopmail.com',
  'yopmail.fr',
  'yopmail.net',
  'trashmail.com',
  'getnada.com',
  'nada.email',
  'maildrop.cc',
  'dispostable.com',
  'fakeinbox.com',
  'mintemail.com',
  'throwawaymail.com',
  'mohmal.com',
  'mailnesia.com',
  'emailondeck.com',
  'burnermail.io',
  'mailcatch.com',
  'mytemp.email',
  'inboxbear.com',
  'moakt.com',
  'tmpmail.org',
  'tmpmail.net',
  'tempinbox.com',
  'discard.email',
  'spamgourmet.com',
  'harakirimail.com',
  'anonbox.net',
  'example.com',
  'example.org',
  'example.net',
  'test.com',
  'test.dz',
  'fake.com',
  'fake.dz',
  'asdf.com',
  'aaa.com',
  '123.com',
  'none.com',
]);

const RESERVED_TLDS = new Set(['local', 'test', 'invalid', 'localhost', 'example']);
const STRICT_EMAIL_REGEX =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/i;

export function validateEmailSyntaxAndDomain(email: string): {
  valid: boolean;
  normalized: string;
  domain: string;
  error?: string;
} {
  const normalized = (email || '').trim().toLowerCase();
  if (!normalized || !STRICT_EMAIL_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      domain: '',
      error: 'يرجى إدخال بريد إلكتروني حقيقي وصالح.',
    };
  }

  const atIndex = normalized.lastIndexOf('@');
  const localPart = normalized.slice(0, atIndex);
  const domain = normalized.slice(atIndex + 1);

  if (
    !localPart ||
    localPart.startsWith('.') ||
    localPart.endsWith('.') ||
    localPart.includes('..')
  ) {
    return {
      valid: false,
      normalized,
      domain,
      error: 'صيغة البريد الإلكتروني غير صالحة.',
    };
  }

  const tld = domain.split('.').pop() || '';
  if (RESERVED_TLDS.has(tld)) {
    return {
      valid: false,
      normalized,
      domain,
      error: 'يرجى إدخال بريد إلكتروني حقيقي (البريد الوهمي أو المؤقت غير مسموح)',
    };
  }

  if (
    DISPOSABLE_EMAIL_DOMAINS.has(domain) ||
    Array.from(DISPOSABLE_EMAIL_DOMAINS).some((d) => domain.endsWith(`.${d}`))
  ) {
    return {
      valid: false,
      normalized,
      domain,
      error: 'يرجى إدخال بريد إلكتروني حقيقي (البريد الوهمي أو المؤقت غير مسموح)',
    };
  }

  return { valid: true, normalized, domain };
}
