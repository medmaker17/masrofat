'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Clock,
  Flame,
  Mic,
  MicOff,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Target,
  Terminal,
  Timer,
} from 'lucide-react';
import { parseLifeInput, computeHabitStreak } from '@/lib/ai/life-parser';
import { COST_GUARD_ITEMS } from '@/lib/cost-guard/audit-data';
import type { CreateHabitInput, CreateTaskInput } from '@/lib/local-runtime/vault';
import type { FocusSession, LifeHabit, LifeProject, LifeTask, TaskPriority } from '@/types';
import { getTodayISO } from '@/components/format';
import type { NavTab } from '@/components/Navigation';

interface LifeDashboardViewProps {
  userName: string;
  tasks: LifeTask[];
  habits: LifeHabit[];
  projects: LifeProject[];
  focusSessions: FocusSession[];
  onCreateTask: (payload: CreateTaskInput) => Promise<void>;
  onToggleTask: (id: string) => Promise<void>;
  onCreateHabit: (payload: CreateHabitInput) => Promise<void>;
  onToggleHabitDate: (id: string, dateISO: string) => Promise<void>;
  onNavigate: (tab: NavTab) => void;
  onOpenTerminal: () => void;
  onStartFocusTask: (taskId?: string | null) => void;
}

const PRIORITY_LABELS: Record<TaskPriority, { label: string; color: string; bg: string }> = {
  urgent: { label: 'عاجل', color: 'var(--negative)', bg: 'var(--negative-soft)' },
  high: { label: 'عالي', color: 'var(--warning)', bg: 'var(--warning-soft)' },
  medium: { label: 'متوسط', color: 'var(--text-secondary)', bg: 'var(--bg-raised)' },
  low: { label: 'منخفض', color: 'var(--text-muted)', bg: 'var(--bg-raised)' },
};

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function LifeDashboardView({
  userName,
  tasks,
  habits,
  projects,
  focusSessions,
  onCreateTask,
  onToggleTask,
  onCreateHabit,
  onToggleHabitDate,
  onNavigate,
  onOpenTerminal,
  onStartFocusTask,
}: LifeDashboardViewProps) {
  const todayISO = getTodayISO();
  const [quickInput, setQuickInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const parsedPreview = useMemo(() => {
    if (!quickInput.trim()) return null;
    return parseLifeInput(quickInput, todayISO);
  }, [quickInput, todayISO]);

  const projectMap = useMemo(() => {
    const map = new Map<string, LifeProject>();
    for (const p of projects) map.set(p.id, p);
    return map;
  }, [projects]);

  const todayTasks = useMemo(() => {
    return tasks
      .filter((t) => t.status !== 'done' && (!t.dueDate || t.dueDate <= todayISO))
      .sort((a, b) => {
        const order: Record<TaskPriority, number> = { urgent: 0, high: 1, medium: 2, low: 3 };
        return order[a.priority] - order[b.priority];
      });
  }, [tasks, todayISO]);

  const doneTodayCount = useMemo(
    () =>
      tasks.filter(
        (t) =>
          t.status === 'done' &&
          (t.completedAt?.slice(0, 10) === todayISO || t.dueDate === todayISO)
      ).length,
    [tasks, todayISO]
  );

  const habitsDoneToday = useMemo(
    () => habits.filter((h) => h.completedDates.includes(todayISO)).length,
    [habits, todayISO]
  );

  const focusMinutesToday = useMemo(
    () =>
      focusSessions
        .filter((s) => s.date === todayISO)
        .reduce((acc, s) => acc + s.minutes, 0),
    [focusSessions, todayISO]
  );

  const totalDailyItems = todayTasks.length + doneTodayCount + habits.length;
  const completedDailyItems = doneTodayCount + habitsDoneToday;
  const progressPct =
    totalDailyItems > 0 ? Math.min(100, Math.round((completedDailyItems / totalDailyItems) * 100)) : 0;

  const costGuardSummary = useMemo(() => {
    let danger = 0;
    let warning = 0;
    for (const item of COST_GUARD_ITEMS) {
      if (item.riskLevel === 'danger') danger += 1;
      else if (item.riskLevel === 'warning') warning += 1;
    }
    return { danger, warning, total: COST_GUARD_ITEMS.length };
  }, []);

  async function handleQuickSubmit(e: React.FormEvent) {
    e.preventDefault();
    const raw = quickInput.trim();
    if (!raw || submitting) return;
    setSubmitting(true);
    try {
      const parsed = parseLifeInput(raw, todayISO);
      if (parsed.kind === 'habit') {
        await onCreateHabit({
          name: parsed.title,
          area: parsed.area,
          targetPerWeek: 7,
        });
      } else {
        await onCreateTask({
          title: parsed.title,
          priority: parsed.priority,
          quadrant: parsed.quadrant,
          dueDate: parsed.dueDate ?? todayISO,
          estimateMinutes: parsed.estimateMinutes,
          tags: parsed.tags,
        });
      }
      setQuickInput('');
    } finally {
      setSubmitting(false);
    }
  }

  function handleToggleVoice() {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) return;

    const rec = new SpeechRec();
    rec.lang = 'ar-DZ';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const transcript = ev.results[0]?.[0]?.transcript?.trim();
      if (transcript) {
        setQuickInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  }

  return (
    <div className="space-y-6">
      {/* Header & Daily Progress */}
      <section className="ledger-card rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg sm:text-xl font-medium text-[var(--text-primary)]">
              خطة اليوم — <bdi>{userName}</bdi>
            </h2>
            <p className="text-xs text-[var(--text-muted)] font-mono-num tabular-nums mt-0.5">
              {todayISO} · <bdi dir="ltr">LifeRegonize OS</bdi>
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onStartFocusTask(todayTasks[0]?.id ?? null)}
              className="ledger-btn-secondary h-9 px-3 rounded-lg text-xs font-medium flex items-center gap-1.5"
            >
              <Timer size={16} strokeWidth={1.5} className="text-[var(--accent)]" />
              <span>جلسة تركيز</span>
            </button>
            <button
              type="button"
              onClick={onOpenTerminal}
              className="ledger-btn-secondary h-9 px-3 rounded-lg text-xs font-medium flex items-center gap-2"
            >
              <Terminal size={16} strokeWidth={1.5} className="text-[var(--text-secondary)]" />
              <span>الطرفية</span>
              <kbd className="kbd-cap hidden sm:inline-flex">Ctrl+K</kbd>
            </button>
          </div>
        </div>

        {/* Daily Progress Bar (fills RTL from right) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[var(--text-secondary)]">إنجاز اليوم</span>
            <span className="font-mono-num tabular-nums text-[var(--text-primary)] font-medium">
              {completedDailyItems} / {totalDailyItems} ({progressPct}%)
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-[var(--bg-raised)] overflow-hidden">
            <div
              className="h-full bg-[var(--accent)] transition-[width] duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Quick stats row */}
        <div className="grid grid-cols-3 gap-3 pt-1">
          <div className="p-3 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)]">
            <div className="text-xs text-[var(--text-muted)]">مهام اليوم</div>
            <div className="text-lg font-medium font-mono-num tabular-nums text-[var(--text-primary)] mt-0.5">
              {todayTasks.length}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)]">
            <div className="text-xs text-[var(--text-muted)]">العادات المنجزة</div>
            <div className="text-lg font-medium font-mono-num tabular-nums text-[var(--safe)] mt-0.5">
              {habitsDoneToday}/{habits.length}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)]">
            <div className="text-xs text-[var(--text-muted)]">دقائق التركيز</div>
            <div className="text-lg font-medium font-mono-num tabular-nums text-[var(--accent)] mt-0.5">
              {focusMinutesToday} د
            </div>
          </div>
        </div>
      </section>

      {/* Smart Quick Entry */}
      <section className="ledger-card rounded-2xl p-4 sm:p-5 space-y-3">
        <form onSubmit={handleQuickSubmit} className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <input
              type="text"
              value={quickInput}
              onChange={(e) => setQuickInput(e.target.value)}
              placeholder="أضف مهمة أو عادة بالدارجة أو العربية: راجع الفاتورة غدوة !عاجل 30د #عمل"
              className="ledger-input w-full h-10 px-3 pe-10 rounded-xl text-sm"
            />
            <button
              type="button"
              onClick={handleToggleVoice}
              title={listening ? 'إيقاف الميكروفون' : 'إدخال صوتي بالدارجة'}
              aria-label="إدخال صوتي"
              className={`absolute end-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
                listening
                  ? 'bg-[var(--negative-soft)] text-[var(--negative)]'
                  : 'text-[var(--text-muted)] hover:bg-[var(--bg-raised)]'
              }`}
            >
              {listening ? <MicOff size={16} strokeWidth={1.5} /> : <Mic size={16} strokeWidth={1.5} />}
            </button>
          </div>
          <button
            type="submit"
            disabled={!quickInput.trim() || submitting}
            className="ledger-btn-primary h-10 px-4 rounded-xl text-sm font-medium flex items-center justify-center gap-1.5 disabled:opacity-50 shrink-0"
          >
            <Plus size={18} strokeWidth={1.5} />
            <span>إضافة ذكية</span>
          </button>
        </form>

        {parsedPreview && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
            <span className="px-2 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)]">
              {parsedPreview.kind === 'habit' ? 'عادة يومية' : 'مهمة'}
            </span>
            <span className="font-medium text-[var(--text-primary)]">{parsedPreview.title}</span>
            {parsedPreview.kind === 'task' && (
              <>
                <span
                  className="px-2 py-0.5 rounded"
                  style={{
                    color: PRIORITY_LABELS[parsedPreview.priority].color,
                    backgroundColor: PRIORITY_LABELS[parsedPreview.priority].bg,
                  }}
                >
                  {PRIORITY_LABELS[parsedPreview.priority].label}
                </span>
                {parsedPreview.dueDate && (
                  <span className="font-mono-num tabular-nums text-[var(--text-muted)]">
                    {parsedPreview.dueDate}
                  </span>
                )}
                {parsedPreview.estimateMinutes && (
                  <span className="font-mono-num tabular-nums text-[var(--text-muted)]">
                    {parsedPreview.estimateMinutes} د
                  </span>
                )}
              </>
            )}
            {parsedPreview.tags.map((tag) => (
              <span key={tag} className="px-1.5 py-0.5 rounded bg-[var(--bg-raised)] text-[var(--text-muted)]">
                #{tag}
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Main Split: Today's Tasks + Today's Habits */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Urgent & Due Tasks */}
        <section className="lg:col-span-7 ledger-card rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Target size={18} strokeWidth={1.5} className="text-[var(--accent)]" />
              <h3 className="text-base font-medium text-[var(--text-primary)]">مهام اليوم والأولوية</h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('todo')}
              className="text-xs text-[var(--accent)] hover:underline flex items-center gap-1"
            >
              <span>كل المهام</span>
              <ArrowLeft size={14} strokeWidth={1.5} />
            </button>
          </div>

          {todayTasks.length === 0 ? (
            <div className="p-6 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] text-center text-sm text-[var(--text-muted)]">
              لا توجد مهام معلقة لليوم
            </div>
          ) : (
            <div className="space-y-2">
              {todayTasks.slice(0, 8).map((task) => {
                const prio = PRIORITY_LABELS[task.priority];
                const proj = task.projectId ? projectMap.get(task.projectId) : null;
                return (
                  <div
                    key={task.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] hover:border-[var(--hairline-strong)] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => onToggleTask(task.id)}
                        aria-label={`إكمال ${task.title}`}
                        className="w-5 h-5 rounded-md border border-[var(--hairline-strong)] hover:border-[var(--accent)] flex items-center justify-center shrink-0 transition-colors"
                      />
                      <div className="min-w-0">
                        <div className="text-sm text-[var(--text-primary)] truncate">
                          <bdi>{task.title}</bdi>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 mt-0.5 text-[11px] text-[var(--text-muted)]">
                          <span
                            className="px-1.5 py-0.5 rounded"
                            style={{ color: prio.color, backgroundColor: prio.bg }}
                          >
                            {prio.label}
                          </span>
                          {proj && (
                            <span className="px-1.5 py-0.5 rounded bg-[var(--bg-raised)]">
                              {proj.name}
                            </span>
                          )}
                          {task.estimateMinutes && (
                            <span className="flex items-center gap-1 font-mono-num tabular-nums">
                              <Clock size={12} strokeWidth={1.5} />
                              {task.estimateMinutes} د
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onStartFocusTask(task.id)}
                      title="بدء جلسة تركيز لهذه المهمة"
                      className="ledger-btn-secondary h-8 px-2.5 rounded-lg text-xs flex items-center gap-1 shrink-0"
                    >
                      <Timer size={14} strokeWidth={1.5} />
                      <span className="hidden sm:inline">تركيز</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Habits Check-off & Cost Guard Strip */}
        <div className="lg:col-span-5 space-y-5">
          <section className="ledger-card rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Flame size={18} strokeWidth={1.5} className="text-[var(--accent)]" />
                <h3 className="text-base font-medium text-[var(--text-primary)]">عادات اليوم</h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('habits')}
                className="text-xs text-[var(--accent)] hover:underline flex items-center gap-1"
              >
                <span>السجل والتركيز</span>
                <ArrowLeft size={14} strokeWidth={1.5} />
              </button>
            </div>

            {habits.length === 0 ? (
              <div className="p-5 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] text-center text-xs text-[var(--text-muted)]">
                أضف عادة بكتابة «كل يوم قراءة 20د» في الإدخال السريع
              </div>
            ) : (
              <div className="space-y-2">
                {habits.map((habit) => {
                  const doneToday = habit.completedDates.includes(todayISO);
                  const streak = computeHabitStreak(habit.completedDates, todayISO);
                  return (
                    <button
                      key={habit.id}
                      type="button"
                      onClick={() => onToggleHabitDate(habit.id, todayISO)}
                      className={`w-full flex items-center justify-between gap-3 p-3 rounded-xl border text-start transition-colors ${
                        doneToday
                          ? 'bg-[var(--safe-soft)] border-[var(--safe)]/30'
                          : 'bg-[var(--bg-page)] border-[var(--hairline)] hover:border-[var(--hairline-strong)]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 border ${
                            doneToday
                              ? 'bg-[var(--safe)] border-[var(--safe)] text-[var(--accent-contrast)]'
                              : 'border-[var(--hairline-strong)]'
                          }`}
                        >
                          {doneToday && <Check size={14} strokeWidth={2} />}
                        </span>
                        <span className="text-sm text-[var(--text-primary)] truncate">
                          <bdi>{habit.name}</bdi>
                        </span>
                      </div>
                      <span className="text-xs font-mono-num tabular-nums text-[var(--text-muted)] shrink-0">
                        {streak.current} يوم
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Compact Cost Guard Alert Strip */}
          <section className="ledger-card rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck size={18} strokeWidth={1.5} className="text-[var(--safe)]" />
                <span className="text-sm font-medium text-[var(--text-primary)]">
                  حارس التكاليف (<bdi dir="ltr">Cost Guard</bdi>)
                </span>
              </div>
              <span className="text-xs font-mono-num tabular-nums px-2 py-0.5 rounded bg-[var(--safe-soft)] text-[var(--safe)]">
                $0 مضمون محلياً
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              فحص {costGuardSummary.total} بند بنية تحتية: {costGuardSummary.danger} خطر محتمل،{' '}
              {costGuardSummary.warning} تحذير — محمي بتعطيل المزامنة التلقائية الصامتة.
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => onNavigate('cost-guard')}
                className="ledger-btn-secondary h-8 px-3 rounded-lg text-xs font-medium flex items-center gap-1.5"
              >
                <ShieldAlert size={15} strokeWidth={1.5} className="text-[var(--warning)]" />
                <span>مراجعة تقرير Cost Guard</span>
              </button>
              <span className="text-[11px] text-[var(--text-muted)] font-mono-num">
                <bdi dir="ltr">npm run life</bdi>
              </span>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
