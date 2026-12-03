import type { Budget, Outing, SplitParticipant, Transaction } from '@/types';

export interface MonthlyForecastResult {
  monthISO: string;
  prevMonthISO: string;
  dayOfMonth: number;
  daysInMonth: number;
  thisMonthSameDaySpend: number;
  lastMonthSameDaySpend: number;
  paceDeltaPercent: number | null;
  dailyBurnRate: number;
  projectedMonthExpense: number;
  projectedEndBalance: number;
  overallBudgetLimit: number | null;
  projectedBudgetDiff: number | null;
}

function daysInYearMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

function getPreviousMonthISO(monthISO: string): string {
  const [y, m] = monthISO.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function computeMonthlyForecast(params: {
  transactions: Transaction[];
  budgets: Budget[];
  outings?: Outing[];
  totalBalanceDzd: number;
  monthISO: string;
  todayISO: string;
}): MonthlyForecastResult {
  const { transactions, budgets, outings = [], totalBalanceDzd, monthISO, todayISO } = params;
  const [y, m] = monthISO.split('-').map(Number);
  const daysInMonth = daysInYearMonth(y, m);
  const currentMonthPrefix = todayISO.slice(0, 7);
  const dayOfMonth =
    monthISO === currentMonthPrefix
      ? Math.max(1, Math.min(daysInMonth, Number(todayISO.slice(8, 10)) || 1))
      : daysInMonth;

  const prevMonthISO = getPreviousMonthISO(monthISO);
  const [py, pm] = prevMonthISO.split('-').map(Number);
  const prevDaysInMonth = daysInYearMonth(py, pm);
  const prevCutoffDay = Math.min(dayOfMonth, prevDaysInMonth);

  const excludedOutingIds = new Set(
    outings.filter((o) => !o.includeInMonthlyBudget).map((o) => o.id)
  );

  let thisMonthSameDaySpend = 0;
  let thisMonthTotalSpend = 0;
  let lastMonthSameDaySpend = 0;

  for (const tx of transactions) {
    if (tx.type !== 'expense') continue;
    if (tx.outingId && excludedOutingIds.has(tx.outingId)) continue;

    const txMonth = tx.date.slice(0, 7);
    const txDay = Number(tx.date.slice(8, 10)) || 1;
    if (txMonth === monthISO) {
      thisMonthTotalSpend += tx.amount;
      if (txDay <= dayOfMonth) {
        thisMonthSameDaySpend += tx.amount;
      }
    } else if (txMonth === prevMonthISO && txDay <= prevCutoffDay) {
      lastMonthSameDaySpend += tx.amount;
    }
  }

  const paceDeltaPercent =
    lastMonthSameDaySpend > 0
      ? Math.round(((thisMonthSameDaySpend - lastMonthSameDaySpend) / lastMonthSameDaySpend) * 100)
      : null;

  const dailyBurnRate = dayOfMonth > 0 ? Math.round(thisMonthTotalSpend / dayOfMonth) : 0;
  const projectedMonthExpense = Math.round((thisMonthTotalSpend / Math.max(1, dayOfMonth)) * daysInMonth);
  const remainingDays = Math.max(0, daysInMonth - dayOfMonth);
  const projectedEndBalance = Math.round(
    totalBalanceDzd - (thisMonthTotalSpend / Math.max(1, dayOfMonth)) * remainingDays
  );

  const overallBudget = budgets.find((b) => b.month === monthISO && !b.categoryId) || null;
  const overallBudgetLimit = overallBudget ? overallBudget.amount : null;
  const projectedBudgetDiff =
    overallBudgetLimit !== null ? Math.round(overallBudgetLimit - projectedMonthExpense) : null;

  return {
    monthISO,
    prevMonthISO,
    dayOfMonth,
    daysInMonth,
    thisMonthSameDaySpend,
    lastMonthSameDaySpend,
    paceDeltaPercent,
    dailyBurnRate,
    projectedMonthExpense,
    projectedEndBalance,
    overallBudgetLimit,
    projectedBudgetDiff,
  };
}

export interface SplitTransfer {
  from: string;
  to: string;
  amount: number;
}

export interface SplitBillSummary {
  totalSpent: number;
  perPerson: number;
  transfers: SplitTransfer[];
}

export function computeSplitBillSettlements(participants: SplitParticipant[]): SplitBillSummary {
  const valid = participants.filter((p) => p.name.trim().length > 0);
  if (valid.length === 0) {
    return { totalSpent: 0, perPerson: 0, transfers: [] };
  }

  const totalSpent = valid.reduce((sum, p) => sum + (Number(p.paid) || 0), 0);
  const perPerson = totalSpent / valid.length;

  const debtors: Array<{ name: string; amount: number }> = [];
  const creditors: Array<{ name: string; amount: number }> = [];

  for (const p of valid) {
    const net = (Number(p.paid) || 0) - perPerson;
    if (net < -0.5) {
      debtors.push({ name: p.name.trim(), amount: -net });
    } else if (net > 0.5) {
      creditors.push({ name: p.name.trim(), amount: net });
    }
  }

  debtors.sort((a, b) => b.amount - a.amount);
  creditors.sort((a, b) => b.amount - a.amount);

  const transfers: SplitTransfer[] = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const pay = Math.min(debtors[i].amount, creditors[j].amount);
    const rounded = Math.round(pay);
    if (rounded > 0) {
      transfers.push({
        from: debtors[i].name,
        to: creditors[j].name,
        amount: rounded,
      });
    }
    debtors[i].amount -= pay;
    creditors[j].amount -= pay;
    if (debtors[i].amount <= 0.5) i += 1;
    if (creditors[j].amount <= 0.5) j += 1;
  }

  return {
    totalSpent: Math.round(totalSpent),
    perPerson: Math.round(perPerson),
    transfers,
  };
}

export function formatSplitBillWhatsappText(
  outingName: string,
  participants: SplitParticipant[]
): string {
  const summary = computeSplitBillSettlements(participants);
  const lines = [
    `تقسيم فاتورة: ${outingName}`,
    `المجموع الكلي: ${summary.totalSpent.toLocaleString('en-US')} دج`,
    `حصة كل شخص: ${summary.perPerson.toLocaleString('en-US')} دج`,
    '',
  ];
  if (summary.transfers.length === 0) {
    lines.push('الحساب متوازن بين الجميع ولا توجد تحويلات مطلوبة.');
  } else {
    lines.push('التحويلات المطلوبة:');
    for (const t of summary.transfers) {
      lines.push(`- ${t.from} يدفع لـ ${t.to}: ${t.amount.toLocaleString('en-US')} دج`);
    }
  }
  return lines.join('\n');
}
