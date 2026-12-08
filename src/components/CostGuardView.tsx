'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  ExternalLink,
  FileCode2,
  HelpCircle,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  COST_GUARD_ITEMS,
  COST_GUARD_VERIFIED_DATE,
  NETLIFY_CREDIT_RATES,
  NETLIFY_FREE_CAP,
  estimateNetlifyMonthlyCredits,
  type CostGuardItem,
  type CostGuardMitigationStatus,
  type CostRiskLevel,
} from '@/lib/cost-guard/audit-data';

type RiskFilter = 'all' | CostRiskLevel;

const RISK_META: Record<
  CostRiskLevel,
  {
    label: string;
    colorVar: string;
    bgVar: string;
  }
> = {
  danger: {
    label: 'خطر',
    colorVar: 'var(--negative)',
    bgVar: 'var(--negative-soft)',
  },
  warning: {
    label: 'تحذير',
    colorVar: 'var(--warning)',
    bgVar: 'var(--warning-soft)',
  },
  safe: {
    label: 'آمن',
    colorVar: 'var(--safe, var(--accent))',
    bgVar: 'var(--safe-soft, var(--accent-soft))',
  },
  unknown: {
    label: 'غير معروف',
    colorVar: 'var(--unknown, var(--text-muted))',
    bgVar: 'var(--unknown-soft, var(--bg-raised))',
  },
};

const MITIGATION_META: Record<
  CostGuardMitigationStatus,
  {
    label: string;
    colorVar: string;
    bgVar: string;
  }
> = {
  mitigated_in_code: {
    label: 'محمي برمجياً',
    colorVar: 'var(--safe, var(--accent))',
    bgVar: 'var(--safe-soft, var(--accent-soft))',
  },
  user_action_required: {
    label: 'يتطلب انتباه المستخدم',
    colorVar: 'var(--negative)',
    bgVar: 'var(--negative-soft)',
  },
  no_action_needed: {
    label: 'لا يلزم إجراء',
    colorVar: 'var(--text-secondary)',
    bgVar: 'var(--bg-raised)',
  },
  unknown_until_configured: {
    label: 'غير محدد حتى التهيئة',
    colorVar: 'var(--unknown, var(--text-muted))',
    bgVar: 'var(--unknown-soft, var(--bg-raised))',
  },
};

function renderRiskIcon(level: CostRiskLevel) {
  switch (level) {
    case 'danger':
      return <ShieldAlert size={18} strokeWidth={1.5} style={{ color: 'var(--negative)' }} />;
    case 'warning':
      return <AlertTriangle size={18} strokeWidth={1.5} style={{ color: 'var(--warning)' }} />;
    case 'safe':
      return (
        <CheckCircle2
          size={18}
          strokeWidth={1.5}
          style={{ color: 'var(--safe, var(--accent))' }}
        />
      );
    case 'unknown':
      return (
        <HelpCircle
          size={18}
          strokeWidth={1.5}
          style={{ color: 'var(--unknown, var(--text-muted))' }}
        />
      );
  }
}

