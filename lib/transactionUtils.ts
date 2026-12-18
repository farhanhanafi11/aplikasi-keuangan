import type {
  Account,
  BudgetPillar,
  Category,
  Debt,
  HouseholdAsset,
  SavingsGoal,
  Transaction,
} from '@/types/finance';

export function isAccountIncludedInBudget(
  account: Pick<Account, 'include_in_budget'> | undefined
): boolean {
  return account?.include_in_budget !== false;
}

export type BudgetIncomeSource = 'current' | 'previous' | 'end_of_month_salary';
export type BudgetRolloverAction = 'rollover' | 'saved' | 'ignored' | null;

const NEEDS_CATEGORY_ICONS = new Set([
  'utensils',
  'car',
  'zap',
  'heart',
  'home',
  'graduation-cap',
  'smartphone',
]);

export function classifyCategoryPillar(category?: Category | null): BudgetPillar {
  if (
    category?.pillar === 'needs' ||
    category?.pillar === 'wants' ||
    category?.pillar === 'savings'
  ) {
    return category.pillar;
  }

  const name = category?.name.toLocaleLowerCase('id-ID') ?? '';
  if (/tabung|saving|investasi|dana darurat/.test(name)) return 'savings';
  if (
    /makan|minum|transport|tagihan|utilitas|listrik|air|internet|pulsa|kesehatan|obat|rumah|sewa|kos|pendidikan|edukasi|sekolah|belanja harian|sembako|dapur|bensin/.test(
      name
    ) ||
    (category?.icon !== null &&
      category?.icon !== undefined &&
      NEEDS_CATEGORY_ICONS.has(category.icon))
  ) {
    return 'needs';
  }
  return 'wants';
}

export interface NetWorthSummary {
  accountBalance: number;
  householdAssetValue: number;
  manualLiabilitiesExcluded: number;
  receivables: number;
  payables: number;
  totalAssets: number;
  totalLiabilities: number;
  netWorth: number;
}

export function getNetWorthSummary(
  accounts: readonly Account[],
  householdAssets: readonly HouseholdAsset[],
  debts: readonly Debt[]
): NetWorthSummary {
  const accountBalance = accounts.reduce(
    (sum, account) => sum + Number(account.balance ?? 0),
    0
  );
  const householdAssetValue = householdAssets
    .filter((asset) => asset.asset_class !== 'liability')
    .reduce((sum, asset) => sum + Number(asset.current_value ?? 0), 0);
  const manualLiabilitiesExcluded = householdAssets
    .filter((asset) => asset.asset_class === 'liability')
    .reduce((sum, asset) => sum + Number(asset.current_value ?? 0), 0);
  const activeDebts = debts.filter((debt) => debt.status === 'active');
  const getRemaining = (debt: Debt) =>
    Math.max(0, Number(debt.total_amount) - Number(debt.paid_amount));
  const receivables = activeDebts
    .filter((debt) => debt.type === 'receivable')
    .reduce((sum, debt) => sum + getRemaining(debt), 0);
  const payables = activeDebts
    .filter((debt) => debt.type === 'payable')
    .reduce((sum, debt) => sum + getRemaining(debt), 0);
  const totalAssets = accountBalance + householdAssetValue + receivables;
  const totalLiabilities = payables;

  return {
    accountBalance,
    householdAssetValue,
    manualLiabilitiesExcluded,
    receivables,
    payables,
    totalAssets,
    totalLiabilities,
    netWorth: totalAssets - totalLiabilities,
  };
}

export function getBudgetIncomeForSource(
  source: BudgetIncomeSource,
  currentCycleIncome: number,
  previousCycleIncome: number,
  endOfMonthSalaryIncome: number
): number {
  if (source === 'end_of_month_salary') return endOfMonthSalaryIncome;
  return source === 'current' ? currentCycleIncome : previousCycleIncome;
}

export function getBudgetBaseBudget(
  month: string,
  automaticIncome: number,
  manualOverrides: Record<string, number>
): number {
  return Object.prototype.hasOwnProperty.call(manualOverrides, month)
    ? manualOverrides[month]
    : automaticIncome;
}

export function parseManualBudgetOverrides(rawValue: string | null): Record<string, number> {
  if (rawValue === null || rawValue === '') return {};

  const parsed: unknown = JSON.parse(rawValue);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Format penyimpanan budget manual tidak valid.');
  }

  const overrides: Record<string, number> = {};
  for (const [month, amount] of Object.entries(parsed)) {
    if (
      !/^\d{4}-\d{2}$/.test(month) ||
      typeof amount !== 'number' ||
      !Number.isFinite(amount) ||
      amount < 0
    ) {
      throw new Error('Data budget manual yang tersimpan tidak valid.');
    }
    overrides[month] = amount;
  }
  return overrides;
}

