#!/usr/bin/env node
/**
 * LifeRegonize v2.0 — Zero-Dependency CLI, TUI & Cost Guard
 * Pure Node.js built-ins only (node:fs, node:os, node:path, node:readline, node:crypto).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import crypto from 'node:crypto';
import { stdin as input, stdout as output } from 'node:process';

const APP_VERSION = '2.0.0';
const COST_GUARD_VERIFIED_DATE = '2026-12-08';

// ---------------------------------------------------------------------------
// Store & Date Helpers
// ---------------------------------------------------------------------------

function getDataFilePath() {
  return (
    process.env.LIFEREGONIZE_DATA_FILE ||
    path.join(os.homedir(), '.liferegonize', 'store.json')
  );
}

function localDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysKey(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return localDateKey(d);
}

function createEmptyStore() {
  return {
    version: APP_VERSION,
    updatedAt: new Date().toISOString(),
    tasks: [],
    habits: [],
    focusSessions: [],
  };
}

function loadStore() {
  const filePath = getDataFilePath();
  if (!fs.existsSync(filePath)) {
    return createEmptyStore();
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) return createEmptyStore();
    const parsed = JSON.parse(raw);
    return {
      version: parsed.version || APP_VERSION,
      updatedAt: parsed.updatedAt || new Date().toISOString(),
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
      habits: Array.isArray(parsed.habits) ? parsed.habits : [],
      focusSessions: Array.isArray(parsed.focusSessions) ? parsed.focusSessions : [],
    };
  } catch (err) {
    console.error(`Error reading store at ${filePath}: ${err.message}`);
    process.exit(1);
  }
}

function saveStore(store) {
  const filePath = getDataFilePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  store.version = APP_VERSION;
  store.updatedAt = new Date().toISOString();
  fs.writeFileSync(filePath, JSON.stringify(store, null, 2) + '\n', 'utf8');
}

// ---------------------------------------------------------------------------
// Darija / Arabic / English Natural Language Parser
// ---------------------------------------------------------------------------

function parseTaskInput(rawText) {
  let text = String(rawText || '').trim();
  let isHabit = false;

  const habitPrefixMatch = text.match(/^(?:habit:|كل\s+يوم\s+)/i);
  if (habitPrefixMatch) {
    isHabit = true;
    text = text.slice(habitPrefixMatch[0].length).trim();
  }

  let priority = 'medium';
  if (/!(?:عاجل|urgent)\b/i.test(text) || /!عاجل/u.test(text)) {
    priority = 'urgent';
    text = text.replace(/!(?:عاجل|urgent)/giu, '').trim();
  } else if (/!(?:عالي|high)\b/i.test(text) || /!عالي/u.test(text)) {
    priority = 'high';
    text = text.replace(/!(?:عالي|high)/giu, '').trim();
  } else if (/!(?:منخفض|low)\b/i.test(text) || /!منخفض/u.test(text)) {
    priority = 'low';
    text = text.replace(/!(?:منخفض|low)/giu, '').trim();
  }

  let dueDate = null;
  if (/(?:^|\s)(?:غدوة|غدا|tomorrow)(?=\s|$)/iu.test(text)) {
    dueDate = addDaysKey(1);
    text = text.replace(/(?:^|\s)(?:غدوة|غدا|tomorrow)(?=\s|$)/giu, ' ').trim();
  } else if (/(?:^|\s)(?:اليوم|today)(?=\s|$)/iu.test(text)) {
    dueDate = localDateKey();
    text = text.replace(/(?:^|\s)(?:اليوم|today)(?=\s|$)/giu, ' ').trim();
  }

  let durationMinutes = null;
  const durMinMatch = text.match(/(?:^|\s)(\d+(?:\.\d+)?)\s*(?:د|m|min)(?=\s|$)/iu);
  const durHourMatch = text.match(/(?:^|\s)(\d+(?:\.\d+)?)\s*(?:س|h|hr)(?=\s|$)/iu);
  if (durMinMatch) {
    durationMinutes = Math.round(Number(durMinMatch[1]));
    text = text.replace(durMinMatch[0], ' ').trim();
  } else if (durHourMatch) {
    durationMinutes = Math.round(Number(durHourMatch[1]) * 60);
    text = text.replace(durHourMatch[0], ' ').trim();
  }

  const tags = [];
  text = text.replace(/#([\p{L}\p{N}_-]+)/gu, (_, tag) => {
    if (!tags.includes(tag)) tags.push(tag);
    return '';
  });

  const cleanTitle = text.replace(/\s+/g, ' ').trim();
  return {
    isHabit,
    title: cleanTitle || rawText.trim(),
    priority,
    dueDate,
    durationMinutes,
    tags,
  };
}

// ---------------------------------------------------------------------------
// Verified Cost Guard Data (Verified 2026-12-08)
// ---------------------------------------------------------------------------

const COST_GUARD_ITEMS = [
  {
    id: 'netlify-credits',
    title: 'Netlify Credit-Based Billing & Auto-Recharge',
    risk: 'danger',
    actualCost: '$0/mo (Free plan: 300 credits/mo hard cap)',
    potentialCost: '$9-$20+/mo + Auto-Recharge ($5/500 or $10/1,500 credits)',
    limits: '15 credits/prod deploy, 20 credits/GB bandwidth, 2 credits/10k requests, 10 credits/GB-hour compute',
    mitigation: 'mitigated_in_code — Free plan pauses at 0 credits ($0 charge); visibility-aware sync + Blobs batching.',
    urls: [
      'https://www.netlify.com/pricing/',
      'https://docs.netlify.com/manage/accounts-and-billing/billing-for-credit-based-plans/how-credits-work/',
    ],
  },
  {
    id: 'sync-polling-blobs',
    title: 'Background Sync Polling & Sequential Blobs',
    risk: 'danger',
    actualCost: '$0 (mitigated in v2.0)',
    potentialCost: 'Rapid 300-credit exhaustion via Function GB-hours & requests',
    limits: '60s polling + N+1 sequential store.get() calls inflate compute GB-hours',
    mitigation: 'mitigated_in_code — Visibility-aware throttled sync & chunked Promise.all (batch 20) in cloud-sync-pull & cloud-devices.',
    urls: [
      'https://docs.netlify.com/manage/accounts-and-billing/billing-for-credit-based-plans/how-credits-work/',
    ],
  },
  {
    id: 'large-binaries-bandwidth',
    title: 'Large Binaries / GGUF (~1 GB) Bandwidth on Netlify',
    risk: 'danger',
    actualCost: '$0 (excluded by default)',
    potentialCost: '15 downloads of 1 GB = 300 credits (100% of Free monthly cap)',
    limits: '20 credits/GB bandwidth on Netlify CDN',
    mitigation: 'mitigated_in_code — scripts/build-standalone.mjs blocks >5 MB files unless INCLUDE_WEBSITE_BINARIES=1; offloaded to GitHub Releases.',
    urls: [
      'https://docs.netlify.com/manage/accounts-and-billing/billing-for-credit-based-plans/how-credits-work/',
    ],
  },
  {
    id: 'apple-developer',
    title: 'Apple Developer Program (.ipa App Store)',
    risk: 'danger',
    actualCost: '$0/yr (using signed/unsigned .mobileconfig PWA)',
    potentialCost: '$99/year recurring auto-renewal',
    limits: 'Required only for App Store / notarized macOS distribution',
    mitigation: 'no_action_needed — Stays $0 unless enrolling in Apple Developer Program.',
    urls: ['https://developer.apple.com/programs/how-it-works/'],
  },
  {
    id: 'netlify-identity',
    title: 'Netlify Identity Email / Templates / Audit Logs',
    risk: 'warning',
    actualCost: '$0/mo (unlimited users on Free)',
    potentialCost: '$20/mo (Pro plan required for custom email sender, templates, audit logs)',
    limits: 'Free includes standard Identity auth; Pro unlocks custom SMTP & audit trails',
    mitigation: 'no_action_needed — Default templates keep cost at $0.',
    urls: ['https://docs.netlify.com/manage/security/secure-access-to-sites/identity/'],
  },
  {
    id: 'netlify-blobs',
    title: 'Netlify Blobs Storage & Metadata',
    risk: 'warning',
    actualCost: '$0/mo (within Free team credits)',
    potentialCost: 'Metered in team credits via Function compute/requests',
    limits: '5 GB max per object, 2 KB max metadata',
    mitigation: 'mitigated_in_code — Batched reads reduce Function compute.',
    urls: ['https://docs.netlify.com/build/data-and-storage/netlify-blobs/'],
  },
  {
    id: 'github-pages-api',
    title: 'GitHub Pages, REST API & Private Repo Actions',
    risk: 'warning',
    actualCost: '$0/mo (public repo Pages + 30-min API cache)',
    potentialCost: 'Rate-limit throttling or Actions overage on private repos',
    limits: 'Pages: 100 GB/mo soft bandwidth, 1 GB site size, 10 builds/hr; REST API: 60 req/hr unauth; Private Actions: 2,000 min/mo Free',
    mitigation: 'mitigated_in_code — LandingDownloadPage.tsx caches GitHub REST API responses for 30 min.',
    urls: [
      'https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits',
      'https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api',
    ],
  },
  {
    id: 'ollama-local-vs-cloud',
    title: 'Ollama Local vs Ollama Cloud (:cloud)',
    risk: 'warning',
    actualCost: '$0 (local 127.0.0.1:11434 MIT)',
    potentialCost: 'PAYG per-token or $20/mo Pro / $100/mo Max for :cloud models',
    limits: 'Local inference is free; remote :cloud endpoints require paid tier',
    mitigation: 'mitigated_in_code — Guarded in ollama-provider.ts & AiPanel.tsx.',
    urls: ['https://ollama.com/pricing'],
  },
  {
    id: 'google-play-console',
    title: 'Google Play Developer Console',
    risk: 'warning',
    actualCost: '$0 (direct APK / PWA distribution)',
    potentialCost: '$25 one-time registration fee if publishing to Play Store',
    limits: 'One-time fee per developer account',
    mitigation: 'no_action_needed — Optional; stays $0 with direct APK/PWA.',
    urls: ['https://support.google.com/googleplay/android-developer/answer/6112435'],
  },
  {
    id: 'custom-domain',
    title: 'Custom Domain Registration & Annual Renewal',
    risk: 'unknown',
    actualCost: '$0 (.netlify.app / .github.io subdomains)',
    potentialCost: 'Unknown until registrar & TLD are selected (auto-renew risk)',
    limits: 'Varies by TLD and registrar',
    mitigation: 'unknown_until_configured — Stays $0 while using free platform subdomains.',
    urls: [],
  },
  {
    id: 'huggingface-hub',
    title: 'Hugging Face Hub Public GGUF Downloads',
    risk: 'safe',
    actualCost: '$0 (zero egress/bandwidth fees)',
    potentialCost: '$0 for public model downloads',
    limits: '3,000 resolver req/5min anonymous (5,000/5min free account)',
    mitigation: 'no_action_needed — Public GGUF downloads are $0.',
    urls: [
      'https://huggingface.co/docs/hub/en/rate-limits',
      'https://huggingface.co/pricing',
    ],
  },
  {
    id: 'google-oauth-fonts-speech',
    title: 'Google OAuth 2.0, Google Fonts & Web Speech API',
    risk: 'safe',
    actualCost: '$0',
    potentialCost: '$0 (standard OAuth 2.0 has no MAU billing unlike Identity Platform >50k MAU)',
    limits: 'Browser-native Web Speech API & static Google Fonts',
    mitigation: 'no_action_needed — Standard OAuth 2.0 remains free.',
    urls: ['https://cloud.google.com/identity-platform/pricing'],
  },
  {
    id: 'local-storage-oss',
    title: 'Local IndexedDB / SQLite & 22 OSS Dependencies',
    risk: 'safe',
    actualCost: '$0 (MIT / ISC / Apache-2.0)',
    potentialCost: '$0',
    limits: 'Client-side local-first storage; verified in package.json',
    mitigation: 'no_action_needed — 100% open-source local runtime.',
    urls: ['https://opensource.org/licenses'],
  },
];

// ---------------------------------------------------------------------------
// Formatting & Domain Operations
// ---------------------------------------------------------------------------

function priorityBadge(priority) {
  switch (priority) {
    case 'urgent':
      return '[!عاجل/URGENT]';
    case 'high':
      return '[!عالي/HIGH]';
    case 'low':
      return '[!منخفض/LOW]';
    default:
      return '[MED]';
  }
}

function findTaskIndex(store, ref) {
  if (!ref) return -1;
  if (/^\d+$/.test(ref)) {
    const idx = Number(ref) - 1;
    return idx >= 0 && idx < store.tasks.length ? idx : -1;
  }
  return store.tasks.findIndex((t) => t.id === ref || t.id.startsWith(ref));
}

function computeHabitStreak(completedDates) {
  const set = new Set(completedDates || []);
  let streak = 0;
  const cursor = new Date();
  // If today is not completed yet, allow streak ending yesterday
  if (!set.has(localDateKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (set.has(localDateKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

function addTaskOrHabit(store, rawText) {
  const parsed = parseTaskInput(rawText);
  const now = new Date().toISOString();

  if (parsed.isHabit) {
    const habit = {
      id: crypto.randomUUID(),
      name: parsed.title,
      frequency: 'daily',
      completedDates: [],
      streak: 0,
      bestStreak: 0,
      createdAt: now,
      updatedAt: now,
    };
    store.habits.push(habit);
    saveStore(store);
    return { kind: 'habit', item: habit };
  }

  const task = {
    id: crypto.randomUUID(),
    title: parsed.title,
    completed: false,
    priority: parsed.priority,
    dueDate: parsed.dueDate,
    durationMinutes: parsed.durationMinutes,
    tags: parsed.tags,
    createdAt: now,
    updatedAt: now,
    completedAt: null,
  };
  store.tasks.push(task);
  saveStore(store);
  return { kind: 'task', item: task, index: store.tasks.length };
}

function printTaskLine(task, idx) {
  const mark = task.completed ? 'x' : ' ';
  const due = task.dueDate ? ` due:${task.dueDate}` : '';
  const dur = task.durationMinutes ? ` (${task.durationMinutes}m)` : '';
  const tags = task.tags?.length ? ` ${task.tags.map((t) => `#${t}`).join(' ')}` : '';
  console.log(
    `  ${String(idx + 1).padStart(2, ' ')}. [${mark}] ${priorityBadge(task.priority)} ${task.title}${due}${dur}${tags}`
  );
}

// ---------------------------------------------------------------------------
// Command Handlers
// ---------------------------------------------------------------------------

function cmdAdd(args) {
  const raw = args.join(' ').trim();
  if (!raw) {
    console.error('Usage: liferegonize add <text...>');
    process.exit(1);
  }
  const store = loadStore();
  const res = addTaskOrHabit(store, raw);
  if (res.kind === 'habit') {
    console.log(`+ Habit added: "${res.item.name}"`);
  } else {
    console.log(`+ Task #${res.index} added:`);
    printTaskLine(res.item, res.index - 1);
  }
}

function cmdToday() {
  const store = loadStore();
  const todayKey = localDateKey();
  console.log(`\n=== LifeRegonize Today (${todayKey}) ===`);

  const relevant = store.tasks
    .map((t, i) => ({ task: t, idx: i }))
    .filter(({ task }) => !task.completed && (!task.dueDate || task.dueDate <= todayKey));

  console.log(`\nTasks (${relevant.length} due/overdue/inbox):`);
  if (relevant.length === 0) {
    console.log('  (none)');
  } else {
    for (const { task, idx } of relevant) {
      printTaskLine(task, idx);
    }
  }

  console.log(`\nHabits (${store.habits.length}):`);
  if (store.habits.length === 0) {
    console.log('  (none)');
  } else {
    store.habits.forEach((h, i) => {
      const checked = (h.completedDates || []).includes(todayKey) ? 'x' : ' ';
      console.log(`  ${String(i + 1).padStart(2, ' ')}. [${checked}] ${h.name} (streak: ${h.streak || 0}d)`);
    });
  }
  console.log('');
}

function cmdList(args) {
  const store = loadStore();
  const showAll = args.includes('--all');
  const showDone = args.includes('--done');
  const showUrgent = args.includes('--urgent');

  const filtered = store.tasks
    .map((t, i) => ({ task: t, idx: i }))
    .filter(({ task }) => {
      if (showUrgent) return !task.completed && (task.priority === 'urgent' || task.priority === 'high');
      if (showDone) return task.completed;
      if (showAll) return true;
      return !task.completed;
    });

  console.log(`\nTasks (${filtered.length}):`);
  if (filtered.length === 0) {
    console.log('  (none)');
  } else {
    for (const { task, idx } of filtered) {
      printTaskLine(task, idx);
    }
  }
  console.log('');
}

function cmdToggleTask(ref, completed) {
  const store = loadStore();
  const idx = findTaskIndex(store, ref);
  if (idx === -1) {
    console.error(`Task not found: ${ref}`);
    process.exit(1);
  }
  const task = store.tasks[idx];
  task.completed = completed;
  task.completedAt = completed ? new Date().toISOString() : null;
  task.updatedAt = new Date().toISOString();
  saveStore(store);
  console.log(`${completed ? 'Done' : 'Undone'} #${idx + 1}: ${task.title}`);
}

function cmdRemoveTask(ref) {
  const store = loadStore();
  const idx = findTaskIndex(store, ref);
  if (idx === -1) {
    console.error(`Task not found: ${ref}`);
    process.exit(1);
  }
  const [removed] = store.tasks.splice(idx, 1);
  saveStore(store);
  console.log(`Removed #${idx + 1}: ${removed.title}`);
}

function cmdHabit(args) {
  const sub = args[0];
  const rest = args.slice(1);
  const store = loadStore();
  const todayKey = localDateKey();

  if (sub === 'add') {
    const name = rest.join(' ').trim();
    if (!name) {
      console.error('Usage: liferegonize habit add <name...>');
      process.exit(1);
    }
    const now = new Date().toISOString();
    const habit = {
      id: crypto.randomUUID(),
      name,
      frequency: 'daily',
      completedDates: [],
      streak: 0,
      bestStreak: 0,
      createdAt: now,
      updatedAt: now,
    };
    store.habits.push(habit);
    saveStore(store);
    console.log(`+ Habit #${store.habits.length} added: ${habit.name}`);
    return;
  }

  if (sub === 'ls' || !sub) {
    console.log(`\nHabits (${store.habits.length}):`);
    if (store.habits.length === 0) {
      console.log('  (none)');
    } else {
      store.habits.forEach((h, i) => {
        const checked = (h.completedDates || []).includes(todayKey) ? 'x' : ' ';
        console.log(
          `  ${String(i + 1).padStart(2, ' ')}. [${checked}] ${h.name} (streak: ${h.streak || 0}d, best: ${h.bestStreak || 0}d)`
        );
      });
    }
    console.log('');
    return;
  }

  if (sub === 'check') {
    const ref = rest.join(' ').trim();
    if (!ref) {
      console.error('Usage: liferegonize habit check <index|name>');
      process.exit(1);
    }
    let idx = -1;
    if (/^\d+$/.test(ref)) {
      const n = Number(ref) - 1;
      if (n >= 0 && n < store.habits.length) idx = n;
    } else {
      const lower = ref.toLowerCase();
      idx = store.habits.findIndex((h) => h.name.toLowerCase().includes(lower));
    }
    if (idx === -1) {
      console.error(`Habit not found: ${ref}`);
      process.exit(1);
    }
    const habit = store.habits[idx];
    habit.completedDates = Array.isArray(habit.completedDates) ? habit.completedDates : [];
    if (!habit.completedDates.includes(todayKey)) {
      habit.completedDates.push(todayKey);
    }
    habit.streak = computeHabitStreak(habit.completedDates);
    habit.bestStreak = Math.max(habit.bestStreak || 0, habit.streak);
    habit.updatedAt = new Date().toISOString();
    saveStore(store);
    console.log(`Checked habit #${idx + 1}: ${habit.name} (${todayKey}, streak: ${habit.streak}d)`);
    return;
  }

  console.error(`Unknown habit subcommand: ${sub}`);
  process.exit(1);
}

async function cmdFocus(args) {
  const live = args.includes('--live');
  const positional = args.filter((a) => a !== '--live');
  const minutes = positional[0] && /^\d+$/.test(positional[0]) ? Number(positional[0]) : 25;
  const taskRef = positional[1] || (positional[0] && !/^\d+$/.test(positional[0]) ? positional[0] : null);

  const store = loadStore();
  let task = null;
  if (taskRef) {
    const idx = findTaskIndex(store, taskRef);
    if (idx !== -1) task = store.tasks[idx];
  }

  const startedAt = new Date().toISOString();
  if (live) {
    let remainingSec = minutes * 60;
    console.log(`Focus timer started: ${minutes}m${task ? ` on "${task.title}"` : ''} (Ctrl+C to stop)`);
    await new Promise((resolve) => {
      const timer = setInterval(() => {
        remainingSec -= 1;
        const mm = String(Math.floor(remainingSec / 60)).padStart(2, '0');
        const ss = String(remainingSec % 60).padStart(2, '0');
        if (output.isTTY) {
          output.write(`\r  Remaining: ${mm}:${ss} `);
        }
        if (remainingSec <= 0) {
          clearInterval(timer);
          if (output.isTTY) output.write('\n');
          resolve();
        }
      }, 1000);
      process.once('SIGINT', () => {
        clearInterval(timer);
        if (output.isTTY) output.write('\n');
        resolve();
      });
    });
  }

  const session = {
    id: crypto.randomUUID(),
    taskId: task ? task.id : null,
    taskTitle: task ? task.title : null,
    minutes,
    startedAt,
    completedAt: new Date().toISOString(),
  };
  store.focusSessions.push(session);
  saveStore(store);
  console.log(`Focus session logged: ${minutes}m${task ? ` -> "${task.title}"` : ''}`);
}

function cmdCostGuard(args) {
  let filter = null;
  for (const flag of ['--danger', '--warning', '--safe', '--unknown']) {
    if (args.includes(flag)) filter = flag.slice(2);
  }

  const counts = {
    danger: COST_GUARD_ITEMS.filter((i) => i.risk === 'danger').length,
    warning: COST_GUARD_ITEMS.filter((i) => i.risk === 'warning').length,
    safe: COST_GUARD_ITEMS.filter((i) => i.risk === 'safe').length,
    unknown: COST_GUARD_ITEMS.filter((i) => i.risk === 'unknown').length,
  };

  console.log(`\n=== LifeRegonize Cost Guard Report (Verified: ${COST_GUARD_VERIFIED_DATE}) ===`);
  console.log(
    `Summary: danger=${counts.danger} | warning=${counts.warning} | safe=${counts.safe} | unknown=${counts.unknown}`
  );
  console.log('Active $0 Protections: Free 300-credit cap (pauses at 0), >5MB binary exclusion, Blobs batching, local-first storage.\n');

  const items = filter ? COST_GUARD_ITEMS.filter((i) => i.risk === filter) : COST_GUARD_ITEMS;
  for (const item of items) {
    console.log(`[${item.risk.toUpperCase()}] ${item.title}`);
    console.log(`  Actual Cost Now : ${item.actualCost}`);
    console.log(`  Potential Cost  : ${item.potentialCost}`);
    console.log(`  Plan Limits     : ${item.limits}`);
    console.log(`  Mitigation      : ${item.mitigation}`);
    if (item.urls.length > 0) {
      console.log(`  Official URLs   : ${item.urls.join(' , ')}`);
    }
    console.log(`  Verified        : ${COST_GUARD_VERIFIED_DATE}`);
    console.log('');
  }
}

function cmdExport(args) {
  const store = loadStore();
  const target = args[0] || `liferegonize-export-${localDateKey()}.json`;
  const snapshot = {
    app: 'LifeRegonize',
    version: APP_VERSION,
    exportedAt: new Date().toISOString(),
    tasks: store.tasks,
    habits: store.habits,
    focusSessions: store.focusSessions,
    categories: [],
    wallets: [],
    transactions: [],
    budgets: [],
    outings: [],
    recurringExpenses: [],
    debts: [],
    savingsGoals: [],
  };

  if (target === '-') {
    console.log(JSON.stringify(snapshot, null, 2));
    return;
  }

  const outPath = path.resolve(target);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
  console.log(
    `Exported LifeRegonize snapshot -> ${outPath} (${store.tasks.length} tasks, ${store.habits.length} habits, ${store.focusSessions.length} focus sessions)`
  );
}

async function cmdTui() {
  const rl = readline.createInterface({ input, output });
  try {
    while (true) {
      console.log('\n--- LifeRegonize TUI ---');
      console.log('  1) Add task (Darija/AR/EN)');
      console.log('  2) Toggle task done/undone');
      console.log('  3) Check habit for today');
      console.log('  4) Log focus session');
      console.log('  5) Cost Guard report');
      console.log('  q) Quit');
      const choice = (await rl.question('Select> ')).trim().toLowerCase();

      if (choice === 'q' || choice === 'quit') break;
      if (choice === '1') {
        const text = (await rl.question('Task (e.g. مراجعة غدوة !عاجل 30m #study)> ')).trim();
        if (text) cmdAdd([text]);
      } else if (choice === '2') {
        cmdList(['--all']);
        const ref = (await rl.question('Task index or id> ')).trim();
        if (ref) {
          const store = loadStore();
          const idx = findTaskIndex(store, ref);
          if (idx === -1) console.log('Task not found.');
          else cmdToggleTask(ref, !store.tasks[idx].completed);
        }
      } else if (choice === '3') {
        cmdHabit(['ls']);
        const ref = (await rl.question('Habit index or name> ')).trim();
        if (ref) cmdHabit(['check', ref]);
      } else if (choice === '4') {
        const mins = (await rl.question('Minutes [25]> ')).trim() || '25';
        await cmdFocus([mins]);
      } else if (choice === '5') {
        cmdCostGuard([]);
      } else {
        console.log('Unknown option.');
      }
    }
  } finally {
    rl.close();
  }
}

function cmdHelp() {
  console.log(`
LifeRegonize CLI v${APP_VERSION} — Zero-Dependency Productivity & Cost Guard
Data file: ${getDataFilePath()} (override with LIFEREGONIZE_DATA_FILE)

Commands / الأوامر:
  add <text...>                Add task (or habit with "كل يوم" / "habit:")
                               Supports: غدوة/tomorrow, اليوم/today, !عاجل/!عالي/!منخفض, #tag, 45د/30m/1س
  today                        Show today's & overdue tasks + habit checklist
  ls [--all|--done|--urgent]   List tasks with index, priority, due date, tags
  done <index|id>              Mark task complete
  undone <index|id>            Reopen completed task
  rm <index|id>                Delete task
  habit add <name...>          Add a daily habit
  habit ls                     List habits and streaks
  habit check <index|name>     Mark habit completed for today
  focus [minutes] [taskIndex]  Log focus session (add --live for countdown)
  cost-guard [--danger|--warning|--safe|--unknown]
                               Print verified Cost Guard report (${COST_GUARD_VERIFIED_DATE})
  export [file.json]           Export LifeRegonize-compatible JSON snapshot
  tui                          Launch interactive terminal menu
  help                         Show this guide
`);
}

// ---------------------------------------------------------------------------
// Entrypoint
// ---------------------------------------------------------------------------

async function main() {
  const [, , cmd = 'help', ...args] = process.argv;

  switch (cmd) {
    case 'add':
      cmdAdd(args);
      break;
    case 'today':
      cmdToday();
      break;
    case 'ls':
    case 'list':
      cmdList(args);
      break;
    case 'done':
      cmdToggleTask(args[0], true);
      break;
    case 'undone':
      cmdToggleTask(args[0], false);
      break;
    case 'rm':
    case 'remove':
      cmdRemoveTask(args[0]);
      break;
    case 'habit':
      cmdHabit(args);
      break;
    case 'focus':
      await cmdFocus(args);
      break;
    case 'cost-guard':
      cmdCostGuard(args);
      break;
    case 'export':
      cmdExport(args);
      break;
    case 'tui':
      await cmdTui();
      break;
    case 'help':
    case '--help':
    case '-h':
      cmdHelp();
      break;
    default:
      console.error(`Unknown command: ${cmd}`);
      cmdHelp();
      process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
