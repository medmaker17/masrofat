'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Info,
  Lightbulb,
  Printer,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { computeMonthlyForecast } from '@/lib/ai/forecast';
import { generateArabicInsights, type AIInsight } from '@/lib/ai/insights-engine';
import { getReminderPrefs } from '@/lib/notifications/reminders';
import { openPrintableMonthlyReport } from '@/lib/reports/pdf-report';
import type { Budget, Category, Outing, Transaction, Wallet } from '@/types';
import {
  convertToDZD,
  filterTransactionsByPeriod,
  formatDateShort,
  formatDZD,
  getMonthLabel,
  getTodayISO,
  getWalletDisplayBalance,
  type PeriodRange,
} from './format';

interface DashboardViewProps {
  wallets: Wallet[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  outings: Outing[];
  periodRange: PeriodRange;
  onNavigateLedger: () => void;
  onNavigateBudgets: () => void;
  userName?: string;
}

export function DashboardView({
  wallets,
  categories,
  transactions,
  budgets,
  outings,
  periodRange,
  onNavigateLedger,
  onNavigateBudgets,
  userName = 'مستخدم مصروفات',
}: DashboardViewProps) {
  const [chartMode, setChartMode] = useState<'months' | 'categories'>('months');

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );
  const walletMap = useMemo(
    () => new Map(wallets.map((w) => [w.id, w])),
    [wallets]
  );
  const outingMap = useMemo(
    () => new Map(outings.map((o) => [o.id, o])),
    [outings]
  );

  const periodTransactions = useMemo(
    () => filterTransactionsByPeriod(transactions, periodRange),
    [transactions, periodRange]
  );

  const totalBalance = useMemo(
    () =>
      wallets.reduce(
        (sum, w) => sum + convertToDZD(getWalletDisplayBalance(w), w.currency),
        0
      ),
    [wallets]
  );

  const { totalIncome, totalExpense, todayExpense } = useMemo(() => {
    const today = getTodayISO();
    let inc = 0;
    let exp = 0;
    let todayExp = 0;

    for (const tx of periodTransactions) {
      if (tx.type === 'income') {
        inc += tx.amount;
      } else if (tx.type === 'expense') {
        exp += tx.amount;
      }
    }

    for (const tx of transactions) {
      if (tx.type === 'expense' && tx.date === today) {
        todayExp += tx.amount;
      }
    }

    return { totalIncome: inc, totalExpense: exp, todayExpense: todayExp };
  }, [periodTransactions, transactions]);

