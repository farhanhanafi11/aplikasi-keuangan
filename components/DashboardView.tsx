'use client';

import { useMemo, useState, type CSSProperties } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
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
  formatCycleRangeLabel,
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
import { FEATURE_NAV_ITEMS, type MobileMenuId } from '@/lib/navigation';
import {
  classifyCategoryPillar,
  getBudgetPoolTransferAdjustment,
  getSavingsGoalDisplayNote,
  type BudgetIncomeSource,
  type BudgetRolloverAction,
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
  isSavingsContribution,
  isTransferTransaction,
  shiftMonth,
} from '@/lib/transactionUtils';
import type { Account, Budget, BudgetPillar, Category, NavTab, SavingsGoal, Transaction } from '@/types/finance';

interface DashboardViewProps {
  userEmail: string;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  savingsGoals: SavingsGoal[];
  cycleStartDay: BudgetCycleStartDay;
  budgetIncomeSource: BudgetIncomeSource;
  manualBudgetOverrides: Record<string, number>;
  budgetRolloverActions: Record<string, Exclude<BudgetRolloverAction, null>>;
  onAddTransaction: (presetDate?: string) => void;
  onNavigate: (tab: NavTab) => void;
  mobileGridMenus: MobileMenuId[];
  onOpenMobileMenuSettings: () => void;
  onToast: (type: 'success' | 'error', text: string) => void;
  onRefresh: () => Promise<void>;
  isRefreshing: boolean;
}

type StaggerStyle = CSSProperties & { '--stagger-index': number };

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
  income: { label: 'Pemasukan', color: 'text-emerald-300', icon: ArrowDownLeft },
  expense: { label: 'Pengeluaran', color: 'text-rose-300', icon: ArrowUpRight },
  transfer: { label: 'Pindah Pos', color: 'text-sky-300', icon: ArrowLeftRight },
};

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

