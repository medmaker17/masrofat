import type {
  FocusSession,
  LifeHabit,
  LifeProject,
  LifeSubtask,
  LifeTask,
  TaskPriority,
  TaskQuadrant,
} from '../../../types';
import { addTombstone, makeId, readVault, requireCurrentUser, writeVault } from './storage';

export interface CreateTaskInput {
  title: string;
  notes?: string | null;
  priority?: TaskPriority;
  quadrant?: TaskQuadrant;
  status?: 'todo' | 'in_progress' | 'done';
  dueDate?: string | null;
  estimateMinutes?: number | null;
  projectId?: string | null;
  tags?: string[];
  subtasks?: LifeSubtask[];
}

export async function localCreateTask(payload: CreateTaskInput): Promise<LifeTask> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const title = payload.title?.trim();
  if (!title) {
    throw new Error('عنوان المهمة مطلوب');
  }

  const now = new Date().toISOString();
  const status = payload.status ?? 'todo';
  const task: LifeTask = {
    id: makeId(),
    userId: user.id,
    title,
    notes: payload.notes?.trim() || null,
    priority: payload.priority ?? 'medium',
    quadrant: payload.quadrant ?? (payload.priority === 'urgent' ? 'do_now' : 'schedule'),
    status,
    dueDate: payload.dueDate || null,
    estimateMinutes:
      payload.estimateMinutes !== undefined && payload.estimateMinutes !== null
        ? Math.max(1, Math.round(Number(payload.estimateMinutes)))
        : null,
    projectId: payload.projectId || null,
    tags: Array.isArray(payload.tags) ? payload.tags.filter(Boolean) : [],
    subtasks: Array.isArray(payload.subtasks) ? payload.subtasks : [],
    completedAt: status === 'done' ? now : null,
    createdAt: now,
    updatedAt: now,
  };

  vault.tasks.push(task);
  await writeVault(vault);
  return { ...task, tags: [...task.tags], subtasks: task.subtasks.map((s) => ({ ...s })) };
}

export async function localUpdateTask(
  id: string,
  patch: Partial<Omit<LifeTask, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>
): Promise<LifeTask> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const task = vault.tasks.find((t) => t.id === id && t.userId === user.id);
  if (!task) {
    throw new Error('المهمة غير موجودة');
  }

  const now = new Date().toISOString();
  if (patch.title !== undefined) {
    const trimmed = patch.title.trim();
    if (!trimmed) throw new Error('عنوان المهمة مطلوب');
    task.title = trimmed;
  }
  if (patch.notes !== undefined) task.notes = patch.notes?.trim() || null;
  if (patch.priority !== undefined) task.priority = patch.priority;
  if (patch.quadrant !== undefined) task.quadrant = patch.quadrant;
  if (patch.dueDate !== undefined) task.dueDate = patch.dueDate || null;
  if (patch.estimateMinutes !== undefined) {
    task.estimateMinutes =
      patch.estimateMinutes !== null ? Math.max(1, Math.round(Number(patch.estimateMinutes))) : null;
  }
  if (patch.projectId !== undefined) task.projectId = patch.projectId || null;
  if (patch.tags !== undefined) task.tags = Array.isArray(patch.tags) ? [...patch.tags] : [];
  if (patch.subtasks !== undefined) {
    task.subtasks = Array.isArray(patch.subtasks) ? patch.subtasks.map((s) => ({ ...s })) : [];
  }
  if (patch.status !== undefined) {
    task.status = patch.status;
    if (patch.status === 'done' && !task.completedAt) {
      task.completedAt = now;
    } else if (patch.status !== 'done') {
      task.completedAt = null;
    }
  }
  if (patch.completedAt !== undefined) task.completedAt = patch.completedAt;
  task.updatedAt = now;

  await writeVault(vault);
  return { ...task, tags: [...task.tags], subtasks: task.subtasks.map((s) => ({ ...s })) };
}

export async function localToggleTask(id: string): Promise<LifeTask> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const task = vault.tasks.find((t) => t.id === id && t.userId === user.id);
  if (!task) {
    throw new Error('المهمة غير موجودة');
  }

  const now = new Date().toISOString();
  if (task.status === 'done') {
    task.status = 'todo';
    task.completedAt = null;
  } else {
    task.status = 'done';
    task.completedAt = now;
  }
  task.updatedAt = now;

  await writeVault(vault);
  return { ...task, tags: [...task.tags], subtasks: task.subtasks.map((s) => ({ ...s })) };
}

export async function localDeleteTask(id: string): Promise<void> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const exists = vault.tasks.some((t) => t.id === id && t.userId === user.id);
  if (!exists) return;

  vault.tasks = vault.tasks.filter((t) => !(t.id === id && t.userId === user.id));
  addTombstone(vault, user.id, 'task', id, new Date().toISOString());
  await writeVault(vault);
}

export interface CreateHabitInput {
  name: string;
  area?: string;
  targetPerWeek?: number;
  color?: string;
}