export function CostGuardView() {
  const [riskFilter, setRiskFilter] = useState<RiskFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Estimator state (defaults reflect low-traffic personal usage under Free cap)
  const [prodDeploys, setProdDeploys] = useState<number>(4);
  const [bandwidthGb, setBandwidthGb] = useState<number>(2);
  const [requests, setRequests] = useState<number>(25000);
  const [functionGbHours, setFunctionGbHours] = useState<number>(1.5);

  const counts = useMemo(() => {
    const result: Record<CostRiskLevel, number> = {
      danger: 0,
      warning: 0,
      safe: 0,
      unknown: 0,
    };
    for (const item of COST_GUARD_ITEMS) {
      result[item.riskLevel] += 1;
    }
    return result;
  }, []);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return COST_GUARD_ITEMS.filter((item) => {
      if (riskFilter !== 'all' && item.riskLevel !== riskFilter) return false;
      if (!q) return true;
      const haystack = [
        item.title,
        item.provider,
        item.currentCost,
        item.potentialCost,
        item.planLimits,
        item.riskReason,
        item.mitigationNote,
        ...(item.codeRefs || []),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [riskFilter, searchQuery]);

  const estimate = useMemo(
    () =>
      estimateNetlifyMonthlyCredits({
        prodDeploys,
        bandwidthGb,
        requests,
        functionGbHours,
      }),
    [prodDeploys, bandwidthGb, requests, functionGbHours]
  );

  const usageRatio = Math.min(100, Math.round((estimate.totalCredits / NETLIFY_FREE_CAP) * 100));

  return (
    <div dir="rtl" className="space-y-6">
      {/* Zero-Cost Protection Summary Banner */}
      <section
        className="rounded-2xl p-5 border"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--hairline)',
        }}
      >
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'var(--safe-soft, var(--accent-soft))',
                color: 'var(--safe, var(--accent))',
              }}
            >
              <ShieldCheck size={18} strokeWidth={1.5} />
            </div>
            <div className="space-y-1">
              <h1 className="text-lg font-medium text-[var(--text-primary)]">
                وضع الأوفلاين المجاني 100% ($0) — حارس التكاليف
              </h1>
              <p className="text-sm text-[var(--text-secondary)]">
                التكلفة الفعلية الحالية للتشغيل هي{' '}
                <span className="font-mono-num font-medium" style={{ color: 'var(--safe, var(--accent))' }}>
                  $0
                </span>{' '}
                مع صفر مخاطر دفع نشطة: تم تعطيل الاتصال السحابي المدفوع وحظر نماذج :cloud السحابية واستبعاد الملفات الضخمة برمجياً.
              </p>
            </div>
          </div>

          <div
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs shrink-0 self-start md:self-center"
            style={{
              backgroundColor: 'var(--bg-page)',
              borderColor: 'var(--hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <span>تاريخ التحقق:</span>
            <span className="font-mono-num font-medium text-[var(--text-primary)]">
              {COST_GUARD_VERIFIED_DATE}
            </span>
          </div>
        </div>

        {/* 4 Count Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-5">
          {(['danger', 'warning', 'safe', 'unknown'] as CostRiskLevel[]).map((level) => {
            const meta = RISK_META[level];
            const active = riskFilter === level;
            return (
              <button
                key={level}
                type="button"
                onClick={() => setRiskFilter(active ? 'all' : level)}
                className="text-start rounded-xl p-3.5 border transition-colors"
                style={{
                  backgroundColor: active ? meta.bgVar : 'var(--bg-page)',
                  borderColor: active ? meta.colorVar : 'var(--hairline)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-[var(--text-secondary)]">{meta.label}</span>
                  {renderRiskIcon(level)}
                </div>
                <div
                  className="text-2xl font-medium font-mono-num mt-2"
                  style={{ color: meta.colorVar }}
                >
                  {counts[level]}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Interactive Netlify Credit Estimator */}
      <section
        className="rounded-2xl p-5 border space-y-4"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--hairline)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calculator size={18} strokeWidth={1.5} style={{ color: 'var(--accent)' }} />
            <h2 className="text-base font-medium text-[var(--text-primary)]">
              حاسبة أرصدة Netlify الشهرية التقديرية
            </h2>
          </div>
          <span className="text-xs text-[var(--text-muted)]">
            سقف الخطة المجانية:{' '}
            <span className="font-mono-num font-medium text-[var(--text-primary)]">
              {NETLIFY_FREE_CAP}
            </span>{' '}
            رصيد/شهر
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="block space-y-1.5">
            <span className="text-xs text-[var(--text-secondary)]">
              عمليات نشر الإنتاج ({NETLIFY_CREDIT_RATES.prodDeploy} رصيد/نشر)
            </span>
            <input
              type="number"
              min={0}
              step={1}
              value={prodDeploys}
              onChange={(e) => setProdDeploys(Math.max(0, Number(e.target.value) || 0))}
              className="ledger-input w-full rounded-xl px-3 py-2 text-sm font-mono-num"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs text-[var(--text-secondary)]">
              النطاق الترددي GB ({NETLIFY_CREDIT_RATES.bandwidthPerGb} رصيد/GB)
            </span>
            <input
              type="number"
              min={0}
              step={0.5}
              value={bandwidthGb}
              onChange={(e) => setBandwidthGb(Math.max(0, Number(e.target.value) || 0))}
              className="ledger-input w-full rounded-xl px-3 py-2 text-sm font-mono-num"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs text-[var(--text-secondary)]">
              الطلبات الشهرية ({NETLIFY_CREDIT_RATES.requestsPer10k} رصيد/10 آلاف)
            </span>
            <input
              type="number"
              min={0}
              step={5000}
              value={requests}
              onChange={(e) => setRequests(Math.max(0, Number(e.target.value) || 0))}
              className="ledger-input w-full rounded-xl px-3 py-2 text-sm font-mono-num"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs text-[var(--text-secondary)]">
              حوسبة الدوال GB-ساعة ({NETLIFY_CREDIT_RATES.functionGbHour} رصيد/GB-ساعة)
            </span>
            <input
              type="number"
              min={0}
              step={0.5}
              value={functionGbHours}
              onChange={(e) => setFunctionGbHours(Math.max(0, Number(e.target.value) || 0))}
              className="ledger-input w-full rounded-xl px-3 py-2 text-sm font-mono-num"
            />
          </label>
        </div>

        {/* Result bar */}
        <div
          className="rounded-xl p-4 border space-y-3"
          style={{
            backgroundColor: 'var(--bg-page)',
            borderColor: estimate.exceedsFreeCap ? 'var(--negative)' : 'var(--hairline)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="text-xs text-[var(--text-muted)]">الاستهلاك الشهري المقدّر</div>
              <div className="flex items-baseline gap-2">
                <span
                  className="text-2xl font-medium font-mono-num"
                  style={{
                    color: estimate.exceedsFreeCap
                      ? 'var(--negative)'
                      : 'var(--safe, var(--accent))',
                  }}
                >
                  {estimate.totalCredits}
                </span>
                <span className="text-xs text-[var(--text-secondary)] font-mono-num">
                  / {NETLIFY_FREE_CAP} رصيد
                </span>
              </div>
            </div>

            <span
              className="text-xs px-3 py-1 rounded-lg font-medium"
              style={{
                backgroundColor: estimate.exceedsFreeCap
                  ? 'var(--negative-soft)'
                  : 'var(--safe-soft, var(--accent-soft))',
                color: estimate.exceedsFreeCap
                  ? 'var(--negative)'
                  : 'var(--safe, var(--accent))',
              }}
            >
              {estimate.exceedsFreeCap
                ? `يتجاوز السقف المجاني بـ ${Math.abs(estimate.remainingFreeCredits)} رصيد (يتوقف الموقع على Free دون رسوم)`
                : `ضمن السقف المجاني — متبقي ${estimate.remainingFreeCredits} رصيد`}
            </span>
          </div>

          <div
            className="w-full h-2 rounded-full overflow-hidden"
            style={{ backgroundColor: 'var(--bg-raised)' }}
          >
            <div
              className="h-full transition-all duration-200"
              style={{
                width: `${usageRatio}%`,
                backgroundColor: estimate.exceedsFreeCap
                  ? 'var(--negative)'
                  : 'var(--safe, var(--accent))',
              }}
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs text-[var(--text-secondary)]">
            <div>
              النشر:{' '}
              <span className="font-mono-num text-[var(--text-primary)]">
                {estimate.breakdown.prodDeploys}
              </span>
            </div>
            <div>
              النطاق:{' '}
              <span className="font-mono-num text-[var(--text-primary)]">
                {estimate.breakdown.bandwidthGb}
              </span>
            </div>
            <div>
              الطلبات:{' '}
              <span className="font-mono-num text-[var(--text-primary)]">
                {estimate.breakdown.requests}
              </span>
            </div>
            <div>
              الحوسبة:{' '}
              <span className="font-mono-num text-[var(--text-primary)]">
                {estimate.breakdown.functionGbHours}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Filter Chips & Search */}
      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setRiskFilter('all')}
            className="px-3 py-1.5 rounded-lg text-xs border transition-colors"
            style={{
              backgroundColor: riskFilter === 'all' ? 'var(--accent-soft)' : 'var(--bg-card)',
              borderColor: riskFilter === 'all' ? 'var(--accent)' : 'var(--hairline)',
              color: riskFilter === 'all' ? 'var(--accent)' : 'var(--text-secondary)',
            }}
          >
            الكل (<span className="font-mono-num">{COST_GUARD_ITEMS.length}</span>)
          </button>

          {(['danger', 'warning', 'safe', 'unknown'] as CostRiskLevel[]).map((level) => {
            const meta = RISK_META[level];
            const active = riskFilter === level;
            return (
              <button
                key={level}
                type="button"
                onClick={() => setRiskFilter(level)}
                className="px-3 py-1.5 rounded-lg text-xs border transition-colors"
                style={{
                  backgroundColor: active ? meta.bgVar : 'var(--bg-card)',
                  borderColor: active ? meta.colorVar : 'var(--hairline)',
                  color: active ? meta.colorVar : 'var(--text-secondary)',
                }}
              >
                {meta.label} (<span className="font-mono-num">{counts[level]}</span>)
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-72">
          <Search
            size={18}
            strokeWidth={1.5}
            className="absolute start-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث في البنود والملفات..."
            className="ledger-input w-full rounded-xl ps-10 pe-3 py-2 text-sm"
          />
        </div>
      </section>

      {/* Audit Item Cards */}
      <section className="grid grid-cols-1 gap-4">
        {filteredItems.map((item) => (
          <AuditItemCard key={item.id} item={item} />
        ))}

        {filteredItems.length === 0 && (
          <div
            className="rounded-2xl p-8 border text-center text-sm text-[var(--text-muted)]"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--hairline)',
            }}
          >
            لا توجد بنود مطابقة لمعايير التصفية الحالية.
          </div>
        )}
      </section>
    </div>
  );
}

