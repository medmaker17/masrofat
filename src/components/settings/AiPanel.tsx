'use client';

import React, { useEffect, useState } from 'react';
import { AlertTriangle, Cpu } from 'lucide-react';
import { loadEmbeddedModel, unloadEmbeddedModel } from '@/lib/ai/embedded-llm';
import {
  isPaidCloudOllamaTarget,
  type AIMode,
  type AIProviderPref,
} from '@/lib/ai/ollama-provider';
import {
  getAiStatus,
  getSavedAiPrefs,
  saveAiPrefs,
  testAiConnection,
  type ExtendedAiStatus,
} from '@/lib/local-runtime/client';

interface AiPanelProps {
  isOnline: boolean;
}

export function AiPanel({ isOnline }: AiPanelProps) {
  const [ollamaStatus, setOllamaStatus] = useState<ExtendedAiStatus | null>(null);
  const [preferredModel, setPreferredModel] = useState('');
  const [aiMode, setAiMode] = useState<AIMode>('auto');
  const [aiProvider, setAiProvider] = useState<AIProviderPref>('auto');
  const [ollamaUrl, setOllamaUrl] = useState('');
  const [testingAi, setTestingAi] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<string | null>(null);
  const [embedProgress, setEmbedProgress] = useState<number | null>(null);
  const [embedError, setEmbedError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const saved = getSavedAiPrefs();
    setAiMode(saved.mode);
    setAiProvider(saved.provider);
    setOllamaUrl(saved.ollamaUrl);
    if (saved.model) setPreferredModel(saved.model);

    getAiStatus(saved.model || undefined).then((data) => {
      if (!active) return;
      setOllamaStatus(data);
      if (!saved.model && data.model) {
        setPreferredModel(data.model);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  async function handleTestOllama() {
    setTestingAi(true);
    setAiTestResult(null);
    try {
      const res = await testAiConnection(preferredModel || undefined);
      setOllamaStatus(res.status);
      if (res.sample.provider === 'ollama') {
        setAiTestResult(
          `نجح الاختبار عبر Ollama (${res.sample.modelUsed}) خلال ${(res.sample.latencyMs / 1000).toFixed(1)} ثانية`
        );
      } else {
        setAiTestResult('Ollama غير متاح حالياً — تم التحليل بالمحرك المحلي بنجاح');
      }
    } catch {
      setAiTestResult('تعذر الاتصال بخادم Ollama، المحرك المحلي يعمل كبديل تلقائي');
    } finally {
      setTestingAi(false);
    }
  }

  async function handleToggleEmbeddedModel() {
    setEmbedError(null);
    if (ollamaStatus?.embedded?.loaded) {
      await unloadEmbeddedModel();
      const updated = await getAiStatus(preferredModel || undefined);
      setOllamaStatus(updated);
      return;
    }
    try {
      setEmbedProgress(0);
      const allowRemote = !ollamaStatus?.embedded?.present;
      await loadEmbeddedModel((pct) => setEmbedProgress(pct), allowRemote);
      const updated = await getAiStatus(preferredModel || undefined);
      setOllamaStatus(updated);
    } catch (err) {
      setEmbedError(err instanceof Error ? err.message : 'تعذر تحميل النموذج المدمج');
    } finally {
      setEmbedProgress(null);
    }
  }

  return (
    <section className="ledger-card rounded-2xl p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Cpu size={18} strokeWidth={1.5} className="text-[var(--accent)]" />
          <h2 className="text-base font-medium text-[var(--text-primary)]">
            حالة الذكاء الاصطناعي المحلي
          </h2>
        </div>

        <button
          type="button"
          disabled={testingAi}
          onClick={handleTestOllama}
          className="ledger-btn-secondary h-8 px-3 rounded-lg text-xs font-medium disabled:opacity-50"
        >
          {testingAi ? 'جاري الاختبار' : 'اختبار Ollama الآن'}
        </button>
      </div>

      <div className="p-3.5 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-3 text-sm">
        <div className="flex items-center justify-between">
          <span className="text-[var(--text-secondary)]">محرك الدارجة المحلي</span>
          <span className="text-xs px-2 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)]">
            نشط دائماً
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-[var(--text-secondary)]">
            خادم Ollama (<bdi dir="ltr">{ollamaStatus?.model || 'qwen2.5-coder:1.5b'}</bdi>)
          </span>
          <span
            className={`text-xs px-2 py-0.5 rounded ${
              ollamaStatus?.available
                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'bg-[var(--bg-raised)] text-[var(--text-muted)]'
            }`}
          >
            {ollamaStatus?.available ? 'متصل' : 'غير متصل'}
          </span>
        </div>

        <div className="pt-2 border-t border-[var(--hairline)] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-sm text-[var(--text-primary)]">
                النموذج المدمج (<bdi dir="ltr">Qwen2.5 1.5B</bdi>)
              </div>
              <div className="text-xs text-[var(--text-muted)]">
                {ollamaStatus?.embedded?.loaded
                  ? 'جاهز في الذاكرة للعمل دون إنترنت'
                  : ollamaStatus?.embedded?.present
                    ? 'مضمّن داخل التطبيق وجاهز للتشغيل'
                    : 'متاح للتحميل التلقائي عند الحاجة'}
              </div>
            </div>
            <button
              type="button"
              disabled={
                embedProgress !== null ||
                (!isOnline && !ollamaStatus?.embedded?.present && !ollamaStatus?.embedded?.loaded)
              }
              onClick={handleToggleEmbeddedModel}
              className="ledger-btn-secondary h-8 px-3 rounded-lg text-xs font-medium disabled:opacity-50"
            >
              {embedProgress !== null
                ? `جاري التحميل ${embedProgress}%`
                : ollamaStatus?.embedded?.loaded
                  ? 'تفريغ من الذاكرة'
                  : 'تحميل وتشغيل النموذج'}
            </button>
          </div>

          {embedProgress !== null && (
            <div className="w-full h-1.5 rounded-full bg-[var(--bg-raised)] overflow-hidden">
              <div
                className="h-full bg-[var(--accent)] transition-[width] duration-200"
                style={{ width: `${embedProgress}%` }}
              />
            </div>
          )}
          {embedError && (
            <div className="text-xs text-[var(--negative)]">{embedError}</div>
          )}
        </div>

        <div className="pt-2 border-t border-[var(--hairline)] grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1">
              المزوّد المفضّل
            </label>
            <select
              value={aiProvider}
              onChange={(e) => {
                const next = e.target.value as AIProviderPref;
                setAiProvider(next);
                saveAiPrefs({ provider: next });
              }}
              className="ledger-input w-full h-9 px-2.5 rounded-lg text-xs"
            >
              <option value="auto">تلقائي (Ollama ثم المدمج)</option>
              <option value="ollama">Ollama فقط</option>
              <option value="embedded">النموذج المدمج فقط</option>
              <option value="local">محلي سريع فقط</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1">
              وضع التشغيل
            </label>
            <select
              value={aiMode}
              onChange={(e) => {
                const next = e.target.value as AIMode;
                setAiMode(next);
                saveAiPrefs({ mode: next });
              }}
              className="ledger-input w-full h-9 px-2.5 rounded-lg text-xs"
            >
              <option value="auto">هجين ذكي (تلقائي)</option>
              <option value="ollama-first">Ollama أولاً</option>
              <option value="local-only">محلي سريع فقط</option>
            </select>
          </div>

          {ollamaStatus && ollamaStatus.installedModels.length > 0 && (
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">
                نموذج Ollama ({ollamaStatus.installedModels.length} مثبت)
              </label>
              <select
                value={preferredModel || ollamaStatus.model}
                onChange={(e) => {
                  setPreferredModel(e.target.value);
                  saveAiPrefs({ model: e.target.value });
                }}
                className="ledger-input w-full h-9 px-2.5 rounded-lg text-xs font-mono-num"
              >
                {ollamaStatus.installedModels.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1">
              رابط Ollama مخصّص (اختياري)
            </label>
            <input
              type="url"
              dir="ltr"
              value={ollamaUrl}
              onChange={(e) => {
                setOllamaUrl(e.target.value);
                saveAiPrefs({ ollamaUrl: e.target.value.trim() });
              }}
              placeholder="http://127.0.0.1:11434"
              className="ledger-input w-full h-9 px-2.5 rounded-lg text-xs text-end"
            />
          </div>
        </div>
        {(() => {
          const check = isPaidCloudOllamaTarget(ollamaUrl, preferredModel);
          if (!check.risky) return null;
          return (
            <div className="p-3 rounded-xl bg-[var(--warning-soft)] border border-[var(--warning)]/30 flex items-start gap-2.5 text-xs text-[var(--warning)]">
              <AlertTriangle size={16} strokeWidth={1.5} className="shrink-0 mt-0.5" />
              <div>
                <div className="font-medium">تحذير تكلفة</div>
                <p className="text-[var(--text-secondary)] mt-0.5">{check.reason}</p>
              </div>
            </div>
          );
        })()}
        <p className="text-[11px] text-[var(--text-muted)]">
          عند تشغيل Ollama على المتصفح، تأكد من تفعيل <bdi dir="ltr" className="font-mono-num">OLLAMA_ORIGINS=*</bdi>.
        </p>
      </div>

      {aiTestResult && (
        <div className="p-2.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] text-xs">
          {aiTestResult}
        </div>
      )}
    </section>
  );
}
