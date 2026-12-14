'use client';

import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  PieChart,
  Plus,
  RefreshCw,
  Settings2,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import {
  formatCompactIDR,
  exportTransactionsToCsv,
  formatDateIndo,
  formatMonthLabel,
  formatRupiah,
  getCurrentMonthYear,
  getDaysInMonth,
  getTodayDate,
  shiftMonthYear,
} from '@/lib/format';
import { renderCategoryIcon } from '@/lib/categoryIcons';
import { AnimatedNumber } from './AnimatedNumber';
import { getUserStorageItem, getUserStorageKey } from '@/lib/userStorage';
import { FEATURE_NAV_ITEMS, type MobileMenuId } from '@/lib/navigation';
import {
  type BudgetIncomeSource,
  type BudgetRolloverAction,
  type BudgetCycleRange,
  type BudgetCycleStartDay,
  getBudgetBaseBudget,
  getBudgetCycleIncome,
  getBudgetCycleRange,
  getBudgetIncomeForSource,
  getBudgetTotalWithRollover,
  getCurrentBudgetCycleMonth,
  getEligibleBudgetExpenseUsed,
  getEndOfMonthSalaryIncome,
  getNetBudgetUsed,
  isAccountIncludedInBudget,
  isTransferTransaction,
  parseManualBudgetOverrides,
  shiftMonth,
} from '@/lib/transactionUtils';
import type { Account, Budget, BudgetPillar, Category, NavTab, SavingsGoal, Transaction } from '@/types/finance';

interface DashboardViewProps {
  userId: string;
  userEmail: string;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  savingsGoals: SavingsGoal[];
  cycleStartDay: BudgetCycleStartDay;
  onAddTransaction: (presetDate?: string) => void;
  onNavigate: (tab: NavTab) => void;
  mobileGridMenus: MobileMenuId[];
  onOpenMobileMenuSettings: () => void;
  onToast: (type: 'success' | 'error', text: string) => void;
  onRefresh: () => Promise<void>;
  isRefreshing: boolean;
}

type StaggerStyle = CSSProperties & { '--stagger-index': number };

const NEEDS_KEYWORDS = [
  'makan',
  'minum',
  'transport',
  'tagihan',
  'utilitas',
  'listrik',
  'air',
  'internet',
  'pulsa',
  'kesehatan',
  'obat',
  'rumah',
  'sewa',
  'kos',
  'pendidikan',
  'edukasi',
  'sekolah',
  'belanja harian',
  'sembako',
  'dapur',
  'bensin',
];
const NEEDS_ICONS = new Set([
  'utensils',
  'car',
  'zap',
  'heart',
  'home',
  'graduation-cap',
  'smartphone',
]);
const PILLAR_LABELS: Record<BudgetPillar, string> = {
  needs: 'KEBUTUHAN',
  wants: 'KEINGINAN',
  savings: 'TABUNGAN',
};
const PILLAR_BADGE_LABELS: Record<BudgetPillar, string> = {
  needs: 'Kebutuhan',
  wants: 'Keinginan',
  savings: 'Tabungan',
};
const DEFAULT_PILLAR_RATIOS: Record<BudgetPillar, number> = {
  needs: 0.5,
  wants: 0.3,
  savings: 0.2,
};
const TRANSACTION_TYPE_META: Record<
  Transaction['type'],
  { label: string; color: string; icon: typeof ArrowDownLeft }
> = {
  income: { label: 'Pemasukan', color: 'text-emerald-700', icon: ArrowDownLeft },
  expense: { label: 'Pengeluaran', color: 'text-rose-700', icon: ArrowUpRight },
  transfer: { label: 'Pindah Pos', color: 'text-blue-700', icon: ArrowLeftRight },
};

function classifyHouseholdBucket(category?: Category): BudgetPillar {
  if (category?.pillar) return category.pillar;
  if (!category) return 'wants';
  const lowerName = category.name.toLowerCase();
  if (NEEDS_KEYWORDS.some((keyword) => lowerName.includes(keyword))) return 'needs';
  if (category.icon && NEEDS_ICONS.has(category.icon)) return 'needs';
  return 'wants';
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 11) return 'Selamat Pagi';
  if (hour < 15) return 'Selamat Siang';
  if (hour < 18) return 'Selamat Sore';
  return 'Selamat Malam';
}

function getPillarStatus(pillar: BudgetPillar, percent: number): string {
  if (pillar === 'savings') {
    if (percent >= 100) return 'target tercapai!';
    if (percent > 0) return 'on progress';
    return 'belum nabung nih?';
  }
  if (percent >= 100) return 'mulai boros';
  if (percent >= 75) return 'hampir melebihi';
  return 'aman terkendali';
}

function getPillarProgressColor(pillar: BudgetPillar, percent: number): string {
  if (pillar === 'savings') return percent >= 100 ? 'bg-emerald-500' : 'bg-blue-500';
  if (percent >= 100) return 'bg-rose-500';
  if (percent >= 75) return 'bg-amber-500';
  return 'bg-emerald-500';
}

function formatShortDate(dateValue: string): string {
  const [year, month, day] = dateValue.slice(0, 10).split('-').map(Number);
  if (!year || !month || !day) return dateValue;
  return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short' }).format(
    new Date(year, month - 1, day)
  );
}

function formatLongDate(dateValue: string): string {
  const [year, month, day] = dateValue.slice(0, 10).split('-').map(Number);
  if (!year || !month || !day) return dateValue;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(new Date(year, month - 1, day));
}

function formatCycleRangeLabel(range: BudgetCycleRange): string {
  const start = new Date(`${range.startDate}T00:00:00`);
  const end = new Date(`${range.endDate}T00:00:00`);
  const startLabel = new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
  }).format(start);
  const endLabel = new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(end);
  return `${startLabel} – ${endLabel}`;
}

