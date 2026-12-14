'use client';

import { useCallback, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Banknote,
  Building2,
  Info,
  Loader2,
  Pencil,
  Plus,
  Smartphone,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  ACCOUNT_GROUP_ORDER,
  ACCOUNT_TYPE_META,
  QUICK_PICK_ACCOUNTS,
  formatRupiah,
  formatNumberInput,
  parseNumberInput,
} from '@/lib/format';
import {
  getBudgetCycleRange,
  getCurrentBudgetCycleMonth,
  isTransferTransaction,
  type BudgetCycleStartDay,
} from '@/lib/transactionUtils';
import { useExitAnimation } from '@/lib/useExitAnimation';
import type { Account, AccountType, Transaction, TransactionType } from '@/types/finance';
import { ConfirmDialog } from './ConfirmDialog';

interface WalletsViewProps {
  userId: string;
  accounts: Account[];
  transactions: Transaction[];
  cycleStartDay: BudgetCycleStartDay;
  onAddTransactionWithAccount?: (accountId: string, type: TransactionType) => void;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error', text: string) => void;
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = error.message;
    if (typeof message === 'string') return message;
  }
  return fallback;
}

export function WalletsView({
  userId,
  accounts,
  transactions,
  cycleStartDay,
  onAddTransactionWithAccount,
  onRefresh,
  onToast,
}: WalletsViewProps) {
  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const finishCloseWalletModal = useCallback(() => setModalOpen(false), []);
  const {
    isExiting: isWalletModalClosing,
    close: closeWalletModal,
    cancel: cancelWalletModalClose,
  } = useExitAnimation(finishCloseWalletModal);
  const [selectedAccountModal, setSelectedAccountModal] = useState<Account | null>(null);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<AccountType>('bank');
  const [accBalanceInput, setAccBalanceInput] = useState('0');
  const [includeInBudget, setIncludeInBudget] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [accountToDelete, setAccountToDelete] = useState<Account | null>(null);

  // Group accounts by type
  const groupedAccounts = useMemo(() => {
    const map: Record<AccountType, Account[]> = {
      bank: [],
      ewallet: [],
      cash: [],
      investment: [],
    };
    for (const acc of accounts) {
      if (map[acc.type]) {
        map[acc.type].push(acc);
      } else {
        map.cash.push(acc);
      }
    }
    return map;
  }, [accounts]);

  // Total keseluruhan saldo
  const totalBalance = useMemo(
    () => accounts.reduce((sum, acc) => sum + Number(acc.balance ?? 0), 0),
    [accounts]
  );

  const walletSummary = useMemo(() => {
    let saldoTunai = 0;
    let saldoDigital = 0;
    let totalIncomeCycle = 0;
    let totalExpenseCycle = 0;
    const activeCycleMonth = getCurrentBudgetCycleMonth(cycleStartDay, new Date());
    const activeCycleRange = getBudgetCycleRange(activeCycleMonth, cycleStartDay);

    for (const account of accounts) {
      const balance = Number(account.balance ?? 0);
      const isCash =
        account.type === 'cash' || String(account.type).toLowerCase() === 'tunai';
      if (isCash) saldoTunai += balance;
      else saldoDigital += balance;
    }

    for (const transaction of transactions) {
      const transactionDate = transaction.date.slice(0, 10);
      if (
        transactionDate < activeCycleRange.startDate ||
        transactionDate > activeCycleRange.endDate
      ) {
        continue;
      }
      if (isTransferTransaction(transaction)) continue;
      if (transaction.type === 'income') {
        totalIncomeCycle += Number(transaction.amount || 0);
      } else if (transaction.type === 'expense') {
        totalExpenseCycle += Number(transaction.amount || 0);
      }
    }

    const compositionTotal = saldoTunai + saldoDigital;
    return {
      saldoTunai,
      saldoDigital,
      saldoTunaiPercent:
        compositionTotal > 0 ? (saldoTunai / compositionTotal) * 100 : 0,
      saldoDigitalPercent:
        compositionTotal > 0 ? (saldoDigital / compositionTotal) * 100 : 0,
      netCashFlow: totalIncomeCycle - totalExpenseCycle,
    };
  }, [accounts, cycleStartDay, transactions]);

  const accountRecentTransactions = (accountId: string) => {
    return transactions
      .filter((tx) => tx.account_id === accountId || tx.to_account_id === accountId)
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 3);
  };
  const openAddModal = (presetType?: AccountType) => {
    cancelWalletModalClose();
    setEditingAccount(null);
    setAccType(presetType ?? 'bank');
    setAccName('');
    setAccBalanceInput('0');
    setIncludeInBudget(true);
    setModalOpen(true);
  };

  const openEditModal = (acc: Account) => {
    cancelWalletModalClose();
    setEditingAccount(acc);
    setAccType(acc.type);
    setAccName(acc.name);
    setAccBalanceInput(formatNumberInput(Number(acc.initial_balance ?? 0)));
    setIncludeInBudget(acc.include_in_budget !== false);
    setModalOpen(true);
  };

  const handleSelectQuickPick = (name: string, type: AccountType) => {
    setAccType(type);
    setAccName(name);
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accName.trim()) {
      onToast('error', 'Nama dompet atau rekening wajib diisi.');
      return;
    }

    const rawAmount = accBalanceInput.trim();
    const parsedAmount = rawAmount === '' ? Number.NaN : parseNumberInput(rawAmount);
    if (
      rawAmount === '' ||
      Number.isNaN(parsedAmount) ||
      !Number.isFinite(parsedAmount) ||
      parsedAmount < 0
    ) {
      onToast('error', 'Saldo awal harus berupa angka nol atau lebih.');
      return;
    }
    const initBal = parsedAmount ?? 0;

    setSaving(true);
    try {
      if (editingAccount) {
        const { error } = await supabase
          .from('accounts')
          .update({
            name: accName.trim(),
            type: accType,
            initial_balance: initBal,
            include_in_budget: includeInBudget,
          })
          .eq('id', editingAccount.id)
          .eq('user_id', userId);

        if (error) throw error;
        onToast('success', `Dompet "${accName.trim()}" berhasil diperbarui.`);
      } else {
        const { error } = await supabase.from('accounts').insert({
          user_id: userId,
          name: accName.trim(),
          type: accType,
          balance: initBal,
          initial_balance: initBal,
          include_in_budget: includeInBudget,
        });

        if (error) throw error;
        onToast('success', `Dompet baru "${accName.trim()}" berhasil ditambahkan.`);
      }

      closeWalletModal();
      await onRefresh();
    } catch (err: unknown) {
      onToast(
        'error',
        `Gagal menyimpan dompet: ${getErrorMessage(err, 'Terjadi kesalahan yang tidak diketahui.')}`
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAccount = async (acc: Account) => {
    setDeletingId(acc.id);
    try {
      const { error } = await supabase
        .from('accounts')
        .delete()
        .eq('id', acc.id)
        .eq('user_id', userId);

      if (error) throw error;
      onToast('success', `Dompet "${acc.name}" berhasil dihapus.`);
      await onRefresh();
    } catch (error: unknown) {
      onToast(
        'error',
        `Gagal menghapus dompet: ${getErrorMessage(error, 'Pastikan tidak ada transaksi yang masih memakai dompet ini.')}`
      );
    } finally {
      setDeletingId(null);
    }
  };

  const renderIcon = (type: AccountType, className = 'w-5 h-5') => {
    switch (type) {
      case 'bank':
        return <Building2 className={className} />;
      case 'ewallet':
        return <Smartphone className={className} />;
      case 'cash':
        return <Banknote className={className} />;
      case 'investment':
        return <TrendingUp className={className} />;
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Tambah Baru */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">Dompet</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Atur semua sumber uangmu dan alokasi likuiditas rumah tangga.
          </p>
        </div>

        <button
          type="button"
          onClick={() => openAddModal('bank')}
          className="inline-flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-4 py-2.5 rounded-xl transition shadow-sm cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          Tambah Baru
        </button>
      </div>

      {/* Baris Total Saldo & Likuiditas Keluarga */}
      <div className="bg-slate-900 text-white rounded-2xl p-6 shadow-md border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-400">
            <span className="inline-block w-2 h-2 rounded-full bg-emerald-400" />
            <span>SALDO & TABUNGAN KELUARGA</span>
          </div>
          <p className="whitespace-nowrap text-3xl font-bold tabular-nums tracking-tight text-white">
            {formatRupiah(totalBalance)}
          </p>
          <p className="text-xs text-slate-400">
            Total dari {accounts.length} sumber dana aktif yang siap digunakan.
          </p>
        </div>

        <div className="w-full min-w-0 rounded-xl border border-white/[0.08] bg-slate-900/55 p-4 md:max-w-[390px]">
          <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-300">
            Komposisi Kas &amp; Arus Bulan Ini
          </p>
          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 text-xs font-medium text-slate-300">
                  <Banknote className="h-4 w-4 text-emerald-400" />
                  Uang Tunai
                </span>
                <span className="text-right text-xs font-semibold tabular-nums text-slate-100">
                  {formatRupiah(walletSummary.saldoTunai)}
                  <span className="ml-1 text-slate-400">
                    ({Math.round(walletSummary.saldoTunaiPercent)}%)
                  </span>
                </span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-700/80">
                <div
                  className="h-full rounded-full bg-emerald-400 transition-[width]"
                  style={{ width: `${walletSummary.saldoTunaiPercent}%` }}
                />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 text-xs font-medium text-slate-300">
                  <Building2 className="h-4 w-4 text-sky-400" />
                  Bank &amp; E-Wallet
                </span>
                <span className="text-right text-xs font-semibold tabular-nums text-slate-100">
                  {formatRupiah(walletSummary.saldoDigital)}
                  <span className="ml-1 text-slate-400">
                    ({Math.round(walletSummary.saldoDigitalPercent)}%)
                  </span>
                </span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-700/80">
                <div
                  className="h-full rounded-full bg-sky-400 transition-[width]"
                  style={{ width: `${walletSummary.saldoDigitalPercent}%` }}
                />
              </div>
            </div>
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-3 border-t border-white/[0.06] pt-2.5">
            <span className="text-xs font-medium text-slate-400">
              Arus Kas Bersih Siklus Ini
            </span>
            <span
              className={`shrink-0 text-sm font-semibold tabular-nums ${
                walletSummary.netCashFlow >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {walletSummary.netCashFlow >= 0 ? '+' : '-'}
              {formatRupiah(Math.abs(walletSummary.netCashFlow))}
            </span>
          </div>
        </div>
      </div>

      {/* Pengelompokan Diversifikasi Dompet */}
      <div className="space-y-7">
        {ACCOUNT_GROUP_ORDER.map((type) => {
          const meta = ACCOUNT_TYPE_META[type];
          const accList = groupedAccounts[type] || [];
          const groupTotal = accList.reduce((sum, a) => sum + Number(a.balance ?? 0), 0);

          return (
            <div key={type} className="space-y-3">
              {/* Header Grup dengan Total Saldo di Pojok Kanan */}
              <div className="flex items-center justify-between border-b border-slate-200 pb-2 px-1">
                <div className="flex items-center gap-2.5">
                  <span className={`p-1.5 rounded-lg ${meta.iconBg}`}>
                    {renderIcon(type, 'w-4 h-4')}
                  </span>
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="font-bold text-slate-800 text-base">{meta.groupTitle}</h2>
                      <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-slate-200 text-slate-700">
                        {accList.length}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="text-right">
                  <span className="whitespace-nowrap text-base font-bold tabular-nums text-slate-900">
                    {formatRupiah(groupTotal)}
                  </span>
                </div>
              </div>

              {/* Grid Kartu Akun per Golongan */}
              {accList.length === 0 ? (
                <div className="bg-slate-50 border border-dashed border-slate-200 rounded-2xl p-6 text-center">
                  <p className="text-sm font-medium text-slate-500">
                    Belum ada akun di kategori {meta.groupTitle.toLowerCase()}.
                  </p>
                  <button
                    type="button"
                    onClick={() => openAddModal(type)}
                    className="mt-2 text-xs font-semibold text-emerald-600 hover:text-emerald-700 cursor-pointer"
                  >
                    + Tambah {meta.label} Sekarang
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {accList.map((acc) => (
                    <div
                      key={acc.id}
                      className="group flex min-w-0 flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:shadow-md"
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedAccountModal(acc)}
                        aria-label={`Lihat detail ${acc.name}`}
                        className="w-full text-left cursor-pointer"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className={`p-2.5 rounded-xl shrink-0 ${meta.iconBg}`}>
                              {renderIcon(acc.type, 'w-5 h-5')}
                            </div>
                            <div className="min-w-0">
                              <h3 className="font-bold text-slate-800 text-base truncate">
                                {acc.name}
                              </h3>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="text-[11px] text-slate-400 capitalize">{acc.type}</p>
                                {acc.include_in_budget === false && (
                                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                                    Dompet Non-Harian
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <span
                            className={`text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded-md border shrink-0 ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                        </div>

                        <div className="mt-4 flex min-w-0 items-baseline justify-between gap-2 border-t border-slate-100 pt-3">
                          <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-slate-400 sm:text-xs">
                            SALDO AKTIF
                          </span>
                          <span
                            className={`whitespace-nowrap text-base font-bold tabular-nums sm:text-lg ${
                              Number(acc.balance ?? 0) < 0 ? 'text-red-600' : 'text-slate-900'
                            }`}
                          >
                            {formatRupiah(Number(acc.balance ?? 0))}
                          </span>
                        </div>
                      </button>

                      {/* Aksi edit dan hapus tetap tersedia di kartu */}
                      <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                        <div className="ml-auto flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(acc)}
                            className="p-1.5 text-slate-400 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition cursor-pointer"
                            title="Edit Dompet"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={deletingId === acc.id}
                            onClick={() => setAccountToDelete(acc)}
                            className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition disabled:opacity-50 cursor-pointer"
                            title="Hapus Dompet"
                          >
                            {deletingId === acc.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {accountToDelete && (
                <ConfirmDialog
                  title="Hapus Dompet"
                  message={`Hapus dompet "${accountToDelete.name}"? Pastikan tidak ada transaksi yang terhubung dengan dompet ini.`}
                  isBusy={deletingId === accountToDelete.id}
                  onCancel={() => setAccountToDelete(null)}
                  onConfirm={async () => {
                    await handleDeleteAccount(accountToDelete);
                    setAccountToDelete(null);
                  }}
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Catatan Edukasi Rumah Tangga */}
      <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 sm:p-5 flex items-start gap-3">
        <Info className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
        <div className="text-xs text-emerald-900 leading-relaxed space-y-1">
          <p className="font-bold">Tips Diversifikasi Keuangan Rumah Tangga:</p>
          <p>
            Pisahkan rekening tabungan utama/gaji dari dompet digital (e-wallet) agar pengeluaran konsumtif harian tidak menggerus dana darurat. Simpan dana darurat di rekening bank likuid sebesar 3 hingga 6 kali pengeluaran bulanan.
          </p>
        </div>
      </div>

      {/* Modal Tambah / Edit Dompet (Sesuai Desain Gambar) */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] bg-black/60 backdrop-blur-sm">
          <div
            className={`w-full max-w-lg max-h-[88dvh] flex flex-col overflow-hidden rounded-2xl bg-white shadow-2xl border border-slate-200 ${
              isWalletModalClosing
                ? 'animate-[modalOut_160ms_ease-out_both]'
                : 'animate-[modalIn_0.22s_var(--ease-spring)_both]'
            }`}
          >
            {/* Modal Header */}
            <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-slate-800 bg-slate-50/50">
              <div>
                <h3 className="font-bold text-lg text-slate-800">
                  {editingAccount ? 'Edit Akun Dompet' : 'Akun Baru'}
                </h3>
                <p className="text-xs text-slate-500">
                  Tambahkan rekening bank, dompet digital, atau uang tunai keluarga.
                </p>
              </div>
              <button
                type="button"
                onClick={closeWalletModal}
                className="p-2 text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveAccount} className="flex min-h-0 flex-1 flex-col">
              <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 overscroll-contain">
              {/* TIPE AKUN (Button Grid seperti di gambar) */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                  TIPE AKUN
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(['bank', 'ewallet', 'cash', 'investment'] as AccountType[]).map((type) => {
                    const isSelected = accType === type;
                    const meta = ACCOUNT_TYPE_META[type];
                    return (
                      <button
                        key={type}
                        type="button"
                        onClick={() => {
                          setAccType(type);
                          if (!editingAccount) {
                            // Kosongkan nama saat ganti tipe agar user bisa pilih cepat
                            setAccName('');
                          }
                        }}
                        className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-xs font-bold transition cursor-pointer ${
                          isSelected
                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm ring-2 ring-emerald-600/20'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {renderIcon(type, 'w-4 h-4')}
                        <span>{meta.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* PILIH CEPAT SESUAI KATEGORI (seperti di gambar) */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    PILIH CEPAT ({ACCOUNT_TYPE_META[accType].groupTitle})
                  </label>
                  <span className="text-[11px] text-slate-400">Klik untuk isi otomatis</span>
                </div>
                <div className="flex flex-wrap gap-1.5 p-2 bg-slate-50 rounded-2xl border border-slate-200 max-h-32 overflow-y-auto">
                  {QUICK_PICK_ACCOUNTS[accType]?.map((name) => {
                    const isPicked = accName === name;
                    return (
                      <button
                        key={name}
                        type="button"
                        onClick={() => handleSelectQuickPick(name, accType)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                          isPicked
                            ? 'bg-emerald-600 text-white shadow-sm'
                            : 'bg-white text-slate-700 border border-slate-200 hover:border-emerald-400 hover:text-emerald-700'
                        }`}
                      >
                        {name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* NAMA AKUN */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  NAMA AKUN
                </label>
                <input
                  type="text"
                  required
                  value={accName}
                  onChange={(e) => setAccName(e.target.value)}
                  placeholder="Contoh: BCA Utama, GoPay Harian, Dompet Tunai"
                  className="w-full px-4 py-2.5 border border-slate-300 rounded-xl text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {/* SALDO AWAL */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  SALDO AWAL
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 select-none text-sm font-semibold text-slate-500">
                    Rp
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={accBalanceInput}
                    onChange={(event) => {
                      const digits = event.target.value.replace(/\D/g, '');
                      const normalized = digits.replace(/^0+(?=\d)/, '');
                      setAccBalanceInput(normalized ? formatNumberInput(normalized) : '');
                    }}
                    required
                    className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-3.5 font-medium text-slate-800 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  Masukkan saldo awal dompet/rekening. Saldo saat ini akan otomatis menyesuaikan dengan seluruh riwayat transaksi.
                </p>
                {editingAccount && (
                  <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs font-semibold text-slate-600">
                    Saldo Saat Ini (Hasil Kalkulasi Transaksi):{' '}
                    <span className="text-slate-800">
                      {formatRupiah(Number(editingAccount.balance ?? 0))}
                    </span>
                  </div>
                )}
              </div>

              <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <input
                  type="checkbox"
                  checked={includeInBudget}
                  onChange={(event) => setIncludeInBudget(event.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span>
                  <span className="block text-sm font-semibold text-slate-800">
                    Masuk Hitungan Budget Harian (Dompet Operasional)
                  </span>
                  <span className="mt-1 block text-xs leading-relaxed text-slate-500">
                    Jika dimatikan, dompet ini diperlakukan sebagai rekening non-harian.
                    Transfer dari dompet harian ke dompet ini akan mengurangi Sisa Budget
                    Bisa Dipakai tanpa dicatat sebagai tabungan.
                  </span>
                </span>
              </label>

              {/* MATA UANG (Pilihan baku IDR) */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  MATA UANG
                </label>
                <div className="px-4 py-2.5 border border-slate-200 bg-slate-50 rounded-xl text-xs font-semibold text-slate-600 flex items-center justify-between">
                  <span>IDR - Rupiah Indonesia</span>
                  <span className="text-[10px] text-emerald-700 font-bold bg-emerald-100 px-2 py-0.5 rounded">
                    Default
                  </span>
                </div>
              </div>

              {/* Info Rumah Tangga per Jenis Dompet */}
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-600">
                <span className="font-bold text-slate-800">Fungsi Finansial: </span>
                {ACCOUNT_TYPE_META[accType].householdRole}
              </div>

              </div>
              <div className="shrink-0 px-5 py-3.5 border-t border-slate-800 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={closeWalletModal}
                  className="px-5 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-6 py-2.5 text-sm font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl transition shadow-md flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  Simpan Akun
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {selectedAccountModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] bg-slate-950/60"
          onClick={() => setSelectedAccountModal(null)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="wallet-detail-title"
            className="flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-slate-800 p-5 text-white shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="shrink-0 flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-4">
                <div className="rounded-2xl border border-slate-600 p-3 text-slate-200">
                  {renderIcon(selectedAccountModal.type, 'h-6 w-6')}
                </div>
                <div className="min-w-0">
                  <h2 id="wallet-detail-title" className="truncate text-xl font-bold">
                    {selectedAccountModal.name}
                  </h2>
                  <p className="text-xs uppercase tracking-wider text-slate-400">
                    {ACCOUNT_TYPE_META[selectedAccountModal.type].label}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Tutup detail dompet"
                onClick={() => setSelectedAccountModal(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-700 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div className="py-5 text-center">
              <p className="text-xs font-medium uppercase tracking-wider text-slate-400">Total Saldo</p>
              <p className="mt-1 text-4xl font-extrabold text-emerald-400">
                {formatRupiah(Number(selectedAccountModal.balance ?? 0))}
              </p>
            </div>

            <div>
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                Transaksi Terakhir
              </h3>
              <div className="space-y-2.5">
                {accountRecentTransactions(selectedAccountModal.id).length > 0 ? (
                  accountRecentTransactions(selectedAccountModal.id).map((transaction) => {
                    const isIncoming =
                      transaction.type === 'income' ||
                      (transaction.type === 'transfer' &&
                        transaction.to_account_id === selectedAccountModal.id);
                    const transactionLabel =
                      transaction.type === 'transfer'
                        ? 'Transfer'
                        : transaction.note || (isIncoming ? 'Pemasukan' : 'Pengeluaran');

                    return (
                      <div
                        key={transaction.id}
                        className="flex items-center justify-between gap-3 rounded-xl bg-slate-700 px-3.5 py-3"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <ArrowLeftRight className="h-4 w-4 shrink-0 text-slate-300" />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold">{transactionLabel}</p>
                            <p className="text-[11px] text-slate-400">
                              {new Date(transaction.date).toLocaleDateString('id-ID')}
                            </p>
                          </div>
                        </div>
                        <p
                          className={`shrink-0 text-xs font-bold ${
                            isIncoming ? 'text-emerald-400' : 'text-slate-100'
                          }`}
                        >
                          {isIncoming ? '+' : '-'}
                          {formatRupiah(Number(transaction.amount))}
                        </p>
                      </div>
                    );
                  })
                ) : (
                  <p className="rounded-xl bg-slate-700 px-3.5 py-4 text-center text-sm text-slate-400">
                    Belum ada transaksi.
                  </p>
                )}
              </div>
            </div>

            </div>
            <div className="shrink-0 mt-5 grid gap-2.5">
              <button
                type="button"
                onClick={() => {
                  onAddTransactionWithAccount?.(selectedAccountModal.id, 'expense');
                  setSelectedAccountModal(null);
                }}
                className="flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-bold text-slate-900 hover:bg-slate-100"
              >
                <Plus className="h-4 w-4" />
                Tambah Transaksi
              </button>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    openEditModal(selectedAccountModal);
                    setSelectedAccountModal(null);
                  }}
                  className="flex items-center justify-center gap-2 rounded-xl border border-slate-600 px-4 py-3 text-sm font-semibold text-slate-200 hover:bg-slate-700"
                >
                  <Pencil className="h-4 w-4" />
                  Ubah
                </button>
                <button
                  type="button"
                  disabled={deletingId === selectedAccountModal.id}
                  onClick={() => {
                    const account = selectedAccountModal;
                    setSelectedAccountModal(null);
                    setAccountToDelete(account);
                  }}
                  className="flex items-center justify-center gap-2 rounded-xl border border-rose-300 px-4 py-3 text-sm font-semibold text-rose-400 hover:bg-rose-500/10 disabled:opacity-50"
                >
                  {deletingId === selectedAccountModal.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                  Hapus
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
