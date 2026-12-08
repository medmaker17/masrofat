import type { FocusSession, LifeHabit, LifeProject, LifeTask } from '../../../types';
import { scheduleCloudSync } from '../../cloud-sync/engine';
import {
  localCreateHabit,
  localCreateProject,
  localCreateTask,
  localDeleteFocusSession,
  localDeleteHabit,
  localDeleteProject,
  localDeleteTask,
  localGetSyncConfig,
  localLogFocusSession,
  localToggleHabitDate,
  localToggleTask,
  localUpdateProject,
  localUpdateTask,
  type CreateHabitInput,
  type CreateProjectInput,
  type CreateTaskInput,
  type LogFocusSessionInput,
} from '../vault';

async function triggerCloudSyncIfEnabled(): Promise<void> {
  try {
    const cfg = await localGetSyncConfig();
    if (cfg.mode !== 'off') {
      scheduleCloudSync();
    }
  } catch {
    // Cloud sync trigger is best-effort
  }
}

export async function createLifeTask(payload: CreateTaskInput): Promise<LifeTask> {
  const result = await localCreateTask(payload);
  await triggerCloudSyncIfEnabled();
  return result;
}

export async function updateLifeTask(
  id: string,
  patch: Partial<Omit<LifeTask, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>
): Promise<LifeTask> {
  const result = await localUpdateTask(id, patch);
  await triggerCloudSyncIfEnabled();
  return result;
}

export async function toggleLifeTask(id: string): Promise<LifeTask> {
  const result = await localToggleTask(id);
  await triggerCloudSyncIfEnabled();
  return result;
}

export async function deleteLifeTask(id: string): Promise<void> {
  await localDeleteTask(id);
  await triggerCloudSyncIfEnabled();
}

export async function createLifeHabit(payload: CreateHabitInput): Promise<LifeHabit> {
  const result = await localCreateHabit(payload);
  await triggerCloudSyncIfEnabled();
  return result;
}

export async function toggleLifeHabitDate(id: string, dateISO: string): Promise<LifeHabit> {
  const result = await localToggleHabitDate(id, dateISO);
  await triggerCloudSyncIfEnabled();
  return result;
}

export async function deleteLifeHabit(id: string): Promise<void> {
  await localDeleteHabit(id);
  await triggerCloudSyncIfEnabled();
}

export async function createLifeProject(payload: CreateProjectInput): Promise<LifeProject> {
  const result = await localCreateProject(payload);
  await triggerCloudSyncIfEnabled();
  return result;
}

export async function updateLifeProject(
  id: string,
  patch: Partial<Omit<LifeProject, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>
): Promise<LifeProject> {
  const result = await localUpdateProject(id, patch);
  await triggerCloudSyncIfEnabled();
  return result;
}

export async function deleteLifeProject(id: string): Promise<void> {
  await localDeleteProject(id);
  await triggerCloudSyncIfEnabled();
}

export async function logFocusSession(payload: LogFocusSessionInput): Promise<FocusSession> {
  const result = await localLogFocusSession(payload);
  await triggerCloudSyncIfEnabled();
  return result;
}

export async function deleteFocusSession(id: string): Promise<void> {
  await localDeleteFocusSession(id);
  await triggerCloudSyncIfEnabled();
}
