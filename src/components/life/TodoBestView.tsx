'use client';

import React, { useMemo, useState } from 'react';
import {
  Check,
  Clock,
  LayoutGrid,
  ListTodo,
  Plus,
  Search,
  Timer,
  Trash2,
} from 'lucide-react';
import { parseLifeInput } from '@/lib/ai/life-parser';
import type { CreateTaskInput } from '@/lib/local-runtime/vault';
import type {
  LifeProject,
  LifeSubtask,
  LifeTask,
  TaskPriority,
  TaskQuadrant,
} from '@/types';
import { getTodayISO } from '@/components/format';

interface TodoBestViewProps {
  tasks: LifeTask[];
  projects: LifeProject[];
  onCreateTask: (payload: CreateTaskInput) => Promise<void>;
  onUpdateTask: (
    id: string,
    patch: Partial<Omit<LifeTask, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>
  ) => Promise<void>;
  onToggleTask: (id: string) => Promise<void>;
  onDeleteTask: (id: string) => Promise<void>;
  onStartFocusTask?: (taskId: string) => void;
}

type TodoFilterTab = 'today' | 'inbox' | 'upcoming' | 'matrix' | 'done';

const VIEW_TABS: Array<{ id: TodoFilterTab; label: string }> = [
  { id: 'today', label: 'اليوم' },
  { id: 'inbox', label: 'الوارد' },
  { id: 'upcoming', label: 'القادم' },
  { id: 'matrix', label: 'مصفوفة الأولويات' },
  { id: 'done', label: 'المكتمل' },
];

const PRIORITY_META: Record<TaskPriority, { label: string; color: string; bg: string }> = {
  urgent: { label: 'عاجل', color: 'var(--negative)', bg: 'var(--negative-soft)' },
  high: { label: 'عالي', color: 'var(--warning)', bg: 'var(--warning-soft)' },
  medium: { label: 'متوسط', color: 'var(--text-secondary)', bg: 'var(--bg-raised)' },
  low: { label: 'منخفض', color: 'var(--text-muted)', bg: 'var(--bg-raised)' },
};

const QUADRANT_META: Array<{ id: TaskQuadrant; title: string; subtitle: string }> = [
  { id: 'do_now', title: 'افعل الآن', subtitle: 'عاجل ومهم' },
  { id: 'schedule', title: 'جدول لاحقاً', subtitle: 'مهم غير عاجل' },
  { id: 'delegate', title: 'فوّض', subtitle: 'عاجل غير مهم' },
  { id: 'eliminate', title: 'أجّل أو احذف', subtitle: 'منخفض الأولوية' },
];

