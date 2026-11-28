import type { Transaction, Wallet } from '@/types';

const dzdFormatter = new Intl.NumberFormat('ar', {
  numberingSystem: 'latn',
  maximumFractionDigits: 2,
});

export function formatDZD(amount: number, options?: { showPlus?: boolean }): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const absFormatted = dzdFormatter.format(Math.abs(safe));
  if (safe < 0) {
    return `-${absFormatted} دج`;
  }
  if (options?.showPlus && safe > 0) {
    return `+${absFormatted} دج`;
  }
  return `${absFormatted} دج`;
}

export function formatNumberLatn(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return dzdFormatter.format(safe);
}

export function formatDateShort(dateStr: string): string {
  if (!dateStr) return '';
  const parts = dateStr.slice(0, 10).split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[0]}-${parts[1]}-${parts[2]}`;
}

export function getMonthLabel(monthStr: string): string {
  const [y, m] = monthStr.split('-').map(Number);
  if (!y || !m) return monthStr;
  const months = [
    'جانفي',
    'فيفري',
    'مارس',
    'أفريل',
    'ماي',
    'جوان',
    'جويلية',
    'أوت',
    'سبتمبر',
    'أكتوبر',
    'نوفمبر',
    'ديسمبر',
  ];
  return `${months[m - 1] || m} ${y}`;
}

export function getTodayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function getCurrentMonthISO(): string {
  return new Date().toISOString().slice(0, 7);
}

export type PeriodKey = 'this_month' | 'last_month' | 'last_3_months' | 'all' | 'custom';

export interface PeriodRange {
  key: PeriodKey;
  label: string;
  from: string | null;
  to: string | null;
  month: string;
}

export function computePeriodRange(
  key: PeriodKey,
  customFrom: string,
  customTo: string
): PeriodRange {
  const now = new Date();
  const year = now.getFullYear();
  const monthIdx = now.getMonth(); // 0-indexed

  const pad = (n: number) => String(n).padStart(2, '0');
  const currentMonth = `${year}-${pad(monthIdx + 1)}`;

  if (key === 'this_month') {
    const lastDay = new Date(year, monthIdx + 1, 0).getDate();
    return {
      key,
      label: 'هذا الشهر',
      from: `${currentMonth}-01`,
      to: `${currentMonth}-${pad(lastDay)}`,
      month: currentMonth,
    };
  }

  if (key === 'last_month') {
    const prev = new Date(year, monthIdx - 1, 1);
    const py = prev.getFullYear();
    const pm = prev.getMonth();
    const pmStr = `${py}-${pad(pm + 1)}`;
    const lastDay = new Date(py, pm + 1, 0).getDate();
    return {
      key,
      label: 'الشهر الماضي',
      from: `${pmStr}-01`,
      to: `${pmStr}-${pad(lastDay)}`,
      month: pmStr,
    };
  }

  if (key === 'last_3_months') {
    const start = new Date(year, monthIdx - 2, 1);
    const sy = start.getFullYear();
    const sm = start.getMonth();
    const lastDay = new Date(year, monthIdx + 1, 0).getDate();
    return {
      key,
      label: 'آخر 3 أشهر',
      from: `${sy}-${pad(sm + 1)}-01`,
      to: `${currentMonth}-${pad(lastDay)}`,
      month: currentMonth,
    };
  }

  if (key === 'custom') {
    return {
      key,
      label: 'مخصص',
      from: customFrom || null,
      to: customTo || null,
      month: customFrom ? customFrom.slice(0, 7) : currentMonth,
    };
  }

  return {
    key: 'all',
    label: 'الكل',
    from: null,
    to: null,
    month: currentMonth,
  };
}

export function filterTransactionsByPeriod(
  transactions: Transaction[],
  range: PeriodRange
): Transaction[] {
  return transactions.filter((tx) => {
    if (range.from && tx.date < range.from) return false;
    if (range.to && tx.date > range.to) return false;
    return true;
  });
}

export function getWalletDisplayBalance(wallet: Wallet): number {
  return typeof wallet.computedBalance === 'number'
    ? wallet.computedBalance
    : wallet.initialBalance;
}

export const FREQUENCY_LABELS: Record<string, string> = {
  daily: 'يومي',
  weekly: 'أسبوعي',
  monthly: 'شهري',
  yearly: 'سنوي',
};

export const WALLET_TYPE_LABELS: Record<string, string> = {
  cash: 'نقدي',
  ccp: 'بريد الجزائر CCP',
  bank: 'حساب بنكي',
  card: 'بطاقة',
  other: 'أخرى',
};