function AuditItemCard({ item }: { item: CostGuardItem }) {
  const riskMeta = RISK_META[item.riskLevel];
  const mitigationMeta = MITIGATION_META[item.mitigationStatus];

  return (
    <article
      className="rounded-2xl p-5 border space-y-4"
      style={{
        backgroundColor: 'var(--bg-card)',
        borderColor: 'var(--hairline)',
      }}
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="mt-0.5 shrink-0">{renderRiskIcon(item.riskLevel)}</div>
          <div className="space-y-0.5">
            <h3 className="text-base font-medium text-[var(--text-primary)]">{item.title}</h3>
            <div className="text-xs text-[var(--text-muted)]">{item.provider}</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span
            className="text-xs px-2.5 py-1 rounded-md font-medium"
            style={{
              backgroundColor: riskMeta.bgVar,
              color: riskMeta.colorVar,
            }}
          >
            {riskMeta.label}
          </span>
          <span
            className="text-xs px-2.5 py-1 rounded-md"
            style={{
              backgroundColor: mitigationMeta.bgVar,
              color: mitigationMeta.colorVar,
            }}
          >
            {mitigationMeta.label}
          </span>
        </div>
      </div>

      {/* Current vs Potential Cost */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div
          className="rounded-xl p-3 border space-y-1"
          style={{
            backgroundColor: 'var(--bg-page)',
            borderColor: 'var(--hairline)',
          }}
        >
          <div className="text-xs text-[var(--text-muted)]">التكلفة الفعلية الآن</div>
          <div className="text-sm font-medium text-[var(--text-primary)] font-mono-num">
            {item.currentCost}
          </div>
        </div>

        <div
          className="rounded-xl p-3 border space-y-1"
          style={{
            backgroundColor: 'var(--bg-page)',
            borderColor: 'var(--hairline)',
          }}
        >
          <div className="text-xs text-[var(--text-muted)]">التكلفة المحتملة</div>
          <div className="text-sm font-medium text-[var(--text-primary)] font-mono-num">
            {item.potentialCost}
          </div>
        </div>
      </div>

      {/* Plan Limits & Risk Reason */}
      <div className="space-y-2 text-sm">
        <div className="text-[var(--text-secondary)]">
          <span className="font-medium text-[var(--text-primary)]">حدود الخطة: </span>
          {item.planLimits}
        </div>
        <div className="text-[var(--text-secondary)]">
          <span className="font-medium text-[var(--text-primary)]">سبب التصنيف: </span>
          {item.riskReason}
        </div>
        <div className="text-[var(--text-secondary)]">
          <span className="font-medium text-[var(--text-primary)]">التخفيف والحماية: </span>
          {item.mitigationNote}
        </div>
      </div>

      {/* Code refs */}
      {item.codeRefs && item.codeRefs.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)]">
            <FileCode2 size={15} strokeWidth={1.5} />
            <span>المسارات:</span>
          </span>
          {item.codeRefs.map((ref) => (
            <code
              key={ref}
              dir="ltr"
              className="text-xs font-mono-num px-2 py-0.5 rounded-md border"
              style={{
                backgroundColor: 'var(--bg-page)',
                borderColor: 'var(--hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              {ref}
            </code>
          ))}
        </div>
      )}

      {/* Footer: Sources + Verified Date */}
      <div
        className="pt-3 border-t flex flex-wrap items-center justify-between gap-2 text-xs"
        style={{ borderColor: 'var(--hairline)' }}
      >
        <div className="flex flex-wrap items-center gap-3">
          {item.sources.length > 0 ? (
            item.sources.map((src) => (
              <a
                key={src.url}
                href={src.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 hover:underline"
                style={{ color: 'var(--accent)' }}
              >
                <span>{src.label}</span>
                <ExternalLink size={14} strokeWidth={1.5} />
              </a>
            ))
          ) : (
            <span className="text-[var(--text-muted)]">لا يوجد مصدر رسمي قبل تحديد المسجّل</span>
          )}
        </div>

        <span className="text-[var(--text-muted)]">
          تاريخ التحقق: <span className="font-mono-num">{item.verifiedAt}</span>
        </span>
      </div>
    </article>
  );
}
