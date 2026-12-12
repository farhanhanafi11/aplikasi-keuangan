export type AccountType = 'cash' | 'bank' | 'ewallet' | 'investment';
export type CategoryType = 'income' | 'expense';
export type TransactionType = 'income' | 'expense' | 'transfer';
export type BudgetPillar = 'needs' | 'wants' | 'savings';
export type HouseholdAssetClass = 'liquid' | 'investment' | 'fixed' | 'liability';
export type NavTab =
  | 'dashboard'
  | 'transactions'
  | 'wallets'
  | 'budgets'
  | 'assets'
  | 'savings'
  | 'debts'
  | 'analysis';

export interface Account {
  id: string;
  user_id: string;
  name: string;
  type: AccountType;
  include_in_budget: boolean;
  initial_balance: number;
  balance: number;
  created_at: string;
}

export interface Category {
  id: string;
  user_id: string;
  name: string;
  type: CategoryType;
  icon: string | null;
  pillar?: BudgetPillar | null;
  created_at: string;
}

export interface Transaction {
  id: string;
  user_id: string;
  account_id: string;
  to_account_id: string | null;
  category_id: string | null;
  type: TransactionType;
  amount: number;
  date: string;
  note: string | null;
  created_at: string;
}

export interface Budget {
  id: string;
  user_id: string;
  category_id: string;
  month: string;
  amount: number;
  created_at: string;
}

export interface SavingsGoal {
  id: string;
  user_id: string;
  name: string;
  target_amount: number;
  current_amount: number;
  deadline: string;
  created_at: string;
}

export interface Debt {
  id: string;
  user_id: string;
  type: 'receivable' | 'payable';
  counterparty_name: string;
  total_amount: number | string;
  paid_amount: number | string;
  account_id: string | null;
  due_date: string | null;
  note: string | null;
  adjust_balance: boolean;
  status: 'active' | 'settled';
  created_at: string;
  updated_at: string;
}

export interface RecurringBill {
  id: string;
  user_id: string;
  name: string;
  amount: number | string;
  due_day: number;
  category_id: string | null;
  account_id: string | null;
  is_active: boolean;
  last_paid_cycle: string | null;
  created_at: string;
  updated_at: string;
}

export interface HouseholdAsset {
  id: string;
  user_id: string;
  asset_class: HouseholdAssetClass;
  sub_category: string;
  name: string;
  current_value: number | string;
  acquisition_value: number | string | null;
  notes: string | null;
  created_at: string;
  updated_at?: string;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error';
  text: string;
}

