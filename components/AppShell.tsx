'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { TouchEvent as ReactTouchEvent } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  ArrowLeftRight,
  BarChart3,
  CheckCircle2,
  HandCoins,
  Landmark,
  LayoutDashboard,
  Loader2,
  LogOut,
  PieChart,
  Plus,
  Target,
  Wallet,
  X,
  AlertCircle,
  ArrowDown,
  RefreshCw,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type {
  Account,
  Budget,
  Category,
  Debt,
  NavTab,
  RecurringBill,
  SavingsGoal,
  ToastMessage,
  Transaction,
  TransactionType,
} from '@/types/finance';
import {
  normalizeBudgetCycleStartDay,
  type BudgetCycleStartDay,
} from '@/lib/transactionUtils';
import { DashboardView } from './DashboardView';
import { WalletsView } from './WalletsView';
import { BudgetsView } from './BudgetsView';
import { AssetsDashboardSection } from './AssetsDashboardSection';
import { SavingsGoalsView } from './SavingsGoalsView';
import { DebtsView } from './DebtsView';
import { RecurringBillsPanel } from './RecurringBillsPanel';
import { AnalysisView } from './AnalysisView';
import TransactionsSection from './TransactionsSection';

interface AppShellProps {
  user: User;
  onLogout: () => Promise<void>;
}

const NAV_ITEMS: { id: NavTab; label: string; shortLabel: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Beranda', icon: LayoutDashboard },
  { id: 'analysis', label: 'Analisis', shortLabel: 'Analisis', icon: BarChart3 },
  { id: 'transactions', label: 'Transaksi', shortLabel: 'Transaksi', icon: ArrowLeftRight },
  { id: 'wallets', label: 'Dompet', shortLabel: 'Dompet', icon: Wallet },
  { id: 'budgets', label: 'Anggaran', shortLabel: 'Anggaran', icon: PieChart },
  { id: 'assets', label: 'Dashboard Aset', shortLabel: 'Aset', icon: Landmark },
  { id: 'savings', label: 'Target Tabungan', shortLabel: 'Tabungan', icon: Target },
  { id: 'debts', label: 'Hutang & Piutang', shortLabel: 'Hutang', icon: HandCoins },
];

export function AppShell({ user, onLogout }: AppShellProps) {
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [dataLoading, setDataLoading] = useState(true);
  const [cycleStartDay, setCycleStartDay] = useState<BudgetCycleStartDay>(1);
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
  const [recurringBills, setRecurringBills] = useState<RecurringBill[]>([]);

  const [transactionModalRequest, setTransactionModalRequest] = useState<
    | { mode: 'add'; defaultAccountId?: string; type?: TransactionType; defaultDate?: string }
    | { mode: 'edit'; transaction: Transaction }
    | null
  >(null);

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
    const [accRes, catRes, txRes, budRes, goalRes, debtRes, recurringBillRes, settingsRes] = await Promise.all([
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
        .from('recurring_bills')
        .select('*')
        .eq('user_id', user.id)
        .order('due_day', { ascending: true }),
      supabase
        .from('user_settings')
        .select('cycle_start_day')
        .eq('user_id', user.id)
        .maybeSingle(),
    ]);

    if (accRes.error) addToast('error', `Gagal memuat dompet: ${accRes.error.message}`);
    if (catRes.error) addToast('error', `Gagal memuat kategori: ${catRes.error.message}`);
    if (txRes.error) addToast('error', `Gagal memuat transaksi: ${txRes.error.message}`);
    if (budRes.error) addToast('error', `Gagal memuat anggaran: ${budRes.error.message}`);
    if (goalRes.error) addToast('error', `Gagal memuat target tabungan: ${goalRes.error.message}`);
    if (debtRes.error) addToast('error', `Gagal memuat hutang dan piutang: ${debtRes.error.message}`);
    if (recurringBillRes.error) addToast('error', `Gagal memuat tagihan rutin: ${recurringBillRes.error.message}`);
    if (settingsRes.error) addToast('error', `Gagal memuat pengaturan pengguna: ${settingsRes.error.message}`);
    else {
      try {
        const nextStartDay = settingsRes.data
          ? normalizeBudgetCycleStartDay(settingsRes.data.cycle_start_day)
          : 1;
        setCycleStartDay(nextStartDay);
        window.localStorage.setItem('budget_cycle_start_day', String(nextStartDay));
        window.dispatchEvent(new Event('budget-cycle-settings-changed'));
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
    setRecurringBills((recurringBillRes.data as RecurringBill[]) ?? []);
    setDataLoading(false);
  }, [user.id, addToast]);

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
        window.localStorage.setItem('budget_cycle_start_day', String(validatedStartDay));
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
            className="inline-flex items-center gap-1 bg-emerald-600 text-white text-xs font-semibold px-3 py-1.5 rounded-lg cursor-pointer"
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
        className="flex-1 md:pl-64 pb-24 md:pb-10"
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
                  onAddTransaction={handleOpenAddTx}
                  onNavigate={setActiveTab}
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
                  cycleStartDay={cycleStartDay}
                />
              )}
              {activeTab === 'wallets' && (
                <WalletsView
                  userId={user.id}
                  accounts={accounts}
                  transactions={transactions}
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
                  cycleStartDay={cycleStartDay}
                  onSaveCycleStartDay={saveCycleStartDay}
                  onRefresh={refreshData}
                  onNavigateToWallets={() => setActiveTab('wallets')}
                  onToast={addToast}
                />
              )}
              {activeTab === 'assets' && (
                <AssetsDashboardSection
                  userId={user.id}
                  accounts={accounts}
                  transactions={transactions}
                  cycleStartDay={cycleStartDay}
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
                accounts={accounts}
                categories={categories}
                savingsGoals={savingsGoals}
                onRefreshData={refreshData}
                pageVisible={activeTab === 'transactions'}
                externalTransactionRequest={transactionModalRequest}
                onConsumeExternalTransactionRequest={consumeTransactionModalRequest}
              />
            </>
          )}
        </div>
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-slate-800 border-t border-slate-700/80 px-1 py-1.5 grid grid-cols-8">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center py-1.5 rounded-xl text-[11px] font-medium transition cursor-pointer ${
                isActive ? 'text-emerald-300 font-semibold' : 'text-slate-400'
              }`}
            >
              <Icon className={`w-5 h-5 mb-0.5 ${isActive ? 'text-emerald-400' : 'text-slate-500'}`} />
              <span className="truncate max-w-full px-1">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>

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