export async function localCreateHabit(payload: CreateHabitInput): Promise<LifeHabit> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const name = payload.name?.trim();
  if (!name) {
    throw new Error('اسم العادة مطلوب');
  }

  const now = new Date().toISOString();
  const target = Math.min(7, Math.max(1, Math.round(Number(payload.targetPerWeek) || 7)));
  const habit: LifeHabit = {
    id: makeId(),
    userId: user.id,
    name,
    area: payload.area?.trim() || 'عام',
    targetPerWeek: target,
    completedDates: [],
    color: payload.color?.trim() || '#0ea5e9',
    createdAt: now,
    updatedAt: now,
  };

  vault.habits.push(habit);
  await writeVault(vault);
  return { ...habit, completedDates: [...habit.completedDates] };
}

export async function localToggleHabitDate(id: string, dateISO: string): Promise<LifeHabit> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const habit = vault.habits.find((h) => h.id === id && h.userId === user.id);
  if (!habit) {
    throw new Error('العادة غير موجودة');
  }

  const cleanDate = dateISO.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    throw new Error('تاريخ غير صالح');
  }

  const exists = habit.completedDates.includes(cleanDate);
  if (exists) {
    habit.completedDates = habit.completedDates.filter((d) => d !== cleanDate);
  } else {
    habit.completedDates = [...habit.completedDates, cleanDate].sort();
  }
  habit.updatedAt = new Date().toISOString();

  await writeVault(vault);
  return { ...habit, completedDates: [...habit.completedDates] };
}

export async function localDeleteHabit(id: string): Promise<void> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const exists = vault.habits.some((h) => h.id === id && h.userId === user.id);
  if (!exists) return;

  vault.habits = vault.habits.filter((h) => !(h.id === id && h.userId === user.id));
  addTombstone(vault, user.id, 'habit', id, new Date().toISOString());
  await writeVault(vault);
}

export interface CreateProjectInput {
  name: string;
  area?: string;
  description?: string | null;
  color?: string;
  status?: 'active' | 'paused' | 'completed';
  dueDate?: string | null;
}

export async function localCreateProject(payload: CreateProjectInput): Promise<LifeProject> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const name = payload.name?.trim();
  if (!name) {
    throw new Error('اسم المشروع مطلوب');
  }

  const now = new Date().toISOString();
  const project: LifeProject = {
    id: makeId(),
    userId: user.id,
    name,
    area: payload.area?.trim() || 'عام',
    description: payload.description?.trim() || null,
    color: payload.color?.trim() || '#6366f1',
    status: payload.status ?? 'active',
    dueDate: payload.dueDate || null,
    createdAt: now,
    updatedAt: now,
  };

  vault.projects.push(project);
  await writeVault(vault);
  return { ...project };
}

export async function localUpdateProject(
  id: string,
  patch: Partial<Omit<LifeProject, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>
): Promise<LifeProject> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const project = vault.projects.find((p) => p.id === id && p.userId === user.id);
  if (!project) {
    throw new Error('المشروع غير موجود');
  }

  if (patch.name !== undefined) {
    const trimmed = patch.name.trim();
    if (!trimmed) throw new Error('اسم المشروع مطلوب');
    project.name = trimmed;
  }
  if (patch.area !== undefined) project.area = patch.area.trim() || 'عام';
  if (patch.description !== undefined) project.description = patch.description?.trim() || null;
  if (patch.color !== undefined) project.color = patch.color.trim() || '#6366f1';
  if (patch.status !== undefined) project.status = patch.status;
  if (patch.dueDate !== undefined) project.dueDate = patch.dueDate || null;
  project.updatedAt = new Date().toISOString();

  await writeVault(vault);
  return { ...project };
}

export async function localDeleteProject(id: string): Promise<void> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const exists = vault.projects.some((p) => p.id === id && p.userId === user.id);
  if (!exists) return;

  const now = new Date().toISOString();
  vault.projects = vault.projects.filter((p) => !(p.id === id && p.userId === user.id));
  for (const task of vault.tasks) {
    if (task.userId === user.id && task.projectId === id) {
      task.projectId = null;
      task.updatedAt = now;
    }
  }
  addTombstone(vault, user.id, 'project', id, now);
  await writeVault(vault);
}

export interface LogFocusSessionInput {
  taskId?: string | null;
  taskTitle?: string | null;
  minutes: number;
  date?: string;
}

export async function localLogFocusSession(payload: LogFocusSessionInput): Promise<FocusSession> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const minutes = Math.round(Number(payload.minutes));
  if (!Number.isFinite(minutes) || minutes <= 0) {
    throw new Error('مدة جلسة التركيز يجب أن تكون أكبر من الصفر');
  }

  const now = new Date().toISOString();
  const date =
    payload.date && /^\d{4}-\d{2}-\d{2}/.test(payload.date.trim())
      ? payload.date.trim().slice(0, 10)
      : now.slice(0, 10);

  const session: FocusSession = {
    id: makeId(),
    userId: user.id,
    taskId: payload.taskId || null,
    taskTitle: payload.taskTitle?.trim() || null,
    minutes,
    completedAt: now,
    date,
  };

  vault.focusSessions.push(session);
  await writeVault(vault);
  return { ...session };
}

export async function localDeleteFocusSession(id: string): Promise<void> {
  const vault = await readVault();
  const user = requireCurrentUser(vault);
  const exists = vault.focusSessions.some((s) => s.id === id && s.userId === user.id);
  if (!exists) return;

  vault.focusSessions = vault.focusSessions.filter((s) => !(s.id === id && s.userId === user.id));
  addTombstone(vault, user.id, 'focus', id, new Date().toISOString());
  await writeVault(vault);
}
