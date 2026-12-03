export type CategoryType = 'expense' | 'income';
export type WalletType = 'cash' | 'ccp' | 'bank' | 'card' | 'other';
export type TransactionType = 'expense' | 'income' | 'transfer';
export type TransactionSource = 'manual' | 'ai' | 'recurring' | 'import';
export type OutingStatus = 'active' | 'completed';
export type RecurringFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly';
export type SyncEntity = 'transaction' | 'category' | 'wallet' | 'budget' | 'outing' | 'recurring';
export type SyncAction = 'create' | 'update' | 'delete';

export interface User {
  id: string;
  name: string;
  email: string;
  currency: string;
  createdAt: string;
  isGuest?: boolean;
}

export interface Session {
  id: string;
  userId: string;
  expiresAt: string;
  createdAt: string;
}

export interface Category {
  id: string;
  userId: string;
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
  isDefault: boolean;
  createdAt: string;
}

export interface Wallet {
  id: string;
  userId: string;
  name: string;
  type: WalletType;
  initialBalance: number;
  computedBalance?: number;
  currency: string;
  color: string;
  isDefault: boolean;
  createdAt: string;
}

export interface Transaction {
  id: string;
  userId: string;
  type: TransactionType;
  amount: number;
  description: string;
  categoryId: string | null;
  walletId: string;
  toWalletId: string | null;
  outingId: string | null;
  date: string;
  notes: string | null;
  source: TransactionSource;
  createdAt: string;
  updatedAt: string;
}

export interface Budget {
  id: string;
  userId: string;
  month: string; // YYYY-MM
  categoryId: string | null; // null = overall monthly budget
  amount: number;
  spent?: number;
  remaining?: number;
  createdAt: string;
  updatedAt: string;
}

export interface Outing {
  id: string;
  userId: string;
  name: string;
  budgetAmount: number;
  date: string;
  includeInMonthlyBudget: boolean;
  status: OutingStatus;
  notes: string | null;
  spent?: number;
  remaining?: number;
  createdAt: string;
  updatedAt: string;
}

export interface RecurringExpense {
  id: string;
  userId: string;
  name: string;
  amount: number;
  type: 'expense' | 'income';
  categoryId: string | null;
  walletId: string;
  frequency: RecurringFrequency;
  nextDueDate: string;
  isActive: boolean;
  lastProcessedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UserCategoryRule {
  id: string;
  userId: string;
  keyword: string;
  categoryId: string;
  categoryName?: string;
  type: CategoryType;
  hitCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ParsedTransactionItem {
  type: TransactionType;
  amount: number | null;
  description: string;
  categoryName: string | null;
  categoryId?: string | null;
  walletName?: string | null;
  walletId?: string | null;
  fromWalletName?: string | null;
  fromWalletId?: string | null;
  toWalletName?: string | null;
  toWalletId?: string | null;
  date?: string;
  confidence: number;
}

export interface AIParseResult {
  items: ParsedTransactionItem[];
  needsClarification: boolean;
  clarificationQuestion?: string;
  clarificationOptions?: string[];
  provider: 'local-darija' | 'ollama';
  modelUsed?: string;
  latencyMs?: number;
  rawInput: string;
}

export interface SyncMutation {
  clientMutationId: string;
  entity: SyncEntity;
  action: SyncAction;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface BootstrapData {
  user: User;
  categories: Category[];
  wallets: Wallet[];
  transactions: Transaction[];
  budgets: Budget[];
  outings: Outing[];
  recurringExpenses: RecurringExpense[];
  userCategoryRules: UserCategoryRule[];
}
