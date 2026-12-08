'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Terminal, X } from 'lucide-react';
import { parseLifeInput } from '@/lib/ai/life-parser';
import type { CreateHabitInput, CreateTaskInput, LogFocusSessionInput } from '@/lib/local-runtime/vault';
import type { LifeHabit, LifeTask } from '@/types';
import { getTodayISO } from '@/components/format';
import type { NavTab } from '@/components/Navigation';

interface CommandTerminalModalProps {
  open: boolean;
  onClose: () => void;
  tasks: LifeTask[];
  habits: LifeHabit[];
  onCreateTask: (payload: CreateTaskInput) => Promise<void>;
  onToggleTask: (id: string) => Promise<void>;
  onCreateHabit: (payload: CreateHabitInput) => Promise<void>;
  onToggleHabitDate: (id: string, dateISO: string) => Promise<void>;
  onLogFocusSession: (payload: LogFocusSessionInput) => Promise<void>;
  onNavigate: (tab: NavTab) => void;
  onToggleTheme: () => void;
  onTogglePrivacy: () => void;
}

const VALID_TABS: NavTab[] = [
  'today',
  'todo',
  'habits',
  'projects',
  'cost-guard',
  'finance',
  'assistant',
  'settings',
];

const QUICK_EXAMPLES = [
  'add راجع الفاتورة غدوة !عاجل 30د #عمل',
  'done 1',
  'habit قراءة',
  'focus 25',
  'go cost-guard',
  'theme',
  'privacy',
];

