'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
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
import { formatCompactRupiah, formatMonthLabel, formatRupiah } from '@/lib/format';
import {
  type BudgetCycleRange,
  type BudgetCycleStartDay,
  getBudgetCycleRange,
  getCurrentBudgetCycleMonth,
  isTransferTransaction,
  shiftMonth,
} from '@/lib/transactionUtils';
import type { Account, BudgetPillar, Category, Debt, Transaction } from '@/types/finance';

interface AnalysisViewProps {
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  debts: Debt[];
  onToast: (type: 'success' | 'error', text: string) => void;
}

type AnalysisCycleCount = 3 | 6 | 12;

interface CycleSummary {
  key: string;
  range: BudgetCycleRange;
  income: number;
  expense: number;
  transactionCount: number;
  needsExpense: number;
  wantsExpense: number;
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

function classifyCategoryPillar(category?: Category): BudgetPillar {
  if (category?.pillar) return category.pillar;
  const name = category?.name.toLocaleLowerCase('id-ID') ?? '';
  if (/tabung|saving|investasi|dana darurat/.test(name)) return 'savings';
  if (/makan|minum|transport|tagihan|utilitas|listrik|air|internet|pulsa|kesehatan|obat|rumah|sewa|kos|pendidikan|sekolah|sembako|dapur|bensin/.test(name)) {
    return 'needs';
  }
  return 'wants';
}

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

function formatCycleRangeLabel(range: BudgetCycleRange): string {
  const start = new Date(`${range.startDate}T00:00:00`);
  const end = new Date(`${range.endDate}T00:00:00`);
  const startOptions: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
    ...(start.getFullYear() !== end.getFullYear() ? { year: 'numeric' as const } : {}),
  };
  const endOptions: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  };
  return `${new Intl.DateTimeFormat('id-ID', startOptions).format(start)} – ${new Intl.DateTimeFormat(
    'id-ID',
    endOptions
  ).format(end)}`;
}

