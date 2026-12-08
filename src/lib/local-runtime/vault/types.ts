import type {
  Budget,
  Category,
  DebtItem,
  FocusSession,
  LifeHabit,
  LifeProject,
  LifeTask,
  Outing,
  RecurringExpense,
  SavingsGoal,
  Transaction,
  TransactionSource,
  TransactionType,
  User,
  UserCategoryRule,
  Wallet,
} from '../../../types';

export type SyncEntityType =
  | 'category'
  | 'wallet'
  | 'transaction'
  | 'budget'
  | 'outing'
  | 'recurring'
  | 'rule'
  | 'debt'
  | 'goal'
  | 'task'
  | 'habit'
  | 'project'
  | 'focus';

export interface DeletedRecord {
  userId: string;
  entity: SyncEntityType;
  id: string;
  deletedAt: string;
}

export interface SyncRecord {
  entity: SyncEntityType;
  id: string;
  updatedAt: string;
  deleted?: boolean;
  data?: Record<string, unknown>;
}

export interface CloudSyncConfig {
  mode: 'off' | 'account' | 'chain';
  chainPhrase?: string;
  deviceToken?: string;
  accountEmail?: string;
  cursor?: string;
  lastPushAt?: string;
  lastSyncAt?: string;
}

export interface StoredUser extends User {
  passwordHash: string;
}

export interface VaultState {
  currentUserId: string | null;
  syncServerUrl: string;
  syncConfig: CloudSyncConfig;
  users: StoredUser[];
  categories: Category[];
  wallets: Wallet[];
  transactions: Transaction[];
  budgets: Budget[];
  outings: Outing[];
  recurringExpenses: RecurringExpense[];
  userCategoryRules: UserCategoryRule[];
  debts: DebtItem[];
  savingsGoals: SavingsGoal[];
  tasks: LifeTask[];
  habits: LifeHabit[];
  projects: LifeProject[];
  focusSessions: FocusSession[];
  deletedRecords: DeletedRecord[];
}

export type LocalVaultData = VaultState;

export interface LocalTransactionInput {
  type: TransactionType;
  amount: number;
  description: string;
  categoryId: string | null;
  walletId: string;
  toWalletId: string | null;
  outingId?: string | null;
  date: string;
  notes?: string | null;
  source?: TransactionSource;
}
