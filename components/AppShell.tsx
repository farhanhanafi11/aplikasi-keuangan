'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { TouchEvent as ReactTouchEvent } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  AlertCircle,
  ArrowDown,
  Check,
  CheckCircle2,
  LayoutDashboard,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  Wallet,
  X,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  DEFAULT_MOBILE_BOTTOM_MENUS,
  DEFAULT_MOBILE_GRID_MENUS,
  FEATURE_NAV_ITEMS,
  NAV_ITEMS,
  normalizeMobileMenuSelection,
  type MobileMenuId,
} from '@/lib/navigation';
import type {
  Account,
  Budget,
  Category,
  Debt,
  HouseholdAsset,
  NavTab,
  RecurringBill,
  RecurringBillPayment,
  SavingsGoal,
  ToastMessage,
  Transaction,
  TransactionType,
  BudgetPillarRatios,
  BudgetRolloverChoice,
  BudgetStrategyId,
} from '@/types/finance';
import {
  normalizeBudgetCycleStartDay,
  parseManualBudgetOverrides,
  type BudgetIncomeSource,
  type BudgetCycleStartDay,
} from '@/lib/transactionUtils';
import { getUserStorageItem, setUserStorageItem } from '@/lib/userStorage';
import { useExitAnimation } from '@/lib/useExitAnimation';
import { DashboardView } from './DashboardView';
import { WalletsView } from './WalletsView';
import { BudgetsView } from './BudgetsView';
import { AssetsDashboardSection } from './AssetsDashboardSection';
import { SavingsGoalsView } from './SavingsGoalsView';
import { DebtsView } from './DebtsView';
import { AnalysisView } from './AnalysisView';
import TransactionsSection from './TransactionsSection';

interface AppShellProps {
  user: User;
  onLogout: () => Promise<void>;
}

interface BudgetSettingsState {
  budgetIncomeSource: BudgetIncomeSource;
  strategyId: BudgetStrategyId;
  customRatios: BudgetPillarRatios;
  manualBudgetOverrides: Record<string, number>;
  rolloverActions: Record<string, BudgetRolloverChoice>;
}

type BudgetSettingsUpdate = Partial<BudgetSettingsState>;

const DEFAULT_BUDGET_SETTINGS: BudgetSettingsState = {
  budgetIncomeSource: 'current',
  strategyId: 'balanced',
  customRatios: { needs: 50, wants: 30, savings: 20 },
  manualBudgetOverrides: {},
  rolloverActions: {},
};

function parseCustomRatios(value: unknown): BudgetPillarRatios {
  const parsed = typeof value === 'string' ? JSON.parse(value) : value;
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Rasio anggaran tersimpan tidak valid.');
  }
  const ratios = parsed as Record<string, unknown>;
  const needs = ratios.needs;
  const wants = ratios.wants;
  const savings = ratios.savings;
  const isValidRatio = (ratio: unknown): ratio is number =>
    typeof ratio === 'number' && Number.isFinite(ratio) && ratio >= 0 && ratio <= 100;
  if (!isValidRatio(needs) || !isValidRatio(wants) || !isValidRatio(savings)) {
    throw new Error('Rasio anggaran tersimpan tidak valid.');
  }
  return { needs, wants, savings };
}

function parseBudgetStrategyId(value: unknown): BudgetStrategyId {
  if (value === 'balanced' || value === 'goals' || value === 'acceleration' || value === 'custom') {
    return value;
  }
  if (value == null) return DEFAULT_BUDGET_SETTINGS.strategyId;
  throw new Error('Strategi rasio anggaran tersimpan tidak valid.');
}

function parseRolloverActions(value: unknown): Record<string, BudgetRolloverChoice> {
  const parsed = typeof value === 'string' ? JSON.parse(value) : value;
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Pilihan rollover anggaran tersimpan tidak valid.');
  }
  const actions: Record<string, BudgetRolloverChoice> = {};
  for (const [month, action] of Object.entries(parsed)) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || (action !== 'rollover' && action !== 'saved' && action !== 'ignored')) {
      throw new Error('Pilihan rollover anggaran tersimpan tidak valid.');
    }
    actions[month] = action;
  }
  return actions;
}

function parseBudgetIncomeSource(value: unknown): BudgetIncomeSource {
  if (value === 'current' || value === 'previous' || value === 'end_of_month_salary') {
    return value;
  }
  throw new Error('Sumber pemasukan anggaran tersimpan tidak valid.');
}

