import { AIParseResult, ParseOptions, ParsedTransactionItem, parseDarijaTransaction } from './darija-engine';

const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434';
const DEFAULT_OLLAMA_MODEL = 'qwen2.5:3b';
const OLLAMA_TIMEOUT_MS = 2500;

export interface OllamaStatus {
  available: boolean;
  baseUrl: string;
  model: string;
  localEngineActive: true;
  error?: string;
}

export function getOllamaConfig() {
  return {
    baseUrl: (process.env.OLLAMA_BASE_URL || DEFAULT_OLLAMA_URL).replace(/\/+$/, ''),
    model: process.env.OLLAMA_MODEL || DEFAULT_OLLAMA_MODEL,
  };
}

export async function checkOllamaStatus(): Promise<OllamaStatus> {
  const { baseUrl, model } = getOllamaConfig();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OLLAMA_TIMEOUT_MS);

  try {
    const res = await fetch(`${baseUrl}/api/tags`, {
      method: 'GET',
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        available: false,
        baseUrl,
        model,
        localEngineActive: true,
        error: `HTTP ${res.status}`,
      };
    }
    return {
      available: true,
      baseUrl,
      model,
      localEngineActive: true,
    };
  } catch (err) {
    return {
      available: false,
      baseUrl,
      model,
      localEngineActive: true,
      error: err instanceof Error ? err.message : 'Ollama unreachable',
    };
  } finally {
    clearTimeout(timer);
  }
}

function buildOllamaPrompt(rawText: string, options: ParseOptions): string {
  const categories = options.knownCategories?.length
    ? options.knownCategories.join('، ')
    : 'مأكولات ومشروبات، النقل والوقود، الفواتير، التسوق، الصحة، التعليم، الخرجات والترفيه، الألعاب والاشتراكات، المشتريات عبر الإنترنت، أخرى، الراتب، العمل الحر، التجارة، هدايا، مصادر دخل أخرى';

  return `أنت محلل مالي متخصص في اللهجة الجزائرية (الدارجة) والعربية.
حلل الجملة التالية إلى JSON فقط بدون أي نص إضافي:
"${rawText}"

التصنيفات المتاحة: ${categories}
ملاحظات العملة الجزائرية: 1 مليون سنتيم = 10000 دج، نص مليون = 5000 دج، مية ألف = 1000 دج.

أعد JSON بهذا الشكل الدقيق:
{
  "needsClarification": false,
  "clarificationQuestion": null,
  "items": [
    {
      "type": "expense" | "income" | "transfer",
      "amount": number,
      "description": string,
      "categoryName": string,
      "fromWalletName": string | null,
      "toWalletName": string | null
    }
  ]
}`;
}

/**
 * Attempts parsing with Local Ollama (2.5s timeout).
 * Falls back seamlessly to Tier 1 local Darija engine on any error or timeout.
 */
export async function parseWithLocalAI(rawText: string, options: ParseOptions = {}): Promise<AIParseResult> {
  // Always run Tier 1 first for instant deterministic handling of ambiguity, user rules, and Algerian units
  const tier1Result = parseDarijaTransaction(rawText, options);

  // If Tier 1 already has high confidence or detected ambiguity, return immediately
  const avgConfidence =
    tier1Result.items.length > 0
      ? tier1Result.items.reduce((sum, item) => sum + item.confidence, 0) / tier1Result.items.length
      : 0;

  if (tier1Result.needsClarification || avgConfidence >= 0.85) {
    return tier1Result;
  }

  // Tier 2: Try Local Ollama for low-confidence / complex free-form phrases
  const { baseUrl, model } = getOllamaConfig();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OLLAMA_TIMEOUT_MS);

  try {
    const res = await fetch(`${baseUrl}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        prompt: buildOllamaPrompt(rawText, options),
        stream: false,
        format: 'json',
        options: { temperature: 0.1 },
      }),
    });

    if (!res.ok) {
      return tier1Result;
    }

    const data = (await res.json()) as { response?: string };
    if (!data.response) {
      return tier1Result;
    }

    const parsed = JSON.parse(data.response) as {
      needsClarification?: boolean;
      clarificationQuestion?: string;
      items?: Array<{
        type?: 'expense' | 'income' | 'transfer';
        amount?: number;
        description?: string;
        categoryName?: string;
        fromWalletName?: string;
        toWalletName?: string;
      }>;
    };

    if (parsed.needsClarification) {
      return {
        items: [],
        needsClarification: true,
        clarificationQuestion: parsed.clarificationQuestion || tier1Result.clarificationQuestion,
        provider: 'ollama',
        rawText,
      };
    }

    if (Array.isArray(parsed.items) && parsed.items.length > 0) {
      const validItems: ParsedTransactionItem[] = parsed.items
        .filter((it) => typeof it.amount === 'number' && it.amount > 0 && it.description)
        .map((it) => ({
          type: it.type === 'income' || it.type === 'transfer' ? it.type : 'expense',
          amount: Number(it.amount),
          description: String(it.description),
          categoryName: String(it.categoryName || 'أخرى'),
          fromWalletName: it.fromWalletName || undefined,
          toWalletName: it.toWalletName || undefined,
          confidence: 0.85,
        }));

      if (validItems.length > 0) {
        return {
          items: validItems,
          needsClarification: false,
          provider: 'ollama',
          rawText,
        };
      }
    }

    return tier1Result;
  } catch {
    // Seamless fallback to Tier 1 on timeout, connection refused, or malformed JSON
    return tier1Result;
  } finally {
    clearTimeout(timer);
  }
}
