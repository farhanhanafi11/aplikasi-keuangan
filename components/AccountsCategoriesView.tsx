'use client';

import { useState } from 'react';
import {
  Banknote,
  Building2,
  Loader2,
  Pencil,
  Plus,
  Smartphone,
  Trash2,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  ACCOUNT_TYPE_META,
  formatRupiah,
} from '@/lib/format';
import { resolveCategoryIconName } from '@/lib/categoryIcons';
import { CategoryIconPicker } from './CategoryIconPicker';
import { ConfirmDialog } from './ConfirmDialog';
import type { Account, AccountType, Category, CategoryType } from '@/types/finance';
import { CategoryIcon } from './CategoryIcon';
import { RupiahInput } from './RupiahInput';

interface AccountsCategoriesViewProps {
  userId: string;
  accounts: Account[];
  categories: Category[];
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error', text: string) => void;
}

function AccountTypeIcon({ type, className = 'w-5 h-5' }: { type: AccountType; className?: string }) {
  switch (type) {
    case 'cash':
      return <Banknote className={className} />;
    case 'bank':
      return <Building2 className={className} />;
    case 'ewallet':
      return <Smartphone className={className} />;
    case 'investment':
      return <TrendingUp className={className} />;
  }
}

export function AccountsCategoriesView({
  userId,
  accounts,
  categories,
  onRefresh,
  onToast,
}: AccountsCategoriesViewProps) {
  const [activeSubTab, setActiveSubTab] = useState<'accounts' | 'categories'>('accounts');

  // Account modal state
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<AccountType>('cash');
  const [accBalance, setAccBalance] = useState(0);
  const [savingAccount, setSavingAccount] = useState(false);
  const [deletingAccountId, setDeletingAccountId] = useState<string | null>(null);
  const [pendingConfirmation, setPendingConfirmation] = useState<{
    title: string;
    message: string;
    action: () => Promise<void>;
  } | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  // Category modal state
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [catName, setCatName] = useState('');
  const [catType, setCatType] = useState<CategoryType>('expense');
  const [catIcon, setCatIcon] = useState<string>('utensils');
  const [savingCategory, setSavingCategory] = useState(false);
  const [deletingCategoryId, setDeletingCategoryId] = useState<string | null>(null);

  const totalBalance = accounts.reduce((sum, acc) => sum + Number(acc.balance), 0);
  const expenseCategories = categories.filter((c) => c.type === 'expense');
  const incomeCategories = categories.filter((c) => c.type === 'income');

  const openAddAccount = () => {
    setEditingAccount(null);
    setAccName('');
    setAccType('cash');
    setAccBalance(0);
    setAccountModalOpen(true);
  };

  const openEditAccount = (acc: Account) => {
    setEditingAccount(acc);
    setAccName(acc.name);
    setAccType(acc.type);
    setAccBalance(Number(acc.initial_balance));
    setAccountModalOpen(true);
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accName.trim()) {
      onToast('error', 'Nama dompet wajib diisi.');
      return;
    }

    setSavingAccount(true);
    try {
      if (editingAccount) {
        const { error } = await supabase
          .from('accounts')
          .update({
            name: accName.trim(),
            type: accType,
            initial_balance: accBalance,
          })
          .eq('id', editingAccount.id)
          .eq('user_id', userId);

        if (error) throw error;
        onToast('success', 'Dompet berhasil diperbarui.');
      } else {
        const { error } = await supabase.from('accounts').insert({
          user_id: userId,
          name: accName.trim(),
          type: accType,
          balance: accBalance,
          initial_balance: accBalance,
          include_in_budget: true,
        });

        if (error) throw error;
        onToast('success', 'Dompet baru berhasil ditambahkan.');
      }

      setAccountModalOpen(false);
      await onRefresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan dompet.';
      onToast('error', msg);
    } finally {
      setSavingAccount(false);
    }
  };

  const handleDeleteAccount = async (acc: Account) => {
    setDeletingAccountId(acc.id);
    try {
      const { error } = await supabase
        .from('accounts')
        .delete()
        .eq('id', acc.id)
        .eq('user_id', userId);

      if (error) throw error;
      onToast('success', `Dompet "${acc.name}" berhasil dihapus.`);
      await onRefresh();
    } catch {
      onToast('error', 'Dompet gagal dihapus. Pastikan tidak ada transaksi yang masih memakai dompet ini.');
    } finally {
      setDeletingAccountId(null);
    }
  };

  const openAddCategory = (defaultType: CategoryType = 'expense') => {
    setEditingCategory(null);
    setCatName('');
    setCatType(defaultType);
    setCatIcon(defaultType === 'income' ? 'briefcase' : 'utensils');
    setCategoryModalOpen(true);
  };

  const openEditCategory = (cat: Category) => {
    setEditingCategory(cat);
    setCatName(cat.name);
    setCatType(cat.type);
    setCatIcon(resolveCategoryIconName(cat.icon, cat.name));
    setCategoryModalOpen(true);
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) {
      onToast('error', 'Nama kategori wajib diisi.');
      return;
    }

    setSavingCategory(true);
    try {
      if (editingCategory) {
        const { error } = await supabase
          .from('categories')
          .update({
            name: catName.trim(),
            type: catType,
            icon: catIcon,
            pillar: editingCategory.pillar ?? 'needs',
          })
          .eq('id', editingCategory.id)
          .eq('user_id', userId);

        if (error) throw error;
        onToast('success', 'Kategori berhasil diperbarui.');
      } else {
        const { error } = await supabase.from('categories').insert({
          user_id: userId,
          name: catName.trim(),
          type: catType,
          icon: catIcon,
          pillar: 'needs',
        });

        if (error) throw error;
        onToast('success', 'Kategori baru berhasil ditambahkan.');
      }

      setCategoryModalOpen(false);
      await onRefresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan kategori.';
      onToast('error', msg);
    } finally {
      setSavingCategory(false);
    }
  };

  const handleDeleteCategory = async (cat: Category) => {
    setDeletingCategoryId(cat.id);
    try {
      const { error } = await supabase
        .from('categories')
        .delete()
        .eq('id', cat.id)
        .eq('user_id', userId);

      if (error) throw error;
      onToast('success', `Kategori "${cat.name}" berhasil dihapus.`);
      await onRefresh();
    } catch {
      onToast('error', 'Kategori gagal dihapus. Mungkin masih dipakai oleh transaksi atau anggaran.');
    } finally {
      setDeletingCategoryId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Sub-tab toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">Dompet & Kategori</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Kelola sumber dana dan pos pemasukan/pengeluaran Anda.
          </p>
        </div>

        <div className="inline-flex bg-slate-200/70 p-1 rounded-xl self-start">
          <button
            type="button"
            onClick={() => setActiveSubTab('accounts')}
            className={`px-4 py-2 text-sm font-semibold rounded-lg transition cursor-pointer ${
              activeSubTab === 'accounts'
                ? 'bg-white text-slate-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-800'
            }`}
          >
            Dompet ({accounts.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('categories')}
            className={`px-4 py-2 text-sm font-semibold rounded-lg transition cursor-pointer ${
              activeSubTab === 'categories'
                ? 'bg-white text-slate-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-800'
            }`}
          >
            Kategori ({categories.length})
          </button>
        </div>
      </div>

      {activeSubTab === 'accounts' ? (
        <div className="space-y-5">
          {/* Total Balance Banner */}
          <div className="bg-gradient-to-r from-emerald-600 to-teal-600 rounded-2xl p-6 text-white shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <p className="text-emerald-100 text-sm font-medium">Total Saldo Semua Dompet</p>
              <p className="text-3xl font-bold mt-1">{formatRupiah(totalBalance)}</p>
              <p className="text-xs text-emerald-100 mt-1.5">
                Terdiri dari {accounts.length} dompet aktif (saldo otomatis sinkron dari transaksi)
              </p>
            </div>
            <button
              type="button"
              onClick={openAddAccount}
              className="inline-flex items-center justify-center gap-2 bg-white text-emerald-700 hover:bg-emerald-50 font-semibold px-4 py-2.5 rounded-xl transition shadow-sm cursor-pointer self-start sm:self-auto"
            >
              <Plus className="w-4 h-4" />
              Tambah Dompet
            </button>
          </div>

          {/* Accounts Grid */}
          {accounts.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center">
              <Wallet className="w-10 h-10 text-slate-300 mx-auto mb-3" />
              <p className="font-semibold text-slate-700">Belum ada dompet</p>
              <p className="text-sm text-slate-500 mt-1">
                Tambahkan dompet tunai, rekening bank, e-wallet, atau investasi Anda.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {accounts.map((acc) => {
                const meta = ACCOUNT_TYPE_META[acc.type] ?? ACCOUNT_TYPE_META.cash;
                return (
                  <div
                    key={acc.id}
                    className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm hover:shadow-md transition flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className={`p-2.5 rounded-xl ${meta.iconBg}`}>
                          <AccountTypeIcon type={acc.type} className="w-5 h-5" />
                        </div>
                        <span
                          className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                      </div>
                      <h3 className="font-bold text-slate-800 text-lg mt-4 truncate">{acc.name}</h3>
                      <p
                        className={`text-2xl font-bold mt-1 ${
                          Number(acc.balance) < 0 ? 'text-red-600' : 'text-slate-900'
                        }`}
                      >
                        {formatRupiah(Number(acc.balance))}
                      </p>
                    </div>

                    <div className="flex items-center justify-end gap-2 mt-5 pt-3 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => openEditAccount(acc)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={deletingAccountId === acc.id}
                        onClick={() =>
                          setPendingConfirmation({
                            title: 'Hapus Dompet',
                            message: `Hapus dompet "${acc.name}"? Dompet yang sudah memiliki transaksi tidak dapat dihapus.`,
                            action: () => handleDeleteAccount(acc),
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 rounded-lg transition disabled:opacity-50 cursor-pointer"
                      >
                        {deletingAccountId === acc.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                        Hapus
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => openAddCategory('expense')}
              className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-4 py-2.5 rounded-xl transition shadow-sm cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Tambah Kategori
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Expense Categories */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="font-bold text-slate-800">Kategori Pengeluaran</h2>
                  <p className="text-xs text-slate-500">{expenseCategories.length} kategori</p>
                </div>
                <button
                  type="button"
                  onClick={() => openAddCategory('expense')}
                  className="text-xs font-semibold text-emerald-700 hover:bg-emerald-50 px-2.5 py-1.5 rounded-lg transition cursor-pointer"
                >
                  + Tambah
                </button>
              </div>
              {expenseCategories.length === 0 ? (
                <p className="text-sm text-slate-400 py-6 text-center">Belum ada kategori pengeluaran.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {expenseCategories.map((cat) => (
                    <div key={cat.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="p-2 rounded-xl bg-rose-50 text-rose-600 shrink-0">
                          <CategoryIcon icon={cat.icon} categoryName={cat.name} className="w-4 h-4" />
                        </div>
                        <span className="font-medium text-slate-800 truncate">{cat.name}</span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditCategory(cat)}
                          className="p-1.5 text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition cursor-pointer"
                          title="Edit kategori"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={deletingCategoryId === cat.id}
                          onClick={() =>
                            setPendingConfirmation({
                              title: 'Hapus Kategori',
                              message: `Hapus kategori "${cat.name}"?`,
                              action: () => handleDeleteCategory(cat),
                            })
                          }
                          className="p-1.5 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-lg transition disabled:opacity-50 cursor-pointer"
                          title="Hapus kategori"
                        >
                          {deletingCategoryId === cat.id ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Trash2 className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Income Categories */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="font-bold text-slate-800">Kategori Pemasukan</h2>
                  <p className="text-xs text-slate-500">{incomeCategories.length} kategori</p>
                </div>
                <button
                  type="button"
                  onClick={() => openAddCategory('income')}
                  className="text-xs font-semibold text-emerald-700 hover:bg-emerald-50 px-2.5 py-1.5 rounded-lg transition cursor-pointer"
                >
                  + Tambah
                </button>
              </div>
              {incomeCategories.length === 0 ? (
                <p className="text-sm text-slate-400 py-6 text-center">Belum ada kategori pemasukan.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {incomeCategories.map((cat) => (
                    <div key={cat.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="p-2 rounded-xl bg-emerald-50 text-emerald-600 shrink-0">
                          <CategoryIcon icon={cat.icon} categoryName={cat.name} className="w-4 h-4" />
                        </div>
                        <span className="font-medium text-slate-800 truncate">{cat.name}</span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditCategory(cat)}
                          className="p-1.5 text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition cursor-pointer"
                          title="Edit kategori"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={deletingCategoryId === cat.id}
                          onClick={() =>
                            setPendingConfirmation({
                              title: 'Hapus Kategori',
                              message: `Hapus kategori "${cat.name}"?`,
                              action: () => handleDeleteCategory(cat),
                            })
                          }
                          className="p-1.5 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-lg transition disabled:opacity-50 cursor-pointer"
                          title="Hapus kategori"
                        >
                          {deletingCategoryId === cat.id ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Trash2 className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Account Modal */}
      {accountModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-bold text-lg text-slate-800">
                {editingAccount ? 'Edit Dompet' : 'Tambah Dompet Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setAccountModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveAccount} className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Nama Dompet
                </label>
                <input
                  type="text"
                  required
                  value={accName}
                  onChange={(e) => setAccName(e.target.value)}
                  placeholder="Contoh: BCA Utama, GoPay, Dompet Saku"
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Tipe Dompet
                </label>
                <select
                  value={accType}
                  onChange={(e) => setAccType(e.target.value as AccountType)}
                  className="w-full px-3.5 py-2.5 pr-9 border border-slate-300 rounded-xl text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="cash">Tunai</option>
                  <option value="bank">Bank</option>
                  <option value="ewallet">E-Wallet</option>
                  <option value="investment">Investasi</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  SALDO AWAL
                </label>
                <RupiahInput value={accBalance} onChange={setAccBalance} />
                <p className="text-[11px] text-slate-400 mt-1">
                  Masukkan saldo awal dompet/rekening. Saldo saat ini akan otomatis menyesuaikan dengan seluruh riwayat transaksi.
                </p>
                {editingAccount && (
                  <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs font-semibold text-slate-600">
                    Saldo Saat Ini (Hasil Kalkulasi Transaksi):{' '}
                    <span className="text-slate-800">
                      {formatRupiah(Number(editingAccount.balance))}
                    </span>
                  </div>
                )}
                <p className="text-xs text-slate-400 mt-1">
                  Saldo otomatis bertambah/berkurang setiap kali Anda mencatat transaksi.
                </p>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setAccountModalOpen(false)}
                  className="px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingAccount}
                  className="px-5 py-2.5 text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl transition flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  {savingAccount && <Loader2 className="w-4 h-4 animate-spin" />}
                  Simpan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Category Modal */}
      {categoryModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-bold text-lg text-slate-800">
                {editingCategory ? 'Edit Kategori' : 'Tambah Kategori Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setCategoryModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCategory} className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Jenis Kategori
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCatType('expense')}
                    className={`py-2 text-sm font-semibold rounded-xl border transition cursor-pointer ${
                      catType === 'expense'
                        ? 'bg-rose-50 border-rose-300 text-rose-700'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    Pengeluaran
                  </button>
                  <button
                    type="button"
                    onClick={() => setCatType('income')}
                    className={`py-2 text-sm font-semibold rounded-xl border transition cursor-pointer ${
                      catType === 'income'
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    Pemasukan
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Nama Kategori
                </label>
                <input
                  type="text"
                  required
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  placeholder="Contoh: Makan Siang, Bonus Proyek"
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium text-slate-700">Pilih Ikon</label>
                <CategoryIconPicker value={catIcon} onChange={setCatIcon} />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setCategoryModalOpen(false)}
                  className="px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingCategory}
                  className="px-5 py-2.5 text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl transition flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  {savingCategory && <Loader2 className="w-4 h-4 animate-spin" />}
                  Simpan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {pendingConfirmation && (
        <ConfirmDialog
          title={pendingConfirmation.title}
          message={pendingConfirmation.message}
          isBusy={confirmingDelete}
          onCancel={() => setPendingConfirmation(null)}
          onConfirm={async () => {
            setConfirmingDelete(true);
            try {
              await pendingConfirmation.action();
              setPendingConfirmation(null);
            } finally {
              setConfirmingDelete(false);
            }
          }}
        />
      )}
    </div>
  );
}
