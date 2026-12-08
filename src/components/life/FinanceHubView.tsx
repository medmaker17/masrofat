'use client';

import React, { useState } from 'react';
import { Compass, Landmark, LayoutDashboard, ListOrdered, PieChart } from 'lucide-react';
import { BudgetsView } from '@/components/BudgetsView';
import { DashboardView } from '@/components/DashboardView';
import { DebtsGoalsView } from '@/components/DebtsGoalsView';
import { LedgerView } from '@/components/LedgerView';
import { OutingsView } from '@/components/OutingsView';
import { SmartInputBar } from '@/components/SmartInputBar';
import type { PeriodRange } from '@/components/format';
import type {
  BootstrapData,
  Category,
  DebtDirection,
  DebtItem,
  Outing,
  RecurringExpense,
  RecurringFrequency,
  SavingsGoal,
  SplitParticipant,
  Transaction,
  TransactionType,
  UserCategoryRule,
  Wallet,
} from '@/types';

type FinanceSubTab = 'dashboard' | 'ledger' | 'budgets' | 'outings' | 'debts';

const FINANCE_TABS: Array<{
  id: FinanceSubTab;
  label: string;
  icon: React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
}> = [
  { id: 'dashboard', label: 'لوحة المالية', icon: LayoutDashboard },
  { id: 'ledger', label: 'سجل العمليات', icon: ListOrdered },
  { id: 'budgets', label: 'الميزانيات والمتكررة', icon: PieChart },
  { id: 'outings', label: 'الخرجات والتقسيم', icon: Compass },
  { id: 'debts', label: 'الديون والحصالة', icon: Landmark },
];

interface FinanceHubViewProps {
  userName: string;
  wallets: Wallet[];
  categories: Category[];
  transactions: Transaction[];
  budgets: BootstrapData['budgets'];
  outings: Outing[];
  recurringExpenses: RecurringExpense[];
  userRules: UserCategoryRule[];
  debts: DebtItem[];
  savingsGoals: SavingsGoal[];
  periodRange: PeriodRange;
  isOnline: boolean;
  aiEnabled: boolean;
  onSaveTransactions: (
    items: Array<{
      type: TransactionType;
      amount: number;
      description: string;
      categoryId: string | null;
      walletId: string;
      toWalletId: string | null;
      outingId?: string | null;
      date: string;
      notes?: string | null;
      source: 'ai' | 'manual';
    }>,
    learnedCorrections?: Array<{
      keyword: string;
      categoryId: string;
      type: 'expense' | 'income';
    }>
  ) => Promise<void>;
  onUpdateTransaction: (
    id: string,
    payload: Partial<{
      type: TransactionType;
      amount: number;
      description: string;
      categoryId: string | null;
      walletId: string;
      toWalletId: string | null;
      outingId: string | null;
      date: string;
      notes: string | null;
    }>
  ) => Promise<void>;
  onDeleteTransaction: (id: string) => Promise<void>;
  onCreateOuting: (payload: {
    name: string;
    budgetAmount: number;
    date: string;
    includeInMonthlyBudget: boolean;
    notes: string | null;
  }) => Promise<void>;
  onUpdateOuting: (
    id: string,
    payload: Partial<{
      name: string;
      budgetAmount: number;
      date: string;
      includeInMonthlyBudget: boolean;
      status: 'active' | 'completed';
      notes: string | null;
      splitParticipants: SplitParticipant[];
    }>
  ) => Promise<void>;
  onDeleteOuting: (id: string) => Promise<void>;
  onSaveBudget: (payload: { month: string; categoryId: string | null; amount: number }) => Promise<void>;
  onCreateRecurring: (payload: {
    name: string;
    amount: number;
    type: 'expense' | 'income';
    categoryId: string | null;
    walletId: string;
    frequency: RecurringFrequency;
    nextDueDate: string;
  }) => Promise<void>;
  onToggleRecurring: (id: string, isActive: boolean) => Promise<void>;
  onDeleteRecurring: (id: string) => Promise<void>;
  onProcessDueRecurring: () => Promise<number>;
  onCreateDebt: (payload: {
    personName: string;
    direction: DebtDirection;
    totalAmount: number;
    dueDate?: string | null;
    walletId?: string | null;
    notes?: string | null;
  }) => Promise<void>;
  onRecordDebtPayment: (id: string, amount: number, walletId?: string | null) => Promise<void>;
  onDeleteDebt: (id: string) => Promise<void>;
  onCreateGoal: (payload: {
    name: string;
    targetAmount: number;
    savedAmount?: number;
    targetDate?: string | null;
    walletId?: string | null;
    color?: string;
  }) => Promise<void>;
  onContributeGoal: (id: string, deltaAmount: number, walletId?: string | null) => Promise<void>;
  onDeleteGoal: (id: string) => Promise<void>;
}

