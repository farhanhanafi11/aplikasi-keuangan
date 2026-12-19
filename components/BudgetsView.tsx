'use client';

import { Fragment, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CalendarRange,
  Lock,
  Loader2,
  Pencil,
  PieChart,
  Plus,
  RotateCcw,
  Sparkles,
  Target,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  formatCycleRangeLabel,
  getErrorMessage,
  formatMonthLabel,
  formatRupiah,
} from '@/lib/format';
import { resolveCategoryIconName } from '@/lib/categoryIcons';
import { CategoryIconPicker } from './CategoryIconPicker';
import { AnimatedNumber } from './AnimatedNumber';
import { ConfirmDialog } from './ConfirmDialog';
import { CustomDatePicker } from './CustomDatePicker';
import type {
  Account,
  AccountType,
  Budget,
  BudgetPillar,
  BudgetPillarRatios,
  BudgetRolloverChoice,
  BudgetStrategyId,
  Category,
  RecurringBill,
  RecurringBillPayment,
  Transaction,
} from '@/types/finance';
import { CategoryIcon } from './CategoryIcon';
import { RupiahInput } from './RupiahInput';
import { RecurringBillsPanel } from './RecurringBillsPanel';
import { TransactionsDrilldownDialog } from './TransactionsDrilldownDialog';
import {
  type BudgetIncomeSource,
  type BudgetRolloverAction,
  type BudgetCycleStartDay,
  classifyCategoryPillar,
  getBudgetCycleIncome,
  getBudgetCycleRange,
  getBudgetBaseBudget,
  getBudgetIncomeForSource,
  getBudgetTotalWithRollover,
  getCurrentBudgetCycleMonth,
  getEndOfMonthSalaryIncome,
  getNetBudgetUsed,
  isAccountIncludedInBudget,
  isSavingsContribution,
  isSavingsGoalTransaction,
  isTransferTransaction,
  shiftMonth,
} from '@/lib/transactionUtils';

interface BudgetsViewProps {
  userId: string;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  recurringBills: RecurringBill[];
  recurringBillPayments: RecurringBillPayment[];
  cycleStartDay: BudgetCycleStartDay;
  budgetIncomeSource: BudgetIncomeSource;
  strategyId: BudgetStrategyId;
  customRatios: BudgetPillarRatios;
  manualBudgetOverrides: Record<string, number>;
  budgetRolloverActions: Record<string, BudgetRolloverChoice>;
  onSaveCycleStartDay: (startDay: BudgetCycleStartDay) => Promise<void>;
  onSaveBudgetSettings: (updates: {
    budgetIncomeSource?: BudgetIncomeSource;
    strategyId?: BudgetStrategyId;
    customRatios?: BudgetPillarRatios;
    manualBudgetOverrides?: Record<string, number>;
    rolloverActions?: Record<string, BudgetRolloverChoice>;
  }) => Promise<void>;
  onRefresh: () => Promise<void>;
  onNavigateToWallets: () => void;
  onToast: (type: 'success' | 'error', text: string) => void;
}

type AllocationMethod = 'equal' | 'proportional';
type ModalType = 'category' | 'budget' | 'total' | 'allocation' | 'overage' | null;
interface UsageChartCategory {
  id: string;
  name: string;
  pillar: BudgetPillar;
  amount: number;
  percent: number;
  color: string;
}

interface AllocationEditorState {
  pillar: BudgetPillar;
  method: AllocationMethod;
  amounts: Record<string, number>;
  locked: Record<string, boolean>;
}

const PILLARS: {
  id: BudgetPillar;
  label: string;
  description: string;
  iconClass: string;
  accentClass: string;
}[] = [
  {
    id: 'needs',
    label: 'KEBUTUHAN',
    description: 'Kebutuhan pokok, rumah tangga, dan kewajiban rutin.',
    iconClass: 'bg-emerald-500/15 text-emerald-400',
    accentClass: 'border-l-emerald-500',
  },
  {
    id: 'wants',
    label: 'KEINGINAN',
    description: 'Hiburan, gaya hidup, dan pengeluaran pilihan.',
    iconClass: 'bg-amber-500/15 text-amber-400',
    accentClass: 'border-l-amber-500',
  },
  {
    id: 'savings',
    label: 'TABUNGAN',
    description: 'Tabungan, dana darurat, dan tujuan keuangan.',
    iconClass: 'bg-sky-500/15 text-sky-400',
    accentClass: 'border-l-sky-500',
  },
];

const STRATEGIES: Record<Exclude<BudgetStrategyId, 'custom'>, { label: string; ratios: BudgetPillarRatios }> = {
  balanced: {
    label: '50 / 30 / 20 — Standar Keluarga Seimbang',
    ratios: { needs: 50, wants: 30, savings: 20 },
  },
  goals: {
    label: '50 / 20 / 30 — Fokus Dana Darurat & Tujuan',
    ratios: { needs: 50, wants: 20, savings: 30 },
  },
  acceleration: {
    label: '40 / 20 / 40 — Akselerasi Tabungan & Investasi',
    ratios: { needs: 40, wants: 20, savings: 40 },
  },
};

const PILLAR_LABELS: Record<BudgetPillar, string> = {
  needs: 'Kebutuhan',
  wants: 'Keinginan',
  savings: 'Tabungan',
};

const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  bank: 'Bank',
  ewallet: 'E-Wallet',
  cash: 'Tunai',
  investment: 'Investasi',
};

const USAGE_CHART_COLORS = [
  '#34d399',
  '#38bdf8',
  '#a78bfa',
  '#fbbf24',
  '#fb7185',
  '#60a5fa',
  '#2dd4bf',
  '#c084fc',
  '#f97316',
  '#94a3b8',
];

async function getAuthenticatedUserId(): Promise<string> {
  const { data, error } = await supabase.auth.getUser();
  if (error) throw error;
  if (!data.user?.id) throw new Error('Sesi pengguna tidak ditemukan. Silakan masuk kembali.');
  return data.user.id;
}