export function DashboardView({
  userEmail,
  accounts,
  categories,
  transactions,
  budgets,
  savingsGoals,
  cycleStartDay,
  budgetIncomeSource,
  manualBudgetOverrides,
  budgetRolloverActions,
  onAddTransaction,
  onNavigate,
  mobileGridMenus,
  onOpenMobileMenuSettings,
  onToast,
  onRefresh,
  isRefreshing,
}: DashboardViewProps) {
  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonthYear());
  const [hideBalances, setHideBalances] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const todayStr = getTodayDate();
  const currentMonth = getCurrentMonthYear();
  const daysInSelectedMonth = getDaysInMonth(selectedMonth);
  const today = new Date();
  const activeCycleMonth = getCurrentBudgetCycleMonth(cycleStartDay, today);
  const rolloverAction = budgetRolloverActions[activeCycleMonth] ?? null;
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
    let consumptionExpense = 0;
    let needsExpense = 0;
    let wantsExpense = 0;
    let savingsActual = 0;

    for (const transaction of cycleTransactions) {
      const amount = Number(transaction.amount);
      const category = transaction.category_id
        ? categoryById.get(transaction.category_id)
        : undefined;
      const isSavings = isSavingsContribution(
        transaction,
        classifyCategoryPillar(category)
      );
      if (isTransferTransaction(transaction)) {
        if (isSavings) savingsActual += amount;
        continue;
      }
      if (transaction.type === 'income') {
        income += amount;
        continue;
      }
      if (transaction.type !== 'expense') continue;

      if (isSavings) {
        savingsActual += amount;
      } else {
        const pillar = classifyCategoryPillar(category);
        if (pillar === 'needs') needsExpense += amount;
        else wantsExpense += amount;
        consumptionExpense += amount;
      }
    }

    return { income, consumptionExpense, needsExpense, wantsExpense, savingsActual };
  }, [cycleTransactions, categoryById]);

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
  const budgetUsageBreakdown = useMemo(() => {
    let consumption = 0;
    let needs = 0;
    let wants = 0;
    let savingsAllocation = 0;
    const accountById = new Map(accounts.map((account) => [account.id, account]));
    for (const transaction of cycleTransactions) {
      if (
        transaction.type !== 'expense' ||
        isTransferTransaction(transaction) ||
        !isAccountIncludedInBudget(accountById.get(transaction.account_id))
      ) {
        continue;
      }

      const category = transaction.category_id
        ? categoryById.get(transaction.category_id)
        : undefined;
      if (isSavingsContribution(transaction, classifyCategoryPillar(category))) {
        savingsAllocation += Number(transaction.amount);
      } else {
        const amount = Number(transaction.amount);
        consumption += amount;
        if (classifyCategoryPillar(category) === 'needs') needs += amount;
        else wants += amount;
      }
    }

    return { consumption, needs, wants, savingsAllocation };
  }, [accounts, categoryById, cycleTransactions]);
  const netNonDailyTransferImpact =
    -getBudgetPoolTransferAdjustment(cycleTransactions, accounts);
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

  const pillarProgress = (() => {
    const allocated: Record<BudgetPillar, number> = { needs: 0, wants: 0, savings: 0 };
    for (const budget of monthBudgets) {
      const pillar = classifyCategoryPillar(categoryById.get(budget.category_id));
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
      needs: budgetUsageBreakdown.needs,
      wants: budgetUsageBreakdown.wants,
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
  })();

  const averageMonthlyNeedsExpense = useMemo(() => {
    const totalsByMonth = new Map<string, number>();
    for (const transaction of transactions) {
      if (transaction.type !== 'expense' || isTransferTransaction(transaction)) continue;
      const category = transaction.category_id
        ? categoryById.get(transaction.category_id)
        : undefined;
      if (classifyCategoryPillar(category) !== 'needs') continue;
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
    emergencyRunway >= 3 ? 'text-emerald-300' : 'text-amber-300';
  const emergencyRunwayBadge =
    emergencyRunway >= 3
      ? 'bg-emerald-500/10 text-emerald-300'
      : 'bg-amber-500/10 text-amber-300';

  const topExpenseCategories = useMemo(() => {
    const totals = new Map<string, number>();
    for (const transaction of cycleTransactions) {
      if (transaction.type !== 'expense' || isTransferTransaction(transaction)) continue;
      const category = transaction.category_id
        ? categoryById.get(transaction.category_id)
        : undefined;
      if (isSavingsContribution(transaction, classifyCategoryPillar(category))) continue;
      const key = transaction.category_id ?? '__uncategorized__';
      totals.set(key, (totals.get(key) ?? 0) + Number(transaction.amount));
    }

    return Array.from(totals.entries())
      .map(([categoryId, amount]) => {
        const category = categoryId === '__uncategorized__' ? undefined : categoryById.get(categoryId);
        const pillar = classifyCategoryPillar(category);
        return {
          id: categoryId,
          name: category?.name ?? 'Tanpa Kategori',
          pillar,
          amount,
          percent:
            monthlyMetrics.consumptionExpense > 0
              ? (amount / monthlyMetrics.consumptionExpense) * 100
              : 0,
        };
      })
      .sort((first, second) => second.amount - first.amount)
      .slice(0, 5);
  }, [cycleTransactions, categoryById, monthlyMetrics.consumptionExpense]);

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
    const transactionNote = getSavingsGoalDisplayNote(transaction.note);

    return {
      note:
        isTransfer &&
        (!transactionNote || transactionNote.toLowerCase().startsWith('[transfer'))
          ? 'Pindah Pos'
          : transactionNote || categoryDescription,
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
    exportTransactionsToCsv(
      monthTransactions.map((transaction) => ({
        ...transaction,
        note: getSavingsGoalDisplayNote(transaction.note),
      })),
      accounts,
      categories,
      selectedMonth
    );
    onToast('success', `CSV transaksi bulan ${formatMonthLabel(selectedMonth)} berhasil diunduh.`);
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-100">
            {getGreeting()}, {displayName}!
          </h1>
          <p className="mt-1 text-sm text-slate-400">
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
            className="inline-flex items-center justify-center rounded-xl border border-slate-600 bg-slate-800 p-2.5 text-slate-400 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-600 bg-slate-800 px-3.5 py-2.5 text-sm font-semibold text-slate-300 transition hover:bg-slate-700"
          >
            <Download className="h-4 w-4 text-emerald-400" />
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
            <div className="min-w-0 rounded-xl border border-rose-500/20 bg-rose-500/10 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-rose-200">
                  Pengeluaran
                </span>
                <TrendingDown className="h-4 w-4 text-rose-300" />
              </div>
              <p className="mt-2 whitespace-nowrap text-sm font-extrabold tabular-nums text-rose-300 sm:text-base">
                {hideBalances ? (
                  maskedMoney(monthlyMetrics.consumptionExpense)
                ) : (
                  <AnimatedNumber
                    value={monthlyMetrics.consumptionExpense}
                    className="text-sm font-extrabold text-rose-300 sm:text-base"
                  />
                )}
              </p>
              <p className="mt-1 text-[11px] text-slate-400">{cycleRangeLabel}</p>
              {monthlyMetrics.savingsActual > 0 && (
                <p className="mt-1 text-[11px] font-medium text-emerald-300">
                  Alokasi Tabungan:{' '}
                  {hideBalances
                    ? maskedMoney(monthlyMetrics.savingsActual)
                    : formatRupiah(monthlyMetrics.savingsActual)}
                </p>
              )}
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
        className="animate-stagger rounded-2xl border border-slate-700 bg-slate-800 p-5 shadow-sm sm:p-6"
        style={{ '--stagger-index': 2 } as StaggerStyle}
      >
        <div className="grid gap-5 md:grid-cols-[145px_minmax(0,1fr)] md:gap-6">
          <div className="flex items-center justify-between border-b border-slate-700 pb-4 md:flex-col md:items-start md:justify-center md:border-b-0 md:border-r md:pb-0 md:pr-5">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                HARI KE-
              </p>
              <p className="mt-1 text-3xl font-extrabold text-slate-100">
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
                <h2 className="text-base font-bold text-slate-100">Progres Pengeluaran</h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Batas pilar dan realisasi · {cycleRangeLabel}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('budgets')}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/10"
              >
                Atur Anggaran
              </button>
            </div>

            <div className="space-y-4">
              {pillarProgress.map((pillar) => (
                <div key={pillar.id} className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
                    <span className="font-bold tracking-wide text-slate-300">{pillar.label}</span>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-100">
                        {pillar.percent.toFixed(0)}%
                      </span>
                      <span className="rounded-full bg-slate-700 px-2 py-0.5 text-[10px] font-medium text-slate-400">
                        {pillar.status}
                      </span>
                    </div>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-700">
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
          className="animate-stagger rounded-2xl border border-slate-700 bg-slate-800 p-5 shadow-sm sm:p-6"
          style={{ '--stagger-index': 3 } as StaggerStyle}
        >
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400">
            <PieChart className="h-4 w-4 text-amber-500" />
            Realisasi Anggaran
          </div>
          <p className="mt-3 text-3xl font-extrabold text-slate-100">
            {budgetUsePercent.toFixed(0)}%
            <span className="ml-2 text-sm font-semibold text-slate-400">terpakai</span>
          </p>
          <p className="mt-2 text-sm font-semibold text-slate-300">
            Terpakai bersih {formatRupiah(dailyBudgetUsed)} dari {formatRupiah(monthlyBudget)}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            Konsumsi {formatRupiah(budgetUsageBreakdown.consumption)}
            {budgetUsageBreakdown.savingsAllocation > 0 &&
              ` + Alokasi Tabungan ${formatRupiah(budgetUsageBreakdown.savingsAllocation)}`}
            {netNonDailyTransferImpact !== 0 &&
              ` + Transfer neto dompet non-harian ${formatRupiah(netNonDailyTransferImpact)}`}
          </p>
          <p className={`mt-1 text-xs font-semibold ${budgetRemaining < 0 ? 'text-rose-400' : 'text-emerald-300'}`}>
            Sisa {formatRupiah(budgetRemaining)}
          </p>
          <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-700">
            <div
              className={`h-full rounded-full transition-all duration-500 ease-out ${budgetProgressColor}`}
              style={{ width: `${Math.min(100, budgetUsePercent)}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-slate-400">{cycleRangeLabel}</p>
        </article>

        <article
          className="animate-stagger rounded-2xl border border-slate-700 bg-slate-800 p-5 shadow-sm sm:p-6"
          style={{ '--stagger-index': 4 } as StaggerStyle}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              Runway Dana Darurat
            </div>
            <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${emergencyRunwayBadge}`}>
              {emergencyRunway >= 3 ? 'AMAN' : 'PERLU DIPANTAU'}
            </span>
          </div>
          <p className={`mt-3 text-3xl font-extrabold ${emergencyRunwayColor}`}>
            {emergencyRunway.toFixed(1)}
            <span className="ml-2 text-sm font-semibold text-slate-400">Bulan</span>
          </p>
          <p className="mt-2 text-xs text-slate-400">
            Berdasarkan saldo dompet dan{' '}
            {monthlyMetrics.needsExpense > 0 ? 'pengeluaran kebutuhan siklus ini' : 'rata-rata pengeluaran kebutuhan'}.
          </p>
        </article>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <article className="rounded-2xl border border-slate-700 bg-slate-800 p-5 shadow-sm sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-100">Pengeluaran Terbesar</h2>
              <p className="mt-0.5 text-xs text-slate-400">
                {cycleRangeLabel}
              </p>
            </div>
          </div>
          {topExpenseCategories.length === 0 ? (
            <p className="mt-6 rounded-xl bg-slate-900 px-4 py-6 text-center text-sm text-slate-400">
              Belum ada pengeluaran bulan ini
            </p>
          ) : (
            <div className="mt-4 space-y-4">
              {topExpenseCategories.map((item) => {
                const pillarBadgeClass =
                  item.pillar === 'needs'
                    ? 'bg-sky-500/10 text-sky-300'
                    : item.pillar === 'savings'
                      ? 'bg-emerald-500/10 text-emerald-300'
                      : 'bg-violet-500/10 text-violet-300';
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onNavigate('transactions')}
                    aria-label={`Buka transaksi untuk kategori ${item.name}`}
                    className="w-full rounded-xl px-2 py-2 text-left transition hover:bg-slate-800/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="truncate text-sm font-semibold text-slate-100">{item.name}</h3>
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${pillarBadgeClass}`}>
                            {PILLAR_BADGE_LABELS[item.pillar]}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-400">{item.percent.toFixed(0)}% dari total pengeluaran</p>
                      </div>
                      <p className="shrink-0 whitespace-nowrap text-sm font-bold tabular-nums text-slate-100">{formatRupiah(item.amount)}</p>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-700">
                      <div
                        className="h-full rounded-full bg-rose-400"
                        style={{ width: `${Math.min(100, item.percent)}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </article>

        <article className="rounded-2xl border border-slate-700 bg-slate-800 p-5 shadow-sm sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-100">Transaksi Terbaru</h2>
              <p className="mt-0.5 text-xs text-slate-400">Aktivitas terakhir di semua dompet</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('transactions')}
              className="shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/10"
            >
              Lihat Semua
            </button>
          </div>
          {recentTransactions.length === 0 ? (
            <p className="mt-6 rounded-xl bg-slate-900 px-4 py-6 text-center text-sm text-slate-400">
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
                    <div className={`shrink-0 rounded-lg bg-slate-900 p-2 ${typeMeta.color}`}>
                      <TypeIcon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-100">{details.note}</p>
                      <p className="flex min-w-0 items-center gap-1 truncate text-[11px] text-slate-400">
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
                    inSelectedMonth ? 'bg-slate-800/20 text-slate-300' : 'bg-slate-950/35 text-slate-400'
                  }`}
                >
                  <span
                    className={`flex h-7 w-7 items-center justify-center rounded-full text-xs transition-colors ${
                      isToday
                        ? 'bg-emerald-500 font-bold text-slate-950 shadow-sm'
                        : inSelectedMonth
                          ? 'font-medium text-slate-300 group-hover:bg-white/10'
                          : 'font-medium text-slate-400 group-hover:bg-white/10'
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
