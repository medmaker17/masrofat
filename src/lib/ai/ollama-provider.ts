import {
  AIParseResult,
  ParseOptions,
  ParsedTransactionItem,
  parseDarijaTransaction,
} from './darija-engine';

const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434';
const DEFAULT_OLLAMA_MODEL = 'qwen2.5-coder:1.5b';
const OLLAMA_STATUS_TIMEOUT_MS = 4000;
const OLLAMA_PARSE_TIMEOUT_MS = 25000;
const OLLAMA_CHAT_TIMEOUT_MS = 60000;
const STATUS_CACHE_TTL_MS = 15000;

const PREFERRED_MODEL_ORDER = [
  'qwen2.5:7b',
  'qwen2.5:3b',
  'qwen3:8b',
  'qwen3:4b',
  'qwen2.5-coder:1.5b',
  'qwen3.5:27b',
  'llama3.2:3b',
  'mistral',
];

export type AIMode = 'auto' | 'ollama-first' | 'local-only';
export type AIProviderPref = 'auto' | 'ollama' | 'embedded' | 'local';

export interface OllamaStatus {
  available: boolean;
  baseUrl: string;
  model: string;
  configuredModel: string;
  installedModels: string[];
  localEngineActive: true;
  error?: string;
}

export interface FinancialChatContext {
  totalBalance: number;
  month: string;
  monthlyIncome: number;
  monthlyExpense: number;
  topCategories: Array<{ name: string; amount: number }>;
  budgets: Array<{ categoryName: string; limit: number; spent: number }>;
  activeOutings: Array<{ name: string; budget: number; spent: number }>;
  recentTransactions: Array<{
    date: string;
    type: string;
    amount: number;
    description: string;
    categoryName: string;
  }>;
}

export interface FinancialChatReply {
  reply: string;
  provider: 'ollama' | 'local-darija';
  modelUsed: string;
  latencyMs: number;
}

let cachedTags: { baseUrl: string; models: string[]; fetchedAt: number } | null = null;

export function isPaidCloudOllamaTarget(
  baseUrl?: string,
  model?: string
): { risky: boolean; reason?: string } {
  if (model && model.toLowerCase().includes(':cloud')) {
    return {
      risky: true,
      reason: `النموذج "${model}" يستخدم توجيهاً سحابياً (:cloud) وقد يترتب عنه استهلاك مدفوع`,
    };
  }

  const trimmedUrl = baseUrl?.trim();
  if (trimmedUrl) {
    if (trimmedUrl.toLowerCase().startsWith('masrofat:')) {
      return { risky: false };
    }
    try {
      const parsed = new URL(trimmedUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        const host = parsed.hostname.toLowerCase();
        const isLocal =
          host === 'localhost' ||
          host === '127.0.0.1' ||
          host === '::1' ||
          host === '[::1]' ||
          host === '0.0.0.0';
        if (!isLocal) {
          return {
            risky: true,
            reason: `عنوان Ollama الخارجي (${parsed.hostname}) قد يترتب عنه استهلاك سحابي مدفوع`,
          };
        }
      }
    } catch {
      // Unparseable URL treated as non-remote unless explicitly HTTP(S)
    }
  }

  return { risky: false };
}

export function getOllamaConfig(customBaseUrl?: string) {
  let baseUrl = (customBaseUrl || process.env.OLLAMA_BASE_URL || DEFAULT_OLLAMA_URL).trim();
  if (!customBaseUrl && typeof window !== 'undefined' && window.location.protocol === 'masrofat:') {
    baseUrl = 'masrofat://app/__ollama';
  }
  return {
    baseUrl: baseUrl.replace(/\/+$/, ''),
    model: (process.env.OLLAMA_MODEL || DEFAULT_OLLAMA_MODEL).trim(),
  };
}

function pickBestInstalledModel(
  installedModels: string[],
  preferredModel?: string,
  configuredModel?: string
): string {
  if (installedModels.length === 0) {
    return preferredModel || configuredModel || DEFAULT_OLLAMA_MODEL;
  }
  if (preferredModel && installedModels.includes(preferredModel)) {
    return preferredModel;
  }
  if (configuredModel && installedModels.includes(configuredModel)) {
    return configuredModel;
  }
  for (const candidate of PREFERRED_MODEL_ORDER) {
    const exact = installedModels.find((m) => m === candidate);
    if (exact) return exact;
    const prefix = installedModels.find((m) => m.startsWith(candidate.split(':')[0] + ':'));
    if (prefix) return prefix;
  }
  return installedModels[0];
}

