'use client';

import { useMemo, useState, type FormEvent } from 'react';
import {
  CreditCard,
  Eye,
  EyeOff,
  Home,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  TrendingUp,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatRupiah, getErrorMessage } from '@/lib/format';
import {
  getBudgetCycleRange,
  getCurrentBudgetCycleMonth,
  getNetWorthSummary,
  isTransferTransaction,
  shiftMonth,
  type BudgetCycleStartDay,
} from '@/lib/transactionUtils';
import type {
  Account,
  Debt,
  HouseholdAsset,
  HouseholdAssetClass,
  Transaction,
} from '@/types/finance';
import { ConfirmDialog } from './ConfirmDialog';
import { RupiahInput } from './RupiahInput';

interface AssetsDashboardSectionProps {
  userId: string;
  accounts: Account[];
  assets: HouseholdAsset[];
  debts: Debt[];
  transactions: Transaction[];
  cycleStartDay: BudgetCycleStartDay;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error', text: string) => void;
}

interface AssetGroupConfig {
  label: string;
  icon: LucideIcon;
  subcategories: string[];
  accent: string;
  badge: string;
  border: string;
  dot: string;
}

const GROUPS: Record<HouseholdAssetClass, AssetGroupConfig> = {
  liquid: {
    label: 'Aset Likuid',
    icon: Wallet,
    subcategories: ['Deposito', 'Reksadana Pasar Uang', 'Lainnya'],
    accent: 'text-emerald-400',
    badge: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
    border: 'border-l-emerald-500',
    dot: '#34d399',
  },
  investment: {
    label: 'Aset Investasi & Produktif',
    icon: TrendingUp,
    subcategories: [
      'Saham & Dividen',
      'Reksadana',
      'SBN / Obligasi',
      'Emas / Logam Mulia',
      'Modal Usaha',
      'Lainnya',
    ],
    accent: 'text-sky-400',
    badge: 'border-sky-500/30 bg-sky-500/15 text-sky-300',
    border: 'border-l-sky-500',
    dot: '#38bdf8',
  },
  fixed: {
    label: 'Aset Tetap & Guna',
    icon: Home,
    subcategories: ['Properti / Tanah', 'Kendaraan', 'Elektronik & Alat Kerja', 'Lainnya'],
    accent: 'text-amber-400',
    badge: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
    border: 'border-l-amber-500',
    dot: '#fbbf24',
  },
  liability: {
    label: 'Kewajiban Manual (Terpisah)',
    icon: CreditCard,
    subcategories: [
      'KPR',
      'Cicilan Kendaraan',
      'Kartu Kredit / Paylater',
      'Pinjaman Lainnya',
    ],
    accent: 'text-rose-400',
    badge: 'border-rose-500/30 bg-rose-500/15 text-rose-300',
    border: 'border-l-rose-500',
    dot: '#fb7185',
  },
};

const GROUP_ORDER: HouseholdAssetClass[] = ['liquid', 'investment', 'fixed', 'liability'];