  const topCategories = useMemo(() => {
    const totals = new Map<string, { name: string; color: string; amount: number }>();
    for (const tx of periodTransactions) {
      if (tx.type !== 'expense') continue;
      const cat = tx.categoryId ? categoryMap.get(tx.categoryId) : undefined;
      const key = cat?.id || 'uncategorized';
      const existing = totals.get(key) || {
        name: cat?.name || 'أخرى',
        color: cat?.color || '#7b7266',
        amount: 0,
      };
      existing.amount += tx.amount;
      totals.set(key, existing);
    }
    return Array.from(totals.values())
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 6);
  }, [periodTransactions, categoryMap]);

  const monthlySeries = useMemo(() => {
    const now = new Date();
    const months: Array<{ month: string; label: string; income: number; expense: number }> = [];
    for (let i = 5; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const mStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      months.push({
        month: mStr,
        label: getMonthLabel(mStr).split(' ')[0],
        income: 0,
        expense: 0,
      });
    }
    const idxMap = new Map(months.map((m, idx) => [m.month, idx]));
    for (const tx of transactions) {
      const mStr = tx.date.slice(0, 7);
      const idx = idxMap.get(mStr);
      if (idx === undefined) continue;
      if (tx.type === 'income') months[idx].income += tx.amount;
      else if (tx.type === 'expense') months[idx].expense += tx.amount;
    }
    return months;
  }, [transactions]);

  const maxMonthlyValue = useMemo(() => {
    const max = Math.max(
      1,
      ...monthlySeries.flatMap((m) => [m.income, m.expense])
    );
    return max;
  }, [monthlySeries]);

  const monthBudgets = useMemo(() => {
    return budgets.filter((b) => b.month === periodRange.month);
  }, [budgets, periodRange.month]);

  const insightsReport = useMemo(() => {
    const budgetIncludedTx = transactions.filter((tx) => {
      if (!tx.outingId) return true;
      const outing = outingMap.get(tx.outingId);
      return outing ? outing.includeInMonthlyBudget : true;
    });

    return generateArabicInsights(
      budgetIncludedTx.map((t) => ({
        type: t.type,
        amount: t.amount,
        description: t.description,
        categoryName: t.categoryId ? categoryMap.get(t.categoryId)?.name : undefined,
        date: t.date,
      })),
      monthBudgets.map((b) => ({
        amount: b.amount,
        categoryName: b.categoryId ? categoryMap.get(b.categoryId)?.name || null : null,
      })),
      periodRange.month
    );
  }, [transactions, outingMap, categoryMap, monthBudgets, periodRange.month]);

  const recentTransactions = useMemo(
    () => periodTransactions.slice(0, 8),
    [periodTransactions]
  );

  const forecast = useMemo(
    () =>
      computeMonthlyForecast({
        transactions,
        budgets,
        outings,
        totalBalanceDzd: totalBalance,
        monthISO: periodRange.month,
        todayISO: getTodayISO(),
      }),
    [transactions, budgets, outings, totalBalance, periodRange.month]
  );

  const budgetAlerts = useMemo(() => {
    if (!getReminderPrefs().budgetAlertsEnabled) return [];
    return monthBudgets
      .map((b) => {
        const spent = b.spent ?? 0;
        const pct = b.amount > 0 ? Math.round((spent / b.amount) * 100) : 0;
        const label = b.categoryId
          ? categoryMap.get(b.categoryId)?.name || 'تصنيف'
          : 'الميزانية الشهرية العامة';
        return { id: b.id, label, pct, spent, limit: b.amount };
      })
      .filter((a) => a.pct >= 80);
  }, [monthBudgets, categoryMap]);

  function handleExportPdf() {
    openPrintableMonthlyReport({
      periodLabel: periodRange.label,
      monthLabel: getMonthLabel(periodRange.month),
      userName,
      totalBalanceDzd: totalBalance,
      totalIncome,
      totalExpense,
      topCategories: topCategories.map((c) => ({ name: c.name, amount: c.amount })),
      budgets: monthBudgets.map((b) => ({
        label: b.categoryId ? categoryMap.get(b.categoryId)?.name || 'تصنيف' : 'الميزانية العامة',
        limit: b.amount,
        spent: b.spent ?? 0,
      })),
      transactions: periodTransactions.map((tx) => ({
        date: tx.date,
        type: tx.type,
        description: tx.description,
        category: tx.categoryId ? categoryMap.get(tx.categoryId)?.name || 'أخرى' : 'أخرى',
        wallet: walletMap.get(tx.walletId)?.name || 'الكاش',
        amount: tx.amount,
      })),
    });
  }

  function renderInsightIcon(severity: AIInsight['severity']) {
    if (severity === 'warning') {
      return <AlertTriangle size={16} strokeWidth={1.5} className="text-[var(--warning)] shrink-0" />;
    }
    if (severity === 'success') {
      return <CheckCircle2 size={16} strokeWidth={1.5} className="text-[var(--accent)] shrink-0" />;
    }
    return <Info size={16} strokeWidth={1.5} className="text-[var(--text-muted)] shrink-0" />;
  }

  return (
    <div className="space-y-6">
      {budgetAlerts.length > 0 && (
        <div className="p-3.5 rounded-xl bg-[var(--warning-soft)] border border-[var(--warning)]/30 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-[var(--warning)]">
            <AlertTriangle size={16} strokeWidth={1.5} className="shrink-0" />
            <span>
              تنبيه الميزانية:{' '}
              {budgetAlerts.map((a) => `${a.label} (${a.pct}%)`).join(' · ')}
            </span>
          </div>
          <button
            type="button"
            onClick={onNavigateBudgets}
            className="text-[var(--text-primary)] font-medium hover:underline"
          >
            مراجعة الميزانيات
          </button>
        </div>
      )}

      {/* Stat Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" aria-label="ملخص الأرصدة">
        <div className="ledger-card rounded-xl p-5">
          <div className="text-sm text-[var(--text-secondary)] mb-2">إجمالي الرصيد</div>
          <div className="text-2xl sm:text-[28px] font-medium font-mono-num text-[var(--text-primary)] leading-tight">
            {formatDZD(totalBalance)}
          </div>
          <div className="mt-2 text-xs text-[var(--text-muted)]">
            عبر <span className="font-mono-num">{wallets.length}</span> محافظ
          </div>
        </div>

        <div className="ledger-card rounded-xl p-5">
          <div className="text-sm text-[var(--text-secondary)] mb-2">مجموع الدخل</div>
          <div className="text-2xl sm:text-[28px] font-medium font-mono-num text-[var(--accent)] leading-tight">
            {formatDZD(totalIncome)}
          </div>
          <div className="mt-2 text-xs text-[var(--text-muted)]">{periodRange.label}</div>
        </div>

        <div className="ledger-card rounded-xl p-5">
          <div className="text-sm text-[var(--text-secondary)] mb-2">مجموع المصاريف</div>
          <div className="text-2xl sm:text-[28px] font-medium font-mono-num text-[var(--negative)] leading-tight">
            {formatDZD(totalExpense)}
          </div>
          <div className="mt-2 text-xs text-[var(--text-muted)]">{periodRange.label}</div>
        </div>

        <div className="ledger-card rounded-xl p-5">
          <div className="text-sm text-[var(--text-secondary)] mb-2">مصروف اليوم</div>
          <div className="text-2xl sm:text-[28px] font-medium font-mono-num text-[var(--text-primary)] leading-tight">
            {formatDZD(todayExpense)}
          </div>
          <div className="mt-2 text-xs text-[var(--text-muted)] font-mono-num">
            {getTodayISO()}
          </div>
        </div>
      </section>

      {/* Monthly Forecast & Pace Comparison + PDF Report */}
      <section className="ledger-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-medium text-[var(--text-primary)]">
              التوقّع الشهري ومقارنة وتيرة الإنفاق
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              مقارنة صرفك حتى اليوم ({forecast.dayOfMonth}) مع نفس الفترة من الشهر الماضي
            </p>
          </div>

          <button
            type="button"
            onClick={handleExportPdf}
            className="ledger-btn-secondary h-9 px-3.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5"
          >
            <Printer size={15} strokeWidth={1.5} />
            <span>تصدير تقرير PDF</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-3.5 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-1">
            <div className="text-[var(--text-muted)]">مقارنة الشهر الماضي</div>
            <div className="text-sm font-medium text-[var(--text-primary)] flex items-center gap-1.5">
              {forecast.paceDeltaPercent === null ? (
                <span>لا توجد بيانات للمقارنة</span>
              ) : forecast.paceDeltaPercent <= 0 ? (
                <>
                  <TrendingDown size={15} strokeWidth={1.5} className="text-[var(--accent)]" />
                  <span className="text-[var(--accent)]">
                    أقل بـ {Math.abs(forecast.paceDeltaPercent)}%
                  </span>
                </>
              ) : (
                <>
                  <TrendingUp size={15} strokeWidth={1.5} className="text-[var(--negative)]" />
                  <span className="text-[var(--negative)]">
                    أعلى بـ {forecast.paceDeltaPercent}%
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-1">
            <div className="text-[var(--text-muted)]">متوسط الصرف اليومي</div>
            <div className="text-sm font-mono-num font-medium text-[var(--text-primary)]">
              {formatDZD(forecast.dailyBurnRate)}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-1">
            <div className="text-[var(--text-muted)]">المصروف المتوقع نهاية الشهر</div>
            <div className="text-sm font-mono-num font-medium text-[var(--negative)]">
              {formatDZD(forecast.projectedMonthExpense)}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-1">
            <div className="text-[var(--text-muted)]">الرصيد المتوقع نهاية الشهر</div>
            <div
              className={`text-sm font-mono-num font-medium ${
                forecast.projectedEndBalance < 0 ? 'text-[var(--negative)]' : 'text-[var(--accent)]'
              }`}
            >
              {formatDZD(forecast.projectedEndBalance)}
            </div>
          </div>
        </div>
      </section>

      {/* Main Chart (2/3) + Top Categories Ranked List (1/3) */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="ledger-card rounded-2xl p-5 lg:col-span-2 flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div>
              <h2 className="text-base font-medium text-[var(--text-primary)]">
                {chartMode === 'months' ? 'مقارنة الأشهر' : 'المصاريف حسب التصنيف'}
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                {chartMode === 'months'
                  ? 'الدخل مقابل المصاريف خلال آخر 6 أشهر'
                  : `توزيع المصاريف في ${periodRange.label}`}
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--bg-raised)]">
              <button
                type="button"
                onClick={() => setChartMode('months')}
                className={`h-8 px-3 rounded-md text-xs font-medium transition-colors ${
                  chartMode === 'months'
                    ? 'bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--hairline)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                الأشهر
              </button>
              <button
                type="button"
                onClick={() => setChartMode('categories')}
                className={`h-8 px-3 rounded-md text-xs font-medium transition-colors ${
                  chartMode === 'categories'
                    ? 'bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--hairline)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                التصنيفات
              </button>
            </div>
          </div>

          {chartMode === 'months' ? (
            <div className="space-y-4">
              <div className="h-[240px] flex items-end justify-between gap-2 sm:gap-4 pt-4 pb-2 border-b border-[var(--hairline)]">
                {monthlySeries.map((m) => {
                  const incPct = Math.round((m.income / maxMonthlyValue) * 100);
                  const expPct = Math.round((m.expense / maxMonthlyValue) * 100);
                  return (
                    <div key={m.month} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                      <div className="w-full flex items-end justify-center gap-1.5 h-[190px]">
                        <div
                          className="w-3 sm:w-5 rounded-t bg-[var(--accent)] transition-opacity hover:opacity-85"
                          style={{ height: `${Math.max(incPct, m.income > 0 ? 4 : 0)}%` }}
                          title={`الدخل: ${formatDZD(m.income)}`}
                        />
                        <div
                          className="w-3 sm:w-5 rounded-t bg-[var(--negative)] transition-opacity hover:opacity-85"
                          style={{ height: `${Math.max(expPct, m.expense > 0 ? 4 : 0)}%` }}
                          title={`المصاريف: ${formatDZD(m.expense)}`}
                        />
                      </div>
                      <span className="text-xs text-[var(--text-muted)] truncate max-w-full">
                        {m.label}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center gap-6 text-xs text-[var(--text-secondary)]">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[var(--accent)]" />
                  <span>الدخل</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[var(--negative)]" />
                  <span>المصاريف</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3 py-2">
              {topCategories.length === 0 ? (
                <div className="h-[220px] flex items-center justify-center text-sm text-[var(--text-muted)]">
                  لا توجد مصاريف مسجلة في هذه الفترة
                </div>
              ) : (
                topCategories.map((cat) => {
                  const pct = totalExpense > 0 ? Math.round((cat.amount / totalExpense) * 100) : 0;
                  return (
                    <div key={cat.name} className="space-y-1.5">
                      <div className="flex items-center justify-between text-sm">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: cat.color }}
                          />
                          <span className="text-[var(--text-primary)]">{cat.name}</span>
                        </div>
                        <div className="flex items-center gap-2 font-mono-num text-xs">
                          <span className="text-[var(--text-muted)]">{pct}%</span>
                          <span className="text-[var(--text-primary)] font-medium">
                            {formatDZD(cat.amount)}
                          </span>
                        </div>
                      </div>
                      <div className="h-2 rounded-full bg-[var(--bg-raised)] overflow-hidden flex justify-start">
                        <div
                          className="h-full rounded-full bg-[var(--accent)]"
                          style={{ width: `${Math.min(100, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Top Categories Narrow List */}
        <div className="ledger-card rounded-2xl p-5 flex flex-col">
          <div className="mb-4">
            <h2 className="text-base font-medium text-[var(--text-primary)]">أعلى التصنيفات</h2>
            <p className="text-xs text-[var(--text-muted)]">أكثر بنود الصرف في {periodRange.label}</p>
          </div>

          {topCategories.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-sm text-[var(--text-muted)] py-8">
              لا توجد بيانات بعد
            </div>
          ) : (
            <div className="space-y-3.5">
              {topCategories.map((cat) => {
                const pct = totalExpense > 0 ? Math.round((cat.amount / totalExpense) * 100) : 0;
                return (
                  <div key={cat.name} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: cat.color }}
                        />
                        <span className="truncate text-[var(--text-primary)]">{cat.name}</span>
                      </div>
                      <span className="font-mono-num text-xs text-[var(--text-secondary)] shrink-0">
                        {formatDZD(cat.amount)}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[var(--bg-raised)] overflow-hidden flex justify-start">
                      <div
                        className="h-full rounded-full bg-[var(--accent)]"
                        style={{ width: `${Math.min(100, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* AI Smart Insights + Remaining Budgets */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="ledger-card rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Lightbulb size={18} strokeWidth={1.5} className="text-[var(--accent)]" />
              <h2 className="text-base font-medium text-[var(--text-primary)]">رؤى ذكية</h2>
            </div>
            <span className="text-xs font-mono-num text-[var(--text-muted)]">
              {getMonthLabel(periodRange.month)}
            </span>
          </div>

          <div className="space-y-2.5">
            {insightsReport.insights.map((insight) => (
              <div
                key={insight.id}
                className="p-3 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] flex items-start gap-2.5"
              >
                <div className="mt-0.5">{renderInsightIcon(insight.severity)}</div>
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[var(--text-primary)]">
                    {insight.title}
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                    {insight.message}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="ledger-card rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-medium text-[var(--text-primary)]">
              الميزانيات المتبقية
            </h2>
            <button
              type="button"
              onClick={onNavigateBudgets}
              className="text-xs text-[var(--accent)] hover:underline flex items-center gap-1"
            >
              <span>إدارة الميزانيات</span>
              <ArrowLeft size={14} strokeWidth={1.5} />
            </button>
          </div>

          {monthBudgets.length === 0 ? (
            <div className="py-8 text-center text-sm text-[var(--text-muted)]">
              لم يتم تحديد ميزانيات لهذا الشهر بعد
            </div>
          ) : (
            <div className="space-y-3.5">
              {monthBudgets.map((b) => {
                const spent = b.spent ?? 0;
                const remaining = b.remaining ?? Math.max(0, b.amount - spent);
                const pct = b.amount > 0 ? Math.round((spent / b.amount) * 100) : 0;
                const label = b.categoryId
                  ? categoryMap.get(b.categoryId)?.name || 'تصنيف'
                  : 'الميزانية الشهرية العامة';

                const barColor =
                  pct >= 100
                    ? 'bg-[var(--negative)]'
                    : pct >= 80
                    ? 'bg-[var(--warning)]'
                    : 'bg-[var(--accent)]';

                return (
                  <div key={b.id} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="text-[var(--text-primary)] font-medium truncate">
                        {label}
                      </span>
                      <span className="font-mono-num text-xs text-[var(--text-secondary)] shrink-0">
                        متبقي {formatDZD(remaining)} / {formatDZD(b.amount)}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[var(--bg-raised)] overflow-hidden flex justify-start">
                      <div
                        className={`h-full rounded-full ${barColor}`}
                        style={{ width: `${Math.min(100, pct)}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] font-mono-num">
                      <span>المصروف: {formatDZD(spent)}</span>
                      <span>{pct}%</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Recent Transactions */}
      <section className="ledger-card rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-medium text-[var(--text-primary)]">أحدث العمليات</h2>
          <button
            type="button"
            onClick={onNavigateLedger}
            className="text-xs text-[var(--accent)] hover:underline flex items-center gap-1"
          >
            <span>عرض السجل الكامل</span>
            <ArrowLeft size={14} strokeWidth={1.5} />
          </button>
        </div>

        {recentTransactions.length === 0 ? (
          <div className="py-8 text-center text-sm text-[var(--text-muted)]">
            لا توجد عمليات مسجلة في هذه الفترة
          </div>
        ) : (
          <div className="divide-y divide-[var(--hairline)]">
            {recentTransactions.map((tx) => {
              const cat = tx.categoryId ? categoryMap.get(tx.categoryId) : undefined;
              const wallet = walletMap.get(tx.walletId);
              const toWallet = tx.toWalletId ? walletMap.get(tx.toWalletId) : undefined;

              return (
                <div
                  key={tx.id}
                  className="py-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{
                        backgroundColor:
                          tx.type === 'transfer'
                            ? 'var(--text-muted)'
                            : cat?.color || 'var(--accent)',
                      }}
                    />
                    <div className="min-w-0">
                      <div className="text-sm text-[var(--text-primary)] truncate">
                        <bdi>{tx.description}</bdi>
                      </div>
                      <div className="text-xs text-[var(--text-muted)] flex flex-wrap items-center gap-2">
                        <span>
                          {tx.type === 'transfer'
                            ? `تحويل: ${wallet?.name || ''} إلى ${toWallet?.name || ''}`
                            : cat?.name || 'أخرى'}
                        </span>
                        <span>•</span>
                        <span>{wallet?.name || 'الكاش'}</span>
                        <span>•</span>
                        <span className="font-mono-num">{formatDateShort(tx.date)}</span>
                      </div>
                    </div>
                  </div>

                  <div
                    className={`font-mono-num text-sm font-medium shrink-0 ${
                      tx.type === 'income'
                        ? 'text-[var(--accent)]'
                        : tx.type === 'expense'
                        ? 'text-[var(--negative)]'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    <bdi dir="ltr">
                      {tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : ''}
                      {formatDZD(tx.amount)}
                    </bdi>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