export async function checkOllamaStatus(
  preferredModel?: string,
  bypassCache = false,
  customBaseUrl?: string
): Promise<OllamaStatus> {
  const { baseUrl, model: configuredModel } = getOllamaConfig(customBaseUrl);
  const targetCheck = isPaidCloudOllamaTarget(baseUrl, preferredModel || configuredModel);
  if (targetCheck.risky) {
    return {
      available: false,
      baseUrl,
      model: preferredModel || configuredModel,
      configuredModel,
      installedModels: [],
      localEngineActive: true,
      error: targetCheck.reason,
    };
  }
  const now = Date.now();

  if (
    !bypassCache &&
    cachedTags &&
    cachedTags.baseUrl === baseUrl &&
    now - cachedTags.fetchedAt < STATUS_CACHE_TTL_MS
  ) {
    const activeModel = pickBestInstalledModel(
      cachedTags.models,
      preferredModel,
      configuredModel
    );
    return {
      available: cachedTags.models.length > 0,
      baseUrl,
      model: activeModel,
      configuredModel,
      installedModels: cachedTags.models,
      localEngineActive: true,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OLLAMA_STATUS_TIMEOUT_MS);

  try {
    const res = await fetch(`${baseUrl}/api/tags`, {
      method: 'GET',
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        available: false,
        baseUrl,
        model: preferredModel || configuredModel,
        configuredModel,
        installedModels: [],
        localEngineActive: true,
        error: `HTTP ${res.status}`,
      };
    }

    const data = (await res.json()) as { models?: Array<{ name?: string; model?: string }> };
    const installedModels = Array.isArray(data.models)
      ? data.models
          .map((m) => (m.name || m.model || '').trim())
          .filter(Boolean)
      : [];

    cachedTags = { baseUrl, models: installedModels, fetchedAt: now };

    const activeModel = pickBestInstalledModel(
      installedModels,
      preferredModel,
      configuredModel
    );

    return {
      available: installedModels.length > 0,
      baseUrl,
      model: activeModel,
      configuredModel,
      installedModels,
      localEngineActive: true,
      error: installedModels.length === 0 ? 'لا توجد نماذج مثبتة في Ollama' : undefined,
    };
  } catch (err) {
    return {
      available: false,
      baseUrl,
      model: preferredModel || configuredModel,
      configuredModel,
      installedModels: [],
      localEngineActive: true,
      error: err instanceof Error ? err.message : 'Ollama unreachable',
    };
  } finally {
    clearTimeout(timer);
  }
}

export function clearOllamaCacheForTests(): void {
  cachedTags = null;
}

export function buildParsePrompt(rawText: string, options: ParseOptions = {}): string {
  const categories = options.knownCategories?.length
    ? options.knownCategories.join('، ')
    : 'مأكولات ومشروبات، النقل والوقود، الفواتير، التسوق، الصحة، التعليم، الخرجات والترفيه، الألعاب والاشتراكات، المشتريات عبر الإنترنت، أخرى، الراتب، العمل الحر، التجارة، هدايا، مصادر دخل أخرى';

  const wallets = options.knownWallets?.length
    ? options.knownWallets.join('، ')
    : 'الكاش، CCP، بريدي موب';

  return `أنت محلل مالي خبير في الدارجة الجزائرية واللغة العربية.
استخرج العمليات المالية من الجملة التالية وأرجع JSON فقط دون أي شرح أو علامات Markdown:
"${rawText}"

التصنيفات المسموحة فقط: ${categories}
المحافظ المعروفة: ${wallets}
قواعد العملة الجزائرية:
- 10 دج = 10
- مليون سنتيم / مليون = 10000 دج
- نص مليون = 5000 دج
- مية ألف = 1000 دج
- ألفين = 2000 دج، خمسلاف = 5000 دج

إذا كانت الجملة غامضة (بلا مبلغ أو بلا معنى) اجعل needsClarification = true واكتب clarificationQuestion بالعربية.
أرجع JSON بهذا الشكل الدقيق (استخرج المبلغ الحقيقي من الجملة):
{
  "needsClarification": false,
  "clarificationQuestion": null,
  "items": [
    {
      "type": "expense",
      "amount": 0,
      "description": "وصف قصير بالعربية",
      "categoryName": "اسم التصنيف من القائمة أعلاه",
      "fromWalletName": null,
      "toWalletName": null
    }
  ]
}`;
}

function extractJsonObject(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) return fenced[1].trim();
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

export function llmJsonToParseResult(
  rawResponse: string,
  tier1Result: AIParseResult,
  provider: 'ollama' | 'local-darija',
  modelLabel: string,
  startedAt: number,
  rawText: string
): AIParseResult & { modelUsed?: string; latencyMs?: number } {
  try {
    const parsed = JSON.parse(extractJsonObject(rawResponse)) as {
      needsClarification?: boolean;
      clarificationQuestion?: string | null;
      items?: Array<{
        type?: 'expense' | 'income' | 'transfer';
        amount?: number | string;
        description?: string;
        categoryName?: string;
        fromWalletName?: string | null;
        toWalletName?: string | null;
      }>;
    };

    if (parsed.needsClarification && (!Array.isArray(parsed.items) || parsed.items.length === 0)) {
      return {
        items: [],
        needsClarification: true,
        clarificationQuestion: parsed.clarificationQuestion || tier1Result.clarificationQuestion,
        provider,
        modelUsed: modelLabel,
        latencyMs: Date.now() - startedAt,
        rawText,
      };
    }

    if (Array.isArray(parsed.items) && parsed.items.length > 0) {
      const validItems: ParsedTransactionItem[] = parsed.items
        .map((it) => ({
          type: (it.type === 'income' || it.type === 'transfer' ? it.type : 'expense') as
            | 'expense'
            | 'income'
            | 'transfer',
          amount: Number(it.amount),
          description: String(it.description || '').trim(),
          categoryName: String(it.categoryName || 'أخرى').trim(),
          fromWalletName: it.fromWalletName ? String(it.fromWalletName) : undefined,
          toWalletName: it.toWalletName ? String(it.toWalletName) : undefined,
          confidence: 0.9,
        }))
        .filter((it) => Number.isFinite(it.amount) && it.amount > 0 && it.description.length > 0);

      if (validItems.length > 0) {
        return {
          items: validItems,
          needsClarification: false,
          provider,
          modelUsed: modelLabel,
          latencyMs: Date.now() - startedAt,
          rawText,
        };
      }
    }
  } catch {
    // Fallback below
  }
  return {
    ...tier1Result,
    modelUsed: 'local-darija',
    latencyMs: Date.now() - startedAt,
  };
}

export interface LocalAIParseOptions extends ParseOptions {
  mode?: AIMode;
  preferredModel?: string;
  customBaseUrl?: string;
  generate?: (prompt: string) => Promise<string>;
}

export async function parseWithLocalAI(
  rawText: string,
  options: LocalAIParseOptions = {}
): Promise<AIParseResult & { modelUsed?: string; latencyMs?: number }> {
  const startedAt = Date.now();
  const mode: AIMode = options.mode || 'auto';

  // Run deterministic Tier 1 first for instant user rules, Algerian units & baseline
  const tier1Result = parseDarijaTransaction(rawText, options);

  if (mode === 'local-only') {
    return {
      ...tier1Result,
      modelUsed: 'local-darija',
      latencyMs: Date.now() - startedAt,
    };
  }

  const avgConfidence =
    tier1Result.items.length > 0
      ? tier1Result.items.reduce((sum, item) => sum + item.confidence, 0) / tier1Result.items.length
      : 0;

  const shouldUseOllama =
    mode === 'ollama-first' ||
    tier1Result.needsClarification ||
    tier1Result.items.length === 0 ||
    avgConfidence < 0.8;

  if (!shouldUseOllama) {
    return {
      ...tier1Result,
      modelUsed: 'local-darija',
      latencyMs: Date.now() - startedAt,
    };
  }

  if (options.generate) {
    try {
      const rawResponse = await options.generate(buildParsePrompt(rawText, options));
      return llmJsonToParseResult(
        rawResponse,
        tier1Result,
        'ollama',
        options.preferredModel || 'embedded-llm',
        startedAt,
        rawText
      );
    } catch {
      return {
        ...tier1Result,
        modelUsed: 'local-darija',
        latencyMs: Date.now() - startedAt,
      };
    }
  }

  const status = await checkOllamaStatus(options.preferredModel, false, options.customBaseUrl);
  if (!status.available || !status.model || isPaidCloudOllamaTarget(status.baseUrl, status.model).risky) {
    return {
      ...tier1Result,
      modelUsed: 'local-darija',
      latencyMs: Date.now() - startedAt,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OLLAMA_PARSE_TIMEOUT_MS);

  try {
    const res = await fetch(`${status.baseUrl}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: status.model,
        prompt: buildParsePrompt(rawText, options),
        stream: false,
        think: false,
        format: 'json',
        options: { temperature: 0.1 },
      }),
    });

    if (!res.ok) {
      return {
        ...tier1Result,
        modelUsed: 'local-darija',
        latencyMs: Date.now() - startedAt,
      };
    }

    const data = (await res.json()) as { response?: string };
    if (!data.response) {
      return {
        ...tier1Result,
        modelUsed: 'local-darija',
        latencyMs: Date.now() - startedAt,
      };
    }

    return llmJsonToParseResult(
      data.response,
      tier1Result,
      'ollama',
      status.model,
      startedAt,
      rawText
    );
  } catch {
    return {
      ...tier1Result,
      modelUsed: 'local-darija',
      latencyMs: Date.now() - startedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}

export function buildLocalFallbackChatReply(question: string, ctx: FinancialChatContext): string {
  const q = question.toLowerCase();
  const topCat = ctx.topCategories[0];
  const overBudgets = ctx.budgets.filter((b) => b.limit > 0 && b.spent >= b.limit * 0.8);

  if (q.includes('ميزاني') || q.includes('باقي') || q.includes('تجاوز')) {
    if (ctx.budgets.length === 0) {
      return `لم تقم بتحديد ميزانيات لشهر ${ctx.month} بعد. إجمالي مصاريفك هذا الشهر هو ${ctx.monthlyExpense.toLocaleString('en-US')} دج مقابل دخل ${ctx.monthlyIncome.toLocaleString('en-US')} دج.`;
    }
    const lines = ctx.budgets.slice(0, 4).map((b) => {
      const rem = b.limit - b.spent;
      const pct = b.limit > 0 ? Math.round((b.spent / b.limit) * 100) : 0;
      return `- ${b.categoryName}: صرفت ${b.spent.toLocaleString('en-US')} من ${b.limit.toLocaleString('en-US')} دج (${pct}%) — المتبقي ${rem.toLocaleString('en-US')} دج`;
    });
    return `ملخص ميزانيات شهر ${ctx.month}:\n${lines.join('\n')}`;
  }

  if (q.includes('خرج') || q.includes('رحل')) {
    if (ctx.activeOutings.length === 0) {
      return 'لا توجد خرجات نشطة مسجلة حالياً. يمكنك إنشاء خرجة من قسم الخرجات لتتبع مصاريفها بشكل مستقل.';
    }
    const lines = ctx.activeOutings.map((o) => {
      const rem = o.budget - o.spent;
      return `- ${o.name}: المصروف ${o.spent.toLocaleString('en-US')} دج من ميزانية ${o.budget.toLocaleString('en-US')} دج (المتبقي ${rem.toLocaleString('en-US')} دج)`;
    });
    return `ملخص الخرجات النشطة:\n${lines.join('\n')}`;
  }

  if (q.includes('أكثر') || q.includes('وين') || q.includes('تصنيف') || q.includes('صرف')) {
    if (!topCat) {
      return `لا توجد مصاريف مسجلة في شهر ${ctx.month} بعد.`;
    }
    const breakdown = ctx.topCategories
      .slice(0, 4)
      .map((c) => `- ${c.name}: ${c.amount.toLocaleString('en-US')} دج`)
      .join('\n');
    return `أكثر تصنيف صرفت عليه في ${ctx.month} هو «${topCat.name}» بمبلغ ${topCat.amount.toLocaleString('en-US')} دج.\n\nأعلى التصنيفات:\n${breakdown}`;
  }

  const net = ctx.monthlyIncome - ctx.monthlyExpense;
  const parts = [
    `الوضع المالي لشهر ${ctx.month}:`,
    `- الرصيد الإجمالي عبر المحافظ: ${ctx.totalBalance.toLocaleString('en-US')} دج`,
    `- الدخل الشهري: ${ctx.monthlyIncome.toLocaleString('en-US')} دج | المصاريف: ${ctx.monthlyExpense.toLocaleString('en-US')} دج (الصافي: ${net.toLocaleString('en-US')} دج)`,
  ];
  if (topCat) {
    parts.push(`- أعلى تصنيف استهلاكاً: ${topCat.name} (${topCat.amount.toLocaleString('en-US')} دج)`);
  }
  if (overBudgets.length > 0) {
    parts.push(
      `- تنبيه: ${overBudgets.map((b) => b.categoryName).join('، ')} تجاوزت 80% من الميزانية المحددة`
    );
  }
  return parts.join('\n');
}

export function buildChatMessages(
  question: string,
  context: FinancialChatContext
): Array<{ role: 'system' | 'user'; content: string }> {
  const contextSummary = JSON.stringify({
    month: context.month,
    totalBalanceDZD: context.totalBalance,
    monthlyIncomeDZD: context.monthlyIncome,
    monthlyExpenseDZD: context.monthlyExpense,
    topCategories: context.topCategories.slice(0, 5),
    budgets: context.budgets.slice(0, 6),
    activeOutings: context.activeOutings.slice(0, 5),
    recentTransactions: context.recentTransactions.slice(0, 12),
  });
  return [
    {
      role: 'system',
      content:
        'أنت المساعد المالي الذكي لتطبيق «مصروفات» في الجزائر. أجب بالعربية الواضحة والمختصرة (مع فهم الدارجة الجزائرية)، واعتمد حصراً على الأرقام الحقيقية التالية دون اختلاق أي أرقام أو عمليات غير موجودة. استخدم الدينار الجزائري (دج).',
    },
    {
      role: 'user',
      content: `بيانات المستخدم المالية الحالية:\n${contextSummary}\n\nسؤال المستخدم: ${question}`,
    },
  ];
}

export async function chatWithFinancialAI(
  question: string,
  context: FinancialChatContext,
  options: {
    preferredModel?: string;
    mode?: AIMode;
    customBaseUrl?: string;
    chatGenerate?: (messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>) => Promise<string>;
  } = {}
): Promise<FinancialChatReply> {
  const startedAt = Date.now();
  const mode: AIMode = options.mode || 'auto';

  if (mode === 'local-only') {
    return {
      reply: buildLocalFallbackChatReply(question, context),
      provider: 'local-darija',
      modelUsed: 'local-insights',
      latencyMs: Date.now() - startedAt,
    };
  }

  const messages = buildChatMessages(question, context);

  if (options.chatGenerate) {
    try {
      const content = (await options.chatGenerate(messages)).trim();
      if (content) {
        return {
          reply: content,
          provider: 'ollama',
          modelUsed: options.preferredModel || 'embedded-llm',
          latencyMs: Date.now() - startedAt,
        };
      }
    } catch {
      return {
        reply: buildLocalFallbackChatReply(question, context),
        provider: 'local-darija',
        modelUsed: 'local-insights',
        latencyMs: Date.now() - startedAt,
      };
    }
  }

  const status = await checkOllamaStatus(options.preferredModel, false, options.customBaseUrl);
  if (!status.available || !status.model || isPaidCloudOllamaTarget(status.baseUrl, status.model).risky) {
    return {
      reply: buildLocalFallbackChatReply(question, context),
      provider: 'local-darija',
      modelUsed: 'local-insights',
      latencyMs: Date.now() - startedAt,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OLLAMA_CHAT_TIMEOUT_MS);

  try {
    const res = await fetch(`${status.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: status.model,
        stream: false,
        think: false,
        options: { temperature: 0.3 },
        messages,
      }),
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const data = (await res.json()) as { message?: { content?: string } };
    const content = data.message?.content?.trim();
    if (!content) {
      throw new Error('Empty Ollama response');
    }

    return {
      reply: content,
      provider: 'ollama',
      modelUsed: status.model,
      latencyMs: Date.now() - startedAt,
    };
  } catch {
    return {
      reply: buildLocalFallbackChatReply(question, context),
      provider: 'local-darija',
      modelUsed: 'local-insights',
      latencyMs: Date.now() - startedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}
