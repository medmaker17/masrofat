'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Cpu,
  Loader2,
  Mic,
  MicOff,
  Plus,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { parseDarijaTransaction } from '@/lib/ai/darija-engine';
import type { AIMode } from '@/lib/ai/ollama-provider';
import { AI_ENABLED, resolveRuntimeAiEnabled } from '@/lib/variant';
import {
  getAiStatus,
  getSavedAiPrefs,
  parseSmartInput,
  saveAiPrefs,
} from '@/lib/local-runtime/client';
import type {
  Category,
  Outing,
  ParsedTransactionItem,
  TransactionType,
  UserCategoryRule,
  Wallet,
} from '@/types';
import { formatDZD, getTodayISO } from './format';

interface EditableParsedItem {
  localId: string;
  type: TransactionType;
  amount: string;
  description: string;
  categoryId: string;
  originalCategoryId: string;
  walletId: string;
  toWalletId: string;
  outingId: string;
  date: string;
  confidence: number;
}

interface SmartInputBarProps {
  categories: Category[];
  wallets: Wallet[];
  outings: Outing[];
  userRules: UserCategoryRule[];
  isOnline: boolean;
  aiEnabled?: boolean;
  onSaveItems: (
    items: Array<{
      type: TransactionType;
      amount: number;
      description: string;
      categoryId: string | null;
      walletId: string;
      toWalletId: string | null;
      outingId: string | null;
      date: string;
      source: 'ai';
    }>,
    learnedCorrections: Array<{
      keyword: string;
      categoryId: string;
      type: 'expense' | 'income';
    }>
  ) => Promise<void>;
}

function makeId(): string {
  return Math.random().toString(36).slice(2, 10);
}