function getStoredCycleStartDay(): BudgetCycleStartDay {
  const storedValue = window.localStorage.getItem('budget_cycle_start_day');
  if (storedValue === 'last') return 'last';
  if (storedValue === null) return 1;
  const parsedValue = Number(storedValue);
  if (!Number.isInteger(parsedValue) || parsedValue < 1 || parsedValue > 31) {
    throw new Error('Tanggal mulai siklus anggaran tersimpan tidak valid.');
  }
  return parsedValue > 28 ? 'last' : parsedValue;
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
  onToast,
}: AnalysisViewProps) {
  const [cycleCount, setCycleCount] = useState<AnalysisCycleCount>(6);
  const [cycleStartDay, setCycleStartDay] = useState<BudgetCycleStartDay>(1);
  const [selectedCycleKey, setSelectedCycleKey] = useState<string | null>(null);

  useEffect(() => {
    const readCycleStartDay = () => {
      try {
        setCycleStartDay(getStoredCycleStartDay());
      } catch (error: unknown) {
        const message =
          error instanceof Error ? error.message : 'Gagal membaca pengaturan siklus anggaran.';
        onToast('error', message);
      }
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === 'budget_cycle_start_day') readCycleStartDay();
    };

    readCycleStartDay();
    window.addEventListener('storage', handleStorage);
    window.addEventListener('budget-cycle-settings-changed', readCycleStartDay);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('budget-cycle-settings-changed', readCycleStartDay);
    };
  }, [onToast]);

  const today = new Date();
  const todayDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const activeCycleKey = getCurrentBudgetCycleMonth(cycleStartDay, today);
  const categoryById = useMemo(
    () => new Map(categories.map((category) => [category.id, category])),
    [categories]
  );
  const analysis = useMemo(() => {
    const cycles: CycleSummary[] = Array.from({ length: cycleCount }, (_, index) => {
      const monthOffset = cycleCount - index - 1;
      const key = shiftMonth(activeCycleKey, -monthOffset);
      return {
        key,
        range: getBudgetCycleRange(key, cycleStartDay),
        income: 0,
        expense: 0,
        transactionCount: 0,
        needsExpense: 0,
        wantsExpense: 0,
        categoryTotals: new Map<string, number>(),
      };
    });
    const categoryTotals = new Map<string, number>();

    for (const transaction of transactions) {
      if (isTransferTransaction(transaction)) continue;
      if (transaction.type !== 'income' && transaction.type !== 'expense') continue;
      const transactionDate = transaction.date.slice(0, 10);
      const cycle = cycles.find(
        (candidate) =>
          transactionDate >= candidate.range.startDate &&
          transactionDate <= candidate.range.endDate
      );
      if (!cycle) continue;

      const amount = Number(transaction.amount);
      cycle.transactionCount += 1;
      if (transaction.type === 'income') {
        cycle.income += amount;
      } else {
        cycle.expense += amount;
        const categoryId = transaction.category_id ?? '__uncategorized__';
        categoryTotals.set(categoryId, (categoryTotals.get(categoryId) ?? 0) + amount);
        cycle.categoryTotals.set(
          categoryId,
          (cycle.categoryTotals.get(categoryId) ?? 0) + amount
        );
        const category =
          transaction.category_id === null
            ? undefined
            : categoryById.get(transaction.category_id);
        if (classifyCategoryPillar(category) === 'needs') {
          cycle.needsExpense += amount;
        } else if (classifyCategoryPillar(category) === 'wants') {
          cycle.wantsExpense += amount;
        }
      }
    }

    const activeCycles = cycles.filter((cycle) => cycle.transactionCount > 0);
    const completedCycles = activeCycles.filter((cycle) => cycle.key !== activeCycleKey);
    const totalIncome = activeCycles.reduce((sum, cycle) => sum + cycle.income, 0);
    const totalExpense = activeCycles.reduce((sum, cycle) => sum + cycle.expense, 0);
    const completedIncome = completedCycles.reduce((sum, cycle) => sum + cycle.income, 0);
    const completedExpense = completedCycles.reduce((sum, cycle) => sum + cycle.expense, 0);
    const completedCycleDivisor = completedCycles.length || 1;
    const categoriesByExpense = summarizeCategories(
      categoryTotals,
      categoryById,
      totalExpense,
      activeCycles.length || 1
    );
    const completedNeedsExpense = completedCycles.reduce(
      (sum, cycle) => sum + cycle.needsExpense,
      0
    );
    const completedOtherExpense = completedCycles.reduce(
      (sum, cycle) =>
        sum +
        Array.from(cycle.categoryTotals.entries()).reduce((categorySum, [id, amount]) => {
          const category = id === '__uncategorized__' ? undefined : categoryById.get(id);
          return categorySum + (isOtherCategory(category) ? amount : 0);
        }, 0),
      0
    );
    const completedCategoryTotals = new Map<string, number>();
    for (const cycle of completedCycles) {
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
    const latestCompletedCycle = completedCycles[completedCycles.length - 1] ?? null;
    const previousCompletedCycle = completedCycles[completedCycles.length - 2] ?? null;
    const averageIncome = completedIncome / completedCycleDivisor;
    const averageExpense = completedExpense / completedCycleDivisor;
    const averageNetSavings = (completedIncome - completedExpense) / completedCycleDivisor;

    return {
      cycles,
      activeCycleCount: activeCycles.length,
      completedCycleCount: completedCycles.length,
      totalIncome,
      totalExpense,
      completedIncome,
      completedExpense,
      averageIncome,
      averageExpense,
      averageNetSavings,
      savingsRate:
        completedIncome > 0
          ? ((completedIncome - completedExpense) / completedIncome) * 100
          : 0,
      averageNeedsExpense: completedNeedsExpense / completedCycleDivisor,
      completedOtherExpense,
      completedCategorizedExpense,
      latestCycle,
      latestCompletedCycle,
      previousCompletedCycle,
      categories: categoriesByExpense,
    };
  }, [activeCycleKey, categoryById, cycleCount, cycleStartDay, transactions]);

  const activeDebts = debts.filter((debt) => debt.status === 'active');
  const totalReceivable = activeDebts
    .filter((debt) => debt.type === 'receivable')
    .reduce(
      (sum, debt) => sum + Math.max(0, Number(debt.total_amount) - Number(debt.paid_amount)),
      0
    );
  const totalPayable = activeDebts
    .filter((debt) => debt.type === 'payable')
    .reduce(
      (sum, debt) => sum + Math.max(0, Number(debt.total_amount) - Number(debt.paid_amount)),
      0
    );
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
  const totalAccountBalance = accounts.reduce(
    (sum, account) => sum + Number(account.balance ?? 0),
    0
  );
  const emergencyFundMonths =
    analysis.averageNeedsExpense > 0
      ? totalAccountBalance / analysis.averageNeedsExpense
      : null;
  const debtServiceRatio =
    analysis.averageIncome > 0
      ? (totalPayable / analysis.averageIncome) * 100
      : null;
  const otherExpenseShare =
    analysis.completedExpense > 0
      ? (analysis.completedOtherExpense / analysis.completedExpense) * 100
      : null;
  const categoryClarity =
    analysis.completedExpense > 0
      ? (analysis.completedCategorizedExpense / analysis.completedExpense) * 100
      : null;
  const currentNetWorth = totalAccountBalance + totalReceivable - totalPayable;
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
  const selectedCycle =
    analysis.cycles.find((cycle) => cycle.key === selectedCycleKey) ?? null;
  const visibleCategories = selectedCycle
    ? summarizeCategories(selectedCycle.categoryTotals, categoryById, selectedCycle.expense, 1)
    : analysis.categories;
  const chartData = analysis.cycles.map((cycle) => ({
    key: cycle.key,
    income: cycle.income,
    expense: cycle.expense,
  }));
  const cycleLabels = new Map(
    analysis.cycles.map((cycle) => [cycle.key, formatCycleRangeLabel(cycle.range)])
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
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-slate-400">Rentang</span>
          <select
            value={cycleCount}
            onChange={(event) => setCycleCount(Number(event.target.value) as AnalysisCycleCount)}
            className="rounded-xl border border-white/[0.1] bg-slate-800 px-3 py-2.5 pr-8 text-sm font-semibold text-slate-100 focus:border-emerald-500/50 focus:outline-none"
          >
            <option value={3}>3 Siklus Terakhir</option>
            <option value={6}>6 Siklus Terakhir</option>
            <option value={12}>12 Siklus Terakhir</option>
          </select>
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
              Saldo seluruh dompet ÷ rata-rata kebutuhan per siklus selesai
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
            Rata-Rata Pemasukan / Siklus
          </div>
          <p className="mt-3 text-2xl font-extrabold tabular-nums text-slate-50">
            {formatRupiah(analysis.averageIncome)}
          </p>
          {renderChange(averageIncomeChange, true)}
        </article>
        <article className={averageCardClass}>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-rose-300">
            <TrendingDown className="h-4 w-4" />
            Rata-Rata Pengeluaran / Siklus
          </div>
          <p className="mt-3 text-2xl font-extrabold tabular-nums text-slate-50">
            {formatRupiah(analysis.averageExpense)}
          </p>
          {renderChange(averageExpenseChange, false)}
        </article>
        <article className={averageCardClass}>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-sky-300">
            <Wallet className="h-4 w-4" />
            Rata-Rata Tabungan Bersih / Siklus
          </div>
          <p
            className={`mt-3 text-2xl font-extrabold tabular-nums ${
              analysis.averageNetSavings >= 0 ? 'text-emerald-300' : 'text-rose-300'
            }`}
          >
            {formatRupiah(analysis.averageNetSavings)}
          </p>
          {renderChange(averageSavingsChange, true)}
        </article>
        <article className={averageCardClass}>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-amber-300">
            <BarChart3 className="h-4 w-4" />
            Rasio Penghematan
          </div>
          <p
            className={`mt-3 text-2xl font-extrabold tabular-nums ${
              analysis.savingsRate >= 0 ? 'text-amber-200' : 'text-rose-300'
            }`}
          >
            {analysis.savingsRate.toFixed(1)}%
          </p>
          <p className="mt-1 text-[11px] text-slate-500">Tabungan bersih dibanding total pemasukan</p>
          {renderChange(savingsRateChange, true)}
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
          {analysis.totalIncome === 0 && analysis.totalExpense === 0 ? (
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
                      setSelectedCycleKey(chartData[index]?.key ?? null)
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
                      setSelectedCycleKey(chartData[index]?.key ?? null)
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
                onClick={() => setSelectedCycleKey(cycle.key)}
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
              Saldo terkini disesuaikan arus kas non-transfer; riwayat hutang memakai posisi aktif saat ini karena snapshot historis tidak tersedia.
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
                {' · '}transfer tidak dihitung.
              </p>
            </div>
            {selectedCycle && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full border border-sky-400/20 bg-sky-400/10 px-2.5 py-1 text-xs font-semibold text-sky-200">
                  Menampilkan: {formatMonthLabel(selectedCycle.key, true)}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedCycleKey(null)}
                  className="rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs font-semibold text-slate-300 transition hover:border-white/20 hover:text-white"
                >
                  Reset ke Semua Siklus
                </button>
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
                      <span className="font-semibold">{category.name}</span>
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
    </div>
  );
}