export function getBudgetPoolTransferAdjustment(
  transactions: readonly Transaction[],
  accounts: readonly Account[]
): number {
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  return transactions.reduce((adjustment, transaction) => {
    if (transaction.type !== 'transfer' || !transaction.to_account_id) return adjustment;

    const sourceIncluded = isAccountIncludedInBudget(
      accountById.get(transaction.account_id)
    );
    const destinationIncluded = isAccountIncludedInBudget(
      accountById.get(transaction.to_account_id)
    );
    const amount = Number(transaction.amount);

    if (sourceIncluded && !destinationIncluded) return adjustment - amount;
    if (!sourceIncluded && destinationIncluded) return adjustment + amount;
    return adjustment;
  }, 0);
}

export function getEligibleBudgetExpenseUsed(
  transactions: readonly Transaction[],
  accounts: readonly Account[]
): number {
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  return transactions
    .filter(
      (transaction) =>
        transaction.type === 'expense' &&
        !isTransferTransaction(transaction) &&
        isAccountIncludedInBudget(accountById.get(transaction.account_id))
    )
    .reduce((sum, transaction) => sum + Number(transaction.amount), 0);
}

export function getNetBudgetUsed(
  transactions: readonly Transaction[],
  accounts: readonly Account[]
): number {
  return (
    getEligibleBudgetExpenseUsed(transactions, accounts) -
    getBudgetPoolTransferAdjustment(transactions, accounts)
  );
}

export function getBudgetCycleIncome(
  transactions: readonly Transaction[],
  range: BudgetCycleRange,
  accounts: readonly Account[]
): number {
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  return transactions.reduce((sum, transaction) => {
    const transactionDate = transaction.date.slice(0, 10);
    if (
      transaction.type === 'income' &&
      !isTransferTransaction(transaction) &&
      isAccountIncludedInBudget(accountById.get(transaction.account_id)) &&
      transactionDate >= range.startDate &&
      transactionDate <= range.endDate
    ) {
      return sum + Number(transaction.amount);
    }
    return sum;
  }, 0);
}

export function getEndOfMonthSalaryIncome(
  transactions: readonly Transaction[],
  month: string,
  accounts: readonly Account[]
): number {
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  const previousMonth = shiftMonth(month, -1);
  return transactions.reduce((sum, transaction) => {
    if (
      transaction.type !== 'income' ||
      isTransferTransaction(transaction) ||
      !isAccountIncludedInBudget(accountById.get(transaction.account_id))
    ) return sum;
    const transactionDate = transaction.date.slice(0, 10);
    const transactionDay = Number(transactionDate.slice(8, 10));
    const isPreviousMonthLateIncome =
      transactionDate.startsWith(previousMonth) && transactionDay >= 25;
    const isCurrentMonthEarlyIncome =
      transactionDate.startsWith(month) && transactionDay >= 1 && transactionDay <= 24;
    return isPreviousMonthLateIncome || isCurrentMonthEarlyIncome
      ? sum + Number(transaction.amount)
      : sum;
  }, 0);
}

export function getBudgetTotalWithRollover(
  baseBudget: number,
  previousBudget: number,
  previousUsed: number,
  shouldRollover: boolean
): number {
  return baseBudget + (shouldRollover ? Math.max(previousBudget - previousUsed, 0) : 0);
}

export function isTransferTransaction(
  transaction: { type?: Transaction['type']; note?: string | null }
): boolean {
  return (
    transaction.type === 'transfer' ||
    (transaction.note ?? '').trim().toLocaleLowerCase('id-ID').startsWith('[transfer')
  );
}

const SAVINGS_GOAL_REFERENCE = /\[savings_goal:([^\]]+)\]/i;

export function getSavingsGoalIdFromNote(note: string | null | undefined): string | null {
  return note?.match(SAVINGS_GOAL_REFERENCE)?.[1] ?? null;
}

export function getSavingsGoalDisplayNote(note: string | null | undefined): string {
  return note?.replace(/\s*\[savings_goal:[^\]]+\]/gi, '').trim() ?? '';
}

export function addSavingsGoalReference(note: string, goalId: string): string {
  const readableNote = getSavingsGoalDisplayNote(note);
  return `${readableNote || 'Setoran Tabungan'} [savings_goal:${goalId}]`;
}