export function BudgetsView({
  userId,
  accounts,
  categories,
  transactions,
  budgets,
  recurringBills,
  recurringBillPayments,
  cycleStartDay: savedCycleStartDay,
  budgetIncomeSource,
  strategyId,
  customRatios,
  manualBudgetOverrides,
  budgetRolloverActions,
  onSaveCycleStartDay,
  onSaveBudgetSettings,
  onRefresh,
  onNavigateToWallets,
  onToast,
}: BudgetsViewProps) {
  const [selectedMonth, setSelectedMonth] = useState(() =>
    getCurrentBudgetCycleMonth(savedCycleStartDay, new Date())
  );
  const [previousSavedCycleStartDay, setPreviousSavedCycleStartDay] =
    useState(savedCycleStartDay);
  const [cycleStartDay, setCycleStartDay] = useState<BudgetCycleStartDay>(savedCycleStartDay);
  const [cycleSettingsOpen, setCycleSettingsOpen] = useState(false);
  const [isSavingCycleSettings, setIsSavingCycleSettings] = useState(false);
  const [cycleSettingsError, setCycleSettingsError] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalType>(null);
  const [savingAction, setSavingAction] = useState<string | null>(null);
  const [selectedPillar, setSelectedPillar] = useState<BudgetPillar>('needs');
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [categoryName, setCategoryName] = useState('');
  const [categoryIcon, setCategoryIcon] = useState('tag');
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [categoryBudgetAmount, setCategoryBudgetAmount] = useState(0);
  const [manualTotalAmount, setManualTotalAmount] = useState(0);
  const [allocationEditor, setAllocationEditor] = useState<AllocationEditorState | null>(null);
  const [activeUsageChartItem, setActiveUsageChartItem] = useState<string | null>(null);
  const [drilldownCategory, setDrilldownCategory] = useState<UsageChartCategory | null>(null);
  const [categoryToDelete, setCategoryToDelete] = useState<Category | null>(null);

  if (previousSavedCycleStartDay !== savedCycleStartDay) {
    setPreviousSavedCycleStartDay(savedCycleStartDay);
    setCycleStartDay(savedCycleStartDay);
    setSelectedMonth(getCurrentBudgetCycleMonth(savedCycleStartDay, new Date()));
    setCycleSettingsError(null);
  }

  const updateManualBudgetOverrides = (
    update: (current: Record<string, number>) => Record<string, number>
  ) => {
    void onSaveBudgetSettings({
      manualBudgetOverrides: update(manualBudgetOverrides),
    });
  };
  const updateRolloverAction = (action: BudgetRolloverAction) => {
    const next = { ...budgetRolloverActions };
    if (action) next[selectedMonth] = action;
    else delete next[selectedMonth];
    void onSaveBudgetSettings({ rolloverActions: next });
  };

  const expenseCategories = useMemo(
    () => categories.filter((category) => category.type === 'expense'),
    [categories]
  );
  const categoriesByPillar = useMemo(() => {
    const groups: Record<BudgetPillar, Category[]> = { needs: [], wants: [], savings: [] };
    for (const category of expenseCategories) {
      const pillar = classifyCategoryPillar(category);
      groups[pillar].push(category);
    }
    return groups;
  }, [expenseCategories]);

  const categoryById = useMemo(
    () => new Map(categories.map((category) => [category.id, category])),
    [categories]
  );
  const monthBudgets = useMemo(
    () => budgets.filter((budget) => budget.month === selectedMonth),
    [budgets, selectedMonth]
  );
  const budgetByCategory = useMemo(
    () => new Map(monthBudgets.map((budget) => [budget.category_id, budget])),
    [monthBudgets]
  );
  const paidRecurringBillIds = useMemo(
    () => new Set(recurringBillPayments
      .filter((payment) => payment.cycle_key === selectedMonth)
      .map((payment) => payment.bill_id)),
    [recurringBillPayments, selectedMonth]
  );
  const cycleRange = useMemo(
    () => getBudgetCycleRange(selectedMonth, cycleStartDay),
    [selectedMonth, cycleStartDay]
  );
  const previousCycleRange = useMemo(
    () => getBudgetCycleRange(shiftMonth(selectedMonth, -1), cycleStartDay),
    [selectedMonth, cycleStartDay]
  );
  const cycleBeforePreviousRange = useMemo(
    () => getBudgetCycleRange(shiftMonth(selectedMonth, -2), cycleStartDay),
    [selectedMonth, cycleStartDay]
  );
  const accountById = useMemo(
    () => new Map(accounts.map((account) => [account.id, account])),
    [accounts]
  );
  const previousMonth = shiftMonth(selectedMonth, -1);
  const monthlyTransactions = useMemo(
    () =>
      transactions.filter((transaction) => {
        const transactionDate = transaction.date.slice(0, 10);
        return transactionDate >= cycleRange.startDate && transactionDate <= cycleRange.endDate;
      }),
    [transactions, cycleRange]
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
    [transactions, previousCycleRange]
  );
  const monthlyIncome = useMemo(
    () => getBudgetCycleIncome(transactions, cycleRange, accounts),
    [transactions, cycleRange, accounts]
  );
  const previousCycleIncome = useMemo(
    () => getBudgetCycleIncome(transactions, previousCycleRange, accounts),
    [transactions, previousCycleRange, accounts]
  );
  const cycleBeforePreviousIncome = useMemo(
    () => getBudgetCycleIncome(transactions, cycleBeforePreviousRange, accounts),
    [transactions, cycleBeforePreviousRange, accounts]
  );
  const endOfMonthSalaryIncome = useMemo(
    () => getEndOfMonthSalaryIncome(transactions, selectedMonth, accounts),
    [transactions, selectedMonth, accounts]
  );
  const previousEndOfMonthSalaryIncome = useMemo(
    () => getEndOfMonthSalaryIncome(transactions, previousMonth, accounts),
    [transactions, previousMonth, accounts]
  );
  const automaticBudgetIncome = useMemo(() => {
    return getBudgetIncomeForSource(
      budgetIncomeSource,
      monthlyIncome,
      previousCycleIncome,
      endOfMonthSalaryIncome
    );
  }, [budgetIncomeSource, endOfMonthSalaryIncome, monthlyIncome, previousCycleIncome]);
  const previousAutomaticBudgetIncome = getBudgetIncomeForSource(
    budgetIncomeSource,
    previousCycleIncome,
    cycleBeforePreviousIncome,
    previousEndOfMonthSalaryIncome
  );
  const hasManualTotal = Object.prototype.hasOwnProperty.call(manualBudgetOverrides, selectedMonth);
  const baseBudget = getBudgetBaseBudget(
    selectedMonth,
    automaticBudgetIncome,
    manualBudgetOverrides
  );
  const previousCycleTotalUsed = useMemo(
    () =>
      previousCycleTransactions
        .filter(
          (transaction) =>
            transaction.type === 'expense' &&
            !isTransferTransaction(transaction) &&
            isAccountIncludedInBudget(accountById.get(transaction.account_id))
        )
        .reduce((sum, transaction) => sum + Number(transaction.amount), 0),
    [accountById, previousCycleTransactions]
  );
  const totalBudgetSiklusLalu = getBudgetBaseBudget(
    previousMonth,
    previousAutomaticBudgetIncome,
    manualBudgetOverrides
  );
  const sisaSiklusLalu = totalBudgetSiklusLalu - previousCycleTotalUsed;
  const rolloverAction = budgetRolloverActions[selectedMonth] ?? null;
  const rolloverAmount =
    rolloverAction === 'rollover' && sisaSiklusLalu > 0 ? sisaSiklusLalu : 0;
  const totalBudget = getBudgetTotalWithRollover(
    baseBudget,
    totalBudgetSiklusLalu,
    previousCycleTotalUsed,
    rolloverAction === 'rollover'
  );
  const totalUsed = useMemo(
    () => getNetBudgetUsed(monthlyTransactions, accounts),
    [accounts, monthlyTransactions]
  );
  const remainingBudget = totalBudget - totalUsed;
  const totalWalletBalance = accounts.reduce((sum, account) => sum + Number(account.balance ?? 0), 0);
  const totalTagihanBelumBayar = recurringBills
    .filter(
      (bill) =>
        bill.is_active &&
        bill.last_paid_cycle !== selectedMonth &&
        !paidRecurringBillIds.has(bill.id)
    )
    .reduce((sum, bill) => sum + Number(bill.amount), 0);
  const freeSpendableBudget = remainingBudget - totalTagihanBelumBayar;
  const today = new Date();
  const currentCycleMonth = getCurrentBudgetCycleMonth(cycleStartDay, today);
  const cycleStart = new Date(`${cycleRange.startDate}T00:00:00`);
  const cycleEnd = new Date(`${cycleRange.endDate}T00:00:00`);
  const totalDays = Math.max(0, Math.round((cycleEnd.getTime() - cycleStart.getTime()) / 86400000) + 1);
  const todayDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const remainingDays =
    selectedMonth === currentCycleMonth
      ? todayDate >= cycleRange.startDate && todayDate <= cycleRange.endDate
        ? Math.max(0, Math.round((cycleEnd.getTime() - new Date(`${todayDate}T00:00:00`).getTime()) / 86400000) + 1)
        : totalDays
      : selectedMonth > currentCycleMonth
        ? totalDays
        : 0;
  const dailySafeLimit = remainingDays > 0 ? Math.max(0, freeSpendableBudget) / remainingDays : 0;

  const activeRatios = strategyId === 'custom' ? customRatios : STRATEGIES[strategyId].ratios;
  const ratiosTotal = activeRatios.needs + activeRatios.wants + activeRatios.savings;
  const ratiosAreValid = Math.abs(ratiosTotal - 100) < 0.000001;
  const overallPercent = totalBudget > 0
    ? Math.max(0, (totalUsed / totalBudget) * 100)
    : totalUsed > 0
      ? 100
      : 0;
  const overallProgressClass =
    overallPercent > 100 ? 'bg-red-500' : overallPercent >= 80 ? 'bg-amber-500' : 'bg-emerald-500';

  const spentByCategory = useMemo(() => {
    const totals = new Map<string, number>();
    for (const transaction of monthlyTransactions) {
      if (isTransferTransaction(transaction)) continue;
      if (transaction.category_id && transaction.type === 'expense') {
        totals.set(
          transaction.category_id,
          (totals.get(transaction.category_id) ?? 0) + Number(transaction.amount)
        );
      }
    }
    return totals;
  }, [monthlyTransactions]);

  const usageChartCategories = useMemo<UsageChartCategory[]>(() => {
    const totals = new Map(spentByCategory);
    for (const transaction of monthlyTransactions) {
      if (
        transaction.type === 'expense' &&
        !isTransferTransaction(transaction) &&
        !transaction.category_id
      ) {
        totals.set('__uncategorized__', (totals.get('__uncategorized__') ?? 0) + Number(transaction.amount));
      }
    }

    return Array.from(totals.entries())
      .filter(([, amount]) => amount > 0)
      .map(([id, amount]) => {
        const category = id.startsWith('__') ? undefined : categoryById.get(id);
        const pillar = classifyCategoryPillar(category);
        const name = id === '__uncategorized__' ? 'Tanpa Kategori' : category?.name ?? 'Kategori';
        return {
          id,
          name,
          pillar,
          amount,
          percent: totalBudget > 0 ? (amount / totalBudget) * 100 : 0,
          color: '',
        };
      })
      .sort((first, second) => second.amount - first.amount)
      .map((category, index) => ({ ...category, color: USAGE_CHART_COLORS[index % USAGE_CHART_COLORS.length] }));
  }, [spentByCategory, monthlyTransactions, categoryById, totalBudget]);

  const usageChartPercent = usageChartCategories.reduce((sum, category) => sum + category.percent, 0);
  const usageChartRemainingPercent = Math.max(0, 100 - usageChartPercent);
  const usageChartScale = Math.max(100, usageChartPercent);
  const usageChartCircumference = 2 * Math.PI * 56;
  const usageChartSegments = [
    ...usageChartCategories.map((category) => ({
      id: category.id,
      label: category.name,
      amount: category.amount,
      percent: category.percent,
      color: category.color,
      isRemaining: false,
    })),
    ...(usageChartRemainingPercent > 0
      ? [{
          id: '__remaining__',
          label: 'Sisa Budget',
          amount: Math.max(0, totalBudget - usageChartCategories.reduce((sum, category) => sum + category.amount, 0)),
          percent: usageChartRemainingPercent,
          color: '#475569',
          isRemaining: true,
        }]
      : []),
  ];
  const selectedUsageChartSegment = usageChartSegments.find((segment) => segment.id === activeUsageChartItem);
  const openUsageChartDrilldown = (categoryId: string) => {
    const category = usageChartCategories.find((item) => item.id === categoryId);
    if (category) setDrilldownCategory(category);
  };
  const drilldownTransactions = useMemo(() => {
    if (!drilldownCategory) return [];
    return monthlyTransactions.filter(
      (transaction) =>
        transaction.type === 'expense' &&
        !isTransferTransaction(transaction) &&
        (drilldownCategory.id === '__uncategorized__'
          ? !transaction.category_id
          : transaction.category_id === drilldownCategory.id)
    );
  }, [drilldownCategory, monthlyTransactions]);

  const getPillarTotals = (pillar: BudgetPillar) => {
    const pillarCategories = categoriesByPillar[pillar];
    const allocated = pillarCategories.reduce(
      (sum, category) => sum + Number(budgetByCategory.get(category.id)?.amount ?? 0),
      0
    );
    const accountById = new Map(accounts.map((account) => [account.id, account]));
    let goalContributions = 0;
    const spent = monthlyTransactions.reduce((sum, transaction) => {
      const category = transaction.category_id
        ? categoryById.get(transaction.category_id)
        : undefined;
      const categoryPillar = classifyCategoryPillar(category);
      const isSavings = isSavingsContribution(transaction, categoryPillar);

      if (pillar === 'savings') {
        if (isSavings && isSavingsGoalTransaction(transaction)) {
          goalContributions += Number(transaction.amount);
        }
        return isSavings ? sum + Number(transaction.amount) : sum;
      }

      if (
        transaction.type === 'expense' &&
        !isAccountIncludedInBudget(accountById.get(transaction.account_id))
      ) {
        return sum;
      }

      if (isTransferTransaction(transaction) || isSavings) return sum;
      return transaction.type === 'expense' && categoryPillar === pillar
        ? sum + Number(transaction.amount)
        : sum;
    }, 0);

    return {
      categories: pillarCategories,
      allocated,
      spent,
      goalContributions,
      limit: Math.round((totalBudget * activeRatios[pillar]) / 100),
    };
  };

  const buildCrossPillarReallocation = (pillar: BudgetPillar) => {
    const targetTotals = getPillarTotals(pillar);
    const requiredAmount = Math.max(0, targetTotals.spent - targetTotals.limit);
    const ratios = { ...activeRatios };
    let remainingAmount = requiredAmount;

    if (totalBudget <= 0 || requiredAmount <= 0) {
      return { ratios, requiredAmount, remainingAmount, canCover: requiredAmount <= 0 };
    }

    const donorOrder = (['wants', 'savings', 'needs'] as BudgetPillar[]).filter(
      (candidate) => candidate !== pillar
    );
    for (const donor of donorOrder) {
      if (remainingAmount <= 0) break;
      const donorTotals = getPillarTotals(donor);
      const available = Math.max(0, donorTotals.limit - donorTotals.spent);
      const movedAmount = Math.min(available, remainingAmount);
      const movedPercent = (movedAmount / totalBudget) * 100;
      ratios[donor] = Math.max(0, ratios[donor] - movedPercent);
      ratios[pillar] += movedPercent;
      remainingAmount -= movedAmount;
    }

    ratios[pillar] += 100 - (ratios.needs + ratios.wants + ratios.savings);
    return {
      ratios,
      requiredAmount,
      remainingAmount: Math.max(0, remainingAmount),
      canCover: remainingAmount <= 0.5,
    };
  };

  const applyCrossPillarReallocation = () => {
    const plan = buildCrossPillarReallocation(selectedPillar);
    if (!plan.canCover) {
      onToast('error', `Sisa pilar lain belum cukup. Kekurangan ${formatRupiah(plan.remainingAmount)}.`);
      return;
    }
    void onSaveBudgetSettings({ customRatios: plan.ratios, strategyId: 'custom' });
    setModal(null);
    onToast('success', `Rasio ${PILLAR_LABELS[selectedPillar]} disesuaikan dari sisa pilar lain.`);
  };

  const applyAutomaticOverageRatios = () => {
    const pillarSpending = {
      needs: getPillarTotals('needs').spent,
      wants: getPillarTotals('wants').spent,
      savings: getPillarTotals('savings').spent,
    };
    const totalPillarSpending = pillarSpending.needs + pillarSpending.wants + pillarSpending.savings;
    if (totalPillarSpending <= 0) {
      onToast('error', 'Belum ada pemakaian pilar untuk menghitung rasio otomatis.');
      return;
    }

    const needs = (pillarSpending.needs / totalPillarSpending) * 100;
    const wants = (pillarSpending.wants / totalPillarSpending) * 100;
    void onSaveBudgetSettings({
      customRatios: { needs, wants, savings: 100 - needs - wants },
      strategyId: 'custom',
    });
    setModal(null);
    onToast(
      'success',
      totalPillarSpending > totalBudget
        ? 'Rasio disesuaikan berdasarkan pemakaian. Total pengeluaran tetap melebihi budget; pertimbangkan menaikkan plafon.'
        : 'Rasio ketiga pilar berhasil disesuaikan berdasarkan pemakaian bulan ini.'
    );
  };

  const applyOverageBudgetIncrease = () => {
    const targetRatio = activeRatios[selectedPillar];
    if (targetRatio <= 0) {
      onToast('error', 'Persentase pilar 0%, jadi plafon baru tidak dapat dihitung. Atur rasio terlebih dahulu.');
      return;
    }

    const spent = getPillarTotals(selectedPillar).spent;
    const newBudget = Math.ceil(spent / (targetRatio / 100));
    if (!Number.isFinite(newBudget) || newBudget < 0) {
      onToast('error', 'Plafon budget baru tidak valid.');
      return;
    }

    updateManualBudgetOverrides((current) => ({
      ...current,
      [selectedMonth]: Math.max(0, newBudget - rolloverAmount),
    }));
    setModal(null);
    onToast('success', `Budget manual bulan ini dinaikkan menjadi ${formatRupiah(newBudget)}.`);
  };

  const redistributeAllocation = (
    pillar: BudgetPillar,
    amounts: Record<string, number>,
    locked: Record<string, boolean>,
    method: AllocationMethod
  ) => {
    const pillarCategories = categoriesByPillar[pillar];
    const unlockedCategories = pillarCategories.filter((category) => !locked[category.id]);
    if (unlockedCategories.length === 0) return amounts;

    const lockedTotal = pillarCategories.reduce(
      (sum, category) => sum + (locked[category.id] ? Number(amounts[category.id] ?? 0) : 0),
      0
    );
    const remaining = Math.max(0, Math.round(getPillarTotals(pillar).limit - lockedTotal));
    const weights = unlockedCategories.map((category) => {
      const currentBudget = Number(budgetByCategory.get(category.id)?.amount ?? 0);
      const spent = spentByCategory.get(category.id) ?? 0;
      return method === 'proportional'
        ? currentBudget > 0
          ? currentBudget
          : spent > 0
            ? spent
            : 0
        : 1;
    });
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
    const effectiveWeights =
      method === 'proportional' && totalWeight === 0
        ? unlockedCategories.map(() => 1)
        : weights;
    const effectiveTotalWeight = effectiveWeights.reduce((sum, weight) => sum + weight, 0);
    const proposedAmounts = effectiveWeights.map((weight) =>
      Math.floor((remaining * weight) / effectiveTotalWeight)
    );
    const allocated = proposedAmounts.reduce((sum, amount) => sum + amount, 0);
    proposedAmounts[0] += remaining - allocated;
    const nextAmounts = { ...amounts };

    unlockedCategories.forEach((category, index) => {
      nextAmounts[category.id] = proposedAmounts[index];
    });

    return nextAmounts;
  };

  const openAllocationModal = (pillar: BudgetPillar) => {
    const initialAmounts: Record<string, number> = Object.fromEntries(
      categoriesByPillar[pillar].map((category) => [
        category.id,
        Number(budgetByCategory.get(category.id)?.amount ?? 0),
      ])
    );
    const unlocked: Record<string, boolean> = Object.fromEntries(
      categoriesByPillar[pillar].map((category) => [category.id, false])
    );
    const method: AllocationMethod = 'equal';
    setAllocationEditor({
      pillar,
      method,
      amounts: redistributeAllocation(pillar, initialAmounts, unlocked, method),
      locked: unlocked,
    });
    setModal('allocation');
  };

  const handleAllocationMethodChange = (method: AllocationMethod) => {
    setAllocationEditor((current) => {
      if (!current) return current;
      return {
        ...current,
        method,
        amounts: redistributeAllocation(current.pillar, current.amounts, current.locked, method),
      };
    });
  };

  const handleAllocationAmountChange = (categoryId: string, amount: number) => {
    setAllocationEditor((current) => {
      if (!current) return current;
      const amounts = { ...current.amounts, [categoryId]: amount };
      const locked = { ...current.locked, [categoryId]: true };
      return {
        ...current,
        amounts: redistributeAllocation(current.pillar, amounts, locked, current.method),
        locked,
      };
    });
  };

  const handleAllocationLockToggle = (categoryId: string) => {
    setAllocationEditor((current) => {
      if (!current) return current;
      const locked = { ...current.locked, [categoryId]: !current.locked[categoryId] };
      return {
        ...current,
        amounts: redistributeAllocation(current.pillar, current.amounts, locked, current.method),
        locked,
      };
    });
  };

  const openCategoryModal = (pillar: BudgetPillar, category?: Category) => {
    setSelectedPillar(pillar);
    setEditingCategory(category ?? null);
    setCategoryName(category?.name ?? '');
    setCategoryIcon(category ? resolveCategoryIconName(category.icon, category.name) : 'tag');
    setModal('category');
  };

  const openCategoryBudgetModal = (category: Category) => {
    setSelectedCategoryId(category.id);
    setCategoryBudgetAmount(Number(budgetByCategory.get(category.id)?.amount ?? 0));
    setModal('budget');
  };

  const openTotalBudgetModal = () => {
    setManualTotalAmount(Number(baseBudget));
    setModal('total');
  };

  const handleSaveTotalBudget = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!Number.isFinite(manualTotalAmount) || manualTotalAmount < 0) {
      onToast('error', 'Total budget harus berupa angka nol atau lebih.');
      return;
    }
    updateManualBudgetOverrides((current) => ({ ...current, [selectedMonth]: manualTotalAmount }));
    setModal(null);
  };

  const clearManualTotal = () => {
    updateManualBudgetOverrides((current) => {
      const next = { ...current };
      delete next[selectedMonth];
      return next;
    });
    setModal(null);
  };

  const handleSaveCategory = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedName = categoryName.trim();
    if (!trimmedName) {
      onToast('error', 'Nama subkategori wajib diisi.');
      return;
    }

    setSavingAction('category');
    try {
      const result = editingCategory
        ? await supabase
            .from('categories')
            .update({ name: trimmedName, icon: categoryIcon, pillar: selectedPillar })
            .eq('id', editingCategory.id)
            .eq('user_id', userId)
        : await supabase.from('categories').insert({
            user_id: userId,
            name: trimmedName,
            type: 'expense',
            icon: categoryIcon,
            pillar: selectedPillar,
          });

      if (result.error) throw result.error;
      await onRefresh();
      onToast('success', editingCategory ? 'Subkategori berhasil diperbarui.' : 'Subkategori berhasil ditambahkan.');
      setModal(null);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Gagal menyimpan subkategori.';
      onToast('error', message);
    } finally {
      setSavingAction(null);
    }
  };

  const handleDeleteCategory = async (category: Category) => {
    setSavingAction(`category:${category.id}`);
    try {
      const { error } = await supabase
        .from('categories')
        .delete()
        .eq('id', category.id)
        .eq('user_id', userId);
      if (error) throw error;
      await onRefresh();
      onToast('success', `Subkategori "${category.name}" berhasil dihapus.`);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Gagal menghapus subkategori.';
      onToast('error', message);
    } finally {
      setSavingAction(null);
    }
  };

  const handleSaveCategoryBudget = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedCategoryId || !Number.isFinite(categoryBudgetAmount) || categoryBudgetAmount < 0) {
      onToast('error', 'Masukkan nominal anggaran yang valid (Rp 0 atau lebih).');
      return;
    }

    setSavingAction('budget');
    try {
      const authenticatedUserId = await getAuthenticatedUserId();
      const { error } = await supabase.from('budgets').upsert(
        {
          user_id: authenticatedUserId,
          category_id: selectedCategoryId,
          month: selectedMonth,
          amount: categoryBudgetAmount,
        },
        { onConflict: 'category_id,month' }
      );
      if (error) throw error;
      await onRefresh();
      onToast('success', 'Anggaran subkategori berhasil disimpan.');
      setModal(null);
    } catch (error: unknown) {
      onToast('error', getErrorMessage(error, 'Gagal menyimpan anggaran subkategori.'));
    } finally {
      setSavingAction(null);
    }
  };

  const handleAutoAllocate = (pillar: BudgetPillar) => {
    if (!ratiosAreValid) {
      onToast('error', 'Total persentase strategi custom harus tepat 100%.');
      return;
    }
    const pillarCategories = categoriesByPillar[pillar];
    if (pillarCategories.length === 0) {
      onToast('error', 'Tambahkan minimal 1 subkategori di pilar ini terlebih dahulu');
      return;
    }

    openAllocationModal(pillar);
  };

  const handleApplyAllocation = async () => {
    if (!allocationEditor) return;
    const pillarCategories = categoriesByPillar[allocationEditor.pillar];
    if (pillarCategories.length === 0) return;

    setSavingAction('allocation');
    try {
      const authenticatedUserId = await getAuthenticatedUserId();
      const rows = pillarCategories.map((category) => ({
        user_id: authenticatedUserId,
        category_id: category.id,
        month: selectedMonth,
        amount: Math.max(0, Math.round(Number(allocationEditor.amounts[category.id] ?? 0))),
      }));
      const { error } = await supabase
        .from('budgets')
        .upsert(rows, { onConflict: 'category_id,month' });
      if (error) throw error;
      await onRefresh();
      onToast('success', `Batas anggaran ${PILLAR_LABELS[allocationEditor.pillar]} berhasil diterapkan.`);
      setModal(null);
      setAllocationEditor(null);
    } catch (error: unknown) {
      onToast('error', getErrorMessage(error, 'Gagal menerapkan batas anggaran.'));
    } finally {
      setSavingAction(null);
    }
  };

  const handleResetPillar = async (pillar: BudgetPillar) => {
    const pillarCategories = categoriesByPillar[pillar];
    if (pillarCategories.length === 0) return;
    setSavingAction(`reset:${pillar}`);
    try {
      const authenticatedUserId = await getAuthenticatedUserId();
      const rows = pillarCategories.map((category) => ({
        user_id: authenticatedUserId,
        category_id: category.id,
        month: selectedMonth,
        amount: 0,
      }));
      const { error } = await supabase
        .from('budgets')
        .upsert(rows, { onConflict: 'category_id,month' });
      if (error) throw error;
      await onRefresh();
      onToast('success', `Anggaran ${PILLAR_LABELS[pillar]} berhasil direset.`);
    } catch (error: unknown) {
      onToast('error', getErrorMessage(error, 'Gagal mereset anggaran pilar.'));
    } finally {
      setSavingAction(null);
    }
  };

  const renderPillar = (pillar: (typeof PILLARS)[number]) => {
    const totals = getPillarTotals(pillar.id);
    const allocationDelta = totals.allocated - totals.limit;
    const remainingPillar = totals.limit - totals.spent;
    const goalContributionPercent =
      totals.limit > 0 ? (totals.goalContributions / totals.limit) * 100 : 0;
    const showGoalCard = pillar.id === 'savings' && totals.goalContributions > 0;
    const tabunganCategoryId = totals.categories.find(
      (category) => category.name.trim().toLowerCase() === 'tabungan'
    )?.id;
    const savingsGoalCard = showGoalCard ? (
      <article
        key="savings-goal"
        className="rounded-xl border border-dashed border-slate-600/80 bg-slate-900/70 p-4"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-2 text-emerald-300">
              <Target className="h-4 w-4" />
            </div>
            <h3 className="truncate text-sm font-bold text-slate-100">Target Tabungan</h3>
          </div>
          <span className="shrink-0 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
            Otomatis
          </span>
        </div>
        <div className="mt-3 flex items-baseline justify-between gap-2">
          <strong className="text-sm text-slate-100">{formatRupiah(totals.goalContributions)}</strong>
          {totals.limit > 0 && (
            <span className="text-xs font-semibold text-slate-400">
              {goalContributionPercent.toFixed(0)}%
            </span>
          )}
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-700">
          <div
            className="h-full rounded-full bg-emerald-500 transition-all duration-500 ease-out"
            style={{ width: `${Math.min(goalContributionPercent, 100)}%` }}
          />
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-slate-400">
          Di luar subkategori anggaran · dikelola di menu Target Tabungan
        </p>
      </article>
    ) : null;
    const actualPillarPercent =
      totalBudget > 0 ? (totals.spent / totalBudget) * 100 : totals.spent > 0 ? 100 : 0;
    const overagePillarPercent = Math.max(0, actualPillarPercent - activeRatios[pillar.id]);
    const allocationIsFull = totals.limit > 0 && Math.abs(allocationDelta) < 1;
    const allocationBadgeClass =
      allocationDelta > 0
        ? 'border-rose-500/30 bg-rose-500/15 text-rose-400'
        : allocationIsFull
          ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-400'
          : 'border-amber-500/30 bg-amber-500/15 text-amber-400';

    return (
      <section
        key={pillar.id}
        className={`overflow-hidden rounded-2xl border border-slate-700/70 border-l-4 bg-slate-800 shadow-lg ${pillar.accentClass}`}
      >
        <div className="border-b border-slate-700/70 p-5 sm:p-6">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <div className={`shrink-0 rounded-xl p-2.5 ${pillar.iconClass}`}>
                <PieChart className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-extrabold tracking-wider text-slate-50">{pillar.label}</h2>
                  <span className="rounded-full border border-slate-600 bg-slate-700/70 px-2.5 py-1 text-xs font-bold text-slate-200">
                    {activeRatios[pillar.id]}%
                  </span>
                  <span className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${allocationBadgeClass}`}>
                    {allocationDelta > 0
                      ? `Alokasi Melebihi Batas (Lebih ${formatRupiah(allocationDelta)})`
                      : allocationIsFull
                        ? 'Alokasi Penuh (100%)'
                        : `Belum Penuh (Sisa Alokasi ${formatRupiah(Math.max(0, totals.limit - totals.allocated))})`}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-400">{pillar.description}</p>
                {pillar.id === 'savings' && totals.goalContributions > 0 && (
                  <p className="mt-1 text-[11px] font-medium text-emerald-300">
                    Termasuk {formatRupiah(totals.goalContributions)} dari Target Tabungan
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400">
                  <span>
                    Batas: <strong className="text-slate-100">{formatRupiah(totals.limit)}</strong>
                  </span>
                  <span>
                    Teralokasi: <strong className="text-slate-100">{formatRupiah(totals.allocated)}</strong>
                  </span>
                  <span>
                    {pillar.id === 'savings' ? 'Tersisihkan' : 'Terpakai'}:{' '}
                    <strong className="text-slate-100">{formatRupiah(totals.spent)}</strong>
                  </span>
                  {pillar.id === 'savings' && (
                    <span className={remainingPillar < 0 ? 'text-amber-300' : 'text-emerald-300'}>
                      {remainingPillar < 0 ? 'Melebihi batas:' : 'Sisa Pilar:'}{' '}
                      <strong>
                        {remainingPillar < 0
                          ? `+${formatRupiah(Math.abs(remainingPillar))}`
                          : formatRupiah(remainingPillar)}
                      </strong>
                    </span>
                  )}
                </div>
                {totals.spent > totals.limit && (
                  <div className="mt-2">
                    <span className="rounded-full border border-rose-500/30 bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-400">
                      Pemakaian Lebih {formatRupiah(totals.spent - totals.limit)}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap gap-2 xl:justify-end">
              {totals.spent > totals.limit && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPillar(pillar.id);
                    setModal('overage');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/15 px-3 py-2 text-xs font-bold text-rose-400 transition hover:bg-rose-500/25"
                >
                  Atasi Kelebihan (+{overagePillarPercent.toFixed(1)}%)
                </button>
              )}
              <button
                type="button"
                disabled={savingAction !== null || !ratiosAreValid}
                onClick={() => handleAutoAllocate(pillar.id)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Sesuaikan Otomatis
              </button>
              <button
                type="button"
                disabled={savingAction !== null}
                onClick={() => void handleResetPillar(pillar.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              >
                {savingAction === `reset:${pillar.id}` ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="h-3.5 w-3.5" />
                )}
                Reset
              </button>
            </div>
          </div>
        </div>

        {totals.categories.length > 0 || showGoalCard ? (
          <div className="grid grid-cols-1 gap-4 p-4 md:grid-cols-2 sm:p-5 xl:grid-cols-3">
            {totals.categories.map((category) => {
              const budget = budgetByCategory.get(category.id);
              const limit = Number(budget?.amount ?? 0);
              const spent = spentByCategory.get(category.id) ?? 0;
              const remaining = limit - spent;
              const percent = limit > 0 ? (spent / limit) * 100 : spent > 0 ? 100 : 0;
              const barClass =
                percent > 100 ? 'bg-red-500' : percent >= 80 ? 'bg-amber-500' : 'bg-emerald-500';

              return (
                <Fragment key={category.id}>
                  <article className="rounded-xl border border-slate-700/70 bg-slate-900/70 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="rounded-lg border border-slate-700 bg-slate-800 p-2 text-slate-300">
                          <CategoryIcon icon={category.icon} categoryName={category.name} className="h-4 w-4" />
                        </div>
                        <h3 className="truncate text-sm font-bold text-slate-100">{category.name}</h3>
                      </div>
                      <span className={`shrink-0 text-xs font-bold ${percent > 100 ? 'text-rose-400' : 'text-slate-400'}`}>
                        {percent.toFixed(0)}%
                      </span>
                    </div>
                    <p className="mt-3 text-xs text-slate-400">
                      Terpakai <strong className="text-slate-100">{formatRupiah(spent)}</strong> dari{' '}
                      <strong className="text-slate-100">{formatRupiah(limit)}</strong>
                    </p>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
                      <div
                        className={`h-full rounded-full transition-all ${barClass}`}
                        style={{ width: `${Math.min(percent, 100)}%` }}
                      />
                    </div>
                    <p className={`mt-2 text-xs font-semibold ${remaining < 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                      Sisa {formatRupiah(remaining)}
                    </p>
                    <div className="mt-3 flex items-center justify-between border-t border-slate-700/70 pt-2">
                      <button
                        type="button"
                        onClick={() => openCategoryBudgetModal(category)}
                        className="text-xs font-semibold text-emerald-400 hover:text-emerald-300"
                      >
                        Atur Budget
                      </button>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          aria-label={`Edit subkategori ${category.name}`}
                          onClick={() => openCategoryModal(pillar.id, category)}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-slate-700 hover:text-sky-400"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Hapus subkategori ${category.name}`}
                          disabled={savingAction === `category:${category.id}`}
                          onClick={() => setCategoryToDelete(category)}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-slate-700 hover:text-rose-400 disabled:opacity-50"
                        >
                          {savingAction === `category:${category.id}` ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  </article>
                  {showGoalCard && category.id === tabunganCategoryId && savingsGoalCard}
                </Fragment>
              );
            })}
            {showGoalCard && !tabunganCategoryId && savingsGoalCard}
          </div>
        ) : (
          <div className="px-5 py-8 text-center text-sm text-slate-400">
            Belum ada subkategori untuk pilar ini.
          </div>
        )}

        <div className="border-t border-slate-700/70 px-4 py-3 sm:px-5">
          <button
            type="button"
            onClick={() => openCategoryModal(pillar.id)}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-semibold text-emerald-400 hover:bg-emerald-500/10"
          >
            <Plus className="h-4 w-4" />
            Tambah Subkategori
          </button>
        </div>
      </section>
    );
  };

  const handleCustomRatioChange = (pillar: BudgetPillar, value: string) => {
    const parsed = value === '' ? 0 : Number(value);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) return;
    void onSaveBudgetSettings({ customRatios: { ...customRatios, [pillar]: parsed } });
  };

  const selectedBudgetCategory = categoryById.get(selectedCategoryId);
  const selectedBudgetPillar = classifyCategoryPillar(selectedBudgetCategory);
  const selectedPillarLimit = getPillarTotals(selectedBudgetPillar).limit;
  const allocatedToOtherCategories = categoriesByPillar[selectedBudgetPillar]
    .filter((category) => category.id !== selectedCategoryId)
    .reduce((sum, category) => sum + Number(budgetByCategory.get(category.id)?.amount ?? 0), 0);
  const selectedCategorySpent = spentByCategory.get(selectedCategoryId) ?? 0;
  const categoryQuotaRemaining =
    selectedPillarLimit - allocatedToOtherCategories - categoryBudgetAmount;
  const allocationCategories = allocationEditor
    ? categoriesByPillar[allocationEditor.pillar]
    : [];
  const allocationPillarConfig = allocationEditor
    ? PILLARS.find((pillar) => pillar.id === allocationEditor.pillar)
    : undefined;
  const allocationTarget = allocationEditor
    ? getPillarTotals(allocationEditor.pillar).limit
    : 0;
  const allocationLockedTotal = allocationEditor
    ? allocationCategories.reduce(
        (sum, category) =>
          sum +
          (allocationEditor.locked[category.id]
            ? Number(allocationEditor.amounts[category.id] ?? 0)
            : 0),
        0
      )
    : 0;
  const allocationRemainingForUnlocked = allocationTarget - allocationLockedTotal;
  const overageTotals = getPillarTotals(selectedPillar);
  const overageAmount = Math.max(0, overageTotals.spent - overageTotals.limit);
  const overageActualPercent =
    totalBudget > 0 ? (overageTotals.spent / totalBudget) * 100 : overageTotals.spent > 0 ? 100 : 0;
  const overagePercent = Math.max(0, overageActualPercent - activeRatios[selectedPillar]);
  const crossPillarPlan = buildCrossPillarReallocation(selectedPillar);
  const proposedManualBudget =
    activeRatios[selectedPillar] > 0
      ? Math.ceil(overageTotals.spent / (activeRatios[selectedPillar] / 100))
      : null;
  const cycleRangeLabel = formatCycleRangeLabel(cycleRange);
  const handleCycleStartDayChange = (nextDay: BudgetCycleStartDay) => {
    setCycleStartDay(nextDay);
    setCycleSettingsError(null);
    if (nextDay !== 1 && budgetIncomeSource === 'end_of_month_salary') {
      void onSaveBudgetSettings({ budgetIncomeSource: 'current' });
    }
  };
  const handleSaveCycleStartDay = async () => {
    setIsSavingCycleSettings(true);
    setCycleSettingsError(null);
    try {
      await onSaveCycleStartDay(cycleStartDay);
    } catch (error: unknown) {
      setCycleSettingsError(
        `Gagal menyimpan pengaturan siklus: ${getErrorMessage(
          error,
          'Terjadi kesalahan yang tidak diketahui.'
        )}`
      );
    } finally {
      setIsSavingCycleSettings(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-50">Anggaran 3 Pilar</h1>
          <p className="mt-1 text-sm text-slate-400">
            Rencanakan kebutuhan, keinginan, dan tabungan keluarga dengan lebih terarah.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-end gap-2">
            <label className="space-y-1">
              <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">Bulan</span>
              <CustomDatePicker
                mode="month"
                value={selectedMonth}
                onChange={setSelectedMonth}
                className="h-10 w-[168px] justify-between rounded-xl border border-slate-700 bg-slate-800 px-3 text-sm font-semibold text-slate-100"
              />
              <span className="block text-[10px] font-medium text-slate-500">
                {cycleRangeLabel}
              </span>
            </label>
            <div className="relative pb-4">
              <button
                type="button"
                aria-expanded={cycleSettingsOpen}
                onClick={() => setCycleSettingsOpen((open) => !open)}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/[0.1] bg-slate-800 px-3 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
              >
                <CalendarRange className="h-4 w-4 text-emerald-400" />
                Siklus: {cycleStartDay === 31 ? 'Akhir Bulan' : `Tgl ${cycleStartDay}`}
              </button>
              {cycleSettingsOpen && (
                <div className="absolute right-0 top-[calc(100%-0.5rem)] z-40 w-80 max-w-[calc(100vw-2rem)] space-y-3 rounded-2xl border border-white/[0.1] bg-slate-800 p-4 text-slate-100 shadow-2xl">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-bold text-slate-50">Siklus Anggaran</h2>
                      <p className="mt-1 text-[11px] text-slate-400">
                        Periode aktif: {cycleRangeLabel}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label="Tutup pengaturan siklus"
                      onClick={() => setCycleSettingsOpen(false)}
                      className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/[0.06] hover:text-slate-100"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="space-y-2">
                    <span className="text-xs font-semibold text-slate-300">
                      Tanggal Mulai Siklus
                    </span>
                    <div className="grid grid-cols-4 gap-1.5">
                      {([
                        [1, 'Tgl 1'],
                        [25, 'Tgl 25'],
                        [28, 'Tgl 28'],
                        [31, 'Akhir Bln'],
                      ] as const).map(([day, label]) => {
                        const active = cycleStartDay === day;
                        return (
                          <button
                            key={day}
                            type="button"
                            aria-pressed={active}
                            aria-label={day === 31 ? 'Akhir Bulan' : `Tanggal ${day}`}
                            onClick={() => handleCycleStartDayChange(day)}
                            className={`h-8 rounded-lg px-1 text-[11px] font-semibold transition ${
                              active
                                ? 'bg-emerald-500 text-slate-950'
                                : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                    <div className="grid grid-cols-7 gap-1 rounded-xl border border-white/[0.08] bg-slate-900/70 p-2.5">
                      {Array.from({ length: 28 }, (_, index) => index + 1).map((day) => {
                        const active = cycleStartDay === day;
                        return (
                          <button
                            key={day}
                            type="button"
                            aria-pressed={active}
                            aria-label={`Tanggal ${day}`}
                            onClick={() => handleCycleStartDayChange(day)}
                            className={`h-8 rounded-lg text-xs font-medium transition ${
                              active
                                ? 'bg-emerald-500 font-semibold text-slate-950'
                                : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                            }`}
                          >
                            {day}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        aria-pressed={cycleStartDay === 31}
                        onClick={() => handleCycleStartDayChange(31)}
                        className={`col-span-7 mt-1 h-8 rounded-lg text-xs font-medium transition ${
                          cycleStartDay === 31
                            ? 'bg-emerald-500 font-semibold text-slate-950'
                            : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        Akhir Bulan (28/30/31)
                      </button>
                    </div>
                    <span className="block text-[10px] leading-4 text-slate-500">
                      Siklus akhir bulan dimulai pada tanggal terakhir bulan sebelumnya dan berakhir sehari sebelum tanggal terakhir bulan aktif.
                    </span>
                  </div>
                  <fieldset className="space-y-1.5">
                    <legend className="text-xs font-semibold text-slate-300">
                      Sumber Budget Otomatis
                    </legend>
                    {([
                      ['current', 'Pemasukan Siklus Ini'],
                      ['previous', 'Pemasukan Siklus Lalu'],
                      ['end_of_month_salary', 'Gaji Akhir Bulan (Tgl 25–31 → Bulan Depan)'],
                    ] as const).map(([source, label]) => (
                      <label
                        key={source}
                        className="flex cursor-pointer items-center gap-2 rounded-xl border border-white/[0.06] bg-slate-900/50 px-3 py-2 text-[11px] leading-4 text-slate-200"
                      >
                        <input
                          type="radio"
                          name="budget-income-source"
                          value={source}
                          checked={budgetIncomeSource === source}
                          onChange={() => {
                            void onSaveBudgetSettings({ budgetIncomeSource: source });
                            if (source === 'end_of_month_salary') setCycleStartDay(1);
                          }}
                          className="accent-emerald-500"
                        />
                        {label}
                      </label>
                    ))}
                  </fieldset>
                  {cycleSettingsError && (
                    <p role="alert" className="text-xs font-medium text-rose-400">
                      {cycleSettingsError}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleSaveCycleStartDay()}
                    disabled={isSavingCycleSettings}
                    className="w-full rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isSavingCycleSettings ? 'Menyimpan...' : 'Simpan Siklus'}
                  </button>
                </div>
              )}
            </div>
          </div>
          <label className="w-full space-y-1 sm:w-[420px]">
            <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Strategi Rasio Anggaran
            </span>
            <select
              value={strategyId}
              onChange={(event) =>
                void onSaveBudgetSettings({ strategyId: event.target.value as BudgetStrategyId })
              }
              className="h-10 w-full rounded-xl border border-slate-700 bg-slate-800 px-3 pr-9 text-sm font-semibold text-slate-100"
            >
              <option value="balanced">{STRATEGIES.balanced.label}</option>
              <option value="goals">{STRATEGIES.goals.label}</option>
              <option value="acceleration">{STRATEGIES.acceleration.label}</option>
              <option value="custom">Custom</option>
            </select>
          </label>
        </div>
      </div>

      {strategyId === 'custom' && (
        <div className="grid gap-3 rounded-2xl border border-violet-500/30 bg-violet-500/10 p-4 sm:grid-cols-3">
          {PILLARS.map((pillar) => (
            <label key={pillar.id} className="space-y-1">
              <span className="text-xs font-bold text-slate-300">{PILLAR_LABELS[pillar.id]} (%)</span>
              <input
                type="number"
                min="0"
                max="100"
                value={customRatios[pillar.id]}
                onChange={(event) => handleCustomRatioChange(pillar.id, event.target.value)}
                className="w-full rounded-lg border border-slate-600 bg-slate-900/80 px-3 py-2 text-sm font-semibold text-slate-100 focus:border-emerald-400"
              />
            </label>
          ))}
          <p className={`text-xs font-semibold sm:col-span-3 ${ratiosAreValid ? 'text-emerald-400' : 'text-rose-400'}`}>
            Total persentase: {ratiosTotal}% {ratiosAreValid ? '— valid' : '— total wajib tepat 100%'}
          </p>
        </div>
      )}

      {sisaSiklusLalu > 0 && (
        <section className="rounded-2xl border border-emerald-500/25 bg-slate-800/90 p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-bold text-emerald-300">
                Sisa Budget Siklus Lalu: +{formatRupiah(sisaSiklusLalu)}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Uang sisa periode sebelumnya yang belum terpakai. Pilih alokasinya:
              </p>
            </div>
            {rolloverAction === 'ignored' ? (
              <button
                type="button"
                onClick={() => updateRolloverAction(null)}
                className="self-start rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.06] hover:text-white sm:self-auto"
              >
                Ubah
              </button>
            ) : rolloverAction === 'saved' ? (
              <span className="self-start rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 sm:self-auto">
                Sudah Dialokasikan ke Tabungan
              </span>
            ) : null}
          </div>
          {rolloverAction !== 'ignored' && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={rolloverAction === 'rollover'}
                onClick={() => updateRolloverAction('rollover')}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                  rolloverAction === 'rollover'
                    ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                    : 'border-white/[0.08] bg-slate-900/50 text-slate-300 hover:bg-slate-700'
                }`}
              >
                Tambahkan ke Budget Bulan Ini
              </button>
              <button
                type="button"
                aria-pressed={rolloverAction === 'saved'}
                onClick={() => updateRolloverAction('saved')}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                  rolloverAction === 'saved'
                    ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                    : 'border-white/[0.08] bg-slate-900/50 text-slate-300 hover:bg-slate-700'
                }`}
              >
                Alokasikan ke Tabungan
              </button>
              <button
                type="button"
                aria-pressed={false}
                onClick={() => updateRolloverAction('ignored')}
                className="rounded-lg border border-white/[0.08] bg-slate-900/50 px-3 py-2 text-xs font-semibold text-slate-300 transition hover:bg-slate-700"
              >
                Biarkan di Dompet
              </button>
            </div>
          )}
        </section>
      )}

      <section className="overflow-hidden rounded-2xl border border-slate-700/80 bg-gradient-to-br from-slate-800 via-slate-800 to-emerald-950/50 p-6 text-slate-100 shadow-lg">
        <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-emerald-300">
              SISA BUDGET BISA DIPAKAI
            </p>
            <p className={`mt-2 text-4xl font-extrabold tracking-tight tabular-nums ${remainingBudget < 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
              <AnimatedNumber value={remainingBudget} />
            </p>
            <p className="mt-2 text-sm text-slate-300">
              Terpakai bersih {formatRupiah(totalUsed)} dari {formatRupiah(totalBudget)} · {formatMonthLabel(selectedMonth)}
            </p>
            {totalTagihanBelumBayar > 0 && (
              <p className={`mt-2 text-xs font-semibold ${freeSpendableBudget < 0 ? 'text-rose-300' : 'text-amber-200'}`}>
                Tagihan rutin belum bayar: {formatRupiah(totalTagihanBelumBayar)} • Sisa bebas belanja: {formatRupiah(freeSpendableBudget)}
              </p>
            )}
            <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-slate-700/80">
              <div
                className={`h-full rounded-full transition-all ${overallProgressClass}`}
                style={{ width: `${Math.min(overallPercent, 100)}%` }}
              />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <span className="font-semibold text-slate-300">{overallPercent.toFixed(1)}% budget terpakai</span>
              <span className="text-slate-400">
                Batas aman harian: {formatRupiah(dailySafeLimit)}/hari (sisa {remainingDays} dari {totalDays} hari)
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 lg:col-span-5">
            <div className="min-w-0 rounded-xl border border-slate-700/60 bg-slate-900/50 p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Total Pemasukan</p>
              <p className="mt-1 whitespace-nowrap text-base font-bold tabular-nums text-slate-50">{formatRupiah(automaticBudgetIncome)}</p>
            </div>
            <div className="min-w-0 rounded-xl border border-slate-700/60 bg-slate-900/50 p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Budget Aktif · {hasManualTotal ? 'Manual' : 'Otomatis'}
              </p>
              <p className="mt-1 whitespace-nowrap text-base font-bold tabular-nums text-slate-50">{formatRupiah(totalBudget)}</p>
            </div>
            <button
              type="button"
              onClick={openTotalBudgetModal}
              className="col-span-2 w-full rounded-xl bg-slate-700/70 py-2.5 text-sm font-medium text-slate-100 transition hover:bg-slate-700"
            >
              Edit Total Budget
            </button>
          </div>
        </div>
      </section>

      <section className="flex items-center gap-3 overflow-x-auto pb-1">
        <div className="shrink-0">
          <h2 className="text-xs font-extrabold tracking-wider text-slate-300">DOMPET AKTIF</h2>
          <p className="mt-0.5 whitespace-nowrap text-[11px] font-semibold tabular-nums text-slate-400">
            Total {formatRupiah(totalWalletBalance)}
          </p>
        </div>
        {accounts.map((account) => (
          <article
            key={account.id}
            className="flex shrink-0 items-center gap-3 rounded-xl border border-slate-700/70 bg-slate-800 px-3.5 py-2"
          >
            <div className="min-w-0">
              <h3 className="max-w-36 truncate text-xs font-bold text-slate-100">{account.name}</h3>
              <span className="mt-1 inline-flex rounded-full border border-slate-600 bg-slate-700/70 px-2 py-0.5 text-[9px] font-semibold text-slate-300">
                {ACCOUNT_TYPE_LABELS[account.type]}
              </span>
            </div>
            <p className="whitespace-nowrap text-xs font-extrabold tabular-nums text-emerald-400">
              {formatRupiah(Number(account.balance ?? 0))}
            </p>
          </article>
        ))}
        <button
          type="button"
          onClick={onNavigateToWallets}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-dashed border-slate-600 px-3.5 py-2 text-xs font-medium text-slate-300 transition hover:border-emerald-500 hover:text-emerald-400"
        >
          <Plus className="h-3.5 w-3.5" />
          Tambah
        </button>
      </section>

      <RecurringBillsPanel
        userId={userId}
        accounts={accounts}
        categories={categories}
        bills={recurringBills}
        payments={recurringBillPayments}
        cycleKey={selectedMonth}
        onRefresh={onRefresh}
        onToast={onToast}
      />

      <section className="rounded-2xl border border-slate-700/70 bg-slate-800/90 p-6 shadow-lg">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-50">Grafik Penggunaan Anggaran (100%)</h2>
            <p className="mt-1 text-xs text-slate-400">
              Kontribusi transaksi kategori terhadap budget {formatMonthLabel(selectedMonth)}.
            </p>
          </div>
          {usageChartPercent > 100 && (
            <span className="rounded-full border border-rose-500/30 bg-rose-500/15 px-3 py-1 text-xs font-bold text-rose-400">
              Over-budget {usageChartPercent.toFixed(1)}%
            </span>
          )}
        </div>

        <div className="mt-5 grid items-center gap-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
          <div className="flex min-w-0 flex-col items-center justify-center rounded-xl border border-slate-700/70 bg-slate-900/70 p-4 sm:flex-row sm:gap-5">
            <div className="relative h-44 w-44 shrink-0">
              <svg
                viewBox="0 0 160 160"
                role="group"
                aria-label={`Donat penggunaan budget ${usageChartPercent.toFixed(1)} persen`}
                className="h-full w-full"
              >
                <circle
                  cx="80"
                  cy="80"
                  r="56"
                  fill="none"
                  stroke="#334155"
                  strokeWidth="24"
                />
                <g transform="rotate(-90 80 80)">
                  {(() => {
                    let offset = 0;
                    return usageChartSegments.map((segment) => {
                      const visiblePercent =
                        usageChartScale > 0 ? (segment.percent / usageChartScale) * 100 : 0;
                      const segmentLength = (visiblePercent / 100) * usageChartCircumference;
                      const currentOffset = offset;
                      offset += segmentLength;
                      return (
                        <circle
                          key={segment.id}
                          cx="80"
                          cy="80"
                          r="56"
                          fill="none"
                          stroke={segment.color}
                          strokeWidth={activeUsageChartItem === segment.id ? 28 : 24}
                          strokeDasharray={`${segmentLength} ${usageChartCircumference - segmentLength}`}
                          strokeDashoffset={-currentOffset}
                          tabIndex={0}
                          role="button"
                          aria-label={`${segment.label}: ${formatRupiah(segment.amount)}, ${segment.percent.toFixed(1)}% dari budget`}
                          aria-pressed={activeUsageChartItem === segment.id}
                          onMouseEnter={() => setActiveUsageChartItem(segment.id)}
                          onFocus={() => setActiveUsageChartItem(segment.id)}
                          onClick={() => {
                            setActiveUsageChartItem(segment.id);
                            openUsageChartDrilldown(segment.id);
                          }}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              openUsageChartDrilldown(segment.id);
                            }
                          }}
                          className="cursor-pointer outline-none focus:stroke-white"
                        />
                      );
                    });
                  })()}
                </g>
              </svg>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className={`text-2xl font-extrabold tabular-nums ${usageChartPercent > 100 ? 'text-rose-400' : 'text-slate-50'}`}>
                  {usageChartPercent.toFixed(1)}%
                </span>
                <span className="text-[11px] font-semibold text-slate-400">Terpakai</span>
              </div>
            </div>
            <div className="mt-3 min-w-0 text-center sm:mt-0 sm:text-left">
              {selectedUsageChartSegment ? (
                <>
                  <p className="truncate text-sm font-bold text-slate-100">
                    {selectedUsageChartSegment.label}
                  </p>
                  <p className="mt-1 text-sm font-semibold text-slate-200">
                    {formatRupiah(selectedUsageChartSegment.amount)}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    {selectedUsageChartSegment.percent.toFixed(1)}% dari 100% Budget
                  </p>
                  {!selectedUsageChartSegment.isRemaining && (
                    <button
                      type="button"
                      onClick={() => openUsageChartDrilldown(selectedUsageChartSegment.id)}
                      className="mt-2 text-xs font-semibold text-emerald-400 hover:text-emerald-300"
                    >
                      Lihat transaksi
                    </button>
                  )}
                </>
              ) : (
                <p className="text-xs text-slate-400">
                  Arahkan atau pilih potongan grafik untuk melihat rincian kategori.
                </p>
              )}
              {usageChartPercent > 100 && (
                <p className="mt-2 text-xs font-semibold text-rose-400">
                  Pemakaian kategori telah melampaui budget bulanan.
                </p>
              )}
            </div>
          </div>

          <div className="min-w-0">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Proporsi Budget
                </p>
                <p className="mt-1 text-xs text-slate-400">Skala penuh = 100%</p>
              </div>
              <span className="text-sm font-extrabold tabular-nums text-slate-100">100%</span>
            </div>
            <div
              className="flex h-5 w-full overflow-hidden rounded-full bg-slate-700"
              aria-label="Proporsi penggunaan budget berdasarkan kategori"
            >
              {usageChartSegments.map((segment) => (
                <button
                  key={segment.id}
                  type="button"
                  disabled={segment.isRemaining}
                  title={`${segment.label}: ${segment.percent.toFixed(1)}%`}
                  aria-label={
                    segment.isRemaining
                      ? segment.label
                      : `Buka transaksi kategori ${segment.label}`
                  }
                  className="h-full transition-opacity disabled:cursor-default"
                  style={{
                    width: `${usageChartScale > 0 ? (segment.percent / usageChartScale) * 100 : 0}%`,
                    backgroundColor: segment.color,
                    opacity: activeUsageChartItem && activeUsageChartItem !== segment.id ? 0.45 : 1,
                  }}
                  onMouseEnter={() => setActiveUsageChartItem(segment.id)}
                  onFocus={() => setActiveUsageChartItem(segment.id)}
                  onClick={() => {
                    setActiveUsageChartItem(segment.id);
                    if (!segment.isRemaining) openUsageChartDrilldown(segment.id);
                  }}
                />
              ))}
            </div>
            <div className="mt-4 max-h-64 space-y-2 overflow-y-auto pr-1">
              {usageChartCategories.map((category) => (
                <button
                  key={category.id}
                  type="button"
                  onMouseEnter={() => setActiveUsageChartItem(category.id)}
                  onFocus={() => setActiveUsageChartItem(category.id)}
                  onClick={() => {
                    setActiveUsageChartItem(category.id);
                    openUsageChartDrilldown(category.id);
                  }}
                  className={`grid w-full grid-cols-[10px_minmax(0,1fr)_auto] items-center gap-2 rounded-lg px-2 py-1.5 text-left transition ${
                    activeUsageChartItem === category.id ? 'bg-slate-700/70' : 'hover:bg-slate-700/40'
                  }`}
                >
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: category.color }} />
                  <span className="min-w-0">
                    <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span className="truncate text-xs font-semibold text-slate-200">{category.name}</span>
                      <span className="rounded-full border border-slate-600 bg-slate-700/70 px-1.5 py-0.5 text-[9px] font-semibold text-slate-300">
                        {PILLAR_LABELS[category.pillar]}
                      </span>
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block whitespace-nowrap text-xs font-bold tabular-nums text-slate-100">
                      {formatRupiah(category.amount)}
                    </span>
                    <span className="block text-[10px] font-semibold tabular-nums text-slate-400">
                      {category.percent.toFixed(1)}%
                    </span>
                  </span>
                </button>
              ))}
              {usageChartRemainingPercent > 0 && (
                <div className="grid grid-cols-[10px_minmax(0,1fr)_auto] items-center gap-2 px-2 py-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-slate-500" />
                  <span className="text-xs font-semibold text-slate-300">Sisa Budget</span>
                  <span className="text-right">
                    <span className="block whitespace-nowrap text-xs font-bold tabular-nums text-slate-200">
                      {formatRupiah(Math.max(0, totalBudget - usageChartCategories.reduce((sum, category) => sum + category.amount, 0)))}
                    </span>
                    <span className="block text-[10px] font-semibold tabular-nums text-slate-400">
                      {usageChartRemainingPercent.toFixed(1)}%
                    </span>
                  </span>
                </div>
              )}
              {usageChartCategories.length === 0 && usageChartRemainingPercent === 0 && (
                <p className="rounded-lg bg-slate-900/70 px-3 py-4 text-center text-xs text-slate-400">
                  Belum ada pemakaian budget pada bulan ini.
                </p>
              )}
            </div>
          </div>
        </div>
      </section>

      {!ratiosAreValid && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/15 p-3 text-sm text-rose-400">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>Sesuaikan total persentase strategi custom menjadi tepat 100% sebelum melakukan alokasi otomatis.</p>
        </div>
      )}

      <div className="space-y-6">{PILLARS.map(renderPillar)}</div>

      {modal === 'total' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form onSubmit={handleSaveTotalBudget} className="w-full max-w-md space-y-5 rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-800">Edit Total Budget</h2>
                <p className="text-xs text-slate-500">{formatMonthLabel(selectedMonth)}</p>
              </div>
              <button type="button" aria-label="Tutup" onClick={() => setModal(null)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <RupiahInput value={manualTotalAmount} onChange={setManualTotalAmount} required />
            <p className="text-xs text-slate-500">
              Jika tidak ada budget manual, sumber pemasukan yang dipilih digunakan otomatis.
              {rolloverAmount > 0 &&
                ` Nilai ini adalah budget dasar; rollover ${formatRupiah(rolloverAmount)} tetap ditambahkan terpisah.`}
            </p>
            <div className="flex flex-wrap justify-between gap-2">
              {hasManualTotal && (
                <button type="button" onClick={clearManualTotal} className="text-xs font-semibold text-emerald-700 hover:underline">
                  Gunakan total pemasukan
                </button>
              )}
              <div className="ml-auto flex gap-2">
                <button type="button" onClick={() => setModal(null)} className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100">
                  Batal
                </button>
                <button type="submit" className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700">
                  Simpan
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {modal === 'allocation' && allocationEditor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <section className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-slate-800">Sesuaikan Batas Kategori</h2>
                <p className="mt-1 text-xs text-slate-500">
                  Grup {allocationPillarConfig?.label} · {formatMonthLabel(selectedMonth)}
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup"
                disabled={savingAction === 'allocation'}
                onClick={() => setModal(null)}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 disabled:opacity-50"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-slate-50 p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Pagu Grup Target</p>
                <p className="mt-1 text-base font-extrabold text-slate-800">{formatRupiah(allocationTarget)}</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Jumlah Kategori</p>
                <p className="mt-1 text-base font-extrabold text-slate-800">{allocationCategories.length}</p>
              </div>
              <div className={`rounded-xl p-3 ${allocationRemainingForUnlocked < 0 ? 'bg-red-50' : 'bg-emerald-50'}`}>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Sisa Pagu Tidak Terkunci
                </p>
                <p className={`mt-1 text-base font-extrabold ${allocationRemainingForUnlocked < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                  {formatRupiah(allocationRemainingForUnlocked)}
                </p>
              </div>
            </div>

            <div className="mt-5 inline-flex rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => handleAllocationMethodChange('equal')}
                className={`rounded-lg px-4 py-2 text-sm font-semibold ${
                  allocationEditor.method === 'equal'
                    ? 'bg-white text-emerald-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-800'
                }`}
              >
                Bagi Rata (Equal)
              </button>
              <button
                type="button"
                onClick={() => handleAllocationMethodChange('proportional')}
                className={`rounded-lg px-4 py-2 text-sm font-semibold ${
                  allocationEditor.method === 'proportional'
                    ? 'bg-white text-emerald-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-800'
                }`}
              >
                Proporsional
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {allocationCategories.map((category) => {
                const isLocked = Boolean(allocationEditor.locked[category.id]);
                const previousAmount = Number(budgetByCategory.get(category.id)?.amount ?? 0);
                return (
                  <div
                    key={category.id}
                    className="grid gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(180px,240px)] sm:items-center"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="rounded-lg bg-slate-50 p-2 text-slate-600">
                        <CategoryIcon icon={category.icon} categoryName={category.name} className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-slate-800">{category.name}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          Sebelumnya: {formatRupiah(previousAmount)}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label={`${isLocked ? 'Buka kunci' : 'Kunci'} ${category.name}`}
                        title={isLocked ? 'Buka kunci nominal' : 'Kunci nominal'}
                        onClick={() => handleAllocationLockToggle(category.id)}
                        className={`ml-auto rounded-lg p-2 ${
                          isLocked
                            ? 'bg-amber-100 text-amber-700 hover:bg-amber-200'
                            : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                        }`}
                      >
                        {isLocked ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
                      </button>
                    </div>
                    <RupiahInput
                      value={Number(allocationEditor.amounts[category.id] ?? 0)}
                      onChange={(amount) => handleAllocationAmountChange(category.id, amount)}
                    />
                  </div>
                );
              })}
            </div>

            {allocationRemainingForUnlocked < 0 && (
              <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                Nominal kategori terkunci melebihi pagu grup. Buka kunci atau kurangi nominal sebelum menerapkan.
              </p>
            )}

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={savingAction === 'allocation'}
                onClick={() => setModal(null)}
                className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={savingAction === 'allocation' || allocationRemainingForUnlocked < 0}
                onClick={() => void handleApplyAllocation()}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {savingAction === 'allocation' && <Loader2 className="h-4 w-4 animate-spin" />}
                Terapkan Sekarang
              </button>
            </div>
          </section>
        </div>
      )}

      {modal === 'overage' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="pillar-overage-title"
            className="max-h-[90vh] w-full max-w-2xl space-y-5 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="pillar-overage-title" className="text-lg font-bold text-slate-800">
                  Penyesuaian Pilar Melebihi Batas
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {PILLAR_LABELS[selectedPillar]} · {formatMonthLabel(selectedMonth)}
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup"
                onClick={() => setModal(null)}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-rose-700">Kelebihan Nominal</p>
                <p className="mt-1 text-base font-extrabold text-rose-800">{formatRupiah(overageAmount)}</p>
              </div>
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-rose-700">Kelebihan Persentase</p>
                <p className="mt-1 text-base font-extrabold text-rose-800">+{overagePercent.toFixed(1)}%</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Pagu Saat Ini</p>
                <p className="mt-1 text-base font-extrabold text-slate-800">{formatRupiah(overageTotals.limit)}</p>
              </div>
            </div>

            <div className="space-y-3">
              <article className="rounded-xl border border-slate-200 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-slate-800">Opsi 1 — Tutup dari Sisa Pilar Lain</h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-500">
                      Realokasi lintas pilar dengan prioritas Keinginan, lalu Tabungan dan pilar lain yang tersedia.
                      Rasio bulan ini akan menjadi Custom.
                    </p>
                    <p className={`mt-2 text-xs font-semibold ${crossPillarPlan.canCover ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {totalBudget <= 0
                        ? 'Total budget harus lebih dari Rp 0 untuk melakukan realokasi.'
                        : crossPillarPlan.canCover
                          ? `Sisa pilar lain cukup untuk menutup ${formatRupiah(crossPillarPlan.requiredAmount)}.`
                          : `Sisa pilar lain belum cukup; masih kurang ${formatRupiah(crossPillarPlan.remainingAmount)}.`}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!crossPillarPlan.canCover || totalBudget <= 0}
                    onClick={applyCrossPillarReallocation}
                    className="shrink-0 rounded-lg bg-emerald-600 px-3.5 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Terapkan Realokasi
                  </button>
                </div>
              </article>

              <article className="rounded-xl border border-slate-200 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-slate-800">Opsi 2 — Sesuaikan Rasio Otomatis Bulan Ini</h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-500">
                      Hitung ulang rasio Kebutuhan, Keinginan, dan Tabungan berdasarkan realisasi masing-masing; total rasio tetap 100%.
                    </p>
                    {totalBudget > 0 && totalUsed > totalBudget && (
                      <p className="mt-2 text-xs font-semibold text-amber-700">
                        Total pemakaian juga melebihi budget, sehingga rasio saja tidak cukup untuk menghapus seluruh kelebihan.
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={applyAutomaticOverageRatios}
                    className="shrink-0 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs font-bold text-sky-700 transition hover:bg-sky-100"
                  >
                    Sesuaikan Rasio
                  </button>
                </div>
              </article>

              <article className="rounded-xl border border-slate-200 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-slate-800">Opsi 3 — Naikkan Plafon Total Budget</h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-500">
                      Terapkan budget manual minimal berdasarkan pemakaian pilar dan persentase target saat ini.
                    </p>
                    <p className="mt-2 text-xs font-semibold text-slate-600">
                      {proposedManualBudget === null
                        ? 'Persentase target pilar 0%; atur rasio terlebih dahulu.'
                        : `Total Budget Baru: ${formatRupiah(proposedManualBudget)}`}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={proposedManualBudget === null}
                    onClick={applyOverageBudgetIncrease}
                    className="shrink-0 rounded-lg bg-amber-500 px-3.5 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Terapkan Budget Baru
                  </button>
                </div>
              </article>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setModal(null)}
                className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100"
              >
                Tutup
              </button>
            </div>
          </section>
        </div>
      )}

      {modal === 'budget' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form onSubmit={handleSaveCategoryBudget} className="w-full max-w-lg space-y-5 rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-800">Atur Budget Subkategori</h2>
                <p className="text-xs text-slate-500">
                  {selectedBudgetCategory?.name} · {formatMonthLabel(selectedMonth)}
                </p>
              </div>
              <button type="button" aria-label="Tutup" onClick={() => setModal(null)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-slate-50 p-3">
                <p className="text-[11px] font-semibold text-slate-500">Terpakai Saat Ini</p>
                <p className="mt-1 text-sm font-extrabold text-slate-800">{formatRupiah(selectedCategorySpent)}</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <p className="text-[11px] font-semibold text-slate-500">Pagu Pilar</p>
                <p className="mt-1 text-sm font-extrabold text-slate-800">{formatRupiah(selectedPillarLimit)}</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <p className="text-[11px] font-semibold text-slate-500">Teralokasi di Subkategori Lain</p>
                <p className="mt-1 text-sm font-extrabold text-slate-800">{formatRupiah(allocatedToOtherCategories)}</p>
              </div>
            </div>
            <RupiahInput value={categoryBudgetAmount} onChange={setCategoryBudgetAmount} required />
            <div className={`rounded-xl border px-3.5 py-3 ${categoryQuotaRemaining < 0 ? 'border-red-200 bg-red-50' : 'border-emerald-200 bg-emerald-50'}`}>
              <p className="text-xs font-semibold text-slate-600">Sisa Kuota Batas Pilar</p>
              <p className={`mt-1 text-sm font-extrabold ${categoryQuotaRemaining < 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                {formatRupiah(categoryQuotaRemaining)}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setCategoryBudgetAmount(selectedCategorySpent)}
                className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Sesuaikan dengan Terpakai ({formatRupiah(selectedCategorySpent)})
              </button>
              <button
                type="button"
                onClick={() => setCategoryBudgetAmount(Math.max(0, selectedPillarLimit - allocatedToOtherCategories))}
                className="rounded-lg border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
              >
                Gunakan Sisa Kuota Pilar ({formatRupiah(Math.max(0, selectedPillarLimit - allocatedToOtherCategories))})
              </button>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setModal(null)} className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100">
                Batal
              </button>
              <button type="submit" disabled={savingAction === 'budget'} className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50">
                {savingAction === 'budget' && <Loader2 className="h-4 w-4 animate-spin" />}
                Simpan Budget
              </button>
            </div>
          </form>
        </div>
      )}

      {modal === 'category' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form onSubmit={handleSaveCategory} className="w-full max-w-md space-y-5 rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-800">
                  {editingCategory ? 'Edit Subkategori' : 'Tambah Subkategori'}
                </h2>
                <p className="text-xs text-slate-500">Pilar {PILLAR_LABELS[selectedPillar]}</p>
              </div>
              <button type="button" aria-label="Tutup" onClick={() => setModal(null)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <label className="block space-y-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Nama Subkategori</span>
              <input
                autoFocus
                required
                value={categoryName}
                onChange={(event) => setCategoryName(event.target.value)}
                placeholder="Contoh: Belanja dapur"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-800"
              />
            </label>
            <div className="space-y-1.5">
              <span className="block text-xs font-bold uppercase tracking-wider text-slate-500">Ikon</span>
              <CategoryIconPicker value={categoryIcon} onChange={setCategoryIcon} />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setModal(null)} className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100">
                Batal
              </button>
              <button type="submit" disabled={savingAction === 'category'} className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50">
                {savingAction === 'category' && <Loader2 className="h-4 w-4 animate-spin" />}
                Simpan Subkategori
              </button>
            </div>
          </form>
        </div>
      )}
      {drilldownCategory && (
        <TransactionsDrilldownDialog
          title={`Transaksi · ${drilldownCategory.name}`}
          subtitle={`${formatMonthLabel(selectedMonth)} · Pengeluaran`}
          transactions={drilldownTransactions}
          accounts={accounts}
          categories={categories}
          onClose={() => setDrilldownCategory(null)}
        />
      )}
      {categoryToDelete && (
        <ConfirmDialog
          title="Hapus Subkategori"
          message={`Hapus subkategori "${categoryToDelete.name}"?`}
          isBusy={savingAction === `category:${categoryToDelete.id}`}
          onCancel={() => setCategoryToDelete(null)}
          onConfirm={async () => {
            await handleDeleteCategory(categoryToDelete);
            setCategoryToDelete(null);
          }}
        />
      )}
    </div>
  );
}
