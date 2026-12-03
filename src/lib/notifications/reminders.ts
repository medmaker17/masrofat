const REMINDERS_KEY = 'masrofat_reminders_v1';

export interface ReminderPrefs {
  eveningReminderEnabled: boolean;
  eveningTime: string; // HH:MM
  budgetAlertsEnabled: boolean;
  lastRemindedDate?: string;
}

const DEFAULT_REMINDERS: ReminderPrefs = {
  eveningReminderEnabled: false,
  eveningTime: '20:30',
  budgetAlertsEnabled: true,
};

export function getReminderPrefs(): ReminderPrefs {
  if (typeof localStorage === 'undefined') {
    return { ...DEFAULT_REMINDERS };
  }
  try {
    const raw = localStorage.getItem(REMINDERS_KEY);
    if (!raw) return { ...DEFAULT_REMINDERS };
    const parsed = JSON.parse(raw) as Partial<ReminderPrefs>;
    return {
      eveningReminderEnabled: Boolean(parsed.eveningReminderEnabled),
      eveningTime:
        typeof parsed.eveningTime === 'string' && /^\d{2}:\d{2}$/.test(parsed.eveningTime)
          ? parsed.eveningTime
          : DEFAULT_REMINDERS.eveningTime,
      budgetAlertsEnabled: parsed.budgetAlertsEnabled !== false,
      lastRemindedDate: parsed.lastRemindedDate,
    };
  } catch {
    return { ...DEFAULT_REMINDERS };
  }
}

export function saveReminderPrefs(patch: Partial<ReminderPrefs>): ReminderPrefs {
  const next: ReminderPrefs = {
    ...getReminderPrefs(),
    ...patch,
  };
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(REMINDERS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }
  return next;
}

export async function requestNotificationPermissionIfNeeded(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  if (Notification.permission === 'default') {
    try {
      return await Notification.requestPermission();
    } catch {
      return Notification.permission;
    }
  }
  return Notification.permission;
}

export function checkEveningExpenseReminder(hasExpenseToday: boolean): boolean {
  const prefs = getReminderPrefs();
  if (!prefs.eveningReminderEnabled || hasExpenseToday) {
    return false;
  }
  const now = new Date();
  const todayISO = now.toISOString().slice(0, 10);
  if (prefs.lastRemindedDate === todayISO) {
    return false;
  }
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  if (hhmm < prefs.eveningTime) {
    return false;
  }

  saveReminderPrefs({ lastRemindedDate: todayISO });
  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    try {
      new Notification('تذكير مصروفات اليوم', {
        body: 'لم تسجّل مصاريفك اليوم بعد. أضفها في ثوانٍ قبل نهاية اليوم.',
        icon: '/icon-192.png',
      });
    } catch {
      // ignore
    }
  }
  return true;
}
