'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Flame,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Timer,
  Trash2,
} from 'lucide-react';
import { computeHabitStreak } from '@/lib/ai/life-parser';
import type { CreateHabitInput, LogFocusSessionInput } from '@/lib/local-runtime/vault';
import type { FocusSession, LifeHabit, LifeTask } from '@/types';
import { getTodayISO } from '@/components/format';

interface HabitsFocusViewProps {
  habits: LifeHabit[];
  tasks: LifeTask[];
  focusSessions: FocusSession[];
  initialFocusTaskId?: string | null;
  onCreateHabit: (payload: CreateHabitInput) => Promise<void>;
  onToggleHabitDate: (id: string, dateISO: string) => Promise<void>;
  onDeleteHabit: (id: string) => Promise<void>;
  onLogFocusSession: (payload: LogFocusSessionInput) => Promise<void>;
  onDeleteFocusSession: (id: string) => Promise<void>;
}

function buildLastNDaysISO(todayISO: string, days: number): string[] {
  const [y, m, d] = todayISO.split('-').map(Number);
  const res: string[] = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const dt = new Date(Date.UTC(y, m - 1, d - i));
    res.push(dt.toISOString().slice(0, 10));
  }
  return res;
}

export function HabitsFocusView({
  habits,
  tasks,
  focusSessions,
  initialFocusTaskId,
  onCreateHabit,
  onToggleHabitDate,
  onDeleteHabit,
  onLogFocusSession,
  onDeleteFocusSession,
}: HabitsFocusViewProps) {
  const todayISO = getTodayISO();
  const last14Days = useMemo(() => buildLastNDaysISO(todayISO, 14), [todayISO]);

  const [habitName, setHabitName] = useState('');
  const [habitArea, setHabitArea] = useState('صحة');

  // Focus timer state
  const [presetMinutes, setPresetMinutes] = useState(25);
  const [customMinutes, setCustomMinutes] = useState('25');
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState<string>(initialFocusTaskId || '');

  useEffect(() => {
    if (initialFocusTaskId) {
      setSelectedTaskId(initialFocusTaskId);
    }
  }, [initialFocusTaskId]);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          const taskObj = tasks.find((t) => t.id === selectedTaskId);
          onLogFocusSession({
            taskId: taskObj?.id ?? null,
            taskTitle: taskObj?.title ?? null,
            minutes: presetMinutes,
            date: getTodayISO(),
          }).catch(() => undefined);
          return presetMinutes * 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [running, presetMinutes, selectedTaskId, tasks, onLogFocusSession]);

  function applyMinutes(mins: number) {
    const safe = Math.max(1, Math.min(180, Math.round(mins)));
    setRunning(false);
    setPresetMinutes(safe);
    setCustomMinutes(String(safe));
    setSecondsLeft(safe * 60);
  }

  async function handleCompleteNow() {
    setRunning(false);
    const taskObj = tasks.find((t) => t.id === selectedTaskId);
    await onLogFocusSession({
      taskId: taskObj?.id ?? null,
      taskTitle: taskObj?.title ?? null,
      minutes: presetMinutes,
      date: todayISO,
    });
    setSecondsLeft(presetMinutes * 60);
  }

  async function handleAddHabit(e: React.FormEvent) {
    e.preventDefault();
    if (!habitName.trim()) return;
    await onCreateHabit({
      name: habitName.trim(),
      area: habitArea,
      targetPerWeek: 7,
    });
    setHabitName('');
  }

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');
  const activeTasks = useMemo(() => tasks.filter((t) => t.status !== 'done'), [tasks]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Habits 14-day Heatmap */}
      <section className="lg:col-span-7 ledger-card rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Flame size={18} strokeWidth={1.5} className="text-[var(--accent)]" />
            <h2 className="text-base font-medium text-[var(--text-primary)]">
              العادات اليومية (آخر 14 يوماً)
            </h2>
          </div>
          <span className="text-xs font-mono-num tabular-nums text-[var(--text-muted)]">
            {habits.length} عادة
          </span>
        </div>

        <form onSubmit={handleAddHabit} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={habitName}
            onChange={(e) => setHabitName(e.target.value)}
            placeholder="اسم العادة (مثال: قراءة 20 دقيقة)"
            className="ledger-input flex-1 h-9 px-3 rounded-xl text-sm"
          />
          <select
            value={habitArea}
            onChange={(e) => setHabitArea(e.target.value)}
            className="ledger-input h-9 px-2.5 rounded-xl text-xs"
          >
            <option value="صحة">صحة</option>
            <option value="عمل">عمل</option>
            <option value="دراسة">دراسة</option>
            <option value="بيت">بيت</option>
            <option value="عام">عام</option>
          </select>
          <button
            type="submit"
            disabled={!habitName.trim()}
            className="ledger-btn-primary h-9 px-3.5 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <Plus size={16} strokeWidth={1.5} />
            <span>إضافة</span>
          </button>
        </form>

        {habits.length === 0 ? (
          <div className="p-8 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] text-center text-sm text-[var(--text-muted)]">
            لا توجد عادات مسجلة بعد
          </div>
        ) : (
          <div className="space-y-3">
            {habits.map((habit) => {
              const streak = computeHabitStreak(habit.completedDates, todayISO);
              return (
                <div
                  key={habit.id}
                  className="p-3.5 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[var(--text-primary)] truncate">
                        <bdi>{habit.name}</bdi>
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-2 mt-0.5">
                        <span>{habit.area}</span>
                        <span className="font-mono-num tabular-nums">
                          السلسلة: {streak.current} (الأفضل {streak.best})
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteHabit(habit.id)}
                      title="حذف العادة"
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--negative-soft)] hover:text-[var(--negative)] transition-colors"
                    >
                      <Trash2 size={15} strokeWidth={1.5} />
                    </button>
                  </div>

                  {/* 14-day heatmap cells */}
                  <div className="grid grid-cols-7 md:grid-cols-[repeat(14,minmax(0,1fr))] gap-1">
                    {last14Days.map((dayISO) => {
                      const checked = habit.completedDates.includes(dayISO);
                      const isToday = dayISO === todayISO;
                      return (
                        <button
                          key={dayISO}
                          type="button"
                          onClick={() => onToggleHabitDate(habit.id, dayISO)}
                          title={dayISO}
                          aria-label={`${habit.name} — ${dayISO}`}
                          className={`h-7 rounded-md border flex items-center justify-center transition-colors ${
                            checked
                              ? 'bg-[var(--safe)] border-[var(--safe)] text-[var(--accent-contrast)]'
                              : isToday
                                ? 'bg-[var(--bg-card)] border-[var(--accent)]'
                                : 'bg-[var(--bg-raised)] border-[var(--hairline)] hover:border-[var(--hairline-strong)]'
                          }`}
                        >
                          {checked && <Check size={12} strokeWidth={2} />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Pomodoro / Deep Focus Timer */}
      <section className="lg:col-span-5 space-y-5">
        <div className="ledger-card rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Timer size={18} strokeWidth={1.5} className="text-[var(--accent)]" />
            <h2 className="text-base font-medium text-[var(--text-primary)]">مؤقت التركيز العميق</h2>
          </div>

          <div className="p-6 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] text-center space-y-3">
            <div
              dir="ltr"
              className="text-4xl font-medium font-mono-num tabular-nums text-[var(--text-primary)]"
            >
              {mm}:{ss}
            </div>

            <div className="flex items-center justify-center gap-2">
              {[25, 50].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => applyMinutes(m)}
                  className={`h-8 px-3 rounded-lg text-xs font-mono-num tabular-nums transition-colors ${
                    presetMinutes === m
                      ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                      : 'bg-[var(--bg-raised)] text-[var(--text-secondary)]'
                  }`}
                >
                  {m} د
                </button>
              ))}
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={customMinutes}
                  onChange={(e) => setCustomMinutes(e.target.value)}
                  onBlur={() => applyMinutes(Number(customMinutes) || 25)}
                  className="ledger-input w-14 h-8 px-2 rounded-lg text-xs font-mono-num text-center"
                />
                <span className="text-xs text-[var(--text-muted)]">د</span>
              </div>
            </div>

            <select
              value={selectedTaskId}
              onChange={(e) => setSelectedTaskId(e.target.value)}
              className="ledger-input w-full h-9 px-2.5 rounded-lg text-xs"
            >
              <option value="">جلسة تركيز عامة (بدون مهمة محددة)</option>
              {activeTasks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>

            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRunning((r) => !r)}
                className="ledger-btn-primary h-9 px-4 rounded-xl text-xs font-medium flex items-center gap-1.5"
              >
                {running ? <Pause size={15} strokeWidth={1.5} /> : <Play size={15} strokeWidth={1.5} />}
                <span>{running ? 'إيقاف مؤقت' : 'بدء التركيز'}</span>
              </button>
              <button
                type="button"
                onClick={() => applyMinutes(presetMinutes)}
                className="ledger-btn-secondary h-9 px-3 rounded-xl text-xs flex items-center gap-1"
              >
                <RotateCcw size={14} strokeWidth={1.5} />
                <span>إعادة</span>
              </button>
              <button
                type="button"
                onClick={handleCompleteNow}
                className="ledger-btn-secondary h-9 px-3 rounded-xl text-xs"
              >
                تسجيل الآن
              </button>
            </div>
          </div>
        </div>

        {/* Recent Focus Log */}
        <div className="ledger-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium text-[var(--text-primary)]">سجل جلسات التركيز</h3>
            <span className="text-xs font-mono-num tabular-nums text-[var(--text-muted)]">
              {focusSessions.length} جلسة
            </span>
          </div>
          {focusSessions.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">لم تُسجّل جلسات تركيز بعد</p>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {focusSessions.slice(0, 10).map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] text-xs"
                >
                  <div className="min-w-0">
                    <div className="text-[var(--text-primary)] truncate">
                      {s.taskTitle ? <bdi>{s.taskTitle}</bdi> : 'جلسة تركيز عامة'}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] font-mono-num tabular-nums">
                      {s.date} · {s.minutes} دقيقة
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteFocusSession(s.id)}
                    className="text-[var(--text-muted)] hover:text-[var(--negative)] p-1"
                    title="حذف الجلسة"
                  >
                    <Trash2 size={14} strokeWidth={1.5} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