export function isSavingsContribution(
  transaction: Pick<Transaction, 'type' | 'note' | 'category_id'> &
    Partial<Pick<Transaction, 'savings_goal_id'>>,
  categoryPillar?: BudgetPillar | null
): boolean {
  const note = transaction.note?.trim() ?? '';
  const hasGoalReference = getSavingsGoalIdFromNote(note) !== null;

  if (transaction.savings_goal_id) return true;
  if (transaction.type === 'transfer') {
    return (
      categoryPillar === 'savings' ||
      hasGoalReference ||
      /^(tabungan:|setoran tabungan:)/i.test(note)
    );
  }
  if (transaction.type !== 'expense') return false;

  return (
    categoryPillar === 'savings' ||
    (!transaction.category_id && (hasGoalReference || /tabungan|saving/i.test(note)))
  );
}

export function isSavingsGoalTransaction(
  transaction: { note?: string | null; savings_goal_id?: string | null }
): boolean {
  const note = transaction.note?.trim() ?? '';
  return (
    Boolean(transaction.savings_goal_id) ||
    getSavingsGoalIdFromNote(note) !== null ||
    /^(?:setoran\s+)?tabungan:/i.test(note)
  );
}

export function getSavingsGoalIdForTransaction(
  transaction: {
    type?: Transaction['type'];
    note?: string | null;
    savings_goal_id?: string | null;
  },
  savingsGoals: readonly Pick<SavingsGoal, 'id' | 'name'>[]
): string | null {
  if (transaction.savings_goal_id) return transaction.savings_goal_id;

  const referencedGoalId = getSavingsGoalIdFromNote(transaction.note);
  if (referencedGoalId) return referencedGoalId;

  const note = transaction.note?.trim() ?? '';
  const namedGoal = /^(?:setoran\s+)?tabungan:\s*(.+?)(?:\s+-\s+|$)/i.exec(note)?.[1]?.trim();
  if (namedGoal) {
    return (
      savingsGoals.find(
        (goal) => goal.name.toLocaleLowerCase('id-ID') === namedGoal.toLocaleLowerCase('id-ID')
      )?.id ?? null
    );
  }

  if (transaction.type === 'transfer') {
    const normalizedNote = note.toLocaleLowerCase('id-ID');
    return (
      savingsGoals.find((goal) =>
        normalizedNote.includes(goal.name.toLocaleLowerCase('id-ID'))
      )?.id ?? null
    );
  }

  return null;
}

export interface BudgetCycleRange {
  startDate: string;
  endDate: string;
}

export type BudgetCycleStartDay = number;

export function normalizeBudgetCycleStartDay(value: unknown): BudgetCycleStartDay {
  const startDay =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : Number.NaN;
  if (Number.isInteger(startDay) && ((startDay >= 1 && startDay <= 28) || startDay === 31)) {
    return startDay;
  }
  throw new Error('Tanggal mulai siklus anggaran harus berupa angka 1–28 atau 31.');
}

function formatLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getBudgetCycleRange(
  monthValue: string,
  startDay: BudgetCycleStartDay
): BudgetCycleRange {
  const [year, month] = monthValue.split('-').map(Number);
  const safeStartDay = normalizeBudgetCycleStartDay(startDay);
  const previousMonthLastDay = new Date(year, month - 1, 0).getDate();
  const currentMonthLastDay = new Date(year, month, 0).getDate();
  const previousMonthStartDay = Math.min(safeStartDay, previousMonthLastDay);
  const currentMonthStartDay = Math.min(safeStartDay, currentMonthLastDay);
  const startDate =
    safeStartDay === 1
      ? new Date(year, month - 1, 1)
      : new Date(year, month - 2, previousMonthStartDay);
  const endDay =
    safeStartDay === 1 ? currentMonthLastDay : currentMonthStartDay - 1;
  const endDate = new Date(year, month - 1, endDay);
  return { startDate: formatLocalDate(startDate), endDate: formatLocalDate(endDate) };
}

export function shiftMonth(monthValue: string, offset: number): string {
  const [year, month] = monthValue.split('-').map(Number);
  const shifted = new Date(year, month - 1 + offset, 1);
  return `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, '0')}`;
}

export function getCurrentBudgetCycleMonth(
  startDay: BudgetCycleStartDay,
  today = new Date()
): string {
  const year = today.getFullYear();
  const month = today.getMonth() + 1;
  const currentMonth = `${year}-${String(month).padStart(2, '0')}`;
  const todayDate = formatLocalDate(today);
  const candidateMonths = [
    shiftMonth(currentMonth, -1),
    currentMonth,
    shiftMonth(currentMonth, 1),
  ];
  return (
    candidateMonths.find((candidateMonth) => {
      const range = getBudgetCycleRange(candidateMonth, startDay);
      return todayDate >= range.startDate && todayDate <= range.endDate;
    }) ?? currentMonth
  );
}
