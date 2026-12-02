export type AIVariant = 'ai' | 'lite';

export const AI_VARIANT: AIVariant =
  process.env.NEXT_PUBLIC_AI_VARIANT === 'lite' ? 'lite' : 'ai';

export const AI_ENABLED = AI_VARIANT === 'ai';

export const APP_VERSION = '1.10.0';