export function FinanceHubView({
  userName,
  wallets,
  categories,
  transactions,
  budgets,
  outings,
  recurringExpenses,
  userRules,
  debts,
  savingsGoals,
  periodRange,
  isOnline,
  aiEnabled,
  onSaveTransactions,
  onUpdateTransaction,
  onDeleteTransaction,
  onCreateOuting,
  onUpdateOuting,
  onDeleteOuting,
  onSaveBudget,
  onCreateRecurring,
  onToggleRecurring,
  onDeleteRecurring,
  onProcessDueRecurring,
  onCreateDebt,
  onRecordDebtPayment,
  onDeleteDebt,
  onCreateGoal,
  onContributeGoal,
  onDeleteGoal,
}: FinanceHubViewProps) {
  const [subTab, setSubTab] = useState<FinanceSubTab>('dashboard');

  return (
    <div className="space-y-5">
      {/* Sub-navigation bar */}
      <div className="ledger-card rounded-2xl p-2 flex flex-wrap items-center gap-1.5">
        {FINANCE_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`h-9 px-3 rounded-xl text-xs font-medium flex items-center gap-2 transition-colors ${
                active
                  ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-raised)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon size={16} strokeWidth={1.5} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {(subTab === 'dashboard' || subTab === 'ledger') && (
        <SmartInputBar
          categories={categories}
          wallets={wallets}
          outings={outings}
          userRules={userRules}
          isOnline={isOnline}
          aiEnabled={aiEnabled}
          onSaveItems={onSaveTransactions}
        />
      )}

      {subTab === 'dashboard' && (
        <DashboardView
          wallets={wallets}
          categories={categories}
          transactions={transactions}
          budgets={budgets}
          outings={outings}
          periodRange={periodRange}
          onNavigateLedger={() => setSubTab('ledger')}
          onNavigateBudgets={() => setSubTab('budgets')}
          userName={userName}
        />
      )}

      {subTab === 'ledger' && (
        <LedgerView
          transactions={transactions}
          categories={categories}
          wallets={wallets}
          outings={outings}
          recurringExpenses={recurringExpenses}
          periodRange={periodRange}
          onUpdateTransaction={onUpdateTransaction}
          onDeleteTransaction={onDeleteTransaction}
        />
      )}

      {subTab === 'budgets' && (
        <BudgetsView
          month={periodRange.month}
          budgets={budgets}
          categories={categories}
          wallets={wallets}
          recurringExpenses={recurringExpenses}
          onSaveBudget={onSaveBudget}
          onCreateRecurring={onCreateRecurring}
          onToggleRecurring={onToggleRecurring}
          onDeleteRecurring={onDeleteRecurring}
          onProcessDueRecurring={onProcessDueRecurring}
        />
      )}

      {subTab === 'outings' && (
        <OutingsView
          outings={outings}
          transactions={transactions}
          categories={categories}
          wallets={wallets}
          onCreateOuting={onCreateOuting}
          onUpdateOuting={onUpdateOuting}
          onDeleteOuting={onDeleteOuting}
          onAddOutingExpense={(item) =>
            onSaveTransactions([{ ...item, toWalletId: null }], [])
          }
        />
      )}

      {subTab === 'debts' && (
        <DebtsGoalsView
          debts={debts}
          savingsGoals={savingsGoals}
          wallets={wallets}
          onCreateDebt={onCreateDebt}
          onRecordDebtPayment={onRecordDebtPayment}
          onDeleteDebt={onDeleteDebt}
          onCreateGoal={onCreateGoal}
          onContributeGoal={onContributeGoal}
          onDeleteGoal={onDeleteGoal}
        />
      )}
    </div>
  );
}
