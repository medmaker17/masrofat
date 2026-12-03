'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bot, Cpu, Send, User as UserIcon } from 'lucide-react';
import type { AIMode, FinancialChatContext } from '@/lib/ai/ollama-provider';
import {
  askFinancialAssistant,
  getAiStatus,
  getSavedAiPrefs,
  saveAiPrefs,
  type ExtendedAiStatus,
} from '@/lib/local-runtime/client';
import type { Budget, Category, Outing, Transaction, Wallet } from '@/types';
import { getCurrentMonthISO, getWalletDisplayBalance } from './format';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  provider?: 'ollama' | 'local-darija';
  modelUsed?: string;
  latencyMs?: number;
}

interface AiAssistantViewProps {
  wallets: Wallet[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  outings: Outing[];
  isOnline: boolean;
}

const QUICK_PROMPTS = [
  'وين راه يروح مصروفي هاد الشهر؟',
  'شحال بقالي في الميزانية؟',
  'لخصلي وضعي المالي وعطيني نصائح للتوفير',
  'حلل مصاريف الخرجات النشطة',
];

const THINKING_PHASES = [
  'جاري قراءة سجل عملياتك والمحافظ',
  'جاري تحليل الميزانيات والتصنيفات',
  'جاري صياغة الإجابة التحليلية',
  'النموذج يكمّل التفاصيل والأرقام',
];

export function AiAssistantView({
  wallets,
  categories,
  transactions,
  budgets,
  outings,
  isOnline,
}: AiAssistantViewProps) {
  const [question, setQuestion] = useState('');
  const [sending, setSending] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [thinkingStepIndex, setThinkingStepIndex] = useState(0);
  const [streamingMsgId, setStreamingMsgId] = useState<string | null>(null);
  const [streamedText, setStreamedText] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [ollamaStatus, setOllamaStatus] = useState<ExtendedAiStatus | null>(null);
  const [selectedModel, setSelectedModel] = useState<string>('');
  const [aiMode, setAiMode] = useState<AIMode>('auto');
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!sending) {
      setElapsedMs(0);
      setThinkingStepIndex(0);
      return;
    }
    const startedAt = Date.now();
    const timer = setInterval(() => {
      const diff = Date.now() - startedAt;
      setElapsedMs(diff);
      setThinkingStepIndex(Math.floor(diff / 1100) % THINKING_PHASES.length);
    }, 100);
    return () => clearInterval(timer);
  }, [sending]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, sending, streamedText]);

  useEffect(() => {
    let active = true;
    const saved = getSavedAiPrefs();
    setAiMode(saved.mode);
    if (saved.model) setSelectedModel(saved.model);

    getAiStatus(saved.model || undefined).then((st) => {
      if (!active) return;
      setOllamaStatus(st);
      if (!saved.model && st.model) {
        setSelectedModel(st.model);
      }
    });

    return () => {
      active = false;
    };
  }, [isOnline]);

  const financialContext = useMemo<FinancialChatContext>(() => {
    const month = getCurrentMonthISO();
    const categoryMap = new Map(categories.map((c) => [c.id, c.name]));
    const totalBalance = wallets.reduce((sum, w) => sum + getWalletDisplayBalance(w), 0);

    const monthTxs = transactions.filter((t) => t.date.startsWith(month));
    let monthlyIncome = 0;
    let monthlyExpense = 0;
    const catTotals = new Map<string, number>();

    for (const tx of monthTxs) {
      if (tx.type === 'income') {
        monthlyIncome += tx.amount;
      } else if (tx.type === 'expense') {
        monthlyExpense += tx.amount;
        const catName = (tx.categoryId && categoryMap.get(tx.categoryId)) || 'أخرى';
        catTotals.set(catName, (catTotals.get(catName) || 0) + tx.amount);
      }
    }

    const topCategories = Array.from(catTotals.entries())
      .map(([name, amount]) => ({ name, amount }))
      .sort((a, b) => b.amount - a.amount);

    const monthBudgets = budgets
      .filter((b) => b.month === month)
      .map((b) => ({
        categoryName: b.categoryId ? categoryMap.get(b.categoryId) || 'تصنيف' : 'الميزانية العامة للشهر',
        limit: b.amount,
        spent: b.spent ?? 0,
      }));

    const activeOutings = outings
      .filter((o) => o.status === 'active')
      .map((o) => ({
        name: o.name,
        budget: o.budgetAmount,
        spent: o.spent ?? 0,
      }));

    return {
      totalBalance,
      month,
      monthlyIncome,
      monthlyExpense,
      topCategories,
      budgets: monthBudgets,
      activeOutings,
      recentTransactions: monthTxs.slice(0, 12).map((tx) => ({
        date: tx.date,
        type: tx.type,
        amount: tx.amount,
        description: tx.description,
        categoryName: (tx.categoryId && categoryMap.get(tx.categoryId)) || 'أخرى',
      })),
    };
  }, [wallets, categories, transactions, budgets, outings]);

  async function streamReplyWords(msgId: string, fullText: string) {
    const tokens = fullText.split(/(\s+)/);
    if (tokens.length <= 6) {
      setStreamingMsgId(null);
      setStreamedText('');
      return;
    }
    setStreamingMsgId(msgId);
    setStreamedText('');
    let idx = 0;
    await new Promise<void>((resolve) => {
      const timer = setInterval(() => {
        idx = Math.min(tokens.length, idx + 6);
        setStreamedText(tokens.slice(0, idx).join(''));
        if (idx >= tokens.length) {
          clearInterval(timer);
          setStreamingMsgId(null);
          setStreamedText('');
          resolve();
        }
      }, 28);
    });
  }

  async function handleAsk(textToSend: string) {
    const trimmed = textToSend.trim();
    if (!trimmed || sending) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
    };

    setMessages((prev) => [...prev, userMsg]);
    setQuestion('');
    setSending(true);
    const startedAt = Date.now();

    try {
      const reply = await askFinancialAssistant(trimmed, financialContext, {
        model: selectedModel || undefined,
        mode: aiMode,
      });

      const elapsed = Date.now() - startedAt;
      if (elapsed < 550) {
        await new Promise((r) => setTimeout(r, 550 - elapsed));
      }

      const msgId = `a-${Date.now()}`;
      const assistantMsg: ChatMessage = {
        id: msgId,
        role: 'assistant',
        content: reply.reply,
        provider: reply.provider,
        modelUsed: reply.modelUsed,
        latencyMs: reply.latencyMs || Date.now() - startedAt,
      };
      setSending(false);
      setMessages((prev) => [...prev, assistantMsg]);
      await streamReplyWords(msgId, reply.reply);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-4">
      <section className="ledger-card rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--hairline)]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
              <Bot size={18} strokeWidth={1.5} />
            </div>
            <div>
              <h2 className="text-base font-medium text-[var(--text-primary)]">
                المساعد المالي المحلي
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                يحلل عملياتك وميزانياتك الحقيقية على جهازك بالدارجة والعربية دون إرسال أي بيانات للخارج
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-page)] border border-[var(--hairline)] text-xs text-[var(--text-secondary)]">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  ollamaStatus?.available && aiMode !== 'local-only'
                    ? 'bg-[var(--accent)]'
                    : 'bg-[var(--text-muted)]'
                }`}
                aria-hidden="true"
              />
              {ollamaStatus?.available && aiMode !== 'local-only' ? 'Ollama متصل' : 'التحليل المحلي'}
            </span>

            {ollamaStatus && ollamaStatus.installedModels.length > 0 && (
              <select
                value={selectedModel || ollamaStatus.model}
                onChange={(e) => {
                  setSelectedModel(e.target.value);
                  saveAiPrefs({ model: e.target.value });
                }}
                aria-label="اختيار نموذج Ollama"
                className="ledger-input h-8 px-2.5 rounded-lg text-xs font-mono-num"
              >
                {ollamaStatus.installedModels.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            )}

            <select
              value={aiMode}
              onChange={(e) => {
                const next = e.target.value as AIMode;
                setAiMode(next);
                saveAiPrefs({ mode: next });
              }}
              aria-label="وضع الذكاء الاصطناعي"
              className="ledger-input h-8 px-2.5 rounded-lg text-xs"
            >
              <option value="auto">تلقائي</option>
              <option value="ollama-first">Ollama أولاً</option>
              <option value="local-only">محلي فقط</option>
            </select>
          </div>
        </div>

        {/* Quick Darija Prompts */}
        <div className="flex flex-wrap gap-2">
          {QUICK_PROMPTS.map((p) => (
            <button
              key={p}
              type="button"
              disabled={sending}
              onClick={() => handleAsk(p)}
              className="px-3 py-1.5 rounded-lg bg-[var(--bg-raised)] border border-[var(--hairline)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--hairline-strong)] transition-colors disabled:opacity-50"
            >
              {p}
            </button>
          ))}
        </div>

        {/* Messages Thread */}
        <div className="min-h-[260px] max-h-[460px] overflow-y-auto space-y-3 p-3 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)]">
          {messages.length === 0 ? (
            <div className="h-[220px] flex flex-col items-center justify-center text-center px-4 space-y-2">
              <Cpu size={24} strokeWidth={1.5} className="text-[var(--text-muted)]" />
              <div className="text-sm font-medium text-[var(--text-primary)]">
                اسأل عن مصاريفك أو ميزانيتك بالدارجة أو العربية
              </div>
              <p className="text-xs text-[var(--text-muted)] max-w-md">
                اختر أحد الأسئلة الجاهزة أعلاه أو اكتب سؤالك في الأسفل ليقوم النموذج المحلي بتحليل أرقامك الحالية.
              </p>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex items-start gap-2.5 ${
                  msg.role === 'user' ? 'justify-start' : 'justify-start'
                }`}
              >
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                    msg.role === 'user'
                      ? 'bg-[var(--bg-raised)] text-[var(--text-secondary)]'
                      : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  }`}
                >
                  {msg.role === 'user' ? (
                    <UserIcon size={15} strokeWidth={1.5} />
                  ) : (
                    <Bot size={15} strokeWidth={1.5} />
                  )}
                </div>

                <div
                  className={`flex-1 rounded-xl px-3.5 py-2.5 text-sm leading-relaxed border ${
                    msg.role === 'user'
                      ? 'bg-[var(--bg-raised)] border-[var(--hairline)] text-[var(--text-primary)]'
                      : 'bg-[var(--bg-card)] border-[var(--hairline)] text-[var(--text-primary)]'
                  }`}
                >
                  <div className="whitespace-pre-wrap">
                    {streamingMsgId === msg.id ? (
                      <>
                        {streamedText}
                        <span
                          className="ai-caret inline-block w-1.5 h-4 align-middle ms-1 bg-[var(--accent)]"
                          aria-hidden="true"
                        />
                      </>
                    ) : (
                      msg.content
                    )}
                  </div>
                  {msg.role === 'assistant' && msg.modelUsed && (
                    <div className="mt-2 pt-1.5 border-t border-[var(--hairline)] flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                      <span>
                        {msg.provider === 'ollama'
                          ? `Ollama (${msg.modelUsed})`
                          : 'التحليل المحلي'}
                      </span>
                      {typeof msg.latencyMs === 'number' && msg.latencyMs > 0 && (
                        <bdi dir="ltr" className="font-mono-num">
                          {(msg.latencyMs / 1000).toFixed(1)}s
                        </bdi>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}

          {sending && (
            <div className="flex items-start gap-2.5" role="status" aria-live="polite">
              <div className="w-7 h-7 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0 mt-0.5">
                <Bot size={15} strokeWidth={1.5} />
              </div>

              <div className="flex-1 rounded-xl px-3.5 py-3 bg-[var(--bg-card)] border border-[var(--hairline)] space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[var(--text-secondary)]">
                    {ollamaStatus?.available && aiMode !== 'local-only'
                      ? `Ollama (${selectedModel || ollamaStatus.model})`
                      : ollamaStatus?.embedded?.loaded && aiMode !== 'local-only'
                        ? 'النموذج المدمج Qwen2.5'
                        : 'المحرك التحليلي المحلي'}
                  </span>
                  <bdi dir="ltr" className="font-mono-num text-[var(--text-muted)]">
                    {(elapsedMs / 1000).toFixed(1)}s
                  </bdi>
                </div>

                <div className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
                  <span className="inline-flex items-center gap-1" aria-hidden="true">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] ai-dot-1" />
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] ai-dot-2" />
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] ai-dot-3" />
                  </span>
                  <span>{THINKING_PHASES[thinkingStepIndex]}</span>
                </div>

                <div className="h-1 w-full rounded-full bg-[var(--bg-raised)] overflow-hidden">
                  <div className="h-full w-2/5 rounded-full bg-[var(--accent)] ai-rail-bar" />
                </div>

                <div className="space-y-1.5 pt-0.5" aria-hidden="true">
                  <div className="h-2 w-4/5 rounded bg-[var(--bg-raised)]" />
                  <div className="h-2 w-3/5 rounded bg-[var(--bg-raised)]" />
                </div>
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleAsk(question);
          }}
          className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
        >
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="اكتب سؤالك هنا، مثلاً: كيفاش نقدر نوفر هاد الشهر؟"
            className="ledger-input flex-1 h-11 px-3.5 rounded-xl text-sm"
          />
          <button
            type="submit"
            disabled={sending || !question.trim()}
            className="ledger-btn-primary h-11 px-5 rounded-xl text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50 shrink-0"
          >
            <Send size={18} strokeWidth={1.5} className="rtl:scale-x-[-1]" />
            <span>{sending ? 'جاري الرد' : 'إرسال'}</span>
          </button>
        </form>
      </section>
    </div>
  );
}
