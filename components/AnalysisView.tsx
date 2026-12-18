'use client';

import { useMemo, useState } from 'react';
import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Download,
  Printer,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  formatCompactRupiah,
  formatCycleRangeLabel,
  formatMonthLabel,
  formatRupiah,
  exportRowsToCsv,
} from '@/lib/format';
import {
  classifyCategoryPillar,
  type BudgetCycleRange,
  type BudgetCycleStartDay,
  getBudgetCycleRange,
  getCurrentBudgetCycleMonth,
  getNetWorthSummary,
  isSavingsContribution,
  isTransferTransaction,
  shiftMonth,
} from '@/lib/transactionUtils';
import type {
  Account,
  BudgetPillar,
  Category,
  Debt,
  HouseholdAsset,
  Transaction,
} from '@/types/finance';
import { TransactionsDrilldownDialog } from './TransactionsDrilldownDialog';

interface AnalysisViewProps {
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  debts: Debt[];
  householdAssets: HouseholdAsset[];
  cycleStartDay: BudgetCycleStartDay;
}

type AnalysisCycleCount = 1 | 3 | 6 | 12;

interface CycleSummary {
  key: string;
  range: BudgetCycleRange;
  income: number;
  expense: number;
  transactionCount: number;
  needsExpense: number;
  wantsExpense: number;
  savingsExpense: number;
  categoryTotals: Map<string, number>;
}

interface CategorySummary {
  id: string;
  name: string;
  pillar: BudgetPillar;
  total: number;
  average: number;
  contribution: number;
}

const PILLAR_LABELS: Record<BudgetPillar, string> = {
  needs: 'Kebutuhan',
  wants: 'Keinginan',
  savings: 'Tabungan',
};

const PILLAR_STYLES: Record<BudgetPillar, string> = {
  needs: 'border-blue-500/25 bg-blue-500/10 text-blue-300',
  wants: 'border-amber-500/25 bg-amber-500/10 text-amber-300',
  savings: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300',
};

function isOtherCategory(category?: Category): boolean {
  const name = category?.name.trim().toLocaleLowerCase('id-ID') ?? '';
  return (
    !category ||
    category.type !== 'expense' ||
    !name ||
    name === 'lainnya' ||
    name.startsWith('lainnya ') ||
    name === 'lain-lain' ||
    name.startsWith('lain-lain') ||
    name === 'other' ||
    name === 'uncategorized' ||
    name === 'tanpa kategori'
  );
}

function summarizeCategories(
  categoryTotals: Map<string, number>,
  categoryById: Map<string, Category>,
  totalExpense: number,
  cycleDivisor: number
): CategorySummary[] {
  return Array.from(categoryTotals.entries())
    .map(([id, total]) => {
      const category = id === '__uncategorized__' ? undefined : categoryById.get(id);
      return {
        id,
        name: category?.name ?? 'Tanpa Kategori',
        pillar: classifyCategoryPillar(category),
        total,
        average: total / cycleDivisor,
        contribution: totalExpense > 0 ? (total / totalExpense) * 100 : 0,
      };
    })
    .sort((first, second) => second.total - first.total);
}

