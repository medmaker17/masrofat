import type { TaskPriority, TaskQuadrant } from '../../types';

export interface ParsedLifeInput {
  kind: 'task' | 'habit';
  title: string;
  priority: TaskPriority;
  quadrant: TaskQuadrant;
  dueDate: string | null;
  estimateMinutes: number | null;
  tags: string[];
  area: string;
}

const AREA_TAG_MAP: Record<string, string> = {
  عمل: 'عمل',
  work: 'عمل',
  دراسة: 'دراسة',
  study: 'دراسة',
  صحة: 'صحة',
  health: 'صحة',
  بيت: 'بيت',
  home: 'بيت',
};

function todayDateISO(todayISO?: string): string {
  if (todayISO && /^\d{4}-\d{2}-\d{2}/.test(todayISO.trim())) {
    return todayISO.trim().slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

function addDaysISO(baseISO: string, days: number): string {
  const [y, m, d] = baseISO.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function diffDaysISO(aISO: string, bISO: string): number {
  const [ay, am, ad] = aISO.split('-').map(Number);
  const [by, bm, bd] = bISO.split('-').map(Number);
  const aMs = Date.UTC(ay, am - 1, ad);
  const bMs = Date.UTC(by, bm - 1, bd);
  return Math.round((bMs - aMs) / 86_400_000);
}

function deriveQuadrant(priority: TaskPriority): TaskQuadrant {
  switch (priority) {
    case 'urgent':
      return 'do_now';
    case 'high':
    case 'medium':
      return 'schedule';
    case 'low':
      return 'eliminate';
  }
}

export function parseLifeInput(raw: string, todayISO?: string): ParsedLifeInput {
  const today = todayDateISO(todayISO);
  let text = raw.trim();

  // 1. Detect habit intent
  let kind: 'task' | 'habit' = 'task';
  const habitRegex = /(?:^|\s)(?:habit:|كل\s+يوم|يومياً|يوميا|عادة)(?=\s|$)/i;
  if (habitRegex.test(text) || /^habit:/i.test(text)) {
    kind = 'habit';
    text = text.replace(/(?:^|\s)(?:habit:|كل\s+يوم|يومياً|يوميا|عادة)(?=\s|$)/gi, ' ');
  }

  // 2. Extract #tags and map area
  const tags: string[] = [];
  let area = 'عام';
  text = text.replace(/#([\p{L}\p{N}_-]+)/gu, (_match, tag: string) => {
    const cleanTag = tag.trim();
    if (cleanTag && !tags.includes(cleanTag)) {
      tags.push(cleanTag);
    }
    const mappedArea = AREA_TAG_MAP[cleanTag.toLowerCase()];
    if (mappedArea && area === 'عام') {
      area = mappedArea;
    }
    return ' ';
  });

  // 3. Extract priority
  let priority: TaskPriority = 'medium';
  if (/(?:^|\s)(?:!urgent|!عاجل|عاجل)(?=\s|$)/i.test(text)) {
    priority = 'urgent';
    text = text.replace(/(?:^|\s)(?:!urgent|!عاجل|عاجل)(?=\s|$)/gi, ' ');
  } else if (/(?:^|\s)(?:!high|!عالي|مهم)(?=\s|$)/i.test(text)) {
    priority = 'high';
    text = text.replace(/(?:^|\s)(?:!high|!عالي|مهم)(?=\s|$)/gi, ' ');
  } else if (/(?:^|\s)(?:!low|!منخفض)(?=\s|$)/i.test(text)) {
    priority = 'low';
    text = text.replace(/(?:^|\s)(?:!low|!منخفض)(?=\s|$)/gi, ' ');
  }

  // 4. Extract due date
  let dueDate: string | null = null;
  const explicitDateMatch = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (explicitDateMatch && !Number.isNaN(Date.parse(explicitDateMatch[1]))) {
    dueDate = explicitDateMatch[1];
    text = text.replace(explicitDateMatch[0], ' ');
  } else if (/(?:^|\s)(?:الأسبوع\s+الجاي|الاسبوع\s+الجاي|next\s+week)(?=\s|$)/i.test(text)) {
    dueDate = addDaysISO(today, 7);
    text = text.replace(/(?:^|\s)(?:الأسبوع\s+الجاي|الاسبوع\s+الجاي|next\s+week)(?=\s|$)/gi, ' ');
  } else if (/(?:^|\s)(?:غدوة|غداً|غدا|بكرة|tomorrow)(?=\s|$)/i.test(text)) {
    dueDate = addDaysISO(today, 1);
    text = text.replace(/(?:^|\s)(?:غدوة|غداً|غدا|بكرة|tomorrow)(?=\s|$)/gi, ' ');
  } else if (/(?:^|\s)(?:اليوم|today)(?=\s|$)/i.test(text)) {
    dueDate = today;
    text = text.replace(/(?:^|\s)(?:اليوم|today)(?=\s|$)/gi, ' ');
  }

  // 5. Extract duration
  let totalMinutes = 0;
  let hasDuration = false;
  text = text.replace(
    /(?:^|\s)(\d+(?:\.\d+)?)\s*(?:ساعة|ساعات|س|hours|hour|hr|h)(?=\s|$)/gi,
    (_m, num: string) => {
      hasDuration = true;
      totalMinutes += Math.round(parseFloat(num) * 60);
      return ' ';
    }
  );
  text = text.replace(
    /(?:^|\s)(\d+)\s*(?:دقيقة|دقائق|د|mins|min|m)(?=\s|$)/gi,
    (_m, num: string) => {
      hasDuration = true;
      totalMinutes += parseInt(num, 10);
      return ' ';
    }
  );
  const estimateMinutes = hasDuration && totalMinutes > 0 ? totalMinutes : null;

  const cleanedTitle = text.replace(/\s+/g, ' ').trim();

  return {
    kind,
    title: cleanedTitle || raw.trim(),
    priority,
    quadrant: deriveQuadrant(priority),
    dueDate,
    estimateMinutes,
    tags,
    area,
  };
}

export function computeHabitStreak(
  completedDates: string[],
  todayISO?: string
): { current: number; best: number } {
  const uniqueDates = Array.from(
    new Set(completedDates.filter((d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)))
  ).sort();

  if (uniqueDates.length === 0) {
    return { current: 0, best: 0 };
  }

  let best = 1;
  let run = 1;
  for (let i = 1; i < uniqueDates.length; i += 1) {
    if (diffDaysISO(uniqueDates[i - 1], uniqueDates[i]) === 1) {
      run += 1;
      if (run > best) best = run;
    } else {
      run = 1;
    }
  }

  const dateSet = new Set(uniqueDates);
  const today = todayDateISO(todayISO);
  const yesterday = addDaysISO(today, -1);

  let cursor: string | null = dateSet.has(today) ? today : dateSet.has(yesterday) ? yesterday : null;
  let current = 0;
  while (cursor && dateSet.has(cursor)) {
    current += 1;
    cursor = addDaysISO(cursor, -1);
  }

  return { current, best };
}
