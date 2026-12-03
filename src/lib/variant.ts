export type AIVariant = 'ai' | 'lite';

export const AI_VARIANT: AIVariant =
  process.env.NEXT_PUBLIC_AI_VARIANT === 'lite' ? 'lite' : 'ai';

export const AI_ENABLED = AI_VARIANT === 'ai';

export const APP_VERSION = '1.10.0';

const VARIANT_STORAGE_KEY = 'masrofat_ai_variant';

export function resolveRuntimeAiEnabled(): boolean {
  if (process.env.NEXT_PUBLIC_AI_VARIANT === 'lite') {
    return false;
  }
  if (typeof window === 'undefined') {
    return AI_ENABLED;
  }
  try {
    const param = new URLSearchParams(window.location.search).get('variant');
    if (param === 'lite' || param === 'ai') {
      localStorage.setItem(VARIANT_STORAGE_KEY, param);
      return param === 'ai';
    }
    const saved = localStorage.getItem(VARIANT_STORAGE_KEY);
    if (saved === 'lite') return false;
    if (saved === 'ai') return true;
  } catch {
    // ignore storage restrictions
  }
  return AI_ENABLED;
}