export function CommandTerminalModal({
  open,
  onClose,
  tasks,
  habits,
  onCreateTask,
  onToggleTask,
  onCreateHabit,
  onToggleHabitDate,
  onLogFocusSession,
  onNavigate,
  onToggleTheme,
  onTogglePrivacy,
}: CommandTerminalModalProps) {
  const [input, setInput] = useState('');
  const [output, setOutput] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setOutput(null);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const cliEquivalent = useMemo(() => {
    const trimmed = input.trim();
    if (!trimmed) return 'npm run life -- today';
    const [cmd, ...rest] = trimmed.split(/\s+/);
    const arg = rest.join(' ');
    switch (cmd.toLowerCase()) {
      case 'add':
        return `npm run life -- add "${arg}"`;
      case 'done':
        return `npm run life -- done ${arg || '1'}`;
      case 'habit':
        return `npm run life -- habit check "${arg}"`;
      case 'focus':
        return `npm run life -- focus ${arg || '25'}`;
      case 'go':
        return arg === 'cost-guard' ? 'npm run life -- cost-guard' : `npm run life -- today`;
      default:
        return `npm run life -- ${trimmed}`;
    }
  }, [input]);

  if (!open) return null;

  async function executeCommand(rawCmd: string) {
    const trimmed = rawCmd.trim();
    if (!trimmed || running) return;
    setRunning(true);
    const todayISO = getTodayISO();

    try {
      const spaceIdx = trimmed.indexOf(' ');
      const cmd = (spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx)).toLowerCase();
      const arg = spaceIdx === -1 ? '' : trimmed.slice(spaceIdx + 1).trim();

      if (cmd === 'add' && arg) {
        const parsed = parseLifeInput(arg, todayISO);
        if (parsed.kind === 'habit') {
          await onCreateHabit({ name: parsed.title, area: parsed.area, targetPerWeek: 7 });
          setOutput(`تمت إضافة العادة: ${parsed.title}`);
        } else {
          await onCreateTask({
            title: parsed.title,
            priority: parsed.priority,
            quadrant: parsed.quadrant,
            dueDate: parsed.dueDate ?? todayISO,
            estimateMinutes: parsed.estimateMinutes,
            tags: parsed.tags,
          });
          setOutput(`تمت إضافة المهمة: ${parsed.title}`);
        }
        setInput('');
        return;
      }

      if (cmd === 'done') {
        const idx = parseInt(arg, 10);
        const activeTasks = tasks.filter((t) => t.status !== 'done');
        const target = Number.isFinite(idx) && idx >= 1 ? activeTasks[idx - 1] : undefined;
        if (!target) {
          setOutput(`لم يتم العثور على مهمة بالرقم ${arg || '?'}`);
          return;
        }
        await onToggleTask(target.id);
        setOutput(`تم إكمال المهمة: ${target.title}`);
        setInput('');
        return;
      }

      if (cmd === 'habit' && arg) {
        const match = habits.find((h) => h.name.toLowerCase().includes(arg.toLowerCase()));
        if (match) {
          await onToggleHabitDate(match.id, todayISO);
          setOutput(`تم تحديث عادة اليوم: ${match.name}`);
        } else {
          await onCreateHabit({ name: arg, area: 'عام', targetPerWeek: 7 });
          setOutput(`تم إنشاء عادة جديدة: ${arg}`);
        }
        setInput('');
        return;
      }

      if (cmd === 'focus') {
        const mins = Math.max(1, Math.min(180, parseInt(arg || '25', 10) || 25));
        await onLogFocusSession({ minutes: mins, date: todayISO });
        setOutput(`تم تسجيل جلسة تركيز (${mins} دقيقة)`);
        setInput('');
        return;
      }

      if (cmd === 'go') {
        const targetTab = arg.toLowerCase() as NavTab;
        if (VALID_TABS.includes(targetTab)) {
          onNavigate(targetTab);
          onClose();
          return;
        }
        setOutput(`تبويب غير معروف: ${arg}`);
        return;
      }

      if (cmd === 'theme') {
        onToggleTheme();
        setOutput('تم تبديل المظهر');
        setInput('');
        return;
      }

      if (cmd === 'privacy') {
        onTogglePrivacy();
        setOutput('تم تبديل وضع إخفاء الأرقام');
        setInput('');
        return;
      }

      setOutput(
        'الأوامر المتاحة: add <نص> | done <رقم> | habit <اسم> | focus <دقائق> | go <تبويب> | theme | privacy'
      );
    } finally {
      setRunning(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-start justify-center p-4 pt-16 sm:pt-24"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="طرفية الأوامر السريعة"
    >
      <div
        className="ledger-card w-full max-w-xl rounded-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--hairline)] bg-[var(--bg-sidebar)]">
          <div className="flex items-center gap-2">
            <Terminal size={16} strokeWidth={1.5} className="text-[var(--accent)]" />
            <span className="text-xs font-medium text-[var(--text-primary)]">
              طرفية الأوامر السريعة
            </span>
          </div>
          <div className="flex items-center gap-2">
            <kbd className="kbd-cap">Esc</kbd>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-raised)]"
            >
              <X size={16} strokeWidth={1.5} />
            </button>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            executeCommand(input);
          }}
          className="p-4 space-y-3"
        >
          <div className="flex items-center gap-2 px-3 h-11 rounded-xl bg-[var(--bg-page)] border border-[var(--hairline-strong)] focus-within:border-[var(--accent)]">
            <span dir="ltr" className="font-mono-num text-sm text-[var(--accent)] font-medium">
              &gt;
            </span>
            <input
              ref={inputRef}
              type="text"
              dir="auto"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="add مراجعة الخطة غدوة !عاجل 25د | go cost-guard | done 1"
              className="flex-1 bg-transparent text-sm text-[var(--text-primary)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!input.trim() || running}
              className="ledger-btn-primary h-7 px-3 rounded-lg text-xs font-medium disabled:opacity-40"
            >
              تنفيذ
            </button>
          </div>

          {output && (
            <div className="p-2.5 rounded-xl bg-[var(--safe-soft)] text-[var(--safe)] text-xs">
              {output}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            {QUICK_EXAMPLES.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => setInput(ex)}
                className="px-2 py-1 rounded-lg bg-[var(--bg-raised)] border border-[var(--hairline)] text-[11px] font-mono-num text-[var(--text-secondary)] hover:border-[var(--hairline-strong)]"
              >
                <bdi dir="ltr">{ex}</bdi>
              </button>
            ))}
          </div>

          <div className="pt-2 border-t border-[var(--hairline)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
            <span>المكافئ في الطرفية:</span>
            <code dir="ltr" className="font-mono-num px-2 py-0.5 rounded bg-[var(--bg-raised)] text-[var(--text-primary)]">
              {cliEquivalent}
            </code>
          </div>
        </form>
      </div>
    </div>
  );
}
