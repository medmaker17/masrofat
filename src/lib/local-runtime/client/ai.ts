import type { AIParseResult, CategoryType } from '../../../types';
import {
  EMBEDDED_MODEL_FILE,
  embeddedChat,
  embeddedGenerateJson,
  isBundledModelPresent,
  isEmbeddedModelLoaded,
} from '../../ai/embedded-llm';
import type { InsightsReport } from '../../ai/insights-engine';
import {
  chatWithFinancialAI,
  checkOllamaStatus,
  parseWithLocalAI,
  type AIMode,
  type AIProviderPref,
  type FinancialChatContext,
  type FinancialChatReply,
  type OllamaStatus,
} from '../../ai/ollama-provider';
import { AI_ENABLED } from '../../variant';
import {
  localGenerateInsights,
  localLearnCategoryRule,
  localParseDarija,
} from '../vault';
import { isStandaloneMode, setDetectedStaticExport } from './transport';

export interface SavedAiPrefs {
  mode: AIMode;
  model: string;
  provider: AIProviderPref;
  ollamaUrl: string;
}

export function getSavedAiPrefs(): SavedAiPrefs {
  if (typeof window === 'undefined') {
    return { mode: 'auto', model: '', provider: 'auto', ollamaUrl: '' };
  }
  try {
    const modeRaw = localStorage.getItem('masrofat_ai_mode');
    const mode: AIMode =
      modeRaw === 'ollama-first' || modeRaw === 'local-only' || modeRaw === 'auto'
        ? modeRaw
        : 'auto';
    const providerRaw = localStorage.getItem('masrofat_ai_provider');
    const provider: AIProviderPref =
      providerRaw === 'ollama' ||
      providerRaw === 'embedded' ||
      providerRaw === 'local' ||
      providerRaw === 'auto'
        ? providerRaw
        : 'auto';
    const model = localStorage.getItem('masrofat_ai_model') || '';
    const ollamaUrl = localStorage.getItem('masrofat_ollama_url') || '';
    return { mode, model, provider, ollamaUrl };
  } catch {
    return { mode: 'auto', model: '', provider: 'auto', ollamaUrl: '' };
  }
}

export function saveAiPrefs(prefs: Partial<SavedAiPrefs>): void {
  if (typeof window === 'undefined') return;
  try {
    if (prefs.mode) localStorage.setItem('masrofat_ai_mode', prefs.mode);
    if (prefs.model !== undefined) localStorage.setItem('masrofat_ai_model', prefs.model);
    if (prefs.provider) localStorage.setItem('masrofat_ai_provider', prefs.provider);
    if (prefs.ollamaUrl !== undefined) localStorage.setItem('masrofat_ollama_url', prefs.ollamaUrl);
  } catch {
    // ignore
  }
}

export type ExtendedAiStatus = OllamaStatus & {
  embedded?: {
    present: boolean;
    loaded: boolean;
    modelFile: string;
  };
};

export async function parseSmartInput(
  text: string,
  date?: string,
  options?: { mode?: AIMode; model?: string; provider?: AIProviderPref }
): Promise<AIParseResult | null> {
  if (!AI_ENABLED) {
    return localParseDarija(text, date);
  }

  const saved = getSavedAiPrefs();
  const mode = options?.mode || saved.mode;
  const model = options?.model !== undefined ? options.model : saved.model;
  const provider = options?.provider || saved.provider;
  const customBaseUrl = saved.ollamaUrl || undefined;

  if (isStandaloneMode()) {
    if (mode !== 'local-only' && provider !== 'local') {
      try {
        if (provider === 'embedded') {
          if (isEmbeddedModelLoaded()) {
            const res = await parseWithLocalAI(text, {
              mode,
              preferredModel: EMBEDDED_MODEL_FILE,
              generate: embeddedGenerateJson,
            });
            return {
              ...res,
              clarificationOptions: res.clarificationOptions?.map((o) =>
                typeof o === 'string' ? o : o.label || o.value
              ),
              rawInput: res.rawText,
            };
          }
          return localParseDarija(text, date);
        }

        if (provider === 'ollama') {
          const res = await parseWithLocalAI(text, {
            mode,
            preferredModel: model || undefined,
            customBaseUrl,
          });
          return {
            ...res,
            clarificationOptions: res.clarificationOptions?.map((o) =>
              typeof o === 'string' ? o : o.label || o.value
            ),
            rawInput: res.rawText,
          };
        }

        const ollamaStatus = await checkOllamaStatus(model || undefined, false, customBaseUrl);
        if (ollamaStatus.available) {
          const res = await parseWithLocalAI(text, {
            mode,
            preferredModel: ollamaStatus.model || model || undefined,
            customBaseUrl,
          });
          return {
            ...res,
            clarificationOptions: res.clarificationOptions?.map((o) =>
              typeof o === 'string' ? o : o.label || o.value
            ),
            rawInput: res.rawText,
          };
        }

        if (isEmbeddedModelLoaded()) {
          const res = await parseWithLocalAI(text, {
            mode,
            preferredModel: EMBEDDED_MODEL_FILE,
            generate: embeddedGenerateJson,
          });
          return {
            ...res,
            clarificationOptions: res.clarificationOptions?.map((o) =>
              typeof o === 'string' ? o : o.label || o.value
            ),
            rawInput: res.rawText,
          };
        }
      } catch {
        // fallback to local Darija
      }
    }
    return localParseDarija(text, date);
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return localParseDarija(text, date);
  }

  try {
    const res = await fetch('/api/ai/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, date, mode, model: model || undefined }),
    });
    if (res.status === 404) {
      setDetectedStaticExport(true);
      return localParseDarija(text, date);
    }
    if (!res.ok) return null;
    return (await res.json()) as AIParseResult;
  } catch {
    return localParseDarija(text, date);
  }
}

