import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { computeHabitStreak, parseLifeInput } from '../src/lib/ai/life-parser';
import { checkOllamaStatus, isPaidCloudOllamaTarget } from '../src/lib/ai/ollama-provider';
import { DEFAULT_CLOUD_URL, isCloudSyncConfigured } from '../src/lib/cloud-sync/config';
import {
  COST_GUARD_ITEMS,
  COST_GUARD_VERIFIED_DATE,
  estimateNetlifyMonthlyCredits,
} from '../src/lib/cost-guard/audit-data';
import { exportToJson } from '../src/lib/offline/backup';
import {
  localCreateHabit,
  localCreateProject,
  localCreateTask,
  localGetBootstrap,
  localImportBackup,
  localLogFocusSession,
  localRegister,
  localSaveTransactions,
  localToggleHabitDate,
  localToggleTask,
  resetLocalVaultForTests,
} from '../src/lib/local-runtime/vault';

describe('LifeRegonize v2.0 — Life OS, Cost Guard, Ollama Guard & Terminal CLI', () => {
  beforeEach(() => {
    resetLocalVaultForTests();
  });

  afterEach(() => {
    resetLocalVaultForTests();
  });

  it('parseLifeInput & computeHabitStreak handle Darija/Arabic/English tasks, habits, priorities, duration, tags, and streaks', () => {
    const today = '2026-12-08';

    const task = parseLifeInput('غدوة نكمل المشروع #عمل !عالي 45د', today);
    expect(task.kind).toBe('task');
    expect(task.priority).toBe('high');
    expect(task.dueDate).toBe('2026-12-09');
    expect(task.estimateMinutes).toBe(45);
    expect(task.tags).toContain('عمل');
    expect(task.area).toBe('عمل');
    expect(task.title).toContain('نكمل المشروع');

    const urgentTask = parseLifeInput('اليوم !عاجل مراجعة الفواتير 1س #مالية', today);
    expect(urgentTask.priority).toBe('urgent');
    expect(urgentTask.quadrant).toBe('do_now');
    expect(urgentTask.dueDate).toBe(today);
    expect(urgentTask.estimateMinutes).toBe(60);

    const lowTask = parseLifeInput('!low tidy desk 30m', today);
    expect(lowTask.priority).toBe('low');
    expect(lowTask.estimateMinutes).toBe(30);

    const habit = parseLifeInput('كل يوم نقرا 30 دقيقة #دراسة', today);
    expect(habit.kind).toBe('habit');
    expect(habit.estimateMinutes).toBe(30);
    expect(habit.tags).toContain('دراسة');
    expect(habit.area).toBe('دراسة');

    const streak = computeHabitStreak(
      ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-06', '2026-12-07', '2026-12-08'],
      today
    );
    expect(streak.current).toBe(3);
    expect(streak.best).toBe(4);
  });

  it('Vault Life OS CRUD + JSON backup export/import preserves existing finance records', async () => {
    await localRegister('مراد', 'mourad@liferegonize.dz', 'Password123!');
    const initialBoot = await localGetBootstrap();
    expect(initialBoot).not.toBeNull();
    const cashWallet = initialBoot!.wallets.find((w) => w.name === 'الكاش')!;

    await localSaveTransactions([
      {
        type: 'expense',
        amount: 450,
        description: 'قهوة وخبز',
        categoryId: null,
        walletId: cashWallet.id,
        toWalletId: null,
        date: '2026-12-08',
      },
    ]);

    const project = await localCreateProject({
      name: 'تطوير النسخة الثانية',
      area: 'عمل',
      color: '#b44c28',
    });

    const task = await localCreateTask({
      title: 'كتابة الاختبارات',
      priority: 'high',
      dueDate: '2026-12-08',
      estimateMinutes: 45,
      projectId: project.id,
      tags: ['عمل'],
    });
    expect(task.status).toBe('todo');
    const toggledTask = await localToggleTask(task.id);
    expect(toggledTask.status).toBe('done');
    expect(toggledTask.completedAt).toBeTruthy();

    const habit = await localCreateHabit({
      name: 'قراءة يومية',
      area: 'دراسة',
      targetPerWeek: 5,
    });
    const habitAfterCheck = await localToggleHabitDate(habit.id, '2026-12-08');
    expect(habitAfterCheck.completedDates).toContain('2026-12-08');

    await localLogFocusSession({
      taskId: task.id,
      taskTitle: task.title,
      minutes: 25,
      date: '2026-12-08',
    });

    const fullBoot = await localGetBootstrap();
    const exportedJson = exportToJson(fullBoot!);
    const exported = JSON.parse(exportedJson);
    expect(exported.transactions).toHaveLength(1);
    expect(exported.tasks).toHaveLength(1);
    expect(exported.habits).toHaveLength(1);
    expect(exported.projects).toHaveLength(1);
    expect(exported.focusSessions).toHaveLength(1);

    // Import into a fresh user vault and verify both finance + Life OS records restore cleanly
    resetLocalVaultForTests();
    await localRegister('مراد 2', 'mourad2@liferegonize.dz', 'Password123!');
    await localImportBackup(exportedJson, 'json');

    const restored = await localGetBootstrap();
    expect(restored?.transactions.some((t) => t.description === 'قهوة وخبز' && t.amount === 450)).toBe(true);
    expect(restored?.tasks?.some((t) => t.title === 'كتابة الاختبارات' && t.status === 'done')).toBe(true);
    expect(restored?.habits?.some((h) => h.name === 'قراءة يومية')).toBe(true);
    expect(restored?.projects?.some((p) => p.name === 'تطوير النسخة الثانية')).toBe(true);
    expect(restored?.focusSessions?.some((s) => s.minutes === 25)).toBe(true);
  });

  it('Cost Guard audit data & Netlify credit estimator validate zero active danger risks, verifiedAt, sources, and 300-credit cap', () => {
    expect(DEFAULT_CLOUD_URL).toBe('');
    expect(isCloudSyncConfigured()).toBe(false);
    expect(COST_GUARD_VERIFIED_DATE).toBe('2026-12-08');
    expect(COST_GUARD_ITEMS.length).toBeGreaterThan(5);
    expect(COST_GUARD_ITEMS.filter((i) => i.riskLevel === 'danger')).toHaveLength(0);

    const validLevels = new Set(['danger', 'warning', 'safe', 'unknown']);
    for (const item of COST_GUARD_ITEMS) {
      expect(validLevels.has(item.riskLevel)).toBe(true);
      expect(item.currentCost.trim().length).toBeGreaterThan(0);
      expect(item.potentialCost.trim().length).toBeGreaterThan(0);
      expect(item.riskReason.trim().length).toBeGreaterThan(0);
      expect(item.verifiedAt).toBe('2026-12-08');
      for (const src of item.sources) {
        expect(src.url.startsWith('https://')).toBe(true);
      }
    }

    const heavy = estimateNetlifyMonthlyCredits({
      prodDeploys: 15,
      bandwidthGb: 10,
      requests: 100_000,
      functionGbHours: 2,
    });
    expect(heavy.totalCredits).toBeGreaterThan(300);
    expect(heavy.exceedsFreeCap).toBe(true);
    expect(heavy.remainingFreeCredits).toBeLessThan(0);
  });

  it('isPaidCloudOllamaTarget flags :cloud models and remote hosts and hard-blocks fetch calls', async () => {
    expect(isPaidCloudOllamaTarget('http://127.0.0.1:11434', 'qwen2.5:3b')).toEqual({
      risky: false,
    });
    expect(isPaidCloudOllamaTarget('http://localhost:11434', 'qwen2.5:3b').risky).toBe(false);

    const cloudModel = isPaidCloudOllamaTarget('http://127.0.0.1:11434', 'qwen3:32b:cloud');
    expect(cloudModel.risky).toBe(true);
    expect(cloudModel.reason).toBeTruthy();

    const remoteHost = isPaidCloudOllamaTarget('https://ollama.example.com', 'qwen2.5:3b');
    expect(remoteHost.risky).toBe(true);
    expect(remoteHost.reason).toBeTruthy();

    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    try {
      const s1 = await checkOllamaStatus('qwen3:32b:cloud', true);
      expect(s1.available).toBe(false);
      const s2 = await checkOllamaStatus('qwen2.5:3b', true, 'https://ollama.example.com');
      expect(s2.available).toBe(false);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('Terminal CLI (scripts/liferegonize-cli.mjs) runs add, today, done, habit, cost-guard, and export end-to-end', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'liferegonize-cli-'));
    const dataFile = path.join(tmpDir, 'store.json');
    const cliPath = path.resolve(process.cwd(), 'scripts', 'liferegonize-cli.mjs');
    const env = { ...process.env, LIFEREGONIZE_DATA_FILE: dataFile };

    const runCli = (args: string[]) =>
      execFileSync('node', [cliPath, ...args], { env, encoding: 'utf8' });

    try {
      const addOut = runCli(['add', 'اليوم مراجعة المشروع #عمل !عالي 30د']);
      expect(addOut).toContain('مراجعة المشروع');

      const todayOut = runCli(['today']);
      expect(todayOut).toContain('مراجعة المشروع');

      const doneOut = runCli(['done', '1']);
      expect(doneOut).toContain('مراجعة المشروع');

      const habitAddOut = runCli(['habit', 'add', 'قراءة 20 دقيقة']);
      expect(habitAddOut).toContain('قراءة');

      const habitCheckOut = runCli(['habit', 'check', '1']);
      expect(habitCheckOut).toContain('قراءة');

      const costGuardOut = runCli(['cost-guard']);
      expect(costGuardOut).toContain('danger=0');
      expect(costGuardOut).toContain('SAFE');

      const exportOut = runCli(['export', '-']);
      const exported = JSON.parse(exportOut);
      expect(exported.tasks).toHaveLength(1);
      expect(exported.tasks[0].completed).toBe(true);
      expect(exported.habits).toHaveLength(1);
      expect(exported.habits[0].completedDates.length).toBeGreaterThanOrEqual(1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
