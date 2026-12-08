export type CategoryType = 'expense' | 'income';
export type WalletType = 'cash' | 'ccp' | 'bank' | 'card' | 'other';
export type SupportedCurrency = 'DZD' | 'EUR' | 'USD';
export type TransactionType = 'expense' | 'income' | 'transfer';
export type TransactionSource = 'manual' | 'ai' | 'recurring' | 'import';
export type OutingStatus = 'active' | 'completed';
export type RecurringFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly';
export type DebtDirection = 'owed_to_me' | 'owed_by_me';
export type SyncEntity =
  | 'transaction'
  | 'category'
  | 'wallet'
  | 'budget'
  | 'outing'
  | 'recurring'
  | 'debt'
  | 'goal'
  | 'task'
  | 'habit'
  | 'project'
  | 'focus';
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

export interface SplitParticipant {
  id: string;
  name: string;
  paid: number;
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
  splitParticipants?: SplitParticipant[];
  spent?: number;
  remaining?: number;
  createdAt: string;
  updatedAt: string;
}

export interface DebtItem {
  id: string;
  userId: string;
  personName: string;
  direction: DebtDirection;
  totalAmount: number;
  paidAmount: number;
  dueDate: string | null;
  walletId: string | null;
  notes: string | null;
  status: 'open' | 'settled';
  createdAt: string;
  updatedAt: string;
}

export interface SavingsGoal {
  id: string;
  userId: string;
  name: string;
  targetAmount: number;
  savedAmount: number;
  targetDate: string | null;
  walletId: string | null;
  color: string;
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

export type TaskPriority = 'urgent' | 'high' | 'medium' | 'low';
export type TaskQuadrant = 'do_now' | 'schedule' | 'delegate' | 'eliminate';

export interface LifeSubtask {
  id: string;
  title: string;
  done: boolean;
}

export interface LifeTask {
  id: string;
  userId: string;
  title: string;
  notes?: string | null;
  priority: TaskPriority;
  quadrant: TaskQuadrant;
  status: 'todo' | 'in_progress' | 'done';
  dueDate?: string | null;
  estimateMinutes?: number | null;
  projectId?: string | null;
  tags: string[];
  subtasks: LifeSubtask[];
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LifeHabit {
  id: string;
  userId: string;
  name: string;
  area: string;
  targetPerWeek: number;
  completedDates: string[];
  color: string;
  createdAt: string;
  updatedAt: string;
}

export interface LifeProject {
  id: string;
  userId: string;
  name: string;
  area: string;
  description?: string | null;
  color: string;
  status: 'active' | 'paused' | 'completed';
  dueDate?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FocusSession {
  id: string;
  userId: string;
  taskId?: string | null;
  taskTitle?: string | null;
  minutes: number;
  completedAt: string;
  date: string;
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
  debts?: DebtItem[];
  savingsGoals?: SavingsGoal[];
  tasks?: LifeTask[];
  habits?: LifeHabit[];
  projects?: LifeProject[];
  focusSessions?: FocusSession[];
}
