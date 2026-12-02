import type { User } from '@/types';

export interface IdentityExternalProviders {
  google?: boolean;
  github?: boolean;
  gitlab?: boolean;
  bitbucket?: boolean;
  facebook?: boolean;
  email?: boolean;
}

export interface IdentitySettingsInfo {
  autoconfirm?: boolean;
  disableSignup?: boolean;
  disable_signup?: boolean;
  providers?: IdentityExternalProviders;
  external?: IdentityExternalProviders;
}

export interface IdentityUserInfo {
  id: string;
  email: string;
  name: string;
  provider?: string;
}

function mapIdentityUser(raw: {
  id?: string;
  email?: string;
  name?: string;
  provider?: string;
  userMetadata?: { full_name?: string; name?: string };
  user_metadata?: { full_name?: string; name?: string };
} | null): IdentityUserInfo | null {
  if (!raw || !raw.id || !raw.email) return null;
  const name =
    raw.name ||
    raw.userMetadata?.full_name ||
    raw.userMetadata?.name ||
    raw.user_metadata?.full_name ||
    raw.user_metadata?.name ||
    raw.email.split('@')[0] ||
    'مستخدم';
  return { id: raw.id, email: raw.email, name, provider: raw.provider };
}

export async function getIdentitySettings(): Promise<IdentitySettingsInfo | null> {
  try {
    const id = await import('@netlify/identity');
    const settings = (await id.getSettings()) as IdentitySettingsInfo;
    const providers = settings?.providers || settings?.external || {};
    return {
      ...settings,
      providers,
      external: settings?.external || providers,
    };
  } catch {
    return null;
  }
}

export async function handleIdentityCallback(): Promise<{
  type?: string;
  user: IdentityUserInfo | null;
}> {
  try {
    const id = await import('@netlify/identity');
    const res = await id.handleAuthCallback();
    if (!res) {
      const current = await id.getUser();
      return { user: mapIdentityUser(current as never) };
    }
    return {
      type: (res as { type?: string }).type,
      user: mapIdentityUser((res as unknown as { user?: never }).user || null),
    };
  } catch {
    return { user: null };
  }
}

export async function getIdentityUser(): Promise<IdentityUserInfo | null> {
  try {
    const id = await import('@netlify/identity');
    const current = await id.getUser();
    return mapIdentityUser(current as never);
  } catch {
    return null;
  }
}

export async function identitySignup(
  email: string,
  password: string,
  name: string
): Promise<IdentityUserInfo | null> {
  const id = await import('@netlify/identity');
  const user = await id.signup(email, password, { full_name: name });
  return mapIdentityUser(user as never);
}

export async function identityLogin(
  email: string,
  password: string
): Promise<IdentityUserInfo | null> {
  const id = await import('@netlify/identity');
  const user = await id.login(email, password);
  return mapIdentityUser(user as never);
}

export async function identityOAuthGoogle(): Promise<void> {
  if (typeof window !== 'undefined') {
    try {
      sessionStorage.setItem('masrofat_oauth_return', window.location.pathname || '/app/');
    } catch {
      // ignore
    }
  }
  const id = await import('@netlify/identity');
  try {
    id.oauthLogin('google');
  } catch (err) {
    if (err instanceof Error && err.message.includes('Redirecting')) {
      return;
    }
    throw err;
  }
}

export async function identityLogout(): Promise<void> {
  try {
    const id = await import('@netlify/identity');
    await id.logout();
  } catch {
    // ignore
  }
}

export type { User };
