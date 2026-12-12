import type { Account, Transaction } from '@/types/finance';

export function isAccountIncludedInBudget(
  account: Pick<Account, 'include_in_budget'> | undefined
): boolean {
  return account?.include_in_budget !== false;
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

export function isTransferTransaction(
  transaction: { type?: Transaction['type']; note?: string | null }
): boolean {
  return (
    transaction.type === 'transfer' ||
    (transaction.note ?? '').trim().toLocaleLowerCase('id-ID').startsWith('[transfer')
  );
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