export function DashboardView({
  userId,
  userEmail,
  accounts,
  categories,
  transactions,
  budgets,
  savingsGoals,
  cycleStartDay,
  onAddTransaction,
  onNavigate,
  mobileGridMenus,
  onOpenMobileMenuSettings,
  onToast,
  onRefresh,
  isRefreshing,
}: DashboardViewProps) {
  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonthYear());
  const [budgetIncomeSource, setBudgetIncomeSource] = useState<BudgetIncomeSource>('current');
  const [manualBudgetOverrides, setManualBudgetOverrides] = useState<Record<string, number>>({});
  const [rolloverAction, setRolloverAction] = useState<BudgetRolloverAction>(null);
  const [hideBalances, setHideBalances] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  useEffect(() => {
    const readCycleSettings = () => {
      try {
        const savedIncomeSource = getUserStorageItem('budget_income_source', userId);
        if (
          savedIncomeSource !== null &&
          savedIncomeSource !== 'current' &&
          savedIncomeSource !== 'previous' &&
          savedIncomeSource !== 'end_of_month_salary'
        ) {
          throw new Error('Sumber pemasukan anggaran tersimpan tidak valid.');
        }

        const incomeSource = (savedIncomeSource ?? 'current') as BudgetIncomeSource;
        setBudgetIncomeSource(incomeSource);
      } catch (error: unknown) {
        const message =
          error instanceof Error ? error.message : 'Gagal membaca pengaturan siklus anggaran.';
        onToast('error', message);
      }
    };
    const handleStorage = (event: StorageEvent) => {
      if (
        event.key === null ||
        event.key === getUserStorageKey('budget_income_source', userId)
      ) {
        readCycleSettings();
      }
    };

    readCycleSettings();
    window.addEventListener('storage', handleStorage);
    window.addEventListener('budget-cycle-settings-changed', readCycleSettings);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('budget-cycle-settings-changed', readCycleSettings);
    };
  }, [onToast, userId]);

  const todayStr = getTodayDate();
  const currentMonth = getCurrentMonthYear();
  const daysInSelectedMonth = getDaysInMonth(selectedMonth);
  const today = new Date();
  const activeCycleMonth = getCurrentBudgetCycleMonth(cycleStartDay, today);
  const manualBudgetStorageKey = `monthly-budget-overrides:${userId}`;
  const rolloverStorageKey = `budget_rollover_action_${activeCycleMonth}`;
  useEffect(() => {
    const readBudgetSettings = () => {
      try {
        const saved = window.localStorage.getItem(manualBudgetStorageKey);
        setManualBudgetOverrides(parseManualBudgetOverrides(saved));
      } catch (error: unknown) {
        const message =
          error instanceof Error ? error.message : 'Gagal membaca budget manual tersimpan.';
        onToast('error', message);
        setManualBudgetOverrides({});
      }

      try {
        const saved = getUserStorageItem(rolloverStorageKey, userId);
        if (saved !== null && saved !== 'rollover' && saved !== 'saved' && saved !== 'ignored') {
          throw new Error('Pilihan sisa budget siklus lalu tersimpan tidak valid.');
        }
        setRolloverAction((saved as BudgetRolloverAction | null) ?? null);
      } catch (error: unknown) {
        const message =
          error instanceof Error ? error.message : 'Gagal membaca alokasi sisa budget.';
        onToast('error', message);
        setRolloverAction(null);
      }
    };
    const handleStorage = (event: StorageEvent) => {
      if (
        event.key === null ||
        event.key === manualBudgetStorageKey ||
        event.key === getUserStorageKey(rolloverStorageKey, userId)
      ) {
        readBudgetSettings();
      }
    };

    readBudgetSettings();
    window.addEventListener('storage', handleStorage);
    window.addEventListener('budget-cycle-settings-changed', readBudgetSettings);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('budget-cycle-settings-changed', readBudgetSettings);
    };
  }, [activeCycleMonth, manualBudgetStorageKey, onToast, rolloverStorageKey, userId]);
  const cycleRange = useMemo(
    () => getBudgetCycleRange(activeCycleMonth, cycleStartDay),
    [activeCycleMonth, cycleStartDay]
  );
  const cycleRangeLabel = formatCycleRangeLabel(cycleRange);
  const periodStart = new Date(`${cycleRange.startDate}T00:00:00`);
  const periodEnd = new Date(`${cycleRange.endDate}T00:00:00`);
  const todayStart = new Date(`${todayStr}T00:00:00`);
  const dayInPeriod = Math.floor((todayStart.getTime() - periodStart.getTime()) / 86400000) + 1;
  const daysInPeriod = Math.round((periodEnd.getTime() - periodStart.getTime()) / 86400000) + 1;
  const displayName = userEmail ? userEmail.split('@')[0] : 'Pengguna';
  const maskedMoney = (amount: number) => (hideBalances ? 'Rp •••••••' : formatRupiah(amount));

  const totalWalletBalance = useMemo(
    () => accounts.reduce((sum, account) => sum + Number(account.balance ?? 0), 0),
    [accounts]
  );
  const totalSavingsCurrent = useMemo(
    () => savingsGoals.reduce((sum, goal) => sum + Number(goal.current_amount ?? 0), 0),
    [savingsGoals]
  );
  const categoryById = useMemo(
    () => new Map(categories.map((category) => [category.id, category])),
    [categories]
  );
  const accountById = useMemo(
    () => new Map(accounts.map((account) => [account.id, account])),
    [accounts]
  );
  const monthTransactions = useMemo(
    () => transactions.filter((transaction) => transaction.date.startsWith(selectedMonth)),
    [transactions, selectedMonth]
  );
  const cycleTransactions = useMemo(
    () =>
      transactions.filter((transaction) => {
        const transactionDate = transaction.date.slice(0, 10);
        return transactionDate >= cycleRange.startDate && transactionDate <= cycleRange.endDate;
      }),
    [transactions, cycleRange]
  );
  const previousMonth = shiftMonth(activeCycleMonth, -1);
  const previousCycleRange = useMemo(
    () => getBudgetCycleRange(previousMonth, cycleStartDay),
    [cycleStartDay, previousMonth]
  );
  const cycleBeforePreviousRange = useMemo(
    () => getBudgetCycleRange(shiftMonth(activeCycleMonth, -2), cycleStartDay),
    [activeCycleMonth, cycleStartDay]
  );
  const previousCycleTransactions = useMemo(
    () =>
      transactions.filter((transaction) => {
        const transactionDate = transaction.date.slice(0, 10);
        return (
          transactionDate >= previousCycleRange.startDate &&
          transactionDate <= previousCycleRange.endDate
        );
      }),
    [previousCycleRange, transactions]
  );
  const currentCycleIncome = useMemo(
    () => getBudgetCycleIncome(transactions, cycleRange, accounts),
    [accounts, cycleRange, transactions]
  );
  const previousCycleIncome = useMemo(
    () => getBudgetCycleIncome(transactions, previousCycleRange, accounts),
    [accounts, previousCycleRange, transactions]
  );
  const cycleBeforePreviousIncome = useMemo(
    () => getBudgetCycleIncome(transactions, cycleBeforePreviousRange, accounts),
    [accounts, cycleBeforePreviousRange, transactions]
  );
  const endOfMonthSalaryIncome = useMemo(
    () => getEndOfMonthSalaryIncome(transactions, activeCycleMonth, accounts),
    [accounts, activeCycleMonth, transactions]
  );
  const previousEndOfMonthSalaryIncome = useMemo(
    () => getEndOfMonthSalaryIncome(transactions, previousMonth, accounts),
    [accounts, previousMonth, transactions]
  );
  const monthBudgets = useMemo(
    () => budgets.filter((budget) => budget.month === activeCycleMonth),
    [budgets, activeCycleMonth]
  );

  const monthlyMetrics = useMemo(() => {
    let income = 0;
    let expense = 0;
    let needsExpense = 0;
    let wantsExpense = 0;
    let savingsActual = 0;

    for (const transaction of cycleTransactions) {
      const amount = Number(transaction.amount);
      if (isTransferTransaction(transaction)) {
        const isDailyToNonDailyTransfer =
          transaction.type === 'transfer' &&
          isAccountIncludedInBudget(accountById.get(transaction.account_id)) &&
          !isAccountIncludedInBudget(
            transaction.to_account_id
              ? accountById.get(transaction.to_account_id)
              : undefined
          );
        if (
          transaction.type === 'transfer' &&
          !isDailyToNonDailyTransfer &&
          /^(tabungan:|setoran tabungan:)/i.test(transaction.note?.trim() ?? '')
        ) {
          savingsActual += amount;
        }
        continue;
      }
      if (transaction.type === 'income') {
        income += amount;
        continue;
      }
      if (transaction.type !== 'expense') continue;

      expense += amount;
      const category = transaction.category_id
        ? categoryById.get(transaction.category_id)
        : undefined;
      if (
        !transaction.category_id &&
        /tabungan|saving/i.test(transaction.note ?? '')
      ) {
        savingsActual += amount;
      } else {
        const pillar = classifyHouseholdBucket(category);
        if (pillar === 'needs') needsExpense += amount;
        else if (pillar === 'savings') savingsActual += amount;
        else wantsExpense += amount;
      }
    }

    return { income, expense, needsExpense, wantsExpense, savingsActual };
  }, [cycleTransactions, categoryById, accountById]);

  const automaticBudgetIncome = getBudgetIncomeForSource(
    budgetIncomeSource,
    currentCycleIncome,
    previousCycleIncome,
    endOfMonthSalaryIncome
  );
  const previousAutomaticBudgetIncome = getBudgetIncomeForSource(
    budgetIncomeSource,
    previousCycleIncome,
    cycleBeforePreviousIncome,
    previousEndOfMonthSalaryIncome
  );
  const previousCycleUsed = useMemo(
    () => getEligibleBudgetExpenseUsed(previousCycleTransactions, accounts),
    [accounts, previousCycleTransactions]
  );
  const baseBudget = getBudgetBaseBudget(
    activeCycleMonth,
    automaticBudgetIncome,
    manualBudgetOverrides
  );
  const previousBudget = getBudgetBaseBudget(
    previousMonth,
    previousAutomaticBudgetIncome,
    manualBudgetOverrides
  );
  const monthlyBudget = getBudgetTotalWithRollover(
    baseBudget,
    previousBudget,
    previousCycleUsed,
    rolloverAction === 'rollover'
  );
  const dailyBudgetUsed = getNetBudgetUsed(cycleTransactions, accounts);
  const budgetRemaining = monthlyBudget - dailyBudgetUsed;
  const budgetUsePercent =
    monthlyBudget > 0
      ? Math.max(0, (dailyBudgetUsed / monthlyBudget) * 100)
      : dailyBudgetUsed > 0
        ? 100
        : 0;
  const budgetProgressColor =
    budgetUsePercent >= 100
      ? 'bg-rose-500'
      : budgetUsePercent >= 75
        ? 'bg-amber-400'
        : 'bg-emerald-400';

  const pillarProgress = useMemo(() => {
    const allocated: Record<BudgetPillar, number> = { needs: 0, wants: 0, savings: 0 };
    for (const budget of monthBudgets) {
      const pillar = classifyHouseholdBucket(categoryById.get(budget.category_id));
      allocated[pillar] += Number(budget.amount ?? 0);
    }

    const targets = {
      needs:
        allocated.needs > 0
          ? allocated.needs
          : automaticBudgetIncome * DEFAULT_PILLAR_RATIOS.needs,
      wants:
        allocated.wants > 0
          ? allocated.wants
          : automaticBudgetIncome * DEFAULT_PILLAR_RATIOS.wants,
      savings:
        allocated.savings > 0
          ? allocated.savings
          : automaticBudgetIncome * DEFAULT_PILLAR_RATIOS.savings,
    };
    const actuals = {
      needs: monthlyMetrics.needsExpense,
      wants: monthlyMetrics.wantsExpense,
      savings: monthlyMetrics.savingsActual,
    };

    return (['needs', 'wants', 'savings'] as const).map((pillar) => {
      const percent =
        targets[pillar] > 0
          ? (actuals[pillar] / targets[pillar]) * 100
          : actuals[pillar] > 0
            ? 100
            : 0;
      return {
        id: pillar,
        label: PILLAR_LABELS[pillar],
        actual: actuals[pillar],
        target: targets[pillar],
        percent,
        status: getPillarStatus(pillar, percent),
        progressColor: getPillarProgressColor(pillar, percent),
      };
    });
  }, [monthBudgets, categoryById, monthlyMetrics, automaticBudgetIncome]);

  const averageMonthlyNeedsExpense = useMemo(() => {
    const totalsByMonth = new Map<string, number>();
    for (const transaction of transactions) {
      if (transaction.type !== 'expense' || isTransferTransaction(transaction)) continue;
      const category = transaction.category_id
        ? categoryById.get(transaction.category_id)
        : undefined;
      if (classifyHouseholdBucket(category) !== 'needs') continue;
      const month = transaction.date.slice(0, 7);
      totalsByMonth.set(
        month,
        (totalsByMonth.get(month) ?? 0) + Number(transaction.amount)
      );
    }
    const positiveMonthlyTotals = Array.from(totalsByMonth.values()).filter((amount) => amount > 0);
    if (positiveMonthlyTotals.length === 0) return 0;
    return positiveMonthlyTotals.reduce((sum, amount) => sum + amount, 0) / positiveMonthlyTotals.length;
  }, [transactions, categoryById]);

  const runwayExpenseBase =
    monthlyMetrics.needsExpense > 0
      ? monthlyMetrics.needsExpense
      : averageMonthlyNeedsExpense;
  const emergencyRunway =
    runwayExpenseBase > 0 ? totalWalletBalance / runwayExpenseBase : 0;
  const emergencyRunwayColor =
    emergencyRunway >= 3 ? 'text-emerald-700' : 'text-amber-700';
  const emergencyRunwayBadge =
    emergencyRunway >= 3
      ? 'bg-emerald-50 text-emerald-700'
      : 'bg-amber-50 text-amber-700';

  const topExpenseCategories = useMemo(() => {
    const totals = new Map<string, number>();
    for (const transaction of cycleTransactions) {
      if (transaction.type !== 'expense' || isTransferTransaction(transaction)) continue;
      const key = transaction.category_id ?? '__uncategorized__';
      totals.set(key, (totals.get(key) ?? 0) + Number(transaction.amount));
    }

    return Array.from(totals.entries())
      .map(([categoryId, amount]) => {
        const category = categoryId === '__uncategorized__' ? undefined : categoryById.get(categoryId);
        const pillar = classifyHouseholdBucket(category);
        return {
          id: categoryId,
          name: category?.name ?? 'Tanpa Kategori',
          pillar,
          amount,
          percent: monthlyMetrics.expense > 0 ? (amount / monthlyMetrics.expense) * 100 : 0,
        };
      })
      .sort((first, second) => second.amount - first.amount)
      .slice(0, 5);
  }, [cycleTransactions, categoryById, monthlyMetrics.expense]);

  const recentTransactions = useMemo(
    () =>
      [...transactions]
        .sort((first, second) => {
          const dateOrder = second.date.localeCompare(first.date);
          return dateOrder || (second.created_at ?? '').localeCompare(first.created_at ?? '');
        })
        .slice(0, 5),
    [transactions]
  );

  const dailyTotals = useMemo(() => {
    const totals = new Map<string, { income: number; expense: number; count: number }>();
    for (const transaction of transactions) {
      const date = transaction.date.slice(0, 10);
      const dayTotals = totals.get(date) ?? { income: 0, expense: 0, count: 0 };
      dayTotals.count += 1;
      if (
        !isTransferTransaction(transaction) &&
        (transaction.type === 'income' || transaction.type === 'expense')
      ) {
        dayTotals[transaction.type] += Number(transaction.amount);
      }
      totals.set(date, dayTotals);
    }
    return totals;
  }, [transactions]);

  const calendarDays = useMemo(() => {
    const [year, month] = selectedMonth.split('-').map(Number);
    const firstWeekday = (new Date(year, month - 1, 1).getDay() + 6) % 7;
    const cellCount = Math.ceil((firstWeekday + daysInSelectedMonth) / 7) * 7;
    return Array.from({ length: cellCount }, (_, index) => {
      const date = new Date(year, month - 1, index - firstWeekday + 1);
      const dateYear = date.getFullYear();
      const dateMonth = String(date.getMonth() + 1).padStart(2, '0');
      const dateDay = String(date.getDate()).padStart(2, '0');
      return {
        date: `${dateYear}-${dateMonth}-${dateDay}`,
        day: date.getDate(),
        inSelectedMonth: date.getMonth() === month - 1,
      };
    });
  }, [selectedMonth, daysInSelectedMonth]);
  const activeTransactionDays = useMemo(
    () =>
      Array.from(dailyTotals.entries()).filter(
        ([date, totals]) => date.startsWith(selectedMonth) && totals.count > 0
      ).length,
    [dailyTotals, selectedMonth]
  );

  const selectedDateTransactions = useMemo(
    () =>
      selectedDate
        ? transactions
            .filter((transaction) => transaction.date.startsWith(selectedDate))
            .sort((first, second) => {
              const dateOrder = second.date.localeCompare(first.date);
              return dateOrder || (second.created_at ?? '').localeCompare(first.created_at ?? '');
            })
        : [],
    [selectedDate, transactions]
  );
  const selectedDateTotals = useMemo(
    () =>
      selectedDateTransactions.reduce(
        (totals, transaction) => {
          if (!isTransferTransaction(transaction)) {
            if (transaction.type === 'income') totals.income += Number(transaction.amount);
            if (transaction.type === 'expense') totals.expense += Number(transaction.amount);
          }
          return totals;
        },
        { income: 0, expense: 0 }
      ),
    [selectedDateTransactions]
  );
  const describeTransaction = (transaction: Transaction) => {
    const isTransfer = isTransferTransaction(transaction);
    const accountName = accountById.get(transaction.account_id)?.name ?? 'Dompet';
    const destinationAccountName = transaction.to_account_id
      ? accountById.get(transaction.to_account_id)?.name
      : undefined;
    const categoryName = transaction.category_id
      ? categoryById.get(transaction.category_id)?.name
      : undefined;
    const accountDescription =
      isTransfer && destinationAccountName
        ? `${accountName} → ${destinationAccountName}`
        : accountName;
    const categoryDescription = categoryName ?? (isTransfer ? 'Pindah Pos' : 'Tanpa kategori');

    return {
      note:
        isTransfer &&
        (!transaction.note?.trim() || transaction.note.trim().toLowerCase().startsWith('[transfer'))
          ? 'Pindah Pos'
          : transaction.note?.trim() || categoryDescription,
      accountDescription,
      categoryDescription,
    };
  };
  const handleAddTransactionForSelectedDate = () => {
    if (!selectedDate) return;
    const dateToUse = selectedDate;
    setSelectedDate(null);
    onAddTransaction(dateToUse);
  };

  const handleExportCsv = () => {
    if (monthTransactions.length === 0) {
      onToast('error', `Tidak ada transaksi pada bulan ${formatMonthLabel(selectedMonth)} untuk diekspor.`);
      return;
    }
    exportTransactionsToCsv(monthTransactions, accounts, categories, selectedMonth);
    onToast('success', `CSV transaksi bulan ${formatMonthLabel(selectedMonth)} berhasil diunduh.`);
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">
            {getGreeting()}, {displayName}!
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Semangat mengatur keuanganmu hari ini ya!
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            aria-label="Segarkan data"
            title="Segarkan data"
            onClick={() => void onRefresh()}
            disabled={isRefreshing}
            className="inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white p-2.5 text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <Download className="h-4 w-4 text-emerald-600" />
            Ekspor CSV
          </button>
          <button
            type="button"
            onClick={() => onAddTransaction()}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" />
            Catat Transaksi
          </button>
        </div>
      </header>

      <section
        className="animate-stagger overflow-hidden rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-800 to-emerald-950 p-5 text-white shadow-lg sm:p-6"
        style={{ '--stagger-index': 0 } as StaggerStyle}
      >
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-300">
              <Wallet className="h-4 w-4" />
              <span>SEKILAS HARI INI · {formatDateIndo(todayStr)}</span>
            </div>
            <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-300">
              Total Saldo Dompet
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-3">
              <p className="whitespace-nowrap text-2xl font-extrabold tabular-nums tracking-tight sm:text-4xl">
                {hideBalances ? (
                  maskedMoney(totalWalletBalance)
                ) : (
                  <AnimatedNumber
                    value={totalWalletBalance}
                    className="text-2xl font-extrabold tracking-tight sm:text-4xl"
                  />
                )}
              </p>
              <button
                type="button"
                aria-label={hideBalances ? 'Tampilkan nominal' : 'Sembunyikan nominal'}
                title={hideBalances ? 'Tampilkan nominal' : 'Sembunyikan nominal'}
                onClick={() => setHideBalances((hidden) => !hidden)}
                className="rounded-lg bg-white/10 p-2 text-slate-200 transition hover:bg-white/20"
              >
                {hideBalances ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            <div className="mt-4 max-w-2xl">
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="font-medium text-slate-300">
                  Penggunaan budget siklus ini
                </span>
                <span className="font-bold text-white">{budgetUsePercent.toFixed(0)}%</span>
              </div>
              <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-white/15">
                <div
                  className={`h-full rounded-full transition-all duration-500 ease-out ${budgetProgressColor}`}
                  style={{ width: `${Math.min(100, budgetUsePercent)}%` }}
                />
              </div>
              <p className="mt-2 text-xs text-slate-300">
                Tabungan Terkumpul: {maskedMoney(totalSavingsCurrent)}
                <span className="text-slate-400"> · dana terkunci</span>
              </p>
            </div>
          </div>

          <div className="grid shrink-0 grid-cols-2 gap-3 lg:w-[360px]">
            <div className="min-w-0 rounded-xl border border-emerald-300/20 bg-emerald-300/10 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-200">
                  Pemasukan
                </span>
                <TrendingUp className="h-4 w-4 text-emerald-300" />
              </div>
              <p className="mt-2 whitespace-nowrap text-sm font-extrabold tabular-nums text-emerald-300 sm:text-base">
                {hideBalances ? (
                  maskedMoney(monthlyMetrics.income)
                ) : (
                  <AnimatedNumber
                    value={monthlyMetrics.income}
                    className="text-sm font-extrabold text-emerald-300 sm:text-base"
                  />
                )}
              </p>
              <p className="mt-1 text-[11px] text-slate-400">{cycleRangeLabel}</p>
            </div>
            <div className="min-w-0 rounded-xl border border-rose-300/20 bg-rose-300/10 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-rose-200">
                  Pengeluaran
                </span>
                <TrendingDown className="h-4 w-4 text-rose-300" />
              </div>
              <p className="mt-2 whitespace-nowrap text-sm font-extrabold tabular-nums text-rose-300 sm:text-base">
                {hideBalances ? (
                  maskedMoney(monthlyMetrics.expense)
                ) : (
                  <AnimatedNumber
                    value={monthlyMetrics.expense}
                    className="text-sm font-extrabold text-rose-300 sm:text-base"
                  />
                )}
              </p>
              <p className="mt-1 text-[11px] text-slate-400">{cycleRangeLabel}</p>
            </div>
          </div>
        </div>
      </section>

      <section
        className="animate-stagger mt-4 rounded-2xl border border-slate-700/70 bg-slate-800/90 p-4 shadow-lg md:hidden"
        style={{ '--stagger-index': 1 } as StaggerStyle}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-slate-50">Menu Utama</h2>
          <button
            type="button"
            onClick={onOpenMobileMenuSettings}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.06] hover:text-slate-50"
          >
            <Settings2 className="h-3.5 w-3.5" />
            Atur
          </button>
        </div>
        <div className="grid grid-cols-4 gap-3">
          {FEATURE_NAV_ITEMS.filter((item) => mobileGridMenus.includes(item.id)).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className="btn-spring flex min-w-0 flex-col items-center gap-1.5 rounded-xl p-2 text-center transition hover:bg-white/[0.05]"
              >
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-slate-600/70 bg-slate-900/70 text-emerald-300">
                  <Icon className="h-5 w-5" />
                </span>
                <span className="max-w-full text-[10px] font-medium leading-tight text-slate-300">
                  {item.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section
        className="animate-stagger rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
        style={{ '--stagger-index': 2 } as StaggerStyle}
      >
        <div className="grid gap-5 md:grid-cols-[145px_minmax(0,1fr)] md:gap-6">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4 md:flex-col md:items-start md:justify-center md:border-b-0 md:border-r md:pb-0 md:pr-5">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                HARI KE-
              </p>
              <p className="mt-1 text-3xl font-extrabold text-slate-900">
                {dayInPeriod}
                <span className="text-base font-semibold text-slate-400">
                  {' '}/ {daysInPeriod}
                </span>
              </p>
            </div>
          </div>

          <div className="min-w-0">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-800">Progres Pengeluaran</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Batas pilar dan realisasi · {cycleRangeLabel}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('budgets')}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
              >
                Atur Anggaran
              </button>
            </div>

            <div className="space-y-4">
              {pillarProgress.map((pillar) => (
                <div key={pillar.id} className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
                    <span className="font-bold tracking-wide text-slate-700">{pillar.label}</span>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-800">
                        {pillar.percent.toFixed(0)}%
                      </span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                        {pillar.status}
                      </span>
                    </div>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ease-out ${pillar.progressColor}`}
                      style={{ width: `${Math.min(100, Math.max(0, pillar.percent))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <article
          className="animate-stagger rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
          style={{ '--stagger-index': 3 } as StaggerStyle}
        >
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
            <PieChart className="h-4 w-4 text-amber-500" />
            Realisasi Anggaran
          </div>
          <p className="mt-3 text-3xl font-extrabold text-slate-900">
            {budgetUsePercent.toFixed(0)}%
            <span className="ml-2 text-sm font-semibold text-slate-500">terpakai</span>
          </p>
          <p className="mt-2 text-sm font-semibold text-slate-700">
            Terpakai bersih {formatRupiah(dailyBudgetUsed)} dari {formatRupiah(monthlyBudget)}
          </p>
          <p className={`mt-1 text-xs font-semibold ${budgetRemaining < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
            Sisa {formatRupiah(budgetRemaining)}
          </p>
          <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full transition-all duration-500 ease-out ${budgetProgressColor}`}
              style={{ width: `${Math.min(100, budgetUsePercent)}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-slate-500">{cycleRangeLabel}</p>
        </article>

        <article
          className="animate-stagger rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
          style={{ '--stagger-index': 4 } as StaggerStyle}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              Runway Dana Darurat
            </div>
            <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${emergencyRunwayBadge}`}>
              {emergencyRunway >= 3 ? 'AMAN' : 'PERLU DIPANTAU'}
            </span>
          </div>
          <p className={`mt-3 text-3xl font-extrabold ${emergencyRunwayColor}`}>
            {emergencyRunway.toFixed(1)}
            <span className="ml-2 text-sm font-semibold text-slate-500">Bulan</span>
          </p>
          <p className="mt-2 text-xs text-slate-500">
            Berdasarkan saldo dompet dan{' '}
            {monthlyMetrics.needsExpense > 0 ? 'pengeluaran kebutuhan siklus ini' : 'rata-rata pengeluaran kebutuhan'}.
          </p>
        </article>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-800">Pengeluaran Terbesar</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {cycleRangeLabel}
              </p>
            </div>
          </div>
          {topExpenseCategories.length === 0 ? (
            <p className="mt-6 rounded-xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
              Belum ada pengeluaran bulan ini
            </p>
          ) : (
            <div className="mt-4 space-y-4">
              {topExpenseCategories.map((item) => {
                const pillarBadgeClass =
                  item.pillar === 'needs'
                    ? 'bg-blue-50 text-blue-700'
                    : item.pillar === 'savings'
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-violet-50 text-violet-700';
                return (
                  <div key={item.id}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="truncate text-sm font-semibold text-slate-800">{item.name}</h3>
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${pillarBadgeClass}`}>
                            {PILLAR_BADGE_LABELS[item.pillar]}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-500">{item.percent.toFixed(0)}% dari total pengeluaran</p>
                      </div>
                      <p className="shrink-0 whitespace-nowrap text-sm font-bold tabular-nums text-slate-800">{formatRupiah(item.amount)}</p>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-rose-400"
                        style={{ width: `${Math.min(100, item.percent)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-800">Transaksi Terbaru</h2>
              <p className="mt-0.5 text-xs text-slate-500">Aktivitas terakhir di semua dompet</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('transactions')}
              className="shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
            >
              Lihat Semua
            </button>
          </div>
          {recentTransactions.length === 0 ? (
            <p className="mt-6 rounded-xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
              Belum ada transaksi.
            </p>
          ) : (
            <div className="mt-3 divide-y divide-slate-100">
              {recentTransactions.map((transaction) => {
                const isTransfer = isTransferTransaction(transaction);
                const typeMeta = isTransfer
                  ? TRANSACTION_TYPE_META.transfer
                  : TRANSACTION_TYPE_META[transaction.type];
                const TypeIcon = typeMeta.icon;
                const details = describeTransaction(transaction);
                const amountPrefix =
                  isTransfer
                    ? ''
                    : transaction.type === 'income'
                      ? '+'
                      : transaction.type === 'expense'
                        ? '−'
                        : '';
                return (
                  <div key={transaction.id} className="flex items-center gap-3 py-3">
                    <div className={`shrink-0 rounded-lg bg-slate-50 p-2 ${typeMeta.color}`}>
                      <TypeIcon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-800">{details.note}</p>
                      <p className="flex min-w-0 items-center gap-1 truncate text-[11px] text-slate-500">
                        {renderCategoryIcon(
                          transaction.category_id
                            ? categoryById.get(transaction.category_id)?.icon
                            : null,
                          details.categoryDescription,
                          'h-3.5 w-3.5 shrink-0'
                        )}
                        <span className="truncate">
                          {details.accountDescription} • {details.categoryDescription}
                        </span>
                      </p>
                      <p className="mt-0.5 text-[10px] text-slate-400">{formatShortDate(transaction.date)}</p>
                    </div>
                    <p className={`shrink-0 whitespace-nowrap text-right text-xs font-bold tabular-nums sm:text-sm ${typeMeta.color}`}>
                      {amountPrefix}{formatRupiah(Number(transaction.amount))}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </article>
      </section>

      <section className="rounded-2xl border border-slate-700/70 bg-slate-800/90 p-5 shadow-lg sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Kalender Arus Kas Harian
              </p>
              <h2 className="text-lg font-bold text-slate-50">{formatMonthLabel(selectedMonth)}</h2>
            </div>
            <div className="inline-flex items-center rounded-xl border border-white/[0.08] bg-slate-900/70 p-0.5">
              <button
                type="button"
                aria-label="Bulan sebelumnya"
                onClick={() => setSelectedMonth((month) => shiftMonthYear(month, -1))}
                className="rounded-lg p-2 text-slate-300 transition hover:bg-white/[0.06] hover:text-slate-50"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setSelectedMonth(currentMonth)}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.06] hover:text-slate-50"
              >
                Hari Ini
              </button>
              <button
                type="button"
                aria-label="Bulan berikutnya"
                onClick={() => setSelectedMonth((month) => shiftMonthYear(month, 1))}
                className="rounded-lg p-2 text-slate-300 transition hover:bg-white/[0.06] hover:text-slate-50"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
            <span className="inline-flex items-center gap-2 text-slate-300">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              Pemasukan
            </span>
            <span className="inline-flex items-center gap-2 text-slate-300">
              <span className="h-2 w-2 rounded-full bg-rose-400" />
              Pengeluaran
            </span>
            <span className="rounded-full border border-white/[0.08] bg-slate-900/60 px-2.5 py-1 font-medium text-slate-400">
              {activeTransactionDays} hari aktif
            </span>
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-slate-800/45 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)]">
          <div className="grid grid-cols-7 border-b border-white/[0.06] bg-slate-800/90">
            {['SEN', 'SEL', 'RAB', 'KAM', 'JUM', 'SAB', 'MIN'].map((dayName, index) => (
              <div
                key={dayName}
                className={`px-3 py-2.5 text-center text-[11px] font-semibold uppercase tracking-wider ${
                  index >= 5 ? 'text-rose-400/80' : 'text-slate-400'
                }`}
              >
                {dayName}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7">
            {calendarDays.map((calendarDay, index) => {
              const { date, day, inSelectedMonth } = calendarDay;
              const totals = dailyTotals.get(date);
              const hasTransactions = Boolean(totals && totals.count > 0);
              const isToday = date === todayStr;
              const isLastColumn = index % 7 === 6;
              const isLastRow = index >= calendarDays.length - 7;

              return (
                <button
                  key={date}
                  type="button"
                  onClick={() => setSelectedDate(date)}
                  aria-label={`Rincian transaksi tanggal ${formatLongDate(date)}`}
                  className={`group relative flex min-h-[96px] cursor-pointer flex-col items-start p-2 text-left transition-colors hover:bg-white/[0.04] sm:min-h-[108px] ${
                    isLastColumn ? '' : 'border-r border-white/[0.06]'
                  } ${isLastRow ? '' : 'border-b border-white/[0.06]'} ${
                    inSelectedMonth ? 'bg-slate-800/20 text-slate-300' : 'bg-slate-950/35 text-slate-600'
                  }`}
                >
                  <span
                    className={`flex h-7 w-7 items-center justify-center rounded-full text-xs transition-colors ${
                      isToday
                        ? 'bg-emerald-500 font-bold text-slate-950 shadow-sm'
                        : inSelectedMonth
                          ? 'font-medium text-slate-300 group-hover:bg-white/10'
                          : 'font-medium text-slate-600 group-hover:bg-white/10'
                    }`}
                  >
                    {day}
                  </span>
                  {hasTransactions && totals && (
                    <>
                      <span className="absolute right-2 top-2 text-[10px] text-slate-400 opacity-0 transition-opacity group-hover:opacity-100">
                        {totals.count}
                      </span>
                      <div className="mt-1.5 w-full space-y-1">
                        {totals.income > 0 && (
                          <p className="w-full rounded-md border-l-2 border-emerald-400 bg-emerald-500/15 px-1 py-0.5 text-left text-[11px] font-medium tabular-nums text-emerald-300 md:truncate md:px-2">
                            <span className="whitespace-nowrap text-[9px] leading-tight md:hidden">
                              +{formatCompactIDR(totals.income)}
                            </span>
                            <span className="hidden md:inline">+{formatRupiah(totals.income)}</span>
                          </p>
                        )}
                        {totals.expense > 0 && (
                          <p className="w-full rounded-md border-l-2 border-rose-400 bg-rose-500/15 px-1 py-0.5 text-left text-[11px] font-medium tabular-nums text-rose-300 md:truncate md:px-2">
                            <span className="whitespace-nowrap text-[9px] leading-tight md:hidden">
                              -{formatCompactIDR(totals.expense)}
                            </span>
                            <span className="hidden md:inline">-{formatRupiah(totals.expense)}</span>
                          </p>
                        )}
                      </div>
                    </>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {selectedDate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="daily-transactions-title"
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-white/10 bg-slate-800 p-5 text-slate-100 shadow-2xl sm:p-6"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="daily-transactions-title" className="text-lg font-bold text-slate-50">
                  Rincian Transaksi Tanggal {formatLongDate(selectedDate)}
                </h2>
                <p className="mt-1 text-xs text-slate-400">{selectedDateTransactions.length} transaksi</p>
              </div>
              <button
                type="button"
                aria-label="Tutup rincian tanggal"
                onClick={() => setSelectedDate(null)}
                className="rounded-lg p-2 text-slate-400 transition hover:bg-white/[0.06] hover:text-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3">
                <p className="text-[11px] font-semibold text-emerald-400">Pemasukan</p>
                <p className="mt-1 text-sm font-extrabold text-emerald-300">
                  {formatRupiah(selectedDateTotals.income)}
                </p>
              </div>
              <div className="rounded-xl border border-rose-500/20 bg-rose-500/10 p-3">
                <p className="text-[11px] font-semibold text-rose-400">Pengeluaran</p>
                <p className="mt-1 text-sm font-extrabold text-rose-300">
                  {formatRupiah(selectedDateTotals.expense)}
                </p>
              </div>
            </div>

            {selectedDateTransactions.length === 0 ? (
              <p className="mt-4 rounded-xl border border-white/[0.06] bg-slate-900/60 px-4 py-8 text-center text-sm text-slate-400">
                Tidak ada transaksi yang dicatat
              </p>
            ) : (
              <div className="mt-3 divide-y divide-white/[0.06]">
                {selectedDateTransactions.map((transaction) => {
                  const isTransfer = isTransferTransaction(transaction);
                  const typeMeta = isTransfer
                    ? TRANSACTION_TYPE_META.transfer
                    : TRANSACTION_TYPE_META[transaction.type];
                  const TypeIcon = typeMeta.icon;
                  const details = describeTransaction(transaction);
                  const amountPrefix =
                    isTransfer
                      ? ''
                      : transaction.type === 'income'
                        ? '+'
                        : transaction.type === 'expense'
                          ? '−'
                          : '';
                  return (
                    <div key={transaction.id} className="flex items-start gap-3 py-3">
                      <div className="relative mt-0.5 rounded-lg border border-white/[0.08] bg-slate-900/70 p-2 text-slate-300">
                        {renderCategoryIcon(
                          transaction.category_id
                            ? categoryById.get(transaction.category_id)?.icon
                            : null,
                          details.categoryDescription,
                          'h-4 w-4'
                        )}
                        <span className={`absolute -bottom-1 -right-1 rounded-full bg-slate-700 p-1 ${typeMeta.color}`}>
                          <TypeIcon className="h-2.5 w-2.5" />
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-sm font-semibold text-slate-100">{details.note}</p>
                        <p className="mt-0.5 text-xs text-slate-300">
                          {details.accountDescription} • {details.categoryDescription}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-400">{typeMeta.label}</p>
                      </div>
                      <p className={`shrink-0 whitespace-nowrap text-right text-sm font-bold tabular-nums ${typeMeta.color}`}>
                        {amountPrefix}{formatRupiah(Number(transaction.amount))}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="mt-5 border-t border-white/[0.08] pt-4">
              <button
                type="button"
                onClick={handleAddTransactionForSelectedDate}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-emerald-700"
              >
                <Plus className="h-4 w-4" />
                Tambah Transaksi
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
