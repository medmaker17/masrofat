import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const PORT = 3006;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const TEST_DB_PATH = path.resolve(process.cwd(), 'data', `integration-${Date.now()}.db`);

class CookieJar {
  private cookies = new Map<string, string>();

  updateFromResponse(res: Response): string[] {
    const getSetCookie = (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
    const rawCookies = typeof getSetCookie === 'function' ? getSetCookie.call(res.headers) : [];
    for (const raw of rawCookies) {
      const [pair] = raw.split(';');
      if (!pair) continue;
      const eqIdx = pair.indexOf('=');
      if (eqIdx <= 0) continue;
      const name = pair.slice(0, eqIdx).trim();
      const value = pair.slice(eqIdx + 1).trim();
      if (!value) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
    return rawCookies;
  }

  header(): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  clear(): void {
    this.cookies.clear();
  }
}

async function apiFetch(
  jar: CookieJar,
  urlPath: string,
  init: RequestInit = {}
): Promise<{ res: Response; data: any; setCookies: string[] }> {
  const headers = new Headers(init.headers);
  const cookieHeader = jar.header();
  if (cookieHeader) {
    headers.set('cookie', cookieHeader);
  }
  if (init.body && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  const res = await fetch(`${BASE_URL}${urlPath}`, { ...init, headers });
  const setCookies = jar.updateFromResponse(res);
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { res, data, setCookies };
}

async function waitForServer(url: string, timeoutMs = 20000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.status > 0) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for Next.js server at ${url}`);
}

let serverProc: ChildProcess | null = null;

beforeAll(async () => {
  fs.mkdirSync(path.dirname(TEST_DB_PATH), { recursive: true });
  serverProc = spawn('npx', ['next', 'start', '-p', String(PORT)], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      DATABASE_PATH: TEST_DB_PATH,
      NODE_ENV: 'production',
      SKIP_EMAIL_MX_CHECK: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await waitForServer(`${BASE_URL}/api/auth/me`);
}, 30000);

afterAll(async () => {
  if (serverProc && !serverProc.killed) {
    serverProc.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 300));
  }
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${TEST_DB_PATH}${suffix}`;
    if (fs.existsSync(file)) {
      fs.unlinkSync(file);
    }
  }
});