export function TodoBestView({
  tasks,
  projects,
  onCreateTask,
  onUpdateTask,
  onToggleTask,
  onDeleteTask,
  onStartFocusTask,
}: TodoBestViewProps) {
  const todayISO = getTodayISO();
  const [viewTab, setViewTab] = useState<TodoFilterTab>('today');
  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<'all' | TaskPriority>('all');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [tagFilter, setTagFilter] = useState<string>('all');

  const [newTitle, setNewTitle] = useState('');
  const [newProjectId, setNewProjectId] = useState<string>('');
  const [subtaskDrafts, setSubtaskDrafts] = useState<Record<string, string>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const t of tasks) {
      for (const tag of t.tags) set.add(tag);
    }
    return Array.from(set).sort();
  }, [tasks]);

  const projectMap = useMemo(() => {
    const m = new Map<string, LifeProject>();
    for (const p of projects) m.set(p.id, p);
    return m;
  }, [projects]);

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((t) => {
      if (viewTab === 'done') {
        if (t.status !== 'done') return false;
      } else {
        if (t.status === 'done') return false;
        if (viewTab === 'today' && t.dueDate && t.dueDate > todayISO) return false;
        if (viewTab === 'upcoming' && (!t.dueDate || t.dueDate <= todayISO)) return false;
      }

      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (projectFilter !== 'all' && (t.projectId ?? '') !== projectFilter) return false;
      if (tagFilter !== 'all' && !t.tags.includes(tagFilter)) return false;

      if (q) {
        const hay = `${t.title} ${t.notes ?? ''} ${t.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tasks, viewTab, todayISO, priorityFilter, projectFilter, tagFilter, search]);

  async function handleQuickAdd(e: React.FormEvent) {
    e.preventDefault();
    const raw = newTitle.trim();
    if (!raw) return;
    const parsed = parseLifeInput(raw, todayISO);
    await onCreateTask({
      title: parsed.title,
      priority: parsed.priority,
      quadrant: parsed.quadrant,
      dueDate: parsed.dueDate ?? (viewTab === 'today' ? todayISO : null),
      estimateMinutes: parsed.estimateMinutes,
      projectId: newProjectId || null,
      tags: parsed.tags,
    });
    setNewTitle('');
  }

  async function handleAddSubtask(task: LifeTask) {
    const title = (subtaskDrafts[task.id] || '').trim();
    if (!title) return;
    const nextSub: LifeSubtask = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title,
      done: false,
    };
    await onUpdateTask(task.id, { subtasks: [...task.subtasks, nextSub] });
    setSubtaskDrafts((prev) => ({ ...prev, [task.id]: '' }));
  }

  async function handleToggleSubtask(task: LifeTask, subId: string) {
    const updated = task.subtasks.map((s) => (s.id === subId ? { ...s, done: !s.done } : s));
    await onUpdateTask(task.id, { subtasks: updated });
  }

  async function handleDeleteSubtask(task: LifeTask, subId: string) {
    const updated = task.subtasks.filter((s) => s.id !== subId);
    await onUpdateTask(task.id, { subtasks: updated });
  }

  function renderTaskRow(task: LifeTask) {
    const prio = PRIORITY_META[task.priority];
    const proj = task.projectId ? projectMap.get(task.projectId) : null;
    const doneSubs = task.subtasks.filter((s) => s.done).length;
    const expanded = expandedId === task.id;

    return (
      <div
        key={task.id}
        className="rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] p-3.5 space-y-2.5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => onToggleTask(task.id)}
              aria-label={`تبديل حالة ${task.title}`}
              className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                task.status === 'done'
                  ? 'bg-[var(--safe)] border-[var(--safe)] text-[var(--accent-contrast)]'
                  : 'border-[var(--hairline-strong)] hover:border-[var(--accent)]'
              }`}
            >
              {task.status === 'done' && <Check size={14} strokeWidth={2} />}
            </button>

            <div className="min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setExpandedId(expanded ? null : task.id)}
                className={`text-sm text-start font-medium block w-full truncate ${
                  task.status === 'done'
                    ? 'line-through text-[var(--text-muted)]'
                    : 'text-[var(--text-primary)]'
                }`}
              >
                <bdi>{task.title}</bdi>
              </button>

              <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-[var(--text-muted)]">
                <span className="px-1.5 py-0.5 rounded" style={{ color: prio.color, backgroundColor: prio.bg }}>
                  {prio.label}
                </span>
                {task.dueDate && (
                  <span className="font-mono-num tabular-nums">{task.dueDate}</span>
                )}
                {task.estimateMinutes && (
                  <span className="flex items-center gap-1 font-mono-num tabular-nums">
                    <Clock size={12} strokeWidth={1.5} />
                    {task.estimateMinutes} د
                  </span>
                )}
                {proj && (
                  <span className="px-1.5 py-0.5 rounded bg-[var(--bg-raised)] text-[var(--text-secondary)]">
                    {proj.name}
                  </span>
                )}
                {task.subtasks.length > 0 && (
                  <span className="font-mono-num tabular-nums">
                    فرعية {doneSubs}/{task.subtasks.length}
                  </span>
                )}
                {task.tags.map((tag) => (
                  <span key={tag} className="px-1.5 py-0.5 rounded bg-[var(--bg-raised)]">
                    #{tag}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {onStartFocusTask && task.status !== 'done' && (
              <button
                type="button"
                onClick={() => onStartFocusTask(task.id)}
                title="بدء جلسة تركيز"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-raised)] hover:text-[var(--accent)] transition-colors"
              >
                <Timer size={16} strokeWidth={1.5} />
              </button>
            )}
            <button
              type="button"
              onClick={() => onDeleteTask(task.id)}
              title="حذف المهمة"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--negative-soft)] hover:text-[var(--negative)] transition-colors"
            >
              <Trash2 size={16} strokeWidth={1.5} />
            </button>
          </div>
        </div>

        {/* Inline Edit & Subtasks */}
        {expanded && (
          <div className="pt-2.5 border-t border-[var(--hairline)] space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <select
                value={task.priority}
                onChange={(e) => onUpdateTask(task.id, { priority: e.target.value as TaskPriority })}
                className="ledger-input h-8 px-2 rounded-lg text-xs"
              >
                <option value="urgent">أولوية: عاجل</option>
                <option value="high">أولوية: عالي</option>
                <option value="medium">أولوية: متوسط</option>
                <option value="low">أولوية: منخفض</option>
              </select>
              <select
                value={task.quadrant}
                onChange={(e) => onUpdateTask(task.id, { quadrant: e.target.value as TaskQuadrant })}
                className="ledger-input h-8 px-2 rounded-lg text-xs"
              >
                {QUADRANT_META.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.title}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={task.dueDate || ''}
                onChange={(e) => onUpdateTask(task.id, { dueDate: e.target.value || null })}
                className="ledger-input h-8 px-2 rounded-lg text-xs font-mono-num"
              />
            </div>

            <div className="space-y-1.5">
              {task.subtasks.map((sub) => (
                <div key={sub.id} className="flex items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => handleToggleSubtask(task, sub.id)}
                    className="flex items-center gap-2 min-w-0 text-start"
                  >
                    <span
                      className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                        sub.done
                          ? 'bg-[var(--safe)] border-[var(--safe)] text-[var(--accent-contrast)]'
                          : 'border-[var(--hairline-strong)]'
                      }`}
                    >
                      {sub.done && <Check size={11} strokeWidth={2} />}
                    </span>
                    <span className={sub.done ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'}>
                      {sub.title}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteSubtask(task, sub.id)}
                    className="text-[var(--text-muted)] hover:text-[var(--negative)]"
                  >
                    <Trash2 size={13} strokeWidth={1.5} />
                  </button>
                </div>
              ))}

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  value={subtaskDrafts[task.id] || ''}
                  onChange={(e) =>
                    setSubtaskDrafts((prev) => ({ ...prev, [task.id]: e.target.value }))
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddSubtask(task);
                    }
                  }}
                  placeholder="إضافة خطوة فرعية"
                  className="ledger-input flex-1 h-8 px-2.5 rounded-lg text-xs"
                />
                <button
                  type="button"
                  onClick={() => handleAddSubtask(task)}
                  className="ledger-btn-secondary h-8 px-2.5 rounded-lg text-xs"
                >
                  إضافة
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* View Switcher & Quick Add */}
      <section className="ledger-card rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {VIEW_TABS.map((tab) => {
              const active = viewTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setViewTab(tab.id)}
                  className={`h-8 px-3 rounded-lg text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                      : 'bg-[var(--bg-raised)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
          <span className="text-xs font-mono-num tabular-nums text-[var(--text-muted)]">
            {filteredTasks.length} مهمة
          </span>
        </div>

        <form onSubmit={handleQuickAdd} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="مهمة جديدة (مثال: تسليم التقرير غدوة !عالي 45د #عمل)"
            className="ledger-input flex-1 h-9 px-3 rounded-xl text-sm"
          />
          {projects.length > 0 && (
            <select
              value={newProjectId}
              onChange={(e) => setNewProjectId(e.target.value)}
              className="ledger-input h-9 px-2.5 rounded-xl text-xs"
            >
              <option value="">بدون مشروع</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
          <button
            type="submit"
            disabled={!newTitle.trim()}
            className="ledger-btn-primary h-9 px-4 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <Plus size={16} strokeWidth={1.5} />
            <span>إضافة</span>
          </button>
        </form>

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
          <div className="relative">
            <Search
              size={15}
              strokeWidth={1.5}
              className="absolute start-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث في المهام"
              className="ledger-input w-full h-8 ps-8 pe-2.5 rounded-lg text-xs"
            />
          </div>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as 'all' | TaskPriority)}
            className="ledger-input h-8 px-2.5 rounded-lg text-xs"
          >
            <option value="all">كل الأولويات</option>
            <option value="urgent">عاجل</option>
            <option value="high">عالي</option>
            <option value="medium">متوسط</option>
            <option value="low">منخفض</option>
          </select>

          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="ledger-input h-8 px-2.5 rounded-lg text-xs"
          >
            <option value="all">كل المشاريع</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            value={tagFilter}
            onChange={(e) => setTagFilter(e.target.value)}
            className="ledger-input h-8 px-2.5 rounded-lg text-xs"
          >
            <option value="all">كل الوسوم</option>
            {allTags.map((t) => (
              <option key={t} value={t}>
                #{t}
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* Matrix or List */}
      {viewTab === 'matrix' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {QUADRANT_META.map((q) => {
            const qTasks = filteredTasks.filter((t) => t.quadrant === q.id);
            return (
              <section key={q.id} className="ledger-card rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <LayoutGrid size={16} strokeWidth={1.5} className="text-[var(--accent)]" />
                    <div>
                      <h3 className="text-sm font-medium text-[var(--text-primary)]">{q.title}</h3>
                      <p className="text-[11px] text-[var(--text-muted)]">{q.subtitle}</p>
                    </div>
                  </div>
                  <span className="text-xs font-mono-num tabular-nums text-[var(--text-muted)]">
                    {qTasks.length}
                  </span>
                </div>
                <div className="space-y-2">
                  {qTasks.length === 0 ? (
                    <div className="p-4 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] text-xs text-[var(--text-muted)] text-center">
                      فارغ
                    </div>
                  ) : (
                    qTasks.map((task) => renderTaskRow(task))
                  )}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <section className="ledger-card rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2">
            <ListTodo size={18} strokeWidth={1.5} className="text-[var(--accent)]" />
            <h3 className="text-base font-medium text-[var(--text-primary)]">
              {VIEW_TABS.find((v) => v.id === viewTab)?.label}
            </h3>
          </div>
          {filteredTasks.length === 0 ? (
            <div className="p-8 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline)] text-center text-sm text-[var(--text-muted)]">
              لا توجد مهام مطابقة للتصفية الحالية
            </div>
          ) : (
            <div className="space-y-2">{filteredTasks.map((task) => renderTaskRow(task))}</div>
          )}
        </section>
      )}
    </div>
  );
}
