export const DEFAULT_CLOUD_URL = 'https://masrofat-dz.netlify.app';

export const CLOUD_URL = (
  process.env.NEXT_PUBLIC_CLOUD_URL !== undefined
    ? process.env.NEXT_PUBLIC_CLOUD_URL
    : DEFAULT_CLOUD_URL
).replace(/\/+$/, '');

export function isCloudSyncConfigured(): boolean {
  return Boolean(CLOUD_URL);
}

export function isCloudOrigin(): boolean {
  if (typeof window === 'undefined' || !CLOUD_URL) return false;
  return window.location.origin === CLOUD_URL;
}

export function buildCloudUrl(path: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  if (isCloudOrigin() || !CLOUD_URL) {
    return cleanPath;
  }
  return `${CLOUD_URL}${cleanPath}`;
}