function getPercentChange(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

export function AnalysisView({
  accounts,
  categories,
  transactions,
  debts,
  householdAssets,
  cycleStartDay,
}: AnalysisViewProps) {
  const [cycleCount, setCycleCount] = useState<AnalysisCycleCount>(6);
  const [selectedCycleKey, setSelectedCycleKey] = useState<string | null>(null);
  const [drilldownCategory, setDrilldownCategory] = useState<CategorySummary | null>(null);

  const today = new Date();
  const todayDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const activeCycleKey = getCurrentBudgetCycleMonth(cycleStartDay, today);
  const categoryById = useMemo(
    () => new Map(categories.map((category) => [category.id, category])),
    [categories]
  );
  const analysis = (() => {
    const recordedCycleKeys = transactions
      .filter((transaction) => {
        const category = transaction.category_id
          ? categoryById.get(transaction.category_id)
          : undefined;
        return (
          transaction.type === 'income' ||
          transaction.type === 'expense' ||
          (transaction.type === 'transfer' &&
            isSavingsContribution(transaction, classifyCategoryPillar(category)))
        );
      })
      .map((transaction) =>
        getCurrentBudgetCycleMonth(
          cycleStartDay,
          new Date(`${transaction.date.slice(0, 10)}T00:00:00`)
        )
      )
      .filter((key) => key <= activeCycleKey)
      .sort();
    const firstCycleKey = recordedCycleKeys[0] ?? activeCycleKey;
    const allCycles: CycleSummary[] = [];
    for (let key = activeCycleKey; key >= firstCycleKey; key = shiftMonth(key, -1)) {
      allCycles.push({
        key,
        range: getBudgetCycleRange(key, cycleStartDay),
        income: 0,
        expense: 0,
        transactionCount: 0,
        needsExpense: 0,
        wantsExpense: 0,
        savingsExpense: 0,
        categoryTotals: new Map<string, number>(),
      });
    }
    allCycles.reverse();
    for (const transaction of transactions) {
      const transactionDate = transaction.date.slice(0, 10);
      const cycle = allCycles.find(
        (candidate) =>
          transactionDate >= candidate.range.startDate &&
          transactionDate <= candidate.range.endDate
      );
      if (!cycle) continue;

      const amount = Number(transaction.amount);
      if (transaction.type === 'transfer' || isTransferTransaction(transaction)) {
        const category = transaction.category_id
          ? categoryById.get(transaction.category_id)
          : undefined;
        if (
          isSavingsContribution(
            transaction,
            classifyCategoryPillar(category)
          )
        ) {
          cycle.transactionCount += 1;
          cycle.savingsExpense += amount;
        }
        continue;
      }
      if (transaction.type !== 'income' && transaction.type !== 'expense') continue;

      cycle.transactionCount += 1;
      if (transaction.type === 'income') {
        cycle.income += amount;
      } else {
        const category =
          transaction.category_id === null
            ? undefined
            : categoryById.get(transaction.category_id);
        const pillar = classifyCategoryPillar(category);
        if (isSavingsContribution(transaction, pillar)) {
          cycle.savingsExpense += amount;
          continue;
        }

        cycle.expense += amount;
        const categoryId = transaction.category_id ?? '__uncategorized__';
        cycle.categoryTotals.set(
          categoryId,
          (cycle.categoryTotals.get(categoryId) ?? 0) + amount
        );
        if (pillar === 'needs') {
          cycle.needsExpense += amount;
        } else {
          cycle.wantsExpense += amount;
        }
      }
    }

    const cycles = allCycles.slice(-(cycleCount === 1 ? 12 : cycleCount));
    const activeCycles = cycles.filter((cycle) => cycle.transactionCount > 0);
    const rangeCompletedCycles = allCycles
      .filter(
        (cycle) =>
          cycle.range.endDate < todayDate && cycle.transactionCount > 0
      )
      .slice(-cycleCount);
    const diagnosticCycles = allCycles
      .filter(
        (cycle) =>
          cycle.range.endDate < todayDate && cycle.transactionCount > 0
      )
      .slice(-3);
    const categoryTotals = new Map<string, number>();
    for (const cycle of activeCycles) {
      for (const [id, amount] of cycle.categoryTotals) {
        categoryTotals.set(id, (categoryTotals.get(id) ?? 0) + amount);
      }
    }
    const totalIncome = activeCycles.reduce((sum, cycle) => sum + cycle.income, 0);
    const totalExpense = activeCycles.reduce((sum, cycle) => sum + cycle.expense, 0);
    const rangeIncome = rangeCompletedCycles.reduce((sum, cycle) => sum + cycle.income, 0);
    const rangeExpense = rangeCompletedCycles.reduce((sum, cycle) => sum + cycle.expense, 0);
    const rangeCycleDivisor = rangeCompletedCycles.length || 1;
    const diagnosticIncome = diagnosticCycles.reduce((sum, cycle) => sum + cycle.income, 0);
    const diagnosticExpense = diagnosticCycles.reduce((sum, cycle) => sum + cycle.expense, 0);
    const diagnosticCycleDivisor = diagnosticCycles.length || 1;
    const categoriesByExpense = summarizeCategories(
      categoryTotals,
      categoryById,
      totalExpense,
      activeCycles.length || 1
    );
    const completedNeedsExpense = diagnosticCycles.reduce(
      (sum, cycle) => sum + cycle.needsExpense,
      0
    );
    const completedOtherExpense = diagnosticCycles.reduce(
      (sum, cycle) =>
        sum +
        Array.from(cycle.categoryTotals.entries()).reduce((categorySum, [id, amount]) => {
          const category = id === '__uncategorized__' ? undefined : categoryById.get(id);
          return categorySum + (isOtherCategory(category) ? amount : 0);
        }, 0),
      0
    );
    const completedCategoryTotals = new Map<string, number>();
    for (const cycle of diagnosticCycles) {
      for (const [id, amount] of cycle.categoryTotals) {
        completedCategoryTotals.set(id, (completedCategoryTotals.get(id) ?? 0) + amount);
      }
    }
    const completedCategorizedExpense = Array.from(completedCategoryTotals.entries()).reduce(
      (sum, [id, amount]) => {
        const category = id === '__uncategorized__' ? undefined : categoryById.get(id);
        return sum + (isOtherCategory(category) ? 0 : amount);
      },
      0
    );

    const latestCycle = cycles[cycles.length - 1] ?? null;
    const latestCompletedCycle = rangeCompletedCycles[rangeCompletedCycles.length - 1] ?? null;
    const previousCompletedCycle = rangeCompletedCycles[rangeCompletedCycles.length - 2] ?? null;
    const latestCompletedPeriod =
      allCycles
        .filter((cycle) => cycle.range.endDate < todayDate)
        .slice(-1)[0] ?? null;
    const averageIncome = rangeIncome / rangeCycleDivisor;
    const averageExpense = rangeExpense / rangeCycleDivisor;
    const rangeSavings = rangeCompletedCycles.reduce(
      (sum, cycle) => sum + cycle.savingsExpense,
      0
    );
    const averageNetSavings =
      (rangeIncome - rangeExpense - rangeSavings) / rangeCycleDivisor;

    return {
      cycles,
      allCycles,
      activeCycleCount: activeCycles.length,
      completedCycleCount: diagnosticCycles.length,
      totalIncome,
      totalExpense,
      completedIncome: rangeIncome,
      completedExpense: diagnosticExpense,
      diagnosticIncome,
      diagnosticExpense,
      diagnosticAverageIncome: diagnosticIncome / diagnosticCycleDivisor,
      rangeCycleCount: rangeCompletedCycles.length,
      averageIncome,
      averageExpense,
      averageNetSavings,
      savingsRate:
        rangeIncome > 0
          ? (rangeSavings / rangeIncome) * 100
          : 0,
      averageNeedsExpense: completedNeedsExpense / diagnosticCycleDivisor,
      completedOtherExpense,
      completedCategorizedExpense,
      latestCycle,
      latestCompletedCycle,
      previousCompletedCycle,
      latestCompletedPeriod,
      categories: categoriesByExpense,
    };
  })();

  const netWorthSummary = getNetWorthSummary(accounts, householdAssets, debts);
  const totalReceivable = netWorthSummary.receivables;
  const totalPayable = netWorthSummary.payables;
  const hasCompletedCycleComparison =
    analysis.latestCompletedCycle !== null && analysis.previousCompletedCycle !== null;
  const averageIncomeChange = hasCompletedCycleComparison
    ? getPercentChange(
        analysis.latestCompletedCycle?.income ?? 0,
        analysis.previousCompletedCycle?.income ?? 0
      )
    : null;
  const averageExpenseChange = hasCompletedCycleComparison
    ? getPercentChange(
        analysis.latestCompletedCycle?.expense ?? 0,
        analysis.previousCompletedCycle?.expense ?? 0
      )
    : null;
  const averageSavingsChange = hasCompletedCycleComparison
    ? getPercentChange(
        (analysis.latestCompletedCycle?.income ?? 0) -
          (analysis.latestCompletedCycle?.expense ?? 0),
        (analysis.previousCompletedCycle?.income ?? 0) -
          (analysis.previousCompletedCycle?.expense ?? 0)
      )
    : null;
  const latestCompletedSavingsRate = analysis.latestCompletedCycle?.income
    ? ((analysis.latestCompletedCycle.income - analysis.latestCompletedCycle.expense) /
        analysis.latestCompletedCycle.income) *
      100
    : 0;
  const previousCompletedSavingsRate = analysis.previousCompletedCycle?.income
    ? ((analysis.previousCompletedCycle.income - analysis.previousCompletedCycle.expense) /
        analysis.previousCompletedCycle.income) *
      100
    : 0;
  const savingsRateChange = hasCompletedCycleComparison
    ? getPercentChange(latestCompletedSavingsRate, previousCompletedSavingsRate)
    : null;
  const totalAccountBalance = netWorthSummary.accountBalance;
  const emergencyFundMonths =
    analysis.averageNeedsExpense > 0
      ? totalAccountBalance / analysis.averageNeedsExpense
      : null;
  const debtServiceRatio =
    analysis.diagnosticAverageIncome > 0
      ? (totalPayable / analysis.diagnosticAverageIncome) * 100
      : null;
  const otherExpenseShare =
    analysis.completedExpense > 0
      ? (analysis.completedOtherExpense / analysis.completedExpense) * 100
      : null;
  const categoryClarity =
    analysis.completedExpense > 0
      ? (analysis.completedCategorizedExpense / analysis.completedExpense) * 100
      : null;
  const currentNetWorth = netWorthSummary.netWorth;
  const netWorthData = analysis.cycles.map((cycle) => {
    const cashflowAfterCycle = transactions.reduce((sum, transaction) => {
      if (isTransferTransaction(transaction)) return sum;
      if (transaction.type !== 'income' && transaction.type !== 'expense') return sum;
      const transactionDate = transaction.date.slice(0, 10);
      if (transactionDate <= cycle.range.endDate || transactionDate > todayDate) return sum;
      const amount = Number(transaction.amount);
      return sum + (transaction.type === 'income' ? amount : -amount);
    }, 0);

    return {
      key: cycle.key,
      accountBalance: totalAccountBalance - cashflowAfterCycle,
      netWorth: currentNetWorth - cashflowAfterCycle,
    };
  });
  const latestCycle = analysis.latestCycle;
  const latestCycleStart = latestCycle
    ? new Date(`${latestCycle.range.startDate}T00:00:00`)
    : today;
  const latestCycleEnd = latestCycle
    ? new Date(`${latestCycle.range.endDate}T00:00:00`)
    : today;
  const elapsedCycleDays = latestCycle
    ? Math.max(
        1,
        Math.min(
          Math.round((latestCycleEnd.getTime() - latestCycleStart.getTime()) / 86400000) + 1,
          Math.floor(
            (new Date(`${todayDate}T00:00:00`).getTime() - latestCycleStart.getTime()) /
              86400000
          ) + 1
        )
      )
    : 1;
  const dailyBurnRate = (latestCycle?.expense ?? 0) / elapsedCycleDays;
  const latestNeeds = latestCycle?.needsExpense ?? 0;
  const latestWants = latestCycle?.wantsExpense ?? 0;
  const needsAndWantsTotal = latestNeeds + latestWants;
  const needsShare = needsAndWantsTotal > 0 ? (latestNeeds / needsAndWantsTotal) * 100 : 0;
  const wantsShare = needsAndWantsTotal > 0 ? (latestWants / needsAndWantsTotal) * 100 : 0;
  const activeCycle = analysis.allCycles.find((cycle) => cycle.key === activeCycleKey) ?? null;
  const defaultSingleCycle = analysis.latestCompletedPeriod ?? activeCycle;
  const selectedCycle =
    analysis.allCycles.find((cycle) => cycle.key === selectedCycleKey) ??
    (cycleCount === 1 ? defaultSingleCycle : null);
  const selectedCycleIndex = selectedCycle
    ? analysis.allCycles.findIndex((cycle) => cycle.key === selectedCycle.key)
    : -1;
  const previousSelectedCycle =
    selectedCycleIndex > 0 ? analysis.allCycles[selectedCycleIndex - 1] : null;
  const isCurrentCycle =
    selectedCycle !== null &&
    todayDate >= selectedCycle.range.startDate &&
    todayDate <= selectedCycle.range.endDate;
  const singleCycleIncome = selectedCycle?.income ?? 0;
  const singleCycleExpense = selectedCycle?.expense ?? 0;
  const singleCycleSavingsAllocation = selectedCycle?.savingsExpense ?? 0;
  const singleCycleNetSavings =
    singleCycleIncome - singleCycleExpense - singleCycleSavingsAllocation;
  const singleCycleSavingsRate =
    singleCycleIncome > 0
      ? (singleCycleSavingsAllocation / singleCycleIncome) * 100
      : 0;
  const previousCycleSavingsRate =
    previousSelectedCycle && previousSelectedCycle.income > 0
      ? (previousSelectedCycle.savingsExpense / previousSelectedCycle.income) * 100
      : 0;
  const selectedIncomeChange = previousSelectedCycle
    ? getPercentChange(singleCycleIncome, previousSelectedCycle.income)
    : null;
  const selectedExpenseChange = previousSelectedCycle
    ? getPercentChange(singleCycleExpense, previousSelectedCycle.expense)
    : null;
  const selectedSavingsChange = previousSelectedCycle
    ? getPercentChange(
        singleCycleNetSavings,
        previousSelectedCycle.income -
          previousSelectedCycle.expense -
          previousSelectedCycle.savingsExpense
      )
    : null;
  const selectedSavingsRateChange = previousSelectedCycle
    ? getPercentChange(singleCycleSavingsRate, previousCycleSavingsRate)
    : null;
  const visibleCategories = selectedCycle
    ? summarizeCategories(selectedCycle.categoryTotals, categoryById, selectedCycle.expense, 1)
    : analysis.categories;
  const reportCycles = selectedCycle ? [selectedCycle] : analysis.cycles;
  const drilldownCycles = selectedCycle ? [selectedCycle] : analysis.cycles;
  const drilldownStartDate = drilldownCycles[0]?.range.startDate;
  const drilldownEndDate = drilldownCycles[drilldownCycles.length - 1]?.range.endDate;
  const drilldownTransactions = drilldownCategory && drilldownStartDate && drilldownEndDate
    ? transactions.filter((transaction) => {
        const transactionDate = transaction.date.slice(0, 10);
        return (
          transaction.type === 'expense' &&
          !isTransferTransaction(transaction) &&
          transactionDate >= drilldownStartDate &&
          transactionDate <= drilldownEndDate &&
          (drilldownCategory.id === '__uncategorized__'
            ? !transaction.category_id
            : transaction.category_id === drilldownCategory.id)
        );
      })
    : [];
  const chartCycles = cycleCount === 1 ? analysis.allCycles : analysis.cycles;
  const chartData = chartCycles.map((cycle) => ({
    key: cycle.key,
    income: cycle.income,
    expense: cycle.expense,
  }));
  const cycleLabels = new Map(
    analysis.allCycles.map((cycle) => [cycle.key, formatCycleRangeLabel(cycle.range)])
  );
  const dateRangeLabel =
    analysis.cycles.length > 0
      ? formatCycleRangeLabel({
          startDate: analysis.cycles[0].range.startDate,
          endDate: analysis.cycles[analysis.cycles.length - 1].range.endDate,
        })
      : '';
  const averageCardClass =
    'rounded-2xl border border-white/[0.08] bg-slate-800 p-5 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)]';
  const renderChange = (change: number | null, positiveIsGood: boolean) => {
    if (change === null) {
      return <p className="mt-2 text-[11px] text-slate-500">Belum ada siklus pembanding</p>;
    }
    const positive = change >= 0;
    const isGood = positive === positiveIsGood;
    return (
      <p className={`mt-2 text-[11px] font-medium ${isGood ? 'text-emerald-300' : 'text-rose-300'}`}>
        {change > 0 ? '+' : ''}
        {change.toFixed(1)}% dibanding siklus sebelumnya
      </p>
    );
  };
  const renderSelectedChange = (change: number | null, positiveIsGood: boolean) => {
    if (isCurrentCycle) {
      return (
        <p className="mt-2 text-[11px] text-slate-500">
          Perbandingan muncul setelah siklus selesai
        </p>
      );
    }
    if (!previousSelectedCycle) {
      return <p className="mt-2 text-[11px] text-slate-500">Siklus awal pencatatan</p>;
    }
    return renderChange(change, positiveIsGood);
  };
  const exportCashFlowReport = () => {
    const headers = [
      'Siklus',
      'Total Pemasukan',
      'Kebutuhan',
      'Keinginan',
      'Tabungan',
      'Pengeluaran Konsumsi',
      'Arus Kas Bersih',
      'Rasio Tabungan (%)',
    ];
    const rows = reportCycles.map((cycle) => {
      const netCashFlow = cycle.income - cycle.expense - cycle.savingsExpense;
      return [
        formatCycleRangeLabel(cycle.range),
        cycle.income,
        cycle.needsExpense,
        cycle.wantsExpense,
        cycle.savingsExpense,
        cycle.expense,
        netCashFlow,
        cycle.income > 0
          ? Number(((cycle.savingsExpense / cycle.income) * 100).toFixed(2))
          : '',
      ];
    });
    const fileName = selectedCycle
      ? `laporan-arus-kas-${selectedCycle.key}.csv`
      : `laporan-arus-kas-${cycleCount}-siklus.csv`;
    exportRowsToCsv(headers, rows, fileName);
  };
  const selectCycle = (cycleKey: string | null) => {
    setCycleCount(1);
    setSelectedCycleKey(cycleKey);
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-emerald-300">
            <BarChart3 className="h-5 w-5" />
            <h1 className="text-2xl font-bold text-slate-50">Analisis Keuangan</h1>
          </div>
          <p className="mt-1 text-sm text-slate-400">
            Tren pemasukan, pengeluaran, dan pola belanja per siklus anggaran.
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {dateRangeLabel} · {accounts.length} dompet · {analysis.activeCycleCount} siklus dengan transaksi
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-400">Rentang</span>
          <select
            value={cycleCount}
            onChange={(event) => {
              const nextCycleCount = Number(event.target.value);
              if (
                nextCycleCount !== 1 &&
                nextCycleCount !== 3 &&
                nextCycleCount !== 6 &&
                nextCycleCount !== 12
              ) {
                return;
              }
              setCycleCount(nextCycleCount);
              if (nextCycleCount === 1) {
                setSelectedCycleKey(
                  analysis.latestCompletedPeriod?.key ?? activeCycleKey
                );
              } else {
                setSelectedCycleKey(null);
              }
            }}
            className="rounded-xl border border-white/[0.1] bg-slate-800 px-3 py-2.5 pr-8 text-sm font-semibold text-slate-100 focus:border-emerald-500/50 focus:outline-none"
          >
            <option value={1}>1 Siklus (Per Periode)</option>
            <option value={3}>3 Siklus Terakhir</option>
            <option value={6}>6 Siklus Terakhir</option>
            <option value={12}>12 Siklus Terakhir</option>
          </select>
          {cycleCount === 1 && selectedCycle && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-label="Pilih siklus sebelumnya"
                disabled={selectedCycleIndex <= 0}
                onClick={() => {
                  if (selectedCycleIndex > 0) {
                    setSelectedCycleKey(analysis.allCycles[selectedCycleIndex - 1].key);
                  }
                }}
                className="rounded-lg border border-white/[0.1] p-2 text-slate-300 transition hover:border-white/20 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-200">
                {formatCycleRangeLabel(selectedCycle.range)}
                {isCurrentCycle && (
                  <span className="rounded-full border border-amber-400/20 bg-amber-400/10 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                    Siklus Berjalan (Belum Utuh)
                  </span>
                )}
              </span>
              <button
                type="button"
                aria-label="Pilih siklus berikutnya"
                disabled={selectedCycleIndex >= analysis.allCycles.length - 1}
                onClick={() => {
                  if (selectedCycleIndex < analysis.allCycles.length - 1) {
                    setSelectedCycleKey(analysis.allCycles[selectedCycleIndex + 1].key);
                  }
                }}
                className="rounded-lg border border-white/[0.1] p-2 text-slate-300 transition hover:border-white/20 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      </header>

      <section className="space-y-3">
        <div>
          <h2 className="text-base font-bold text-slate-50">Rasio Diagnostik Rumah Tangga</h2>
          <p className="mt-1 text-xs text-slate-400">
            Rasio memakai {analysis.completedCycleCount} siklus selesai; siklus yang masih berjalan tidak ikut dirata-ratakan.
          </p>
        </div>
        <div className="grid gap-3 lg:grid-cols-3">
          <article className="rounded-2xl border border-white/[0.08] bg-slate-800 p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              Dana Darurat Riil
            </p>
            <p className="mt-3 text-2xl font-extrabold tabular-nums text-slate-50">
              {emergencyFundMonths === null
                ? '—'
                : `${emergencyFundMonths.toFixed(1)} Bulan`}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Kas {formatRupiah(totalAccountBalance)} ÷ Kebutuhan{' '}
              {formatRupiah(analysis.averageNeedsExpense)}/siklus (
              {analysis.completedCycleCount} siklus selesai)
            </p>
            <p
              className={`mt-3 text-xs font-semibold ${
                emergencyFundMonths !== null && emergencyFundMonths >= 6
                  ? 'text-emerald-300'
                  : 'text-amber-300'
              }`}
            >
              {emergencyFundMonths === null
                ? 'Belum cukup data pengeluaran kebutuhan'
                : emergencyFundMonths >= 6
                  ? 'Patokan sehat tercapai (≥ 6 bulan)'
                  : 'Di bawah patokan sehat 6 bulan'}
            </p>
          </article>
          <article className="rounded-2xl border border-white/[0.08] bg-slate-800 p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              Beban Utang (DSR)
            </p>
            <p className="mt-3 text-2xl font-extrabold tabular-nums text-slate-50">
              {debtServiceRatio === null ? '—' : `${debtServiceRatio.toFixed(1)}%`}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Kewajiban hutang aktif ÷ rata-rata pemasukan siklus selesai
            </p>
            <p
              className={`mt-3 text-xs font-semibold ${
                debtServiceRatio !== null && debtServiceRatio <= 30
                  ? 'text-emerald-300'
                  : 'text-amber-300'
              }`}
            >
              {debtServiceRatio === null
                ? 'Belum ada pemasukan siklus selesai sebagai pembanding'
                : debtServiceRatio <= 30
                  ? 'Dalam patokan sehat (≤ 30%)'
                  : 'Melebihi patokan sehat 30%'}
            </p>
          </article>
          <article
            className={`rounded-2xl border bg-slate-800 p-5 ${
              otherExpenseShare !== null && otherExpenseShare > 15
                ? 'border-amber-500/30'
                : 'border-white/[0.08]'
            }`}
          >
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              Kejelasan Kategori
            </p>
            <p className="mt-3 text-2xl font-extrabold tabular-nums text-slate-50">
              {categoryClarity === null ? '—' : `${categoryClarity.toFixed(1)}%`}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Pengeluaran yang masuk kategori spesifik
            </p>
            <p
              className={`mt-3 text-xs font-semibold ${
                otherExpenseShare !== null && otherExpenseShare > 15
                  ? 'text-amber-300'
                  : 'text-emerald-300'
              }`}
            >
              {otherExpenseShare === null
                ? 'Belum ada pengeluaran pada siklus selesai'
                : `Kategori Lainnya: ${otherExpenseShare.toFixed(1)}% ${
                    otherExpenseShare > 15 ? '· Perlu ditinjau (> 15%)' : '· Dalam batas (≤ 15%)'
                  }`}
            </p>
          </article>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <article className={averageCardClass}>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-emerald-300">
            <TrendingUp className="h-4 w-4" />
            {cycleCount === 1 ? 'Total Pemasukan Siklus' : 'Rata-Rata Pemasukan / Siklus'}
          </div>
          <p className="mt-3 text-2xl font-extrabold tabular-nums text-slate-50">
            {formatRupiah(cycleCount === 1 ? singleCycleIncome : analysis.averageIncome)}
          </p>
          {cycleCount === 1
            ? renderSelectedChange(selectedIncomeChange, true)
            : renderChange(averageIncomeChange, true)}
        </article>
        <article className={averageCardClass}>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-rose-300">
            <TrendingDown className="h-4 w-4" />
            {cycleCount === 1 ? 'Total Pengeluaran Siklus' : 'Rata-Rata Pengeluaran / Siklus'}
          </div>
          <p className="mt-3 text-2xl font-extrabold tabular-nums text-slate-50">
            {formatRupiah(cycleCount === 1 ? singleCycleExpense : analysis.averageExpense)}
          </p>
          {cycleCount === 1
            ? renderSelectedChange(selectedExpenseChange, false)
            : renderChange(averageExpenseChange, false)}
        </article>
        <article className={averageCardClass}>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-sky-300">
            <Wallet className="h-4 w-4" />
            {cycleCount === 1 ? 'Arus Kas Bersih Siklus' : 'Rata-Rata Arus Kas Bersih / Siklus'}
          </div>
          <p
            className={`mt-3 text-2xl font-extrabold tabular-nums ${
              (cycleCount === 1 ? singleCycleNetSavings : analysis.averageNetSavings) >= 0
                ? 'text-emerald-300'
                : 'text-rose-300'
            }`}
          >
            {formatRupiah(cycleCount === 1 ? singleCycleNetSavings : analysis.averageNetSavings)}
          </p>
          {cycleCount === 1
            ? renderSelectedChange(selectedSavingsChange, true)
            : renderChange(averageSavingsChange, true)}
        </article>
        <article className={averageCardClass}>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-amber-300">
            <BarChart3 className="h-4 w-4" />
            Rasio Tabungan
          </div>
          <p
            className={`mt-3 text-2xl font-extrabold tabular-nums ${
              (cycleCount === 1 ? singleCycleSavingsRate : analysis.savingsRate) >= 0
                ? 'text-amber-200'
                : 'text-rose-300'
            }`}
          >
            {(cycleCount === 1 ? singleCycleSavingsRate : analysis.savingsRate).toFixed(1)}%
          </p>
          <p className="mt-1 text-[11px] text-slate-500">Alokasi tabungan dibanding total pemasukan</p>
          {cycleCount === 1
            ? renderSelectedChange(selectedSavingsRateChange, true)
            : renderChange(savingsRateChange, true)}
        </article>
      </section>

      <div className="space-y-4">
        <section className="rounded-2xl border border-white/[0.08] bg-slate-800 p-5 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)] sm:p-6">
          <div className="mb-5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-slate-50">
                Pemasukan vs. Pengeluaran per Siklus
              </h2>
              <span className="rounded-full border border-sky-400/20 bg-sky-400/10 px-2 py-0.5 text-[10px] font-semibold text-sky-300">
                {formatMonthLabel(activeCycleKey, true)} (Berjalan)
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Klik batang atau periode untuk melihat rincian kategori siklus tersebut.
            </p>
          </div>
          {chartData.every((cycle) => cycle.income === 0 && cycle.expense === 0) ? (
            <div className="flex h-[300px] items-center justify-center rounded-xl border border-dashed border-slate-700 text-sm text-slate-500">
              Belum ada transaksi pada rentang siklus ini.
            </div>
          ) : (
            <div className="h-[300px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                  <CartesianGrid stroke="#334155" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="key"
                    tickFormatter={(key: string) =>
                      key === activeCycleKey
                        ? `${formatMonthLabel(key, true)} (Berjalan)`
                        : formatMonthLabel(key, true)
                    }
                    tick={{ fill: '#94a3b8', fontSize: 11 }}
                    axisLine={{ stroke: '#475569' }}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={(value: number) => formatCompactRupiah(value)}
                    tick={{ fill: '#94a3b8', fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                    width={64}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(148, 163, 184, 0.08)' }}
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      border: '1px solid rgba(255,255,255,0.12)',
                      borderRadius: '12px',
                      color: '#e2e8f0',
                    }}
                    labelStyle={{ color: '#cbd5e1', fontWeight: 600, marginBottom: 6 }}
                    labelFormatter={(label: unknown) => {
                      const key = String(label ?? '');
                      return cycleLabels.get(key) ?? key;
                    }}
                    formatter={(value, name) => [
                      formatRupiah(Number(value)),
                      name === 'income' ? 'Pemasukan' : 'Pengeluaran',
                    ]}
                  />
                  <Legend
                    formatter={(value) => (value === 'income' ? 'Pemasukan' : 'Pengeluaran')}
                    wrapperStyle={{ color: '#cbd5e1', fontSize: 12 }}
                  />
                  <Bar
                    dataKey="income"
                    name="income"
                    fill="#34d399"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={28}
                    cursor="pointer"
                    onClick={(_data, index) =>
                      selectCycle(chartData[index]?.key ?? null)
                    }
                  >
                    {chartData.map((cycle) => (
                      <Cell
                        key={cycle.key}
                        fill={
                          selectedCycle && selectedCycle.key !== cycle.key
                            ? '#166534'
                            : '#34d399'
                        }
                      />
                    ))}
                  </Bar>
                  <Bar
                    dataKey="expense"
                    name="expense"
                    fill="#fb7185"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={28}
                    cursor="pointer"
                    onClick={(_data, index) =>
                      selectCycle(chartData[index]?.key ?? null)
                    }
                  >
                    {chartData.map((cycle) => (
                      <Cell
                        key={cycle.key}
                        fill={
                          selectedCycle && selectedCycle.key !== cycle.key
                            ? '#9f1239'
                            : '#fb7185'
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
          <div className="mt-3 flex gap-2 overflow-x-auto pb-1" aria-label="Pilih siklus analisis">
            {analysis.cycles.map((cycle) => (
              <button
                key={cycle.key}
                type="button"
                onClick={() => selectCycle(cycle.key)}
                className={`shrink-0 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                  selectedCycle?.key === cycle.key
                    ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200'
                    : 'border-white/[0.08] bg-slate-900/50 text-slate-400 hover:text-slate-200'
                }`}
              >
                {formatMonthLabel(cycle.key, true)}
                {cycle.key === activeCycleKey ? ' (Berjalan)' : ''}
              </button>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-white/[0.08] bg-slate-800 p-5 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)] sm:p-6">
          <div className="mb-5">
            <h2 className="text-base font-bold text-slate-50">Tren Saldo &amp; Kekayaan Bersih</h2>
            <p className="mt-1 text-xs text-slate-400">
              Kekayaan bersih = saldo semua dompet + aset keluarga non-kewajiban + piutang aktif − hutang aktif. Kewajiban manual ditampilkan terpisah agar tidak terhitung ganda.
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Tren historis menyesuaikan arus kas non-transfer; aset keluarga dan posisi hutang/piutang memakai nilai saat ini karena snapshot historis tidak tersedia.
            </p>
          </div>
          {netWorthData.length === 0 ? (
            <div className="flex h-[300px] items-center justify-center rounded-xl border border-dashed border-slate-700 text-sm text-slate-500">
              Belum ada data siklus untuk ditampilkan.
            </div>
          ) : (
            <div className="h-[300px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={netWorthData} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                  <CartesianGrid stroke="#334155" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="key"
                    tickFormatter={(key: string) => formatMonthLabel(key, true)}
                    tick={{ fill: '#94a3b8', fontSize: 11 }}
                    axisLine={{ stroke: '#475569' }}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={(value: number) => formatCompactRupiah(value)}
                    tick={{ fill: '#94a3b8', fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                    width={64}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      border: '1px solid rgba(255,255,255,0.12)',
                      borderRadius: '12px',
                      color: '#e2e8f0',
                    }}
                    labelStyle={{ color: '#cbd5e1', fontWeight: 600, marginBottom: 6 }}
                    labelFormatter={(label: unknown) => {
                      const key = String(label ?? '');
                      return cycleLabels.get(key) ?? key;
                    }}
                    formatter={(value, name) => [
                      formatRupiah(Number(value)),
                      name === 'accountBalance' ? 'Saldo Dompet' : 'Kekayaan Bersih',
                    ]}
                  />
                  <Legend
                    formatter={(value) =>
                      value === 'accountBalance' ? 'Saldo Dompet' : 'Kekayaan Bersih'
                    }
                    wrapperStyle={{ color: '#cbd5e1', fontSize: 12 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="accountBalance"
                    name="accountBalance"
                    stroke="#a78bfa"
                    strokeWidth={2}
                    dot={{ fill: '#a78bfa', strokeWidth: 0, r: 3 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="netWorth"
                    name="netWorth"
                    stroke="#38bdf8"
                    strokeWidth={3}
                    dot={{ fill: '#38bdf8', strokeWidth: 0, r: 3 }}
                    activeDot={{ r: 5, stroke: '#e0f2fe', strokeWidth: 2 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      <section className="rounded-2xl border border-white/[0.08] bg-slate-800 p-5 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)] sm:p-6">
        <div className="mb-4">
          <h2 className="text-base font-bold text-slate-50">Insight Ekonomi Rumah Tangga</h2>
          <p className="mt-1 text-xs text-slate-400">
            Ringkasan siklus aktif dan posisi kewajiban saat ini.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <article className="rounded-xl border border-white/[0.06] bg-slate-900/50 p-4">
            <p className="text-xs font-semibold text-slate-400">Rata-rata Pengeluaran / Hari</p>
            <p className="mt-2 text-lg font-bold tabular-nums text-slate-100">
              {formatRupiah(dailyBurnRate)}
            </p>
            <p className="mt-1 text-[10px] text-slate-500">Daily burn rate pada siklus aktif</p>
          </article>
          <article className="rounded-xl border border-white/[0.06] bg-slate-900/50 p-4">
            <p className="text-xs font-semibold text-slate-400">Kebutuhan vs. Keinginan</p>
            <p className="mt-2 text-lg font-bold tabular-nums text-slate-100">
              {needsShare.toFixed(0)}% : {wantsShare.toFixed(0)}%
            </p>
            <p className="mt-1 text-[10px] text-slate-500">
              Total pilar kebutuhan : keinginan siklus aktif
            </p>
          </article>
          <article className="rounded-xl border border-emerald-500/10 bg-slate-900/50 p-4">
            <p className="text-xs font-semibold text-slate-400">Piutang Aktif</p>
            <p className="mt-2 text-lg font-bold tabular-nums text-emerald-300">
              {formatRupiah(totalReceivable)}
            </p>
            <p className="mt-1 text-[10px] text-slate-500">Sisa yang masih akan diterima</p>
          </article>
          <article className="rounded-xl border border-amber-500/10 bg-slate-900/50 p-4">
            <p className="text-xs font-semibold text-slate-400">Hutang Aktif</p>
            <p className="mt-2 text-lg font-bold tabular-nums text-amber-300">
              {formatRupiah(totalPayable)}
            </p>
            <p className="mt-1 text-[10px] text-slate-500">Sisa kewajiban yang perlu dibayar</p>
          </article>
        </div>
      </section>

      <section className="print-report overflow-hidden rounded-2xl border border-white/[0.08] bg-slate-800 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)]">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/[0.08] px-5 py-4 sm:px-6">
          <div>
            <h2 className="text-base font-bold text-slate-50">Laporan Arus Kas per Siklus</h2>
            <p className="mt-1 text-xs text-slate-400">
              Pengeluaran = kebutuhan + keinginan. Arus kas bersih = pemasukan − pengeluaran konsumsi − tabungan; rasio tabungan = tabungan ÷ pemasukan. Transfer antar dompet biasa tidak dihitung.
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {selectedCycle
                ? formatCycleRangeLabel(selectedCycle.range)
                : `${reportCycles.length} siklus · ${dateRangeLabel}`}
            </p>
          </div>
          <div className="print-hide flex flex-wrap gap-2">
            <button
              type="button"
              onClick={exportCashFlowReport}
              className="inline-flex items-center gap-2 rounded-lg border border-white/[0.1] px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
            >
              <Download className="h-4 w-4" />
              Ekspor CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 rounded-lg border border-white/[0.1] px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
            >
              <Printer className="h-4 w-4" />
              Cetak
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-left text-xs">
            <thead className="bg-slate-900/70 uppercase tracking-wide text-slate-400">
              <tr>
                <th className="px-4 py-3 font-semibold">Siklus</th>
                <th className="px-4 py-3 text-right font-semibold">Pemasukan</th>
                <th className="px-4 py-3 text-right font-semibold">Kebutuhan</th>
                <th className="px-4 py-3 text-right font-semibold">Keinginan</th>
                <th className="px-4 py-3 text-right font-semibold">Tabungan</th>
                <th className="px-4 py-3 text-right font-semibold">Pengeluaran Konsumsi</th>
                <th className="px-4 py-3 text-right font-semibold">Arus Kas Bersih</th>
                <th className="px-4 py-3 text-right font-semibold">Rasio Tabungan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] text-slate-200">
              {reportCycles.map((cycle) => {
                const netCashFlow = cycle.income - cycle.expense - cycle.savingsExpense;
                const savingsRate =
                  cycle.income > 0
                    ? `${((cycle.savingsExpense / cycle.income) * 100).toFixed(1)}%`
                    : '—';
                return (
                  <tr key={cycle.key}>
                    <td className="whitespace-nowrap px-4 py-3 font-semibold">
                      {formatCycleRangeLabel(cycle.range)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                      {formatRupiah(cycle.income)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                      {formatRupiah(cycle.needsExpense)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                      {formatRupiah(cycle.wantsExpense)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                      {formatRupiah(cycle.savingsExpense)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                      {formatRupiah(cycle.expense)}
                    </td>
                    <td className={`whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums ${netCashFlow >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                      {formatRupiah(netCashFlow)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                      {savingsRate}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-slate-800 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)]">
        <div className="border-b border-white/[0.08] px-5 py-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-50">
                Peringkat Pengeluaran per Kategori &amp; Pilar
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                {selectedCycle
                  ? `Rincian pengeluaran siklus ${formatMonthLabel(selectedCycle.key, true)}`
                  : `Total pengeluaran untuk ${cycleCount} siklus`}
                {' · '}pengeluaran = kebutuhan + keinginan.
              </p>
            </div>
            {selectedCycle && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full border border-sky-400/20 bg-sky-400/10 px-2.5 py-1 text-xs font-semibold text-sky-200">
                  Periode utama: {formatMonthLabel(selectedCycle.key, true)}
                </span>
              </div>
            )}
          </div>
        </div>
        {visibleCategories.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-slate-500">
            {selectedCycle
              ? 'Belum ada pengeluaran pada siklus ini.'
              : 'Belum ada pengeluaran berkategori pada rentang siklus ini.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="bg-slate-900/60 text-[11px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-semibold"># · Kategori</th>
                  <th className="px-5 py-3 font-semibold">Pilar</th>
                  <th className="px-5 py-3 text-right font-semibold">Total Terpakai</th>
                  <th className="px-5 py-3 text-right font-semibold">Rata-Rata / Siklus</th>
                  <th className="px-5 py-3 text-right font-semibold">Kontribusi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {visibleCategories.map((category, index) => (
                  <tr key={category.id} className="text-slate-200 transition hover:bg-white/[0.025]">
                    <td className="px-5 py-3.5">
                      <span className="mr-2 text-xs font-semibold text-slate-500">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <button
                        type="button"
                        onClick={() => setDrilldownCategory(category)}
                        aria-label={`Lihat transaksi kategori ${category.name}`}
                        className="font-semibold text-left text-slate-100 underline decoration-slate-600 underline-offset-4 transition hover:text-emerald-300"
                      >
                        {category.name}
                      </button>
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold ${PILLAR_STYLES[category.pillar]}`}
                      >
                        {PILLAR_LABELS[category.pillar]}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right font-bold tabular-nums">
                      {formatRupiah(category.total)}
                    </td>
                    <td className="px-5 py-3.5 text-right tabular-nums text-slate-300">
                      {formatRupiah(category.average)}
                    </td>
                    <td className="px-5 py-3.5 text-right font-semibold tabular-nums text-slate-300">
                      {category.contribution.toFixed(1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {drilldownCategory && (
        <TransactionsDrilldownDialog
          title={`Transaksi · ${drilldownCategory.name}`}
          subtitle={selectedCycle ? formatCycleRangeLabel(selectedCycle.range) : dateRangeLabel}
          transactions={drilldownTransactions}
          accounts={accounts}
          categories={categories}
          onClose={() => setDrilldownCategory(null)}
        />
      )}
    </div>
  );
}