export async function learnCategoryRule(
  keyword: string,
  categoryId: string,
  type: CategoryType
): Promise<void> {
  if (isStandaloneMode()) {
    await localLearnCategoryRule(keyword, categoryId, type);
    return;
  }
  await fetch('/api/ai/learn', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ keyword, categoryId, type }),
  }).catch(() => undefined);
}

export async function getInsights(month?: string): Promise<InsightsReport> {
  if (isStandaloneMode()) {
    return localGenerateInsights(month);
  }
  const url = month ? `/api/ai/insights?month=${encodeURIComponent(month)}` : '/api/ai/insights';
  const res = await fetch(url, { cache: 'no-store' });
  if (res.status === 404) {
    setDetectedStaticExport(true);
    return localGenerateInsights(month);
  }
  if (!res.ok) {
    return localGenerateInsights(month);
  }
  return (await res.json()) as InsightsReport;
}

export async function getAiStatus(preferredModel?: string): Promise<ExtendedAiStatus> {
  if (!AI_ENABLED) {
    return {
      available: false,
      baseUrl: '',
      model: '',
      configuredModel: '',
      installedModels: [],
      localEngineActive: true,
      embedded: {
        present: false,
        loaded: false,
        modelFile: EMBEDDED_MODEL_FILE,
      },
    };
  }

  const saved = getSavedAiPrefs();
  const modelArg = preferredModel || saved.model || undefined;
  const customBaseUrl = saved.ollamaUrl || undefined;

  if (isStandaloneMode()) {
    const [status, present] = await Promise.all([
      checkOllamaStatus(modelArg, true, customBaseUrl),
      isBundledModelPresent(),
    ]);
    return {
      ...status,
      embedded: {
        present,
        loaded: isEmbeddedModelLoaded(),
        modelFile: EMBEDDED_MODEL_FILE,
      },
    };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      available: false,
      baseUrl: 'http://127.0.0.1:11434',
      model: modelArg || 'qwen2.5-coder:1.5b',
      configuredModel: 'qwen2.5-coder:1.5b',
      installedModels: [],
      localEngineActive: true,
    };
  }
  try {
    const qs = modelArg ? `?model=${encodeURIComponent(modelArg)}` : '';
    const res = await fetch(`/api/ai/status${qs}`, { cache: 'no-store' });
    if (res.status === 404) {
      setDetectedStaticExport(true);
      const [status, present] = await Promise.all([
        checkOllamaStatus(modelArg, true, customBaseUrl),
        isBundledModelPresent(),
      ]);
      return {
        ...status,
        embedded: {
          present,
          loaded: isEmbeddedModelLoaded(),
          modelFile: EMBEDDED_MODEL_FILE,
        },
      };
    }
    if (!res.ok) throw new Error('status failed');
    return (await res.json()) as ExtendedAiStatus;
  } catch {
    return {
      available: false,
      baseUrl: 'http://127.0.0.1:11434',
      model: modelArg || 'qwen2.5-coder:1.5b',
      configuredModel: 'qwen2.5-coder:1.5b',
      installedModels: [],
      localEngineActive: true,
    };
  }
}