export function AppShell({ user, onLogout }: AppShellProps) {
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [mobileGridMenus, setMobileGridMenus] = useState<MobileMenuId[]>(
    DEFAULT_MOBILE_GRID_MENUS
  );
  const [mobileBottomMenus, setMobileBottomMenus] = useState<MobileMenuId[]>(
    DEFAULT_MOBILE_BOTTOM_MENUS
  );
  const [draftMobileGridMenus, setDraftMobileGridMenus] = useState<MobileMenuId[]>(
    DEFAULT_MOBILE_GRID_MENUS
  );
  const [draftMobileBottomMenus, setDraftMobileBottomMenus] = useState<MobileMenuId[]>(
    DEFAULT_MOBILE_BOTTOM_MENUS
  );
  const [isMobileMenuSettingsOpen, setIsMobileMenuSettingsOpen] = useState(false);
  const [isTransactionModalOpen, setIsTransactionModalOpen] = useState(false);
  const [dataLoading, setDataLoading] = useState(true);
  const [cycleStartDay, setCycleStartDay] = useState<BudgetCycleStartDay>(1);
  const [budgetSettings, setBudgetSettings] = useState<BudgetSettingsState>(DEFAULT_BUDGET_SETTINGS);
  const budgetSettingsRef = useRef(budgetSettings);
  const budgetSettingsSaveQueue = useRef<Promise<void>>(Promise.resolve());
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [pullDistance, setPullDistance] = useState(0);
  const pullStartY = useRef<number | null>(null);
  const pullDistanceRef = useRef(0);
  const isPullingRef = useRef(false);
  const refreshInProgressRef = useRef(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [savingsGoals, setSavingsGoals] = useState<SavingsGoal[]>([]);
  const [debts, setDebts] = useState<Debt[]>([]);
  const [householdAssets, setHouseholdAssets] = useState<HouseholdAsset[]>([]);
  const [recurringBills, setRecurringBills] = useState<RecurringBill[]>([]);
  const [recurringBillPayments, setRecurringBillPayments] = useState<RecurringBillPayment[]>([]);

  const [transactionModalRequest, setTransactionModalRequest] = useState<
    | { mode: 'add'; defaultAccountId?: string; type?: TransactionType; defaultDate?: string }
    | { mode: 'edit'; transaction: Transaction }
    | null
  >(null);
  const finishCloseMobileMenuSettings = useCallback(
    () => setIsMobileMenuSettingsOpen(false),
    []
  );
  const {
    isExiting: isMobileMenuSettingsClosing,
    close: closeMobileMenuSettings,
    cancel: cancelMobileMenuSettingsClose,
  } = useExitAnimation(finishCloseMobileMenuSettings);

  // Toasts
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const addToast = useCallback((type: 'success' | 'error', text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const fetchAllData = useCallback(async () => {
    const [accRes, catRes, txRes, budRes, goalRes, debtRes, householdAssetRes, recurringBillRes, billPaymentsRes, settingsRes] = await Promise.all([
      supabase
        .from('accounts')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: true }),
      supabase
        .from('categories')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: true }),
      supabase
        .from('transactions')
        .select('*')
        .eq('user_id', user.id)
        .order('date', { ascending: false }),
      supabase
        .from('budgets')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: true }),
      supabase
        .from('savings_goals')
        .select('*')
        .eq('user_id', user.id)
        .order('deadline', { ascending: true }),
      supabase
        .from('debts')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false }),
      supabase
        .from('household_assets')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: true }),
      supabase
        .from('recurring_bills')
        .select('*')
        .eq('user_id', user.id)
        .order('due_day', { ascending: true }),
      supabase
        .from('recurring_bill_payments')
        .select('bill_id,user_id,cycle_key,transaction_id,paid_at')
        .eq('user_id', user.id)
        .order('cycle_key', { ascending: false }),
      supabase
        .from('user_settings')
        .select('cycle_start_day,mobile_grid_menus,mobile_bottom_menus,budget_income_source,budget_strategy_id,budget_custom_ratios,manual_budget_overrides,budget_rollover_actions,legacy_budget_settings_migrated')
        .eq('user_id', user.id)
        .maybeSingle(),
    ]);

    if (accRes.error) addToast('error', `Gagal memuat dompet: ${accRes.error.message}`);
    if (catRes.error) addToast('error', `Gagal memuat kategori: ${catRes.error.message}`);
    if (txRes.error) addToast('error', `Gagal memuat transaksi: ${txRes.error.message}`);
    if (budRes.error) addToast('error', `Gagal memuat anggaran: ${budRes.error.message}`);
    if (goalRes.error) addToast('error', `Gagal memuat target tabungan: ${goalRes.error.message}`);
    if (debtRes.error) addToast('error', `Gagal memuat hutang dan piutang: ${debtRes.error.message}`);
    if (householdAssetRes.error) addToast('error', `Gagal memuat aset keluarga: ${householdAssetRes.error.message}`);
    if (recurringBillRes.error) addToast('error', `Gagal memuat tagihan rutin: ${recurringBillRes.error.message}`);
    if (billPaymentsRes.error) addToast('error', `Gagal memuat histori pembayaran tagihan: ${billPaymentsRes.error.message}`);
    if (settingsRes.error) addToast('error', `Gagal memuat pengaturan pengguna: ${settingsRes.error.message}`);
    else {
      try {
        const settingsRow = settingsRes.data;
        const nextStartDay = settingsRes.data
          ? normalizeBudgetCycleStartDay(settingsRes.data.cycle_start_day)
          : 1;
        const nextGridMenus = normalizeMobileMenuSelection(
          settingsRes.data?.mobile_grid_menus,
          DEFAULT_MOBILE_GRID_MENUS
        );
        const nextBottomMenus = normalizeMobileMenuSelection(
          settingsRes.data?.mobile_bottom_menus,
          DEFAULT_MOBILE_BOTTOM_MENUS,
          3
        );
        const isLegacyBudgetSettings = settingsRow?.legacy_budget_settings_migrated !== true;
        const nextBudgetSettings: BudgetSettingsState = {
          budgetIncomeSource: parseBudgetIncomeSource(
            settingsRow?.budget_income_source ?? DEFAULT_BUDGET_SETTINGS.budgetIncomeSource
          ),
          strategyId: parseBudgetStrategyId(settingsRow?.budget_strategy_id),
          customRatios: parseCustomRatios(
            settingsRow?.budget_custom_ratios ?? DEFAULT_BUDGET_SETTINGS.customRatios
          ),
          manualBudgetOverrides: parseManualBudgetOverrides(
            settingsRow?.manual_budget_overrides == null
              ? null
              : JSON.stringify(settingsRow.manual_budget_overrides)
          ),
          rolloverActions: parseRolloverActions(
            settingsRow?.budget_rollover_actions ?? {}
          ),
        };
        if (isLegacyBudgetSettings) {
          const legacyIncomeSource = getUserStorageItem('budget_income_source', user.id);
          if (legacyIncomeSource !== null) {
            nextBudgetSettings.budgetIncomeSource = parseBudgetIncomeSource(legacyIncomeSource);
          }
          const legacyOverrides = window.localStorage.getItem(`monthly-budget-overrides:${user.id}`);
          if (legacyOverrides !== null) {
            nextBudgetSettings.manualBudgetOverrides = parseManualBudgetOverrides(legacyOverrides);
          }
          const legacyRolloverPrefix = 'budget_rollover_action_';
          const legacyRolloverSuffix = `_${user.id}`;
          for (let index = 0; index < window.localStorage.length; index += 1) {
            const key = window.localStorage.key(index);
            if (!key?.startsWith(legacyRolloverPrefix) || !key.endsWith(legacyRolloverSuffix)) continue;
            const month = key.slice(legacyRolloverPrefix.length, -legacyRolloverSuffix.length);
            const action = window.localStorage.getItem(key);
            if (
              /^\d{4}-(0[1-9]|1[0-2])$/.test(month) &&
              (action === 'rollover' || action === 'saved' || action === 'ignored')
            ) {
              nextBudgetSettings.rolloverActions[month] = action;
            }
          }
        }
        setCycleStartDay(nextStartDay);
        setMobileGridMenus(nextGridMenus);
        setMobileBottomMenus(nextBottomMenus);
        budgetSettingsRef.current = nextBudgetSettings;
        setBudgetSettings(nextBudgetSettings);
        setUserStorageItem('budget_cycle_start_day', user.id, String(nextStartDay));
        setUserStorageItem('mobile_grid_menus', user.id, JSON.stringify(nextGridMenus));
        setUserStorageItem('mobile_bottom_menus', user.id, JSON.stringify(nextBottomMenus));
        window.dispatchEvent(new Event('budget-cycle-settings-changed'));
        if (isLegacyBudgetSettings) {
          const { error } = await supabase.from('user_settings').upsert(
            {
              user_id: user.id,
              budget_income_source: nextBudgetSettings.budgetIncomeSource,
              budget_strategy_id: nextBudgetSettings.strategyId,
              budget_custom_ratios: nextBudgetSettings.customRatios,
              manual_budget_overrides: nextBudgetSettings.manualBudgetOverrides,
              budget_rollover_actions: nextBudgetSettings.rolloverActions,
              legacy_budget_settings_migrated: true,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'user_id' }
          );
          if (error) {
            addToast('error', `Gagal menyinkronkan pengaturan anggaran lama: ${error.message}`);
          }
        }
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : 'Gagal membaca pengaturan siklus anggaran.';
        addToast('error', message);
      }
    }

    setAccounts((accRes.data as Account[]) ?? []);
    setCategories((catRes.data as Category[]) ?? []);
    setTransactions((txRes.data as Transaction[]) ?? []);
    setBudgets((budRes.data as Budget[]) ?? []);
    setSavingsGoals((goalRes.data as SavingsGoal[]) ?? []);
    setDebts((debtRes.data as Debt[]) ?? []);
    setHouseholdAssets((householdAssetRes.data as HouseholdAsset[]) ?? []);
    setRecurringBills((recurringBillRes.data as RecurringBill[]) ?? []);
    setRecurringBillPayments((billPaymentsRes.data as RecurringBillPayment[]) ?? []);
    setDataLoading(false);
  }, [user.id, addToast]);

  const saveBudgetSettings = useCallback(
    (updates: BudgetSettingsUpdate) => {
      const next = { ...budgetSettingsRef.current, ...updates };
      budgetSettingsRef.current = next;
      setBudgetSettings(next);

      const save = budgetSettingsSaveQueue.current
        .catch(() => undefined)
        .then(async () => {
          const { error } = await supabase.from('user_settings').upsert(
            {
              user_id: user.id,
              budget_income_source: next.budgetIncomeSource,
              budget_strategy_id: next.strategyId,
              budget_custom_ratios: next.customRatios,
              manual_budget_overrides: next.manualBudgetOverrides,
              budget_rollover_actions: next.rolloverActions,
              legacy_budget_settings_migrated: true,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'user_id' }
          );
          if (error) throw error;
        });
      budgetSettingsSaveQueue.current = save;
      return save.catch((error: unknown) => {
        const message = error instanceof Error ? error.message : 'Terjadi kesalahan yang tidak diketahui.';
        addToast('error', `Gagal menyimpan pengaturan anggaran: ${message}`);
      });
    },
    [user.id, addToast]
  );

  const saveCycleStartDay = useCallback(
    async (nextStartDay: BudgetCycleStartDay) => {
      const validatedStartDay = normalizeBudgetCycleStartDay(nextStartDay);
      const { error } = await supabase.from('user_settings').upsert(
        {
          user_id: user.id,
          cycle_start_day: validatedStartDay,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      );
      if (error) {
        addToast('error', `Gagal menyimpan siklus anggaran: ${error.message}`);
        throw new Error(error.message);
      }

      setCycleStartDay(validatedStartDay);
      let localCacheUpdated = true;
      try {
        setUserStorageItem('budget_cycle_start_day', user.id, String(validatedStartDay));
        window.dispatchEvent(new Event('budget-cycle-settings-changed'));
      } catch (error: unknown) {
        localCacheUpdated = false;
        const message = error instanceof Error ? error.message : 'Gagal memperbarui cache pengaturan lokal.';
        addToast('error', message);
      }
      if (localCacheUpdated) {
        addToast('success', 'Pengaturan siklus anggaran berhasil disimpan.');
      }
    },
    [user.id, addToast]
  );

  const openMobileMenuSettings = () => {
    cancelMobileMenuSettingsClose();
    setDraftMobileGridMenus([...mobileGridMenus]);
    setDraftMobileBottomMenus([...mobileBottomMenus]);
    setIsMobileMenuSettingsOpen(true);
  };

  const toggleDraftGridMenu = (menuId: MobileMenuId) => {
    setDraftMobileGridMenus((current) =>
      current.includes(menuId)
        ? current.filter((id) => id !== menuId)
        : [...current, menuId]
    );
  };

  const toggleDraftBottomMenu = (menuId: MobileMenuId) => {
    setDraftMobileBottomMenus((current) => {
      if (current.includes(menuId)) {
        return current.filter((id) => id !== menuId);
      }
      if (current.length >= 3) return current;
      return [...current, menuId];
    });
  };

  const saveMobileMenuSettings = async () => {
    const nextGridMenus = normalizeMobileMenuSelection(
      draftMobileGridMenus,
      DEFAULT_MOBILE_GRID_MENUS
    );
    const nextBottomMenus = normalizeMobileMenuSelection(
      draftMobileBottomMenus,
      DEFAULT_MOBILE_BOTTOM_MENUS,
      3
    );

    setMobileGridMenus(nextGridMenus);
    setMobileBottomMenus(nextBottomMenus);

    try {
      setUserStorageItem('mobile_grid_menus', user.id, JSON.stringify(nextGridMenus));
      setUserStorageItem('mobile_bottom_menus', user.id, JSON.stringify(nextBottomMenus));
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Gagal memperbarui cache menu lokal.';
      addToast('error', message);
    }

    const { error } = await supabase.from('user_settings').upsert(
      {
        user_id: user.id,
        mobile_grid_menus: nextGridMenus,
        mobile_bottom_menus: nextBottomMenus,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    );
    if (error) {
      addToast('error', `Gagal menyimpan menu utama: ${error.message}`);
      return;
    }

    closeMobileMenuSettings();
    addToast('success', 'Pengaturan menu berhasil disimpan.');
  };

  const refreshData = useCallback(async () => {
    if (refreshInProgressRef.current) return;

    refreshInProgressRef.current = true;
    setIsRefreshing(true);
    try {
      await fetchAllData();
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Terjadi kesalahan yang tidak diketahui.';
      addToast('error', `Gagal menyinkronkan data: ${message}`);
    } finally {
      refreshInProgressRef.current = false;
      setIsRefreshing(false);
      pullDistanceRef.current = 0;
      setPullDistance(0);
    }
  }, [addToast, fetchAllData]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchAllData();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchAllData]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') void refreshData();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [refreshData]);

  const hasOpenDialog = () =>
    document.querySelector('[aria-modal="true"], [role="dialog"], [role="alertdialog"]') !== null;

  const handleTouchStart = (event: ReactTouchEvent<HTMLElement>) => {
    if (
      activeTab !== 'dashboard' ||
      isRefreshing ||
      window.scrollY > 0 ||
      transactionModalRequest !== null ||
      hasOpenDialog() ||
      event.touches.length !== 1
    ) {
      pullStartY.current = null;
      isPullingRef.current = false;
      return;
    }

    pullStartY.current = event.touches[0].clientY;
    isPullingRef.current = false;
  };

  const handleTouchMove = (event: ReactTouchEvent<HTMLElement>) => {
    if (pullStartY.current === null || isRefreshing || event.touches.length !== 1) return;

    const deltaY = event.touches[0].clientY - pullStartY.current;
    if (
      deltaY <= 0 ||
      window.scrollY > 0 ||
      transactionModalRequest !== null ||
      hasOpenDialog()
    ) {
      pullDistanceRef.current = 0;
      setPullDistance(0);
      isPullingRef.current = false;
      return;
    }

    event.preventDefault();
    const nextDistance = Math.min(deltaY * 0.45, 90);
    pullDistanceRef.current = nextDistance;
    setPullDistance(nextDistance);
    isPullingRef.current = true;
  };

  const handleTouchEnd = () => {
    const shouldRefresh =
      activeTab === 'dashboard' &&
      !isRefreshing &&
      window.scrollY <= 0 &&
      transactionModalRequest === null &&
      !hasOpenDialog() &&
      isPullingRef.current &&
      pullDistanceRef.current >= 60;
    pullStartY.current = null;
    isPullingRef.current = false;

    if (shouldRefresh) {
      pullDistanceRef.current = 52;
      setPullDistance(52);
      void refreshData();
    } else {
      pullDistanceRef.current = 0;
      setPullDistance(0);
    }
  };

  const handleTouchCancel = () => {
    pullStartY.current = null;
    isPullingRef.current = false;
    if (isRefreshing) return;

    pullDistanceRef.current = 0;
    setPullDistance(0);
  };

  const handleOpenAddTx = (presetDate?: string) => {
    if (accounts.length === 0) {
      addToast('error', 'Buat minimal 1 dompet terlebih dahulu sebelum mencatat transaksi.');
      return;
    }
    setTransactionModalRequest({
      mode: 'add',
      type: 'expense',
      defaultDate: presetDate,
    });
  };

  const consumeTransactionModalRequest = useCallback(() => {
    setTransactionModalRequest(null);
  }, []);
  const handleTransactionModalOpenChange = useCallback((isOpen: boolean) => {
    setIsTransactionModalOpen(isOpen);
  }, []);

  const renderMobileBottomMenu = (menuId: MobileMenuId | undefined, slot: number) => {
    const item = FEATURE_NAV_ITEMS.find((candidate) => candidate.id === menuId);
    if (!item) {
      return <div key={`empty-mobile-menu-slot-${slot}`} className="h-14" aria-hidden="true" />;
    }

    const Icon = item.icon;
    const isActive = activeTab === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => setActiveTab(item.id)}
        className={`btn-spring flex h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-medium transition-all duration-300 ease-out ${
          isActive ? 'bg-emerald-500/15 text-emerald-300' : 'text-slate-400'
        }`}
      >
        <Icon className={`h-5 w-5 ${isActive ? 'text-emerald-400' : 'text-slate-500'}`} />
        <span>{item.shortLabel}</span>
      </button>
    );
  };

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 bg-slate-800 border-r border-slate-700/80 shadow-lg z-30">
        <div className="p-5 border-b border-slate-700/80 flex items-center gap-3">
          <div className="p-2.5 bg-emerald-500/15 text-emerald-300 rounded-xl">
            <Wallet className="w-6 h-6" />
          </div>
          <div>
            <p className="font-bold text-slate-50 leading-tight">KeuanganKu</p>
            <p className="text-xs text-slate-400">Pelacak Bulanan</p>
          </div>
        </div>

        <div className="p-4">
          <button
            type="button"
            onClick={() => handleOpenAddTx()}
            className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm rounded-xl transition flex items-center justify-center gap-2 shadow-sm cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Catat Transaksi
          </button>
        </div>

        <nav className="flex-1 px-3 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
                  isActive
                    ? 'bg-emerald-500/15 text-emerald-300 font-semibold'
                    : 'text-slate-300 hover:bg-slate-700 hover:text-slate-50'
                }`}
              >
                <Icon className={`w-5 h-5 ${isActive ? 'text-emerald-400' : 'text-slate-400'}`} />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-700/80 space-y-3">
          <div className="px-2">
            <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
              Akun Masuk
            </p>
            <p className="text-xs text-slate-600 font-medium truncate mt-0.5">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-rose-400 hover:bg-rose-500/15 rounded-xl transition cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Keluar
          </button>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="md:hidden sticky top-0 z-30 bg-slate-800/95 backdrop-blur border-b border-slate-700/80 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="p-1.5 bg-emerald-500/15 text-emerald-300 rounded-lg">
            <Wallet className="w-5 h-5" />
          </div>
          <span className="font-bold text-slate-50">KeuanganKu</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleOpenAddTx()}
            className="hidden md:inline-flex items-center gap-1 bg-emerald-600 text-white text-xs font-semibold px-3 py-1.5 rounded-lg cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Catat
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="p-2 text-rose-400 hover:bg-rose-500/15 rounded-lg cursor-pointer"
            title="Keluar"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main
        className="flex-1 pt-16 pb-28 md:pl-64 md:pt-0 md:pb-8"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
      >
        {activeTab === 'dashboard' && (
          <div
            aria-live="polite"
            className="flex items-center justify-center gap-2 overflow-hidden text-sm font-medium text-emerald-300 transition-[height] duration-200"
            style={{ height: isRefreshing ? 52 : pullDistance }}
          >
            {isRefreshing ? (
              <>
                <RefreshCw className="h-4 w-4 animate-spin" />
                <span>Menyinkronkan data...</span>
              </>
            ) : pullDistance >= 60 ? (
              <>
                <ArrowDown className="h-4 w-4 rotate-180 transition-transform duration-200" />
                <span>Lepaskan untuk memperbarui</span>
              </>
            ) : pullDistance > 0 ? (
              <>
                <ArrowDown className="h-4 w-4 transition-transform duration-200" />
                <span>Tarik untuk menyegarkan</span>
              </>
            ) : null}
          </div>
        )}
        <div className="max-w-6xl mx-auto p-4 sm:p-6 lg:p-8">
          {dataLoading ? (
            <div className="flex flex-col items-center justify-center py-24 gap-3">
              <Loader2 className="w-8 h-8 animate-spin text-emerald-600" />
              <p className="text-sm text-slate-500">Memuat data keuangan Anda...</p>
            </div>
          ) : (
            <>
              {activeTab === 'dashboard' && (
                <DashboardView
                  userEmail={user.email ?? ''}
                  accounts={accounts}
                  categories={categories}
                  transactions={transactions}
                  budgets={budgets}
                  savingsGoals={savingsGoals}
                  cycleStartDay={cycleStartDay}
                  budgetIncomeSource={budgetSettings.budgetIncomeSource}
                  manualBudgetOverrides={budgetSettings.manualBudgetOverrides}
                  budgetRolloverActions={budgetSettings.rolloverActions}
                  onAddTransaction={handleOpenAddTx}
                  onNavigate={setActiveTab}
                  mobileGridMenus={mobileGridMenus}
                  onOpenMobileMenuSettings={openMobileMenuSettings}
                  onToast={addToast}
                  onRefresh={refreshData}
                  isRefreshing={isRefreshing}
                />
              )}
              {activeTab === 'analysis' && (
                <AnalysisView
                  accounts={accounts}
                  categories={categories}
                  transactions={transactions}
                  debts={debts}
                  householdAssets={householdAssets}
                  cycleStartDay={cycleStartDay}
                />
              )}
              {activeTab === 'wallets' && (
                <WalletsView
                  userId={user.id}
                  accounts={accounts}
                  transactions={transactions}
                  cycleStartDay={cycleStartDay}
                  onAddTransactionWithAccount={(accountId, type) => {
                    setTransactionModalRequest({
                      mode: 'add',
                      defaultAccountId: accountId,
                      type,
                    });
                  }}
                  onRefresh={refreshData}
                  onToast={addToast}
                />
              )}
              {activeTab === 'budgets' && (
                <BudgetsView
                  userId={user.id}
                  accounts={accounts}
                  categories={categories}
                  transactions={transactions}
                  budgets={budgets}
                  recurringBills={recurringBills}
                  recurringBillPayments={recurringBillPayments}
                  cycleStartDay={cycleStartDay}
                  budgetIncomeSource={budgetSettings.budgetIncomeSource}
                  strategyId={budgetSettings.strategyId}
                  customRatios={budgetSettings.customRatios}
                  manualBudgetOverrides={budgetSettings.manualBudgetOverrides}
                  budgetRolloverActions={budgetSettings.rolloverActions}
                  onSaveCycleStartDay={saveCycleStartDay}
                  onSaveBudgetSettings={saveBudgetSettings}
                  onRefresh={refreshData}
                  onNavigateToWallets={() => setActiveTab('wallets')}
                  onToast={addToast}
                />
              )}
              {activeTab === 'assets' && (
                <AssetsDashboardSection
                  userId={user.id}
                  accounts={accounts}
                  assets={householdAssets}
                  debts={debts}
                  transactions={transactions}
                  cycleStartDay={cycleStartDay}
                  onRefresh={refreshData}
                  onToast={addToast}
                />
              )}
              {activeTab === 'savings' && (
                <SavingsGoalsView
                  userId={user.id}
                  accounts={accounts}
                  savingsGoals={savingsGoals}
                  onRefresh={refreshData}
                  onToast={addToast}
                />
              )}
              {activeTab === 'debts' && (
                <DebtsView
                  accounts={accounts}
                  debts={debts}
                  onRefresh={refreshData}
                  onToast={addToast}
                />
              )}
              <TransactionsSection
                userId={user.id}
                accounts={accounts}
                categories={categories}
                savingsGoals={savingsGoals}
                transactions={transactions}
                addToast={addToast}
                onRefreshData={refreshData}
                pageVisible={activeTab === 'transactions'}
                externalTransactionRequest={transactionModalRequest}
                onConsumeExternalTransactionRequest={consumeTransactionModalRequest}
                onModalOpenChange={handleTransactionModalOpenChange}
              />
            </>
          )}
        </div>
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="fixed bottom-0 inset-x-0 z-40 grid grid-cols-5 items-end border-t border-slate-700/80 bg-slate-800 px-1 pt-2 pb-[env(safe-area-inset-bottom)] md:hidden">
        <button
          type="button"
          onClick={() => setActiveTab('dashboard')}
          className={`btn-spring flex h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-medium transition-all duration-300 ease-out ${
            activeTab === 'dashboard'
              ? 'bg-emerald-500/15 text-emerald-300'
              : 'text-slate-400'
          }`}
        >
          <LayoutDashboard className={`h-5 w-5 ${activeTab === 'dashboard' ? 'text-emerald-400' : 'text-slate-500'}`} />
          <span>Beranda</span>
        </button>
        {renderMobileBottomMenu(mobileBottomMenus[0], 0)}
        <button
          type="button"
          aria-label="Catat transaksi"
          onClick={() => handleOpenAddTx()}
          className="btn-spring relative -mt-7 flex h-[4.25rem] min-w-0 flex-col items-center justify-center gap-1 text-[10px] font-semibold text-emerald-300"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg shadow-emerald-950/40">
            <Plus
              className={`h-6 w-6 transition-transform duration-300 ease-[var(--ease-spring)] ${
                isTransactionModalOpen ? 'rotate-45' : ''
              }`}
            />
          </span>
          <span>Catat</span>
        </button>
        {renderMobileBottomMenu(mobileBottomMenus[1], 1)}
        {renderMobileBottomMenu(mobileBottomMenus[2], 2)}
      </nav>

      {isMobileMenuSettingsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="mobile-menu-settings-title"
          className={`fixed inset-0 z-[60] overflow-y-auto bg-slate-950 text-slate-100 md:hidden ${
            isMobileMenuSettingsClosing
              ? 'animate-[modalOut_160ms_ease-out_both]'
              : 'animate-[modalIn_0.22s_var(--ease-spring)_both]'
          }`}
        >
          <header className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-700 bg-slate-950/95 px-4 pb-3 pt-[calc(env(safe-area-inset-top)+0.75rem)] backdrop-blur">
            <h2 id="mobile-menu-settings-title" className="text-base font-bold">
              Atur Menu Utama
            </h2>
            <button
              type="button"
              onClick={() => void saveMobileMenuSettings()}
              className="rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700"
            >
              Selesai
            </button>
          </header>

          <div className="space-y-7 p-4 pb-[calc(env(safe-area-inset-bottom)+1.5rem)]">
            <section>
              <h3 className="mb-3 text-[11px] font-bold tracking-wider text-slate-400">
                MENU UTAMA
              </h3>
              <div className="grid grid-cols-4 gap-3">
                {FEATURE_NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const isSelected = draftMobileGridMenus.includes(item.id);
                  return (
                    <button
                      key={`grid-${item.id}`}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => toggleDraftGridMenu(item.id)}
                      className="btn-spring flex min-w-0 flex-col items-center gap-1.5 rounded-xl p-1.5 text-center"
                    >
                      <span
                        className={`relative flex h-12 w-12 items-center justify-center rounded-2xl border bg-slate-900 transition ${
                          isSelected
                            ? 'border-emerald-500 text-emerald-300'
                            : 'border-slate-700 text-slate-400'
                        }`}
                      >
                        <Icon className="h-5 w-5" />
                        {isSelected && (
                          <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500 text-slate-950">
                            <Check className="h-3 w-3" />
                          </span>
                        )}
                      </span>
                      <span className="text-[10px] font-medium leading-tight text-slate-300">
                        {item.shortLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            <section>
              <h3 className="mb-3 text-[11px] font-bold tracking-wider text-slate-400">
                NAVIGASI BAWAH (MAKSIMAL 3)
              </h3>
              <div className="grid grid-cols-4 gap-3">
                {FEATURE_NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const menuOrder = draftMobileBottomMenus.indexOf(item.id);
                  const isSelected = menuOrder !== -1;
                  const isAtLimit = draftMobileBottomMenus.length >= 3 && !isSelected;
                  return (
                    <button
                      key={`bottom-${item.id}`}
                      type="button"
                      aria-pressed={isSelected}
                      disabled={isAtLimit}
                      onClick={() => toggleDraftBottomMenu(item.id)}
                      className={`btn-spring flex min-w-0 flex-col items-center gap-1.5 rounded-xl p-1.5 text-center ${
                        isAtLimit ? 'cursor-not-allowed opacity-40' : ''
                      }`}
                    >
                      <span
                        className={`relative flex h-12 w-12 items-center justify-center rounded-2xl border bg-slate-900 transition ${
                          isSelected
                            ? 'border-sky-500 text-sky-300'
                            : 'border-slate-700 text-slate-400'
                        }`}
                      >
                        <Icon className="h-5 w-5" />
                        {isSelected && (
                          <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-sky-500 text-[10px] font-bold text-slate-950">
                            {menuOrder + 1}
                          </span>
                        )}
                      </span>
                      <span className="text-[10px] font-medium leading-tight text-slate-300">
                        {item.shortLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* Toast Stack */}
      {toasts.length > 0 && (
        <div className="fixed bottom-20 md:bottom-6 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100%-2rem)] sm:w-auto">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl shadow-lg border text-sm font-medium ${
                toast.type === 'success'
                  ? 'bg-emerald-600 text-white border-emerald-500'
                  : 'bg-red-600 text-white border-red-500'
              }`}
            >
              <div className="flex items-center gap-2">
                {toast.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{toast.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
                className="p-0.5 opacity-80 hover:opacity-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