export function SmartInputBar({
  categories,
  wallets,
  outings,
  userRules,
  isOnline,
  aiEnabled: aiEnabledProp,
  onSaveItems,
}: SmartInputBarProps) {
  const aiEnabled = aiEnabledProp ?? resolveRuntimeAiEnabled();
  const [text, setText] = useState('');
  const [parsing, setParsing] = useState(false);
  const [parseElapsedMs, setParseElapsedMs] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rawInput, setRawInput] = useState('');
  const [provider, setProvider] = useState<'local-darija' | 'ollama'>('local-darija');
  const [modelUsed, setModelUsed] = useState<string>('');
  const [latencyMs, setLatencyMs] = useState<number>(0);
  const [aiMode, setAiMode] = useState<AIMode>('auto');
  const [ollamaInfo, setOllamaInfo] = useState<{
    available: boolean;
    model: string;
    embeddedLoaded: boolean;
  }>({
    available: false,
    model: '',
    embeddedLoaded: false,
  });
  const [clarificationQuestion, setClarificationQuestion] = useState<string | null>(null);
  const [clarificationOptions, setClarificationOptions] = useState<string[]>([]);
  const [draftItems, setDraftItems] = useState<EditableParsedItem[]>([]);
  const [listeningVoice, setListeningVoice] = useState(false);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  function toggleVoiceInput() {
    if (listeningVoice && recognitionRef.current) {
      recognitionRef.current.stop();
      setListeningVoice(false);
      return;
    }
    if (typeof window === 'undefined') return;
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setError('المتصفح الحالي لا يدعم التعرف الصوتي المدمج — جرّب Chrome أو Safari');
      return;
    }
    setError(null);
    const rec = new SpeechRec();
    rec.lang = 'ar-DZ';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript?.trim();
      if (transcript) {
        setText((prev) => (prev ? `${prev} و ${transcript}` : transcript));
      }
    };
    rec.onerror = () => {
      setListeningVoice(false);
      setError('تعذر التقاط الصوت — تأكد من إذن الميكروفون');
    };
    rec.onend = () => {
      setListeningVoice(false);
    };
    recognitionRef.current = rec;
    setListeningVoice(true);
    try {
      rec.start();
    } catch {
      setListeningVoice(false);
    }
  }

  useEffect(() => {
    if (!aiEnabled) return;
    let active = true;
    const saved = getSavedAiPrefs();
    setAiMode(saved.mode);
    getAiStatus(saved.model || undefined).then((st) => {
      if (active) {
        setOllamaInfo({
          available: st.available,
          model: st.model,
          embeddedLoaded: Boolean(st.embedded?.loaded),
        });
      }
    });
    return () => {
      active = false;
    };
  }, [isOnline]);

  useEffect(() => {
    if (!parsing) {
      setParseElapsedMs(0);
      return;
    }
    const started = Date.now();
    const timer = setInterval(() => {
      setParseElapsedMs(Date.now() - started);
    }, 100);
    return () => clearInterval(timer);
  }, [parsing]);

  const defaultWallet = useMemo(() => {
    return (
      wallets.find((w) => w.isDefault) ||
      wallets.find((w) => w.name === 'الكاش') ||
      wallets[0] ||
      null
    );
  }, [wallets]);

  const activeOutings = useMemo(
    () => outings.filter((o) => o.status === 'active'),
    [outings]
  );

  function mapParsedToEditable(items: ParsedTransactionItem[]): EditableParsedItem[] {
    const today = getTodayISO();
    return items.map((item) => {
      const type: TransactionType = item.type || 'expense';
      const matchingCats = categories.filter((c) => c.type === (type === 'income' ? 'income' : 'expense'));
      const matchedCat =
        (item.categoryId && matchingCats.find((c) => c.id === item.categoryId)) ||
        (item.categoryName &&
          matchingCats.find((c) => c.name === item.categoryName)) ||
        matchingCats.find((c) => c.name === 'أخرى') ||
        matchingCats[0];

      const resolvedWalletId =
        (item.walletId && wallets.some((w) => w.id === item.walletId) && item.walletId) ||
        (item.fromWalletId && wallets.some((w) => w.id === item.fromWalletId) && item.fromWalletId) ||
        defaultWallet?.id ||
        '';

      const resolvedToWalletId =
        (item.toWalletId && wallets.some((w) => w.id === item.toWalletId) && item.toWalletId) ||
        wallets.find((w) => w.id !== resolvedWalletId)?.id ||
        '';

      const catId = type === 'transfer' ? '' : matchedCat?.id || '';

      return {
        localId: makeId(),
        type,
        amount: item.amount !== null && item.amount !== undefined ? String(item.amount) : '',
        description: item.description || '',
        categoryId: catId,
        originalCategoryId: catId,
        walletId: resolvedWalletId,
        toWalletId: type === 'transfer' ? resolvedToWalletId : '',
        outingId: '',
        date: item.date || today,
        confidence: item.confidence ?? 0.7,
      };
    });
  }

  async function runParse(inputText: string) {
    const trimmed = inputText.trim();
    if (!trimmed) return;

    setError(null);
    setParsing(true);

    try {
      const data = await parseSmartInput(trimmed, getTodayISO(), { mode: aiMode });
      if (data) {
        setRawInput(data.rawInput || trimmed);
        setProvider(data.provider || 'local-darija');
        setModelUsed(data.modelUsed || '');
        setLatencyMs(data.latencyMs || 0);
        setClarificationQuestion(
          data.needsClarification ? data.clarificationQuestion || 'يرجى مراجعة التفاصيل' : null
        );
        setClarificationOptions(
          Array.isArray(data.clarificationOptions)
            ? data.clarificationOptions
                .map((opt: string | { label?: string; value?: string }) =>
                  typeof opt === 'string' ? opt : opt.label || opt.value || ''
                )
                .filter(Boolean)
            : []
        );
        setDraftItems(mapParsedToEditable(data.items || []));
        setParsing(false);
        return;
      }

      // Offline or API fallback: run local Darija NLP engine directly
      const localResult = parseDarijaTransaction(trimmed, {
        userRules: userRules.map((r) => ({
          keyword: r.keyword,
          categoryName: r.categoryName || '',
          type: r.type,
        })),
        knownWallets: wallets.map((w) => w.name),
        knownCategories: categories.map((c) => c.name),
      });

      setRawInput(trimmed);
      setProvider('local-darija');
      setModelUsed('local-darija');
      setLatencyMs(0);
      setClarificationQuestion(
        localResult.needsClarification
          ? localResult.clarificationQuestion || 'يرجى مراجعة التفاصيل'
          : null
      );
      setClarificationOptions(
        (localResult.clarificationOptions || [])
          .map((opt) => (typeof opt === 'string' ? opt : opt.label || opt.value || ''))
          .filter(Boolean)
      );
      setDraftItems(mapParsedToEditable(localResult.items));
    } catch {
      setError('تعذر تحليل النص، يرجى المحاولة مرة أخرى');
    } finally {
      setParsing(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    runParse(text);
  }

  function handleClarificationOption(opt: string) {
    const updatedText = `${text.trim()} ${opt}`.trim();
    setText(updatedText);
    runParse(updatedText);
  }

  function updateDraftItem(localId: string, patch: Partial<EditableParsedItem>) {
    setDraftItems((prev) =>
      prev.map((item) => {
        if (item.localId !== localId) return item;
        const next = { ...item, ...patch };
        if (patch.type && patch.type !== item.type) {
          if (patch.type === 'transfer') {
            next.categoryId = '';
            next.toWalletId =
              next.toWalletId || wallets.find((w) => w.id !== next.walletId)?.id || '';
          } else {
            const matchingCats = categories.filter((c) => c.type === patch.type);
            next.categoryId = matchingCats[0]?.id || '';
            next.toWalletId = '';
          }
        }
        return next;
      })
    );
  }

  function removeDraftItem(localId: string) {
    setDraftItems((prev) => prev.filter((i) => i.localId !== localId));
  }

  function handleCancel() {
    setDraftItems([]);
    setRawInput('');
    setClarificationQuestion(null);
    setClarificationOptions([]);
    setError(null);
  }

  async function handleConfirmSave() {
    setError(null);
    if (draftItems.length === 0) return;

    const prepared: Array<{
      type: TransactionType;
      amount: number;
      description: string;
      categoryId: string | null;
      walletId: string;
      toWalletId: string | null;
      outingId: string | null;
      date: string;
      source: 'ai';
    }> = [];

    const learnedCorrections: Array<{
      keyword: string;
      categoryId: string;
      type: 'expense' | 'income';
    }> = [];

    for (const item of draftItems) {
      const amountNum = Number(item.amount);
      if (!Number.isFinite(amountNum) || amountNum <= 0) {
        setError('يرجى إدخال مبلغ صحيح أكبر من صفر لكل عملية');
        return;
      }
      if (!item.description.trim()) {
        setError('يرجى إدخال وصف لكل عملية');
        return;
      }
      if (!item.walletId) {
        setError('يرجى اختيار المحفظة');
        return;
      }
      if (item.type === 'transfer' && (!item.toWalletId || item.toWalletId === item.walletId)) {
        setError('يرجى اختيار محفظة وجهة مختلفة للتحويل');
        return;
      }

      prepared.push({
        type: item.type,
        amount: amountNum,
        description: item.description.trim(),
        categoryId: item.type === 'transfer' ? null : item.categoryId || null,
        walletId: item.walletId,
        toWalletId: item.type === 'transfer' ? item.toWalletId : null,
        outingId: item.type === 'expense' && item.outingId ? item.outingId : null,
        date: item.date || getTodayISO(),
        source: 'ai',
      });

      if (
        item.type !== 'transfer' &&
        item.categoryId &&
        item.categoryId !== item.originalCategoryId &&
        item.description.trim()
      ) {
        learnedCorrections.push({
          keyword: item.description.trim(),
          categoryId: item.categoryId,
          type: item.type,
        });
      }
    }

    setSaving(true);
    try {
      await onSaveItems(prepared, learnedCorrections);
      setText('');
      handleCancel();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ العمليات');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      className="space-y-3"
      aria-label={AI_ENABLED ? 'الإدخال الذكي بالدارجة' : 'إدخال سريع بالدارجة'}
    >
      <form onSubmit={handleSubmit} className="ledger-card rounded-2xl p-3 sm:p-4">
        {AI_ENABLED && (
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-[var(--text-secondary)]">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  (ollamaInfo.available || ollamaInfo.embeddedLoaded) && aiMode !== 'local-only'
                    ? 'bg-[var(--accent)]'
                    : 'bg-[var(--text-muted)]'
                }`}
                aria-hidden="true"
              />
              {ollamaInfo.available && aiMode !== 'local-only' ? (
                <span>
                  Ollama متصل (<bdi dir="ltr" className="font-mono-num">{ollamaInfo.model}</bdi>)
                </span>
              ) : ollamaInfo.embeddedLoaded && aiMode !== 'local-only' ? (
                <span>النموذج المدمج جاهز</span>
              ) : (
                <span>محرك الدارجة المحلي</span>
              )}
            </div>

            <select
              value={aiMode}
              onChange={(e) => {
                const next = e.target.value as AIMode;
                setAiMode(next);
                saveAiPrefs({ mode: next });
              }}
              aria-label="وضع الذكاء الاصطناعي"
              className="ledger-input h-7 px-2 rounded-md text-xs"
            >
              <option value="auto">هجين ذكي (تلقائي)</option>
              <option value="ollama-first">Ollama أولاً</option>
              <option value="local-only">محلي سريع فقط</option>
            </select>
          </div>
        )}

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative flex-1 flex items-center">
            <Sparkles
              size={18}
              strokeWidth={1.5}
              className="absolute start-3 text-[var(--accent)] pointer-events-none"
            />
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={
                listeningVoice
                  ? 'جاري الاستماع بالدارجة...'
                  : 'اكتب بالدارجة أو العربية: 10 دج مية، 500 دج بنزين، دخلتلي 50000 دج'
              }
              className="ledger-input w-full h-11 ps-10 pe-11 rounded-xl text-sm sm:text-base"
            />
            <button
              type="button"
              onClick={toggleVoiceInput}
              aria-label={listeningVoice ? 'إيقاف الإدخال الصوتي' : 'إدخال بالصوت بالدارجة'}
              title={listeningVoice ? 'إيقاف الاستماع' : 'تسجيل مصروف بالصوت'}
              className={`absolute end-2 w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${
                listeningVoice
                  ? 'bg-[var(--negative-soft)] text-[var(--negative)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--accent)] hover:bg-[var(--bg-raised)]'
              }`}
            >
              {listeningVoice ? (
                <MicOff size={17} strokeWidth={1.5} />
              ) : (
                <Mic size={17} strokeWidth={1.5} />
              )}
            </button>
          </div>
          <button
            type="submit"
            disabled={parsing || !text.trim()}
            className="ledger-btn-primary h-11 px-5 rounded-xl text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50 shrink-0"
          >
            {parsing ? (
              <Loader2 size={18} strokeWidth={1.5} className="animate-spin" />
            ) : (
              <Send size={18} strokeWidth={1.5} className="rtl:scale-x-[-1]" />
            )}
            <span>{parsing ? 'جاري التحليل' : 'تحليل وإدخال'}</span>
          </button>
        </div>

        {parsing && AI_ENABLED && (
          <div
            className="mt-2.5 p-2.5 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-1.5"
            role="status"
            aria-live="polite"
          >
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-2 text-[var(--text-primary)]">
                <Loader2 size={14} strokeWidth={1.5} className="animate-spin text-[var(--accent)]" />
                <span>
                  {parseElapsedMs < 700
                    ? 'جاري تحليل العبارة بالدارجة'
                    : 'جاري استخراج المبالغ والتصنيفات'}
                </span>
              </span>
              <span className="inline-flex items-center gap-2 text-[var(--text-muted)]">
                <span>
                  {ollamaInfo.available && aiMode !== 'local-only'
                    ? `Ollama (${ollamaInfo.model})`
                    : ollamaInfo.embeddedLoaded && aiMode !== 'local-only'
                      ? 'النموذج المدمج'
                      : 'محرك الدارجة المحلي'}
                </span>
                <bdi dir="ltr" className="font-mono-num">
                  {(parseElapsedMs / 1000).toFixed(1)}s
                </bdi>
              </span>
            </div>
            <div className="h-1 w-full rounded-full bg-[var(--bg-raised)] overflow-hidden">
              <div className="h-full w-2/5 rounded-full bg-[var(--accent)] ai-rail-bar" />
            </div>
          </div>
        )}

        <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
          <span>أمثلة سريعة:</span>
          {['10 دج مية', '500 دج بنزين', 'دخلتلي 50000 دج', '200 دج قهوة و 1500 دج عشاء'].map(
            (sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => {
                  setText(sample);
                  runParse(sample);
                }}
                className="px-2.5 py-1 rounded-md bg-[var(--bg-raised)] hover:text-[var(--text-primary)] transition-colors"
              >
                {sample}
              </button>
            )
          )}
        </div>
      </form>

      {error && (
        <div className="p-3 rounded-xl bg-[var(--negative-soft)] text-[var(--negative)] text-sm flex items-center gap-2">
          <AlertCircle size={18} strokeWidth={1.5} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {draftItems.length > 0 && (
        <div className="ledger-card rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--hairline)]">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-[var(--text-primary)]">
                مراجعة وتأكيد ({draftItems.length})
              </span>
              {AI_ENABLED && (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[var(--bg-raised)] text-xs text-[var(--text-secondary)]">
                  <Cpu size={14} strokeWidth={1.5} />
                  <span>
                    {provider === 'ollama'
                      ? modelUsed.includes('qwen2.5-1.5b-instruct')
                        ? 'النموذج المدمج (Qwen2.5 1.5B)'
                        : `Ollama (${modelUsed || ollamaInfo.model || 'محلي'})`
                      : 'محرك الدارجة المحلي'}
                  </span>
                  {latencyMs > 0 && (
                    <bdi dir="ltr" className="font-mono-num text-[11px] text-[var(--text-muted)]">
                      {(latencyMs / 1000).toFixed(1)}s
                    </bdi>
                  )}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={handleCancel}
              className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center gap-1"
            >
              <X size={16} strokeWidth={1.5} />
              <span>إلغاء</span>
            </button>
          </div>

          {rawInput && (
            <div className="text-xs text-[var(--text-muted)] bg-[var(--bg-raised)] px-3 py-2 rounded-lg">
              النص الأصلي: <bdi>«{rawInput}»</bdi>
            </div>
          )}

          {clarificationQuestion && (
            <div className="p-3 rounded-xl bg-[var(--warning-soft)] text-[var(--text-primary)] space-y-2">
              <div className="text-sm font-medium">{clarificationQuestion}</div>
              {clarificationOptions.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {clarificationOptions.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => handleClarificationOption(opt)}
                      className="px-3 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--hairline)] text-xs hover:border-[var(--accent)] transition-colors"
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="space-y-3">
            {draftItems.map((item, idx) => {
              const typeCats = categories.filter(
                (c) => c.type === (item.type === 'income' ? 'income' : 'expense')
              );
              return (
                <div
                  key={item.localId}
                  className="p-3.5 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono-num text-[var(--text-muted)]">
                        #{idx + 1}
                      </span>
                      <select
                        value={item.type}
                        onChange={(e) =>
                          updateDraftItem(item.localId, {
                            type: e.target.value as TransactionType,
                          })
                        }
                        className="ledger-input h-8 px-2.5 rounded-lg text-xs font-medium"
                      >
                        <option value="expense">مصروف</option>
                        <option value="income">دخل</option>
                        <option value="transfer">تحويل</option>
                      </select>
                      {item.amount && Number(item.amount) > 0 && (
                        <span className="text-xs font-mono-num text-[var(--text-secondary)]">
                          {formatDZD(Number(item.amount))}
                        </span>
                      )}
                    </div>

                    {draftItems.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeDraftItem(item.localId)}
                        className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--negative)] transition-colors"
                        aria-label="حذف البند"
                      >
                        <Trash2 size={16} strokeWidth={1.5} />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs text-[var(--text-muted)] mb-1">
                        المبلغ (دج)
                      </label>
                      <input
                        type="number"
                        min="0.01"
                        step="any"
                        dir="ltr"
                        value={item.amount}
                        onChange={(e) =>
                          updateDraftItem(item.localId, { amount: e.target.value })
                        }
                        placeholder="0"
                        className="ledger-input w-full h-9 px-3 rounded-lg text-sm font-mono-num text-end"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-[var(--text-muted)] mb-1">
                        الوصف
                      </label>
                      <input
                        type="text"
                        value={item.description}
                        onChange={(e) =>
                          updateDraftItem(item.localId, { description: e.target.value })
                        }
                        placeholder="وصف العملية"
                        className="ledger-input w-full h-9 px-3 rounded-lg text-sm"
                      />
                    </div>

                    {item.type !== 'transfer' ? (
                      <div>
                        <label className="block text-xs text-[var(--text-muted)] mb-1">
                          التصنيف
                          {item.categoryId !== item.originalCategoryId && (
                            <span className="ms-1.5 text-[var(--accent)]">(سيتم الحفظ للتعلم)</span>
                          )}
                        </label>
                        <select
                          value={item.categoryId}
                          onChange={(e) =>
                            updateDraftItem(item.localId, { categoryId: e.target.value })
                          }
                          className="ledger-input w-full h-9 px-2.5 rounded-lg text-sm"
                        >
                          {typeCats.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <div>
                        <label className="block text-xs text-[var(--text-muted)] mb-1">
                          إلى المحفظة
                        </label>
                        <select
                          value={item.toWalletId}
                          onChange={(e) =>
                            updateDraftItem(item.localId, { toWalletId: e.target.value })
                          }
                          className="ledger-input w-full h-9 px-2.5 rounded-lg text-sm"
                        >
                          {wallets
                            .filter((w) => w.id !== item.walletId)
                            .map((w) => (
                              <option key={w.id} value={w.id}>
                                {w.name}
                              </option>
                            ))}
                        </select>
                      </div>
                    )}

                    <div>
                      <label className="block text-xs text-[var(--text-muted)] mb-1">
                        {item.type === 'transfer' ? 'من المحفظة' : 'المحفظة'}
                      </label>
                      <select
                        value={item.walletId}
                        onChange={(e) =>
                          updateDraftItem(item.localId, { walletId: e.target.value })
                        }
                        className="ledger-input w-full h-9 px-2.5 rounded-lg text-sm"
                      >
                        {wallets.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs text-[var(--text-muted)] mb-1">
                        التاريخ
                      </label>
                      <input
                        type="date"
                        value={item.date}
                        onChange={(e) =>
                          updateDraftItem(item.localId, { date: e.target.value })
                        }
                        className="ledger-input w-full h-9 px-2.5 rounded-lg text-sm font-mono-num"
                      />
                    </div>

                    {item.type === 'expense' && activeOutings.length > 0 && (
                      <div>
                        <label className="block text-xs text-[var(--text-muted)] mb-1">
                          ربط بخرجة (اختياري)
                        </label>
                        <select
                          value={item.outingId}
                          onChange={(e) =>
                            updateDraftItem(item.localId, { outingId: e.target.value })
                          }
                          className="ledger-input w-full h-9 px-2.5 rounded-lg text-sm"
                        >
                          <option value="">بدون خرجة</option>
                          {activeOutings.map((o) => (
                            <option key={o.id} value={o.id}>
                              {o.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={() =>
                setDraftItems((prev) => [
                  ...prev,
                  {
                    localId: makeId(),
                    type: 'expense',
                    amount: '',
                    description: '',
                    categoryId: categories.find((c) => c.type === 'expense')?.id || '',
                    originalCategoryId: '',
                    walletId: defaultWallet?.id || '',
                    toWalletId: '',
                    outingId: '',
                    date: getTodayISO(),
                    confidence: 1,
                  },
                ])
              }
              className="ledger-btn-secondary h-9 px-3 rounded-lg text-xs flex items-center gap-1.5"
            >
              <Plus size={16} strokeWidth={1.5} />
              <span>إضافة بند آخر</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCancel}
                className="ledger-btn-secondary h-9 px-4 rounded-lg text-sm"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleConfirmSave}
                className="ledger-btn-primary h-9 px-4 rounded-lg text-sm font-medium flex items-center gap-1.5 disabled:opacity-50"
              >
                <Check size={18} strokeWidth={1.5} />
                <span>
                  {saving
                    ? 'جاري الحفظ'
                    : draftItems.length > 1
                    ? 'حفظ جميع العمليات'
                    : 'حفظ العملية'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
