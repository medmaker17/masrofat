import type { Transaction, Wallet } from '@/types';

const dzdFormatter = new Intl.NumberFormat('ar', {
  numberingSystem: 'latn',
  maximumFractionDigits: 2,
});

const DISPLAY_PREFS_KEY = 'masrofat_display_prefs_v1';

export interface DisplayPrefs {
  unitMode: 'dzd' | 'centime';
  privacyHidden: boolean;
  eurRateDzd: number;
  usdRateDzd: number;
}

const DEFAULT_DISPLAY_PREFS: DisplayPrefs = {
  unitMode: 'dzd',
  privacyHidden: false,
  eurRateDzd: 245,
  usdRateDzd: 230,
};

let memoryDisplayPrefs: DisplayPrefs = { ...DEFAULT_DISPLAY_PREFS };

export function getDisplayPrefs(): DisplayPrefs {
  if (typeof localStorage === 'undefined') {
    return { ...memoryDisplayPrefs };
  }
  try {
    const raw = localStorage.getItem(DISPLAY_PREFS_KEY);
    if (!raw) return { ...DEFAULT_DISPLAY_PREFS };
    const parsed = JSON.parse(raw) as Partial<DisplayPrefs>;
    return {
      unitMode: parsed.unitMode === 'centime' ? 'centime' : 'dzd',
      privacyHidden: Boolean(parsed.privacyHidden),
      eurRateDzd:
        typeof parsed.eurRateDzd === 'number' && parsed.eurRateDzd > 0
          ? parsed.eurRateDzd
          : DEFAULT_DISPLAY_PREFS.eurRateDzd,
      usdRateDzd:
        typeof parsed.usdRateDzd === 'number' && parsed.usdRateDzd > 0
          ? parsed.usdRateDzd
          : DEFAULT_DISPLAY_PREFS.usdRateDzd,
    };
  } catch {
    return { ...memoryDisplayPrefs };
  }
}

export function updateDisplayPrefs(patch: Partial<DisplayPrefs>): DisplayPrefs {
  const next: DisplayPrefs = {
    ...getDisplayPrefs(),
    ...patch,
  };
  memoryDisplayPrefs = next;
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(DISPLAY_PREFS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('masrofat:display-prefs'));
  }
  return next;
}

export function resetDisplayPrefsForTests(): void {
  memoryDisplayPrefs = { ...DEFAULT_DISPLAY_PREFS };
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(DISPLAY_PREFS_KEY);
    } catch {
      // ignore
    }
  }
}

export function subscribeDisplayPrefs(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  window.addEventListener('masrofat:display-prefs', cb);
  return () => window.removeEventListener('masrofat:display-prefs', cb);
}

export function convertToDZD(amount: number, currency = 'DZD'): number {
  const safe = Number.isFinite(amount) ? amount : 0;
  const code = (currency || 'DZD').toUpperCase();
  if (code === 'DZD') return safe;
  const prefs = getDisplayPrefs();
  if (code === 'EUR') return safe * prefs.eurRateDzd;
  if (code === 'USD') return safe * prefs.usdRateDzd;
  return safe;
}

export function formatDZD(amount: number, options?: { showPlus?: boolean }): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const prefs = getDisplayPrefs();
  const unitLabel = prefs.unitMode === 'centime' ? 'سنتيم' : 'دج';
  if (prefs.privacyHidden) {
    return `••••• ${unitLabel}`;
  }
  const scaled = prefs.unitMode === 'centime' ? safe * 100 : safe;
  const absFormatted = dzdFormatter.format(Math.abs(scaled));
  if (scaled < 0) {
    return `-${absFormatted} ${unitLabel}`;
  }
  if (options?.showPlus && scaled > 0) {
    return `+${absFormatted} ${unitLabel}`;
  }
  return `${absFormatted} ${unitLabel}`;
}

export function formatCurrencyAmount(amount: number, currency = 'DZD'): string {
  const code = (currency || 'DZD').toUpperCase();
  if (code === 'DZD') return formatDZD(amount);
  const prefs = getDisplayPrefs();
  if (prefs.privacyHidden) return `••••• ${code}`;
  const safe = Number.isFinite(amount) ? amount : 0;
  const absFormatted = dzdFormatter.format(Math.abs(safe));
  return `${safe < 0 ? '-' : ''}${absFormatted} ${code}`;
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