describe('Masrofat End-to-End Integration (AC1 - AC10)', () => {
  const jar = new CookieJar();
  const email = `qa-${Date.now()}@masrofat.dz`;
  const password = 'QaPassword123!';
  const currentMonth = new Date().toISOString().slice(0, 7);
  const today = new Date().toISOString().slice(0, 10);

  let defaultWalletId = '';
  let ccpWalletId = '';
  let categories: Array<{ id: string; name: string; type: 'expense' | 'income' }> = [];
  let outingId = '';

  it('registers a user with seeded Arabic categories and default الكاش wallet (zero fake transactions)', async () => {
    const { res, data, setCookies } = await apiFetch(jar, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'أحمد الاختبار', email, password }),
    });
    expect(res.status).toBe(201);
    expect(data.user.email).toBe(email);
    expect(setCookies.some((c) => c.includes('masrofat_session=') && /httponly/i.test(c))).toBe(true);

    const boot = await apiFetch(jar, '/api/bootstrap');
    expect(boot.res.status).toBe(200);
    expect(boot.data.transactions).toHaveLength(0);
    expect(boot.data.wallets).toHaveLength(1);
    expect(boot.data.wallets[0].name).toBe('الكاش');
    defaultWalletId = boot.data.wallets[0].id;
    categories = boot.data.categories;
    expect(categories.length).toBeGreaterThanOrEqual(15);
  });

  it('AC1: «10 دج مية» -> 10 دج، ماء، مأكولات ومشروبات', async () => {
    const parsed = await apiFetch(jar, '/api/ai/parse', {
      method: 'POST',
      body: JSON.stringify({ text: '10 دج مية' }),
    });
    expect(parsed.res.status).toBe(200);
    expect(parsed.data.items).toHaveLength(1);
    const item = parsed.data.items[0];
    expect(item.amount).toBe(10);
    expect(item.type).toBe('expense');
    expect(item.description).toContain('ماء');
    expect(item.categoryName).toBe('مأكولات ومشروبات');

    const save = await apiFetch(jar, '/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: item.type,
        amount: item.amount,
        description: item.description,
        categoryId: item.categoryId,
        walletId: defaultWalletId,
        date: today,
        source: 'ai',
      }),
    });
    expect(save.res.status).toBe(201);
    expect(save.data.transaction.amount).toBe(10);
  });

  it('AC2: «500 دج بنزين» -> 500 دج، النقل والوقود', async () => {
    const parsed = await apiFetch(jar, '/api/ai/parse', {
      method: 'POST',
      body: JSON.stringify({ text: '500 دج بنزين' }),
    });
    expect(parsed.res.status).toBe(200);
    const item = parsed.data.items[0];
    expect(item.amount).toBe(500);
    expect(item.type).toBe('expense');
    expect(item.categoryName).toBe('النقل والوقود');

    const save = await apiFetch(jar, '/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: item.type,
        amount: item.amount,
        description: item.description,
        categoryId: item.categoryId,
        walletId: defaultWalletId,
        date: today,
        source: 'ai',
      }),
    });
    expect(save.res.status).toBe(201);
  });

  it('AC3: «دخلتلي 50000 دج» -> 50000 دج، دخل', async () => {
    const parsed = await apiFetch(jar, '/api/ai/parse', {
      method: 'POST',
      body: JSON.stringify({ text: 'دخلتلي 50000 دج' }),
    });
    expect(parsed.res.status).toBe(200);
    const item = parsed.data.items[0];
    expect(item.amount).toBe(50000);
    expect(item.type).toBe('income');

    const save = await apiFetch(jar, '/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: item.type,
        amount: item.amount,
        description: item.description || 'دخل',
        categoryId: item.categoryId,
        walletId: defaultWalletId,
        date: today,
        source: 'ai',
      }),
    });
    expect(save.res.status).toBe(201);
  });

  it('AC4: Edit AI-extracted fields & verify category correction learning persists', async () => {
    const shoppingCat = categories.find((c) => c.name === 'التسوق' && c.type === 'expense');
    expect(shoppingCat).toBeDefined();

    const learnRes = await apiFetch(jar, '/api/ai/learn', {
      method: 'POST',
      body: JSON.stringify({
        keyword: 'كافيهاتي',
        categoryId: shoppingCat!.id,
        type: 'expense',
      }),
    });
    expect(learnRes.res.status).toBe(200);
    expect(learnRes.data.rule.categoryId).toBe(shoppingCat!.id);

    const parsedAfterLearn = await apiFetch(jar, '/api/ai/parse', {
      method: 'POST',
      body: JSON.stringify({ text: '300 دج كافيهاتي' }),
    });
    expect(parsedAfterLearn.res.status).toBe(200);
    expect(parsedAfterLearn.data.items[0].categoryId).toBe(shoppingCat!.id);
    expect(parsedAfterLearn.data.items[0].categoryName).toBe('التسوق');
  });

  it('AC5: Dashboard totals, budgets, and wallet transfers (transfers do NOT count as income/expense)', async () => {
    const ccpRes = await apiFetch(jar, '/api/wallets', {
      method: 'POST',
      body: JSON.stringify({
        name: 'CCP',
        type: 'ccp',
        initialBalance: 10000,
      }),
    });
    expect(ccpRes.res.status).toBe(201);
    ccpWalletId = ccpRes.data.wallet.id;

    const budgetRes = await apiFetch(jar, '/api/budgets', {
      method: 'PUT',
      body: JSON.stringify({
        month: currentMonth,
        amount: 20000,
        categoryId: null,
      }),
    });
    expect(budgetRes.res.status).toBe(200);

    const transferRes = await apiFetch(jar, '/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'transfer',
        amount: 5000,
        description: 'تحويل إلى CCP',
        walletId: defaultWalletId,
        toWalletId: ccpWalletId,
        date: today,
      }),
    });
    expect(transferRes.res.status).toBe(201);

    const boot = await apiFetch(jar, '/api/bootstrap');
    expect(boot.res.status).toBe(200);

    const cashWallet = boot.data.wallets.find((w: any) => w.id === defaultWalletId);
    const ccpWallet = boot.data.wallets.find((w: any) => w.id === ccpWalletId);

    // Cash: +50000 - 10 - 500 - 5000 = 44490
    expect(cashWallet.computedBalance).toBe(44490);
    // CCP: 10000 + 5000 = 15000
    expect(ccpWallet.computedBalance).toBe(15000);

    // Overall budget spent must only count expenses (10 + 500 = 510), NOT the 5000 transfer
    const overallBudget = boot.data.budgets.find((b: any) => b.month === currentMonth && !b.categoryId);
    expect(overallBudget.spent).toBe(510);
    expect(overallBudget.remaining).toBe(19490);
  });

  it('AC6: Outings independent budget, spent/remaining, and monthly budget inclusion toggle', async () => {
    const outingRes = await apiFetch(jar, '/api/outings', {
      method: 'POST',
      body: JSON.stringify({
        name: 'رحلة تيكجدة',
        budgetAmount: 8000,
        date: today,
        includeInMonthlyBudget: true,
      }),
    });
    expect(outingRes.res.status).toBe(201);
    outingId = outingRes.data.outing.id;

    const outingCat = categories.find((c) => c.name === 'الخرجات والترفيه' && c.type === 'expense');
    const expRes = await apiFetch(jar, '/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'expense',
        amount: 3000,
        description: 'مصاريف النقل والأكل في الخرجة',
        categoryId: outingCat?.id || null,
        walletId: defaultWalletId,
        outingId,
        date: today,
      }),
    });
    expect(expRes.res.status).toBe(201);

    const bootIncluded = await apiFetch(jar, '/api/bootstrap');
    const outingIncluded = bootIncluded.data.outings.find((o: any) => o.id === outingId);
    expect(outingIncluded.spent).toBe(3000);
    expect(outingIncluded.remaining).toBe(5000);

    const budgetIncluded = bootIncluded.data.budgets.find(
      (b: any) => b.month === currentMonth && !b.categoryId
    );
    expect(budgetIncluded.spent).toBe(3510); // 510 + 3000

    // Toggle includeInMonthlyBudget to false
    const toggleRes = await apiFetch(jar, `/api/outings/${outingId}`, {
      method: 'PATCH',
      body: JSON.stringify({ includeInMonthlyBudget: false }),
    });
    expect(toggleRes.res.status).toBe(200);
    expect(toggleRes.data.outing.includeInMonthlyBudget).toBe(false);

    const bootExcluded = await apiFetch(jar, '/api/bootstrap');
    const outingExcluded = bootExcluded.data.outings.find((o: any) => o.id === outingId);
    expect(outingExcluded.spent).toBe(3000);
    expect(outingExcluded.remaining).toBe(5000);

    const budgetExcluded = bootExcluded.data.budgets.find(
      (b: any) => b.month === currentMonth && !b.categoryId
    );
    expect(budgetExcluded.spent).toBe(510);
  });

  it('AC7: Persistence across logout & re-login via HttpOnly cookies', async () => {
    const logoutRes = await apiFetch(jar, '/api/auth/logout', { method: 'POST' });
    expect(logoutRes.res.status).toBe(200);

    const meAfterLogout = await apiFetch(jar, '/api/auth/me');
    expect(meAfterLogout.res.status).toBe(401);

    const loginRes = await apiFetch(jar, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    expect(loginRes.res.status).toBe(200);
    expect(loginRes.setCookies.some((c) => c.includes('masrofat_session=') && /httponly/i.test(c))).toBe(true);

    const bootAfterRelogin = await apiFetch(jar, '/api/bootstrap');
    expect(bootAfterRelogin.res.status).toBe(200);
    expect(bootAfterRelogin.data.transactions).toHaveLength(5);
    expect(bootAfterRelogin.data.wallets).toHaveLength(2);
    expect(bootAfterRelogin.data.outings).toHaveLength(1);
    expect(bootAfterRelogin.data.userCategoryRules.length).toBeGreaterThanOrEqual(1);
  });

  it('AC8: Sync endpoint idempotency & multi-session sync', async () => {
    const clientMutationId = crypto.randomUUID();
    const txId = crypto.randomUUID();
    const mutation = {
      clientMutationId,
      entity: 'transaction',
      action: 'create',
      createdAt: new Date().toISOString(),
      payload: {
        id: txId,
        type: 'expense',
        amount: 250,
        description: 'قهوة أوفلاين',
        walletId: defaultWalletId,
        date: today,
      },
    };

    const sync1 = await apiFetch(jar, '/api/sync', {
      method: 'POST',
      body: JSON.stringify({ mutations: [mutation] }),
    });
    expect(sync1.res.status).toBe(200);
    expect(sync1.data.syncedCount).toBe(1);
    expect(sync1.data.results[0].status).toBe('applied');

    // Replay exact same mutation -> must be deduplicated
    const sync2 = await apiFetch(jar, '/api/sync', {
      method: 'POST',
      body: JSON.stringify({ mutations: [mutation] }),
    });
    expect(sync2.res.status).toBe(200);
    expect(sync2.data.syncedCount).toBe(0);
    expect(sync2.data.duplicateCount).toBe(1);
    expect(sync2.data.results[0].status).toBe('duplicate');

    // Second independent session for same user must see the synced transaction
    const jar2 = new CookieJar();
    const login2 = await apiFetch(jar2, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    expect(login2.res.status).toBe(200);

    const boot2 = await apiFetch(jar2, '/api/bootstrap');
    expect(boot2.res.status).toBe(200);
    const syncedTx = boot2.data.transactions.find((t: any) => t.id === txId);
    expect(syncedTx).toBeDefined();
    expect(syncedTx.amount).toBe(250);
  });

  it('serves /, /app, and /downloads/releases.json with all 3 binaries', async () => {
    const landingRes = await fetch(`${BASE_URL}/`);
    expect(landingRes.status).toBe(200);
    const landingHtml = await landingRes.text();
    expect(landingHtml).toContain('مصروفات');

    const appRes = await fetch(`${BASE_URL}/app`);
    expect(appRes.status).toBe(200);

    const releasesRes = await fetch(`${BASE_URL}/downloads/releases.json`);
    expect(releasesRes.status).toBe(200);
    const releases = await releasesRes.json();
    expect(releases.version).toBe('1.10.0');
    expect(releases.platforms).toBeDefined();
    for (const key of ['android', 'windows', 'linux']) {
      const item = releases.platforms[key];
      expect(item).toBeDefined();
      expect(item.available).toBe(true);
      expect(item.sizeBytes).toBeGreaterThan(0);
      expect(item.sha256).toMatch(/^[a-f0-9]{64}$/);
    }
  });

  it('AC9 & AC10: True RTL Arabic layout, zero emojis/slop, responsive desktop+mobile nav', () => {
    const layout = fs.readFileSync(path.resolve(process.cwd(), 'src/app/layout.tsx'), 'utf8');
    expect(layout).toContain('lang="ar"');
    expect(layout).toContain('dir="rtl"');
    expect(layout).toContain('IBM_Plex_Sans_Arabic');

    const nav = fs.readFileSync(path.resolve(process.cwd(), 'src/components/Navigation.tsx'), 'utf8');
    expect(nav).toContain('md:w-[260px]');
    expect(nav).toContain('md:hidden');

    const uiDirs = [
      path.resolve(process.cwd(), 'src/components'),
      path.resolve(process.cwd(), 'src/app'),
    ];
    const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    const slopRe = /(bg-gradient|linear-gradient|radial-gradient|animate-pulse|shadow-glow)/;
    const physicalRe = /\b(ml-|mr-|pl-|pr-|left-|right-|text-left|text-right)\b/;

    const collect = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of fs.readdirSync(dir)) {
        const full = path.join(dir, entry);
        if (fs.statSync(full).isDirectory()) {
          if (entry === 'api') continue;
          out.push(...collect(full));
        } else if (/\.(tsx?|css)$/.test(entry)) {
          out.push(full);
        }
      }
      return out;
    };

    for (const file of uiDirs.flatMap(collect)) {
      const content = fs.readFileSync(file, 'utf8');
      expect(emojiRe.test(content), `Unexpected emoji in ${file}`).toBe(false);
      expect(slopRe.test(content), `Unexpected slop gradient/glow in ${file}`).toBe(false);
      expect(physicalRe.test(content), `Unexpected physical direction class in ${file}`).toBe(false);
    }
  });
});
