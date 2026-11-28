import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type {
  Budget,
  Category,
  Outing,
  RecurringExpense,
  Transaction,
  User,
  UserCategoryRule,
  Wallet,
} from '@/types';

const DEFAULT_EXPENSE_CATEGORIES: Array<{ name: string; icon: string; color: string }> = [
  { name: 'مأكولات ومشروبات', icon: 'utensils', color: '#E07A5F' },
  { name: 'النقل والوقود', icon: 'car', color: '#3D5A80' },
  { name: 'الفواتير', icon: 'receipt', color: '#F2CC8F' },
  { name: 'التسوق', icon: 'shopping-bag', color: '#9B5DE5' },
  { name: 'الصحة', icon: 'heart-pulse', color: '#E63946' },
  { name: 'التعليم', icon: 'graduation-cap', color: '#457B9D' },
  { name: 'الخرجات والترفيه', icon: 'coffee', color: '#F4A261' },
  { name: 'الألعاب والاشتراكات', icon: 'gamepad-2', color: '#2A9D8F' },
  { name: 'المشتريات عبر الإنترنت', icon: 'globe', color: '#577590' },
  { name: 'أخرى', icon: 'tag', color: '#6D6875' },
];

const DEFAULT_INCOME_CATEGORIES: Array<{ name: string; icon: string; color: string }> = [
  { name: 'الراتب', icon: 'briefcase', color: '#2A9D8F' },
  { name: 'العمل الحر', icon: 'laptop', color: '#43AA8B' },
  { name: 'التجارة', icon: 'store', color: '#4D908E' },
  { name: 'هدايا', icon: 'gift', color: '#F9C74F' },
  { name: 'مصادر دخل أخرى', icon: 'coins', color: '#90BE6D' },
];

const globalForDb = globalThis as unknown as {
  __masrofatDb?: DatabaseSync;
  __masrofatDbPath?: string;
};

function initSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      currency TEXT NOT NULL DEFAULT 'DZD',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('expense', 'income')),
      icon TEXT NOT NULL DEFAULT 'tag',
      color TEXT NOT NULL DEFAULT '#6D6875',
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wallets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('cash', 'ccp', 'bank', 'card', 'other')),
      initial_balance REAL NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'DZD',
      color TEXT NOT NULL DEFAULT '#2A9D8F',
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS outings (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      budget_amount REAL NOT NULL DEFAULT 0,
      date TEXT NOT NULL,
      include_in_monthly_budget INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'completed')),
      notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK(type IN ('expense', 'income', 'transfer')),
      amount REAL NOT NULL CHECK(amount > 0),
      description TEXT NOT NULL,
      category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
      wallet_id TEXT NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
      to_wallet_id TEXT REFERENCES wallets(id) ON DELETE SET NULL,
      outing_id TEXT REFERENCES outings(id) ON DELETE SET NULL,
      date TEXT NOT NULL,
      notes TEXT,
      source TEXT NOT NULL DEFAULT 'manual',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS budgets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      month TEXT NOT NULL,
      category_id TEXT REFERENCES categories(id) ON DELETE CASCADE,
      amount REAL NOT NULL CHECK(amount >= 0),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_budgets_unique
      ON budgets(user_id, month, COALESCE(category_id, '__OVERALL__'));

    CREATE TABLE IF NOT EXISTS recurring_expenses (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      amount REAL NOT NULL CHECK(amount > 0),
      type TEXT NOT NULL DEFAULT 'expense' CHECK(type IN ('expense', 'income')),
      category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
      wallet_id TEXT NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
      frequency TEXT NOT NULL CHECK(frequency IN ('daily', 'weekly', 'monthly', 'yearly')),
      next_due_date TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      last_processed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_category_rules (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      keyword TEXT NOT NULL,
      category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK(type IN ('expense', 'income')),
      hit_count INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(user_id, keyword, type)
    );

    CREATE TABLE IF NOT EXISTS sync_log (
      client_mutation_id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      entity TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_id TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, client_mutation_id)
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_categories_user_id ON categories(user_id);
    CREATE INDEX IF NOT EXISTS idx_wallets_user_id ON wallets(user_id);
    CREATE INDEX IF NOT EXISTS idx_transactions_user_date ON transactions(user_id, date DESC);
    CREATE INDEX IF NOT EXISTS idx_outings_user_id ON outings(user_id);
    CREATE INDEX IF NOT EXISTS idx_budgets_user_month ON budgets(user_id, month);
    CREATE INDEX IF NOT EXISTS idx_recurring_user_id ON recurring_expenses(user_id);
    CREATE INDEX IF NOT EXISTS idx_rules_user_id ON user_category_rules(user_id);
  `);
}

export function getDb(): DatabaseSync {
  const configuredPath = process.env.DATABASE_PATH || './data/masrofat.db';
  const resolvedPath =
    configuredPath === ':memory:' ? ':memory:' : path.resolve(process.cwd(), configuredPath);

  if (globalForDb.__masrofatDb && globalForDb.__masrofatDbPath === resolvedPath) {
    return globalForDb.__masrofatDb;
  }

  if (resolvedPath !== ':memory:') {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const db = new DatabaseSync(resolvedPath);
  initSchema(db);

  globalForDb.__masrofatDb = db;
  globalForDb.__masrofatDbPath = resolvedPath;
  return db;
}

export function seedUserDefaults(db: DatabaseSync, userId: string): void {
  const now = new Date().toISOString();

  const insertCategory = db.prepare(`
    INSERT INTO categories (id, user_id, name, type, icon, color, is_default, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?)
  `);

  for (const cat of DEFAULT_EXPENSE_CATEGORIES) {
    insertCategory.run(crypto.randomUUID(), userId, cat.name, 'expense', cat.icon, cat.color, now);
  }

  for (const cat of DEFAULT_INCOME_CATEGORIES) {
    insertCategory.run(crypto.randomUUID(), userId, cat.name, 'income', cat.icon, cat.color, now);
  }

  db.prepare(`
    INSERT INTO wallets (id, user_id, name, type, initial_balance, currency, color, is_default, created_at)
    VALUES (?, ?, 'الكاش', 'cash', 0, 'DZD', '#2A9D8F', 1, ?)
  `).run(crypto.randomUUID(), userId, now);
}

export function mapUser(row: Record<string, unknown>): User {
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    currency: String(row.currency),
    createdAt: String(row.created_at),
  };
}

export function mapCategory(row: Record<string, unknown>): Category {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    name: String(row.name),
    type: row.type as Category['type'],
    icon: String(row.icon),
    color: String(row.color),
    isDefault: Boolean(row.is_default),
    createdAt: String(row.created_at),
  };
}

export function mapWallet(row: Record<string, unknown>): Wallet {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    name: String(row.name),
    type: row.type as Wallet['type'],
    initialBalance: Number(row.initial_balance),
    currency: String(row.currency),
    color: String(row.color),
    isDefault: Boolean(row.is_default),
    createdAt: String(row.created_at),
  };
}

export function mapTransaction(row: Record<string, unknown>): Transaction {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    type: row.type as Transaction['type'],
    amount: Number(row.amount),
    description: String(row.description),
    categoryId: row.category_id ? String(row.category_id) : null,
    walletId: String(row.wallet_id),
    toWalletId: row.to_wallet_id ? String(row.to_wallet_id) : null,
    outingId: row.outing_id ? String(row.outing_id) : null,
    date: String(row.date),
    notes: row.notes ? String(row.notes) : null,
    source: (row.source ? String(row.source) : 'manual') as Transaction['source'],
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapBudget(row: Record<string, unknown>): Budget {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    month: String(row.month),
    categoryId: row.category_id ? String(row.category_id) : null,
    amount: Number(row.amount),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapOuting(row: Record<string, unknown>): Outing {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    name: String(row.name),
    budgetAmount: Number(row.budget_amount),
    date: String(row.date),
    includeInMonthlyBudget: Boolean(row.include_in_monthly_budget),
    status: row.status as Outing['status'],
    notes: row.notes ? String(row.notes) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapRecurringExpense(row: Record<string, unknown>): RecurringExpense {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    name: String(row.name),
    amount: Number(row.amount),
    type: row.type as RecurringExpense['type'],
    categoryId: row.category_id ? String(row.category_id) : null,
    walletId: String(row.wallet_id),
    frequency: row.frequency as RecurringExpense['frequency'],
    nextDueDate: String(row.next_due_date),
    isActive: Boolean(row.is_active),
    lastProcessedAt: row.last_processed_at ? String(row.last_processed_at) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapUserCategoryRule(row: Record<string, unknown>): UserCategoryRule {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    keyword: String(row.keyword),
    categoryId: String(row.category_id),
    categoryName: row.category_name ? String(row.category_name) : undefined,
    type: row.type as UserCategoryRule['type'],
    hitCount: Number(row.hit_count),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function getWalletsWithBalances(db: DatabaseSync, userId: string): Wallet[] {
  const walletRows = db
    .prepare('SELECT * FROM wallets WHERE user_id = ? ORDER BY is_default DESC, created_at ASC')
    .all(userId) as Array<Record<string, unknown>>;

  const txRows = db
    .prepare('SELECT type, amount, wallet_id, to_wallet_id FROM transactions WHERE user_id = ?')
    .all(userId) as Array<Record<string, unknown>>;

  const deltas = new Map<string, number>();
  for (const tx of txRows) {
    const amount = Number(tx.amount);
    const walletId = String(tx.wallet_id);
    const toWalletId = tx.to_wallet_id ? String(tx.to_wallet_id) : null;
    if (tx.type === 'income') {
      deltas.set(walletId, (deltas.get(walletId) ?? 0) + amount);
    } else if (tx.type === 'expense') {
      deltas.set(walletId, (deltas.get(walletId) ?? 0) - amount);
    } else if (tx.type === 'transfer') {
      deltas.set(walletId, (deltas.get(walletId) ?? 0) - amount);
      if (toWalletId) {
        deltas.set(toWalletId, (deltas.get(toWalletId) ?? 0) + amount);
      }
    }
  }

  return walletRows.map((row) => {
    const wallet = mapWallet(row);
    wallet.computedBalance = wallet.initialBalance + (deltas.get(wallet.id) ?? 0);
    return wallet;
  });
}

export function getOutingsWithStats(db: DatabaseSync, userId: string): Outing[] {
  const outingRows = db
    .prepare('SELECT * FROM outings WHERE user_id = ? ORDER BY date DESC, created_at DESC')
    .all(userId) as Array<Record<string, unknown>>;

  const spentRows = db
    .prepare(
      `SELECT outing_id, COALESCE(SUM(amount), 0) AS total_spent
       FROM transactions
       WHERE user_id = ? AND type = 'expense' AND outing_id IS NOT NULL
       GROUP BY outing_id`
    )
    .all(userId) as Array<Record<string, unknown>>;

  const spentMap = new Map<string, number>();
  for (const r of spentRows) {
    spentMap.set(String(r.outing_id), Number(r.total_spent));
  }

  return outingRows.map((row) => {
    const outing = mapOuting(row);
    const spent = spentMap.get(outing.id) ?? 0;
    outing.spent = spent;
    outing.remaining = outing.budgetAmount - spent;
    return outing;
  });
}

export function getBudgetsWithStats(db: DatabaseSync, userId: string, month?: string): Budget[] {
  const budgetRows = (
    month
      ? db
          .prepare('SELECT * FROM budgets WHERE user_id = ? AND month = ? ORDER BY created_at ASC')
          .all(userId, month)
      : db.prepare('SELECT * FROM budgets WHERE user_id = ? ORDER BY month DESC, created_at ASC').all(userId)
  ) as Array<Record<string, unknown>>;

  if (budgetRows.length === 0) return [];

  // Exclude outing expenses when outing.include_in_monthly_budget = 0
  const txRows = db
    .prepare(
      `SELECT t.amount, t.category_id, substr(t.date, 1, 7) AS tx_month
       FROM transactions t
       LEFT JOIN outings o ON t.outing_id = o.id
       WHERE t.user_id = ?
         AND t.type = 'expense'
         AND (t.outing_id IS NULL OR COALESCE(o.include_in_monthly_budget, 1) = 1)`
    )
    .all(userId) as Array<Record<string, unknown>>;

  const overallByMonth = new Map<string, number>();
  const categoryByMonth = new Map<string, number>();

  for (const tx of txRows) {
    const m = String(tx.tx_month);
    const amt = Number(tx.amount);
    overallByMonth.set(m, (overallByMonth.get(m) ?? 0) + amt);
    if (tx.category_id) {
      const key = `${m}:${String(tx.category_id)}`;
      categoryByMonth.set(key, (categoryByMonth.get(key) ?? 0) + amt);
    }
  }

  return budgetRows.map((row) => {
    const budget = mapBudget(row);
    const spent = budget.categoryId
      ? categoryByMonth.get(`${budget.month}:${budget.categoryId}`) ?? 0
      : overallByMonth.get(budget.month) ?? 0;
    budget.spent = spent;
    budget.remaining = budget.amount - spent;
    return budget;
  });
}