export async function testAiConnection(model?: string): Promise<{
  status: ExtendedAiStatus;
  sample: { input: string; provider: string; modelUsed: string; latencyMs: number; itemsCount: number };
}> {
  const saved = getSavedAiPrefs();
  const modelArg = model || saved.model || undefined;
  const customBaseUrl = saved.ollamaUrl || undefined;
  const sampleText = 'اليوم شريت قهوة بـ 100 دج وخبز بـ 20 دج';

  if (isStandaloneMode()) {
    const [ollamaStatus, present] = await Promise.all([
      checkOllamaStatus(modelArg, true, customBaseUrl),
      isBundledModelPresent(),
    ]);
    const status: ExtendedAiStatus = {
      ...ollamaStatus,
      embedded: {
        present,
        loaded: isEmbeddedModelLoaded(),
        modelFile: EMBEDDED_MODEL_FILE,
      },
    };
    const parsed = ollamaStatus.available
      ? await parseWithLocalAI(sampleText, {
          mode: 'ollama-first',
          preferredModel: ollamaStatus.model,
          customBaseUrl,
        })
      : isEmbeddedModelLoaded()
        ? await parseWithLocalAI(sampleText, {
            mode: 'ollama-first',
            preferredModel: EMBEDDED_MODEL_FILE,
            generate: embeddedGenerateJson,
          })
        : await localParseDarija(sampleText);

    return {
      status,
      sample: {
        input: sampleText,
        provider: parsed.provider,
        modelUsed: ('modelUsed' in parsed && parsed.modelUsed) || status.model || EMBEDDED_MODEL_FILE,
        latencyMs: ('latencyMs' in parsed && parsed.latencyMs) || 0,
        itemsCount: parsed.items.length,
      },
    };
  }

  const res = await fetch('/api/ai/status', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: modelArg, text: sampleText }),
  });
  if (!res.ok) {
    throw new Error('تعذر اختبار الاتصال بخادم Ollama');
  }
  return res.json();
}

export async function askFinancialAssistant(
  question: string,
  fallbackContext: FinancialChatContext,
  options?: { model?: string; mode?: AIMode; provider?: AIProviderPref }
): Promise<FinancialChatReply> {
  if (!AI_ENABLED) {
    return chatWithFinancialAI(question, fallbackContext, { mode: 'local-only' });
  }

  const saved = getSavedAiPrefs();
  const mode = options?.mode || saved.mode;
  const model = options?.model !== undefined ? options.model : saved.model;
  const provider = options?.provider || saved.provider;
  const customBaseUrl = saved.ollamaUrl || undefined;

  if (isStandaloneMode() || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    if (mode === 'local-only' || provider === 'local') {
      return chatWithFinancialAI(question, fallbackContext, { mode: 'local-only' });
    }
    if (provider === 'embedded') {
      if (isEmbeddedModelLoaded()) {
        return chatWithFinancialAI(question, fallbackContext, {
          preferredModel: EMBEDDED_MODEL_FILE,
          mode,
          chatGenerate: embeddedChat,
        });
      }
      return chatWithFinancialAI(question, fallbackContext, { mode: 'local-only' });
    }
    if (provider === 'ollama') {
      return chatWithFinancialAI(question, fallbackContext, {
        preferredModel: model || undefined,
        mode,
        customBaseUrl,
      });
    }
    const ollamaStatus = await checkOllamaStatus(model || undefined, false, customBaseUrl);
    if (ollamaStatus.available) {
      return chatWithFinancialAI(question, fallbackContext, {
        preferredModel: ollamaStatus.model || model || undefined,
        mode,
        customBaseUrl,
      });
    }
    if (isEmbeddedModelLoaded()) {
      return chatWithFinancialAI(question, fallbackContext, {
        preferredModel: EMBEDDED_MODEL_FILE,
        mode,
        chatGenerate: embeddedChat,
      });
    }
    return chatWithFinancialAI(question, fallbackContext, { mode: 'local-only' });
  }

  try {
    const res = await fetch('/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question,
        month: fallbackContext.month,
        model: model || undefined,
        mode,
      }),
    });
    if (res.status === 404) {
      setDetectedStaticExport(true);
      return chatWithFinancialAI(question, fallbackContext, {
        preferredModel: model || undefined,
        mode,
      });
    }
    if (!res.ok) {
      throw new Error('Chat failed');
    }
    return (await res.json()) as FinancialChatReply;
  } catch {
    return chatWithFinancialAI(question, fallbackContext, {
      preferredModel: model || undefined,
      mode: 'local-only',
    });
  }
}
