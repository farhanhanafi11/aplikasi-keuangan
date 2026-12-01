import type { Transaction } from '@/types/finance';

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

export type BudgetCycleStartDay = number | 'last';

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
  if (startDay === 'last') {
    const previousMonthLastDay = new Date(year, month - 1, 0).getDate();
    const currentMonthLastDay = new Date(year, month, 0).getDate();
    return {
      startDate: formatLocalDate(new Date(year, month - 2, previousMonthLastDay)),
      endDate: formatLocalDate(new Date(year, month - 1, currentMonthLastDay - 1)),
    };
  }

  const safeStartDay = Math.min(31, Math.max(1, Math.trunc(startDay) || 1));
  const previousMonthLastDay = new Date(year, month - 1, 0).getDate();
  const currentMonthLastDay = new Date(year, month, 0).getDate();
  const startDate =
    safeStartDay === 1
      ? new Date(year, month - 1, 1)
      : new Date(year, month - 2, Math.min(safeStartDay, previousMonthLastDay));
  const endDay =
    safeStartDay === 1 ? currentMonthLastDay : Math.min(safeStartDay - 1, currentMonthLastDay);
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
