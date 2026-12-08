'use client';

import React, { useMemo, useState } from 'react';
import { FolderKanban, Plus, Trash2 } from 'lucide-react';
import type { CreateProjectInput } from '@/lib/local-runtime/vault';
import type { LifeProject, LifeTask } from '@/types';

interface ProjectsViewProps {
  projects: LifeProject[];
  tasks: LifeTask[];
  onCreateProject: (payload: CreateProjectInput) => Promise<void>;
  onUpdateProject: (
    id: string,
    patch: Partial<Omit<LifeProject, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>
  ) => Promise<void>;
  onDeleteProject: (id: string) => Promise<void>;
}

type StatusFilter = 'all' | 'active' | 'paused' | 'completed';

const STATUS_LABELS: Record<LifeProject['status'], { label: string; color: string; bg: string }> = {
  active: { label: 'نشط', color: 'var(--safe)', bg: 'var(--safe-soft)' },
  paused: { label: 'متوقف', color: 'var(--warning)', bg: 'var(--warning-soft)' },
  completed: { label: 'مكتمل', color: 'var(--accent)', bg: 'var(--accent-soft)' },
};

const STONE_SWATCHES = ['#b44c28', '#1f6e5c', '#a16207', '#5a5147', '#b91c1c'];

export function ProjectsView({
  projects,
  tasks,
  onCreateProject,
  onUpdateProject,
  onDeleteProject,
}: ProjectsViewProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [name, setName] = useState('');
  const [area, setArea] = useState('عمل');
  const [description, setDescription] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [color, setColor] = useState(STONE_SWATCHES[0]);

  const filteredProjects = useMemo(() => {
    if (statusFilter === 'all') return projects;
    return projects.filter((p) => p.status === statusFilter);
  }, [projects, statusFilter]);

  const taskStatsByProject = useMemo(() => {
    const map = new Map<string, { total: number; done: number }>();
    for (const t of tasks) {
      if (!t.projectId) continue;
      const cur = map.get(t.projectId) ?? { total: 0, done: 0 };
      cur.total += 1;
      if (t.status === 'done') cur.done += 1;
      map.set(t.projectId, cur);
    }
    return map;
  }, [tasks]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    await onCreateProject({
      name: name.trim(),
      area,
      description: description.trim() || null,
      dueDate: dueDate || null,
      color,
    });
    setName('');
    setDescription('');
    setDueDate('');
  }

  return (
    <div className="space-y-5">
      {/* Create Project & Filter */}
      <section className="ledger-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FolderKanban size={18} strokeWidth={1.5} className="text-[var(--accent)]" />
            <h2 className="text-base font-medium text-[var(--text-primary)]">المشاريع ومجالات الحياة</h2>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'الكل' },
                { id: 'active', label: 'نشط' },
                { id: 'paused', label: 'متوقف' },
                { id: 'completed', label: 'مكتمل' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setStatusFilter(item.id)}
                className={`h-8 px-3 rounded-lg text-xs font-medium transition-colors ${
                  statusFilter === item.id
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                    : 'bg-[var(--bg-raised)] text-[var(--text-secondary)]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="اسم المشروع"
            className="ledger-input sm:col-span-4 h-9 px-3 rounded-xl text-sm"
          />
          <select
            value={area}
            onChange={(e) => setArea(e.target.value)}
            className="ledger-input sm:col-span-2 h-9 px-2.5 rounded-xl text-xs"
          >
            <option value="عمل">عمل</option>
            <option value="دراسة">دراسة</option>
            <option value="صحة">صحة</option>
            <option value="بيت">بيت</option>
            <option value="مالية">مالية</option>
            <option value="عام">عام</option>
          </select>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="وصف مختصر (اختياري)"
            className="ledger-input sm:col-span-3 h-9 px-3 rounded-xl text-xs"
          />
          <input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="ledger-input sm:col-span-2 h-9 px-2.5 rounded-xl text-xs font-mono-num"
          />
          <button
            type="submit"
            disabled={!name.trim()}
            className="ledger-btn-primary sm:col-span-1 h-9 px-3 rounded-xl text-xs font-medium flex items-center justify-center gap-1 disabled:opacity-50"
          >
            <Plus size={16} strokeWidth={1.5} />
            <span className="sm:hidden">إنشاء</span>
          </button>
        </form>

        <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
          <span>اللون:</span>
          {STONE_SWATCHES.map((sw) => (
            <button
              key={sw}
              type="button"
              onClick={() => setColor(sw)}
              aria-label={`اختيار اللون ${sw}`}
              className={`w-5 h-5 rounded-full border-2 transition-transform ${
                color === sw ? 'border-[var(--text-primary)] scale-110' : 'border-transparent'
              }`}
              style={{ backgroundColor: sw }}
            />
          ))}
        </div>
      </section>

      {/* Projects Grid */}
      {filteredProjects.length === 0 ? (
        <section className="ledger-card rounded-2xl p-8 text-center text-sm text-[var(--text-muted)]">
          لا توجد مشاريع في هذا التصنيف
        </section>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredProjects.map((project) => {
            const stats = taskStatsByProject.get(project.id) ?? { total: 0, done: 0 };
            const pct = stats.total > 0 ? Math.round((stats.done / stats.total) * 100) : 0;
            const st = STATUS_LABELS[project.status];

            return (
              <article
                key={project.id}
                className="ledger-card rounded-2xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: project.color || 'var(--accent)' }}
                      />
                      <h3 className="text-sm font-medium text-[var(--text-primary)] truncate">
                        <bdi>{project.name}</bdi>
                      </h3>
                    </div>
                    <span
                      className="text-[11px] px-2 py-0.5 rounded shrink-0"
                      style={{ color: st.color, backgroundColor: st.bg }}
                    >
                      {st.label}
                    </span>
                  </div>

                  {project.description && (
                    <p className="text-xs text-[var(--text-secondary)] line-clamp-2">
                      {project.description}
                    </p>
                  )}

                  <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                    <span>المجال: {project.area}</span>
                    {project.dueDate && (
                      <span className="font-mono-num tabular-nums">{project.dueDate}</span>
                    )}
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[var(--text-muted)]">تقدم المهام</span>
                      <span className="font-mono-num tabular-nums text-[var(--text-primary)]">
                        {stats.done}/{stats.total} ({pct}%)
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-[var(--bg-raised)] overflow-hidden">
                      <div
                        className="h-full bg-[var(--accent)] transition-[width] duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--hairline)]">
                    <select
                      value={project.status}
                      onChange={(e) =>
                        onUpdateProject(project.id, {
                          status: e.target.value as LifeProject['status'],
                        })
                      }
                      className="ledger-input h-8 px-2 rounded-lg text-xs"
                    >
                      <option value="active">نشط</option>
                      <option value="paused">متوقف</option>
                      <option value="completed">مكتمل</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => onDeleteProject(project.id)}
                      title="حذف المشروع"
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--negative-soft)] hover:text-[var(--negative)] transition-colors"
                    >
                      <Trash2 size={15} strokeWidth={1.5} />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