export function AssetsDashboardSection({
  userId,
  accounts,
  assets,
  debts,
  transactions,
  cycleStartDay,
  onRefresh,
  onToast,
}: AssetsDashboardSectionProps) {
  const [isSaving, setIsSaving] = useState(false);
  const [deletingAssetId, setDeletingAssetId] = useState<string | null>(null);
  const [hideAmounts, setHideAmounts] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<HouseholdAsset | null>(null);
  const [assetToDelete, setAssetToDelete] = useState<HouseholdAsset | null>(null);
  const [assetClass, setAssetClass] = useState<HouseholdAssetClass>('liquid');
  const [subCategory, setSubCategory] = useState(GROUPS.liquid.subcategories[0]);
  const [assetName, setAssetName] = useState('');
  const [currentValue, setCurrentValue] = useState(0);
  const [acquisitionValue, setAcquisitionValue] = useState(0);
  const [notes, setNotes] = useState('');

  const liquidWalletBalance = useMemo(
    () =>
      accounts
        .filter((account) => account.type !== 'investment')
        .reduce((sum, account) => sum + Number(account.balance || 0), 0),
    [accounts]
  );
  const investmentWalletBalance = useMemo(
    () =>
      accounts
        .filter((account) => account.type === 'investment')
        .reduce((sum, account) => sum + Number(account.balance || 0), 0),
    [accounts]
  );

  const assetsByGroup = useMemo(() => {
    const grouped: Record<HouseholdAssetClass, HouseholdAsset[]> = {
      liquid: [],
      investment: [],
      fixed: [],
      liability: [],
    };
    for (const asset of assets) grouped[asset.asset_class].push(asset);
    return grouped;
  }, [assets]);

  const netWorthSummary = useMemo(
    () => getNetWorthSummary(accounts, assets, debts),
    [accounts, assets, debts]
  );
  const completedExpenseAverage = useMemo(() => {
    const today = new Date();
    const todayDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const currentCycleMonth = getCurrentBudgetCycleMonth(cycleStartDay, today);
    const cycles = Array.from({ length: 13 }, (_, index) => {
      const key = shiftMonth(currentCycleMonth, index - 12);
      return {
        range: getBudgetCycleRange(key, cycleStartDay),
        expense: 0,
        transactionCount: 0,
      };
    });

    for (const transaction of transactions) {
      if (isTransferTransaction(transaction)) continue;
      if (transaction.type !== 'expense' && transaction.type !== 'income') continue;
      const transactionDate = transaction.date.slice(0, 10);
      const cycle = cycles.find(
        (candidate) =>
          transactionDate >= candidate.range.startDate &&
          transactionDate <= candidate.range.endDate
      );
      if (!cycle) continue;

      cycle.transactionCount += 1;
      if (transaction.type === 'expense') {
        cycle.expense += Number(transaction.amount || 0);
      }
    }
    const completedCycles = cycles
      .filter(
        (cycle) =>
          cycle.range.endDate < todayDate && cycle.transactionCount > 0
      )
      .slice(-3);
    const totalExpense = completedCycles.reduce((sum, cycle) => sum + cycle.expense, 0);
    return {
      amount: completedCycles.length ? totalExpense / completedCycles.length : 0,
      cycles: completedCycles.length,
    };
  }, [cycleStartDay, transactions]);

  const groupTotals = useMemo(() => {
    const sumGroup = (group: HouseholdAssetClass) =>
      assetsByGroup[group].reduce((sum, asset) => sum + Number(asset.current_value || 0), 0);
    return {
      liquid: liquidWalletBalance + sumGroup('liquid'),
      investment: investmentWalletBalance + sumGroup('investment'),
      fixed: sumGroup('fixed'),
      manualLiability: netWorthSummary.manualLiabilitiesExcluded,
    };
  }, [assetsByGroup, investmentWalletBalance, liquidWalletBalance, netWorthSummary]);

  const totalAssets = netWorthSummary.totalAssets;
  const totalLiabilities = netWorthSummary.totalLiabilities;
  const netWorth = netWorthSummary.netWorth;
  const liquidityMonths =
    completedExpenseAverage.amount > 0
      ? groupTotals.liquid / completedExpenseAverage.amount
      : 0;
  const productiveRatio = netWorth > 0 ? (groupTotals.investment / netWorth) * 100 : 0;
  const debtRatio =
    totalAssets > 0
      ? (totalLiabilities / totalAssets) * 100
      : totalLiabilities > 0
        ? 100
        : 0;

  const composition = [
    { key: 'liquid', label: 'Aset Likuid', amount: groupTotals.liquid, color: GROUPS.liquid.dot },
    {
      key: 'investment',
      label: 'Investasi / Produktif',
      amount: groupTotals.investment,
      color: GROUPS.investment.dot,
    },
    { key: 'fixed', label: 'Aset Tetap / Guna', amount: groupTotals.fixed, color: GROUPS.fixed.dot },
    {
      key: 'receivables',
      label: 'Piutang Aktif',
      amount: netWorthSummary.receivables,
      color: '#a78bfa',
    },
  ];
  const compositionCircumference = 2 * Math.PI * 50;
  let compositionOffset = 0;

  const displayAmount = (amount: number) =>
    hideAmounts ? 'Rp •••••••' : formatRupiah(amount);

  const openAddModal = (assetClass: HouseholdAssetClass) => {
    setEditingAsset(null);
    setAssetClass(assetClass);
    setSubCategory(GROUPS[assetClass].subcategories[0]);
    setAssetName('');
    setCurrentValue(0);
    setAcquisitionValue(0);
    setNotes('');
    setModalOpen(true);
  };

  const openEditModal = (asset: HouseholdAsset) => {
    setEditingAsset(asset);
    setAssetClass(asset.asset_class);
    setSubCategory(asset.sub_category);
    setAssetName(asset.name);
    setCurrentValue(Number(asset.current_value || 0));
    setAcquisitionValue(Number(asset.acquisition_value || 0));
    setNotes(asset.notes ?? '');
    setModalOpen(true);
  };

  const handleSaveAsset = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!assetName.trim()) {
      onToast('error', 'Nama aset atau kewajiban wajib diisi.');
      return;
    }
    if (currentValue <= 0) {
      onToast('error', 'Nilai saat ini harus lebih dari Rp 0.');
      return;
    }

    setIsSaving(true);
    const payload = {
      user_id: userId,
      asset_class: assetClass,
      sub_category: subCategory,
      name: assetName.trim(),
      current_value: currentValue,
      acquisition_value: acquisitionValue,
      notes: notes.trim() || null,
    };

    try {
      const result = editingAsset
        ? await supabase
            .from('household_assets')
            .update(payload)
            .eq('id', editingAsset.id)
            .eq('user_id', userId)
        : await supabase.from('household_assets').insert(payload);

      if (result.error) throw result.error;
      setModalOpen(false);
      onToast(
        'success',
        editingAsset ? 'Data aset berhasil diperbarui.' : 'Aset baru berhasil ditambahkan.'
      );
      await onRefresh();
    } catch (error: unknown) {
      onToast('error', `Gagal menyimpan aset: ${getErrorMessage(error)}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteAsset = async (asset: HouseholdAsset): Promise<void> => {
    setDeletingAssetId(asset.id);
    try {
      const { error } = await supabase
        .from('household_assets')
        .delete()
        .eq('id', asset.id)
        .eq('user_id', userId);

      if (error) throw error;
      setAssetToDelete(null);
      onToast('success', `Item "${asset.name}" berhasil dihapus.`);
      await onRefresh();
    } catch (error: unknown) {
      onToast('error', `Gagal menghapus item: ${getErrorMessage(error)}`);
    } finally {
      setDeletingAssetId(null);
    }
  };

  const ratioCards = [
    {
      title: 'Rasio Likuiditas (Dana Darurat)',
      value: `${liquidityMonths.toFixed(1)} Bulan`,
      detail: `Likuid ${displayAmount(groupTotals.liquid)} ÷ Pengeluaran ${displayAmount(completedExpenseAverage.amount)}/siklus (${completedExpenseAverage.cycles} siklus selesai)`,
      status:
        liquidityMonths >= 6
          ? 'Ideal Keluarga'
          : liquidityMonths >= 3
            ? 'Cukup Aman'
            : 'Perlu Ditingkatkan',
      tone:
        liquidityMonths >= 6
          ? 'emerald'
          : liquidityMonths >= 3
            ? 'amber'
            : 'rose',
    },
    {
      title: 'Rasio Aset Produktif (Investasi)',
      value: `${productiveRatio.toFixed(1)}%`,
      detail: 'Aset investasi dibanding kekayaan bersih',
      status: productiveRatio >= 20 ? 'Sehat & Bertumbuh' : 'Perbanyak Aset Produktif',
      tone: productiveRatio >= 20 ? 'emerald' : 'amber',
    },
    {
      title: 'Rasio Utang terhadap Aset',
      value: `${debtRatio.toFixed(1)}%`,
      detail: 'Total kewajiban dibanding seluruh aset',
      status:
        debtRatio <= 35
          ? 'Sangat Sehat'
          : debtRatio <= 50
            ? 'Batas Wajar'
            : 'Risiko Utang Tinggi',
      tone: debtRatio <= 35 ? 'emerald' : debtRatio <= 50 ? 'amber' : 'rose',
    },
  ] as const;

  const toneClasses = {
    emerald: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
    amber: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
    rose: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
  };

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-slate-50">Dashboard Aset</h1>
        <p className="mt-1 text-sm text-slate-400">
          Pantau kekayaan bersih dan kesehatan finansial keluarga.
        </p>
      </header>

      <>
          <section className="rounded-2xl border border-white/[0.08] bg-gradient-to-br from-slate-800 via-slate-800 to-emerald-950/50 p-6 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)]">
            <div className="grid items-center gap-7 lg:grid-cols-12">
              <div className="min-w-0 lg:col-span-6">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs font-bold uppercase tracking-[0.16em] text-emerald-300">
                    KEKAYAAN BERSIH KELUARGA
                  </p>
                  <button
                    type="button"
                    aria-label={hideAmounts ? 'Tampilkan nominal' : 'Sembunyikan nominal'}
                    onClick={() => setHideAmounts((hidden) => !hidden)}
                    className="rounded-lg bg-white/[0.06] p-2 text-slate-300 transition hover:bg-white/[0.1] hover:text-slate-50"
                  >
                    {hideAmounts ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <p
                  className={`mt-2 break-words text-3xl font-extrabold tabular-nums sm:text-4xl ${
                    netWorth < 0 ? 'text-rose-400' : 'text-slate-50'
                  }`}
                >
                  {displayAmount(netWorth)}
                </p>
                <p className="mt-1 text-sm text-slate-400">
                  Saldo dompet + aset keluarga + piutang aktif − hutang aktif.
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  Kewajiban manual ditampilkan terpisah dan tidak dihitung agar tidak terduplikasi dengan data Hutang &amp; Piutang.
                </p>
                <div className="mt-5 grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-300">
                      Total Seluruh Aset
                    </p>
                    <p className="mt-1 whitespace-nowrap text-sm font-bold tabular-nums text-emerald-300">
                      {displayAmount(totalAssets)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-violet-500/20 bg-violet-500/10 p-3.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-violet-300">
                      Piutang Aktif (Termasuk Aset)
                    </p>
                    <p className="mt-1 whitespace-nowrap text-sm font-bold tabular-nums text-violet-300">
                      {displayAmount(netWorthSummary.receivables)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-rose-500/20 bg-rose-500/10 p-3.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-rose-300">
                      Hutang Aktif (Dikurangi)
                    </p>
                    <p className="mt-1 whitespace-nowrap text-sm font-bold tabular-nums text-rose-300">
                      {displayAmount(totalLiabilities)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-600/60 bg-slate-900/50 p-3.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                      Kewajiban Manual (Tidak Dihitung)
                    </p>
                    <p className="mt-1 whitespace-nowrap text-sm font-bold tabular-nums text-slate-300">
                      {displayAmount(groupTotals.manualLiability)}
                    </p>
                  </div>
                </div>
              </div>

              <div className="min-w-0 rounded-2xl border border-slate-700/70 bg-slate-900/50 p-4 lg:col-span-6">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-slate-100">Komposisi Aset</h2>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Proporsi 100%
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-[132px_minmax(0,1fr)] items-center gap-3">
                  <div className="relative h-[132px] w-[132px]">
                    <svg
                      viewBox="0 0 160 160"
                      role="img"
                      aria-label="Grafik donat komposisi aset keluarga"
                      className="h-full w-full"
                    >
                      <circle
                        cx="80"
                        cy="80"
                        r="50"
                        fill="none"
                        stroke="#334155"
                        strokeWidth="20"
                      />
                      <g transform="rotate(-90 80 80)">
                        {composition.map((item) => {
                          const portion = totalAssets > 0 ? item.amount / totalAssets : 0;
                          const length = portion * compositionCircumference;
                          const dashOffset = compositionOffset;
                          compositionOffset += length;
                          if (length <= 0) return null;
                          return (
                            <circle
                              key={item.key}
                              cx="80"
                              cy="80"
                              r="50"
                              fill="none"
                              stroke={item.color}
                              strokeWidth="20"
                              strokeDasharray={`${length} ${compositionCircumference - length}`}
                              strokeDashoffset={-dashOffset}
                            />
                          );
                        })}
                      </g>
                    </svg>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-lg font-extrabold tabular-nums text-slate-50">
                        {totalAssets > 0 ? '100%' : '0%'}
                      </span>
                      <span className="text-[10px] text-slate-400">Total Aset</span>
                    </div>
                  </div>
                  <div className="min-w-0 space-y-2.5">
                    {composition.map((item) => {
                      const percent = totalAssets > 0 ? (item.amount / totalAssets) * 100 : 0;
                      return (
                        <div key={item.key} className="min-w-0">
                          <div className="flex items-center justify-between gap-2 text-[10px]">
                            <span className="flex min-w-0 items-center gap-1.5 text-slate-300">
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: item.color }}
                              />
                              <span className="truncate">{item.label}</span>
                            </span>
                            <span className="shrink-0 font-semibold tabular-nums text-slate-400">
                              {percent.toFixed(1)}%
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-[10px] font-semibold tabular-nums text-slate-200">
                            {displayAmount(item.amount)}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
                <div
                  className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-slate-700"
                  aria-label="Batang proporsi aset"
                >
                  {composition.map((item) => (
                    <div
                      key={item.key}
                      className="h-full transition-all"
                      style={{
                        width: `${totalAssets > 0 ? (item.amount / totalAssets) * 100 : 0}%`,
                        backgroundColor: item.color,
                      }}
                    />
                  ))}
                </div>
              </div>
            </div>
          </section>

          <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {ratioCards.map((card) => (
              <article
                key={card.title}
                className="rounded-2xl border border-slate-700/70 bg-slate-800 p-5 shadow-lg"
              >
                <p className="text-xs font-semibold text-slate-400">{card.title}</p>
                <p className="mt-2 text-2xl font-extrabold tabular-nums text-slate-50">{card.value}</p>
                <p className="mt-1 text-[11px] text-slate-500">{card.detail}</p>
                <span
                  className={`mt-4 inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                    toneClasses[card.tone]
                  }`}
                >
                  {card.status}
                </span>
              </article>
            ))}
          </section>

          <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {GROUP_ORDER.map((group) => {
              const config = GROUPS[group];
              const GroupIcon = config.icon;
              const groupAssets = assetsByGroup[group];
              const customTotal = groupAssets.reduce(
                (sum, asset) => sum + Number(asset.current_value || 0),
                0
              );
              const walletBalance =
                group === 'liquid'
                  ? liquidWalletBalance
                  : group === 'investment'
                    ? investmentWalletBalance
                    : 0;
              const total = customTotal + walletBalance;

              return (
                <article
                  key={group}
                  className={`overflow-hidden rounded-2xl border border-slate-700/70 border-l-4 bg-slate-800 shadow-lg ${config.border}`}
                >
                  <header className="flex items-center justify-between gap-3 border-b border-slate-700/70 p-5">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className={`rounded-xl bg-slate-900/70 p-2.5 ${config.accent}`}>
                        <GroupIcon className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <h2 className="truncate text-sm font-bold text-slate-50">{config.label}</h2>
                        <p className="mt-0.5 text-xs text-slate-400">
                          {hideAmounts ? 'Rp •••••••' : formatRupiah(total)}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openAddModal(group)}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-600 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-emerald-500/50 hover:text-emerald-300"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Tambah Item
                    </button>
                  </header>

                  <div className="space-y-3 p-4 sm:p-5">
                    {(group === 'liquid' || group === 'investment') && (
                      <div className="flex items-start justify-between gap-3 rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3.5">
                        <div className="flex min-w-0 items-start gap-3">
                          <Wallet className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-100">
                              {group === 'liquid' ? 'Saldo Dompet Likuid' : 'Saldo Dompet Investasi'}
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-400">
                              Otomatis dari Menu Dompet · tersinkron
                            </p>
                          </div>
                        </div>
                        <span className="whitespace-nowrap text-sm font-bold tabular-nums text-emerald-300">
                          {displayAmount(walletBalance)}
                        </span>
                      </div>
                    )}
                    {group === 'liability' && (
                      <p className="rounded-xl border border-rose-500/20 bg-rose-500/10 p-3 text-[11px] text-rose-200">
                        Kewajiban manual ini tidak masuk perhitungan kekayaan bersih. Catat hutang aktif di menu Hutang &amp; Piutang agar dihitung satu kali.
                      </p>
                    )}

                    {groupAssets.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-slate-700 px-4 py-6 text-center text-xs text-slate-500">
                        Belum ada item tambahan di kelompok ini.
                      </p>
                    ) : (
                      groupAssets.map((asset) => {
                        const value = Number(asset.current_value || 0);
                        const acquisition = Number(asset.acquisition_value || 0);
                        const difference = value - acquisition;
                        const favorable =
                          group === 'liability' ? difference < 0 : difference > 0;
                        return (
                          <div
                            key={asset.id}
                            className="flex items-start justify-between gap-3 rounded-xl border border-slate-700/70 bg-slate-900/55 p-3.5"
                          >
                            <div className="min-w-0">
                              <p className="break-words text-sm font-semibold text-slate-100">
                                {asset.name}
                              </p>
                              <span
                                className={`mt-1 inline-flex rounded-full border px-2 py-0.5 text-[10px] font-medium ${config.badge}`}
                              >
                                {asset.sub_category}
                              </span>
                              {acquisition > 0 && (
                                <p
                                  className={`mt-1.5 text-[11px] font-medium ${
                                    favorable ? 'text-emerald-400' : 'text-rose-400'
                                  }`}
                                >
                                  {group === 'liability'
                                    ? difference < 0
                                      ? 'Utang berkurang '
                                      : 'Utang bertambah '
                                    : difference > 0
                                      ? 'Untung '
                                      : 'Penyusutan '}
                                  {formatRupiah(Math.abs(difference))}
                                </p>
                              )}
                              {asset.notes && (
                                <p className="mt-1 truncate text-[11px] text-slate-500">
                                  {asset.notes}
                                </p>
                              )}
                            </div>
                            <div className="flex shrink-0 flex-col items-end gap-1.5">
                              <p
                                className={`whitespace-nowrap text-sm font-bold tabular-nums ${
                                  group === 'liability' ? 'text-rose-300' : 'text-slate-100'
                                }`}
                              >
                                {displayAmount(value)}
                              </p>
                              <div className="flex items-center">
                                <button
                                  type="button"
                                  aria-label={`Edit ${asset.name}`}
                                  onClick={() => openEditModal(asset)}
                                  className="rounded-lg p-1.5 text-slate-500 transition hover:bg-white/[0.05] hover:text-slate-200"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Hapus ${asset.name}`}
                                  onClick={() => setAssetToDelete(asset)}
                                  className="rounded-lg p-1.5 text-slate-500 transition hover:bg-rose-500/10 hover:text-rose-400"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </article>
              );
            })}
          </section>
      </>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/70 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSaveAsset}
            className="my-auto w-full max-w-xl space-y-4 rounded-2xl border border-white/10 bg-slate-800 p-5 text-slate-100 shadow-2xl sm:p-6"
          >
            <header className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-50">
                  {editingAsset ? 'Edit Aset & Kewajiban' : 'Tambah Aset & Kewajiban'}
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Catat nilai aset atau sisa kewajiban keluarga.
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-2 text-slate-400 transition hover:bg-white/[0.06] hover:text-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </header>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1.5">
                <span className="block text-xs font-semibold text-slate-300">Kelompok</span>
                <select
                  value={assetClass}
                  onChange={(event) => {
                    const nextClass = event.target.value as HouseholdAssetClass;
                    setAssetClass(nextClass);
                    setSubCategory(GROUPS[nextClass].subcategories[0]);
                  }}
                  className="h-11 w-full rounded-xl border border-slate-600 bg-slate-900/80 px-3 pr-9 text-sm text-slate-100 focus:border-emerald-400"
                >
                  {GROUP_ORDER.map((group) => (
                    <option key={group} value={group}>
                      {GROUPS[group].label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="block text-xs font-semibold text-slate-300">Sub-kategori</span>
                <select
                  value={subCategory}
                  onChange={(event) => setSubCategory(event.target.value)}
                  className="h-11 w-full rounded-xl border border-slate-600 bg-slate-900/80 px-3 pr-9 text-sm text-slate-100 focus:border-emerald-400"
                >
                  {GROUPS[assetClass].subcategories.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-300">Nama Aset</span>
              <input
                required
                value={assetName}
                onChange={(event) => setAssetName(event.target.value)}
                placeholder="Contoh: Deposito BCA, Rumah Keluarga"
                className="h-11 w-full rounded-xl border border-slate-600 bg-slate-900/80 px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-400"
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-300">Nilai Saat Ini (Rp)</span>
                <RupiahInput
                  value={currentValue}
                  onChange={setCurrentValue}
                  required
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-300">
                  Nilai Beli / Pokok Awal (Rp, opsional)
                </span>
                <RupiahInput
                  value={acquisitionValue}
                  onChange={setAcquisitionValue}
                />
              </label>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-300">Catatan (opsional)</span>
              <textarea
                rows={3}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Catatan tambahan"
                className="w-full resize-y rounded-xl border border-slate-600 bg-slate-900/80 px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-400"
              />
            </label>

            <footer className="flex justify-end gap-2 border-t border-white/[0.08] pt-4">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                disabled={isSaving}
                className="rounded-xl border border-slate-600 px-4 py-2.5 text-sm font-semibold text-slate-300 transition hover:bg-white/[0.05] disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
                {editingAsset ? 'Simpan Perubahan' : 'Tambah Item'}
              </button>
            </footer>
          </form>
        </div>
      )}

      {assetToDelete && (
        <ConfirmDialog
          title="Hapus Item Aset"
          message={`Hapus "${assetToDelete.name}" dari neraca aset keluarga?`}
          isBusy={deletingAssetId === assetToDelete.id}
          onCancel={() => setAssetToDelete(null)}
          onConfirm={() => handleDeleteAsset(assetToDelete)}
        />
      )}
    </div>
  );
}
