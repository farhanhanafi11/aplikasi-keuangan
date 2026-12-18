'use client';

import { useState, type FormEvent } from 'react';
import {
  CalendarCheck,
  CheckCircle2,
  Pencil,
  Plus,
  Receipt,
  Trash2,
  X,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatRupiah, getErrorMessage, getTodayDate } from '@/lib/format';
import type { Account, Category, RecurringBill, RecurringBillPayment } from '@/types/finance';
import { ConfirmDialog } from './ConfirmDialog';
import { RupiahInput } from './RupiahInput';

interface RecurringBillsPanelProps {
  userId: string;
  accounts: Account[];
  categories: Category[];
  bills: RecurringBill[];
  payments: RecurringBillPayment[];
  cycleKey: string;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error', text: string) => void;
}

const darkRupiahInputClass =
  '!border-white/[0.08] !bg-slate-950/60 !text-slate-100 placeholder:!text-slate-500 focus:!border-emerald-500/50 focus:!ring-emerald-500/50';

export function RecurringBillsPanel({
  userId,
  accounts,
  categories,
  bills,
  payments,
  cycleKey,
  onRefresh,
  onToast,
}: RecurringBillsPanelProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingBill, setEditingBill] = useState<RecurringBill | null>(null);
  const [billToDelete, setBillToDelete] = useState<RecurringBill | null>(null);
  const [billName, setBillName] = useState('');
  const [amount, setAmount] = useState(0);
  const [dueDay, setDueDay] = useState(1);
  const [categoryId, setCategoryId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [savingBill, setSavingBill] = useState(false);
  const [payingBillId, setPayingBillId] = useState<string | null>(null);

  const expenseCategories = categories.filter((category) => category.type === 'expense');
  const categoryById = new Map(categories.map((category) => [category.id, category]));
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  const activeBills = bills.filter((bill) => bill.is_active);
  const paidBillIds = new Set(
    payments
      .filter((payment) => payment.cycle_key === cycleKey)
      .map((payment) => payment.bill_id)
  );
  const isBillPaid = (bill: RecurringBill) =>
    paidBillIds.has(bill.id) || bill.last_paid_cycle === cycleKey;
  const totalTagihanBelumBayar = activeBills
    .filter((bill) => !isBillPaid(bill))
    .reduce((sum, bill) => sum + Number(bill.amount), 0);

  const openNewBillModal = () => {
    setEditingBill(null);
    setBillName('');
    setAmount(0);
    setDueDay(1);
    setCategoryId(expenseCategories[0]?.id ?? '');
    setAccountId(accounts[0]?.id ?? '');
    setIsActive(true);
    setModalOpen(true);
  };

  const openEditBillModal = (bill: RecurringBill) => {
    setEditingBill(bill);
    setBillName(bill.name);
    setAmount(Number(bill.amount));
    setDueDay(Number(bill.due_day));
    setCategoryId(bill.category_id ?? '');
    setAccountId(bill.account_id ?? '');
    setIsActive(bill.is_active);
    setModalOpen(true);
  };

  const handleSaveBill = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!billName.trim()) {
      onToast('error', 'Nama tagihan wajib diisi.');
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      onToast('error', 'Nominal tagihan harus lebih dari Rp 0.');
      return;
    }
    if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) {
      onToast('error', 'Tanggal jatuh tempo harus di antara 1 dan 31.');
      return;
    }
    if (!expenseCategories.some((category) => category.id === categoryId)) {
      onToast('error', 'Pilih kategori pengeluaran untuk tagihan ini.');
      return;
    }
    if (!accounts.some((account) => account.id === accountId)) {
      onToast('error', 'Pilih dompet default untuk tagihan ini.');
      return;
    }

    setSavingBill(true);
    try {
      const payload = {
        name: billName.trim(),
        amount,
        due_day: dueDay,
        category_id: categoryId,
        account_id: accountId,
        is_active: isActive,
      };
      const result = editingBill
        ? await supabase
            .from('recurring_bills')
            .update(payload)
            .eq('id', editingBill.id)
            .eq('user_id', userId)
        : await supabase.from('recurring_bills').insert({ ...payload, user_id: userId });
      if (result.error) throw result.error;
      await onRefresh();
      setModalOpen(false);
      onToast('success', editingBill ? 'Tagihan rutin berhasil diperbarui.' : 'Tagihan rutin berhasil ditambahkan.');
    } catch (error: unknown) {
      onToast('error', getErrorMessage(error, 'Gagal menyimpan tagihan rutin.'));
    } finally {
      setSavingBill(false);
    }
  };

  const handlePayBill = async (bill: RecurringBill) => {
    if (!bill.is_active || isBillPaid(bill)) return;
    setPayingBillId(bill.id);
    try {
      const { error } = await supabase.rpc('pay_recurring_bill', {
        p_bill_id: bill.id,
        p_cycle_key: cycleKey,
        p_paid_date: getTodayDate(),
      });
      if (error) throw error;
      await onRefresh();
      onToast('success', `Tagihan "${bill.name}" berhasil dibayar.`);
    } catch (error: unknown) {
      onToast('error', getErrorMessage(error, 'Gagal membayar tagihan rutin.'));
    } finally {
      setPayingBillId(null);
    }
  };

  const handleDeleteBill = async () => {
    if (!billToDelete) return;
    setSavingBill(true);
    try {
      const { error } = await supabase
        .from('recurring_bills')
        .delete()
        .eq('id', billToDelete.id)
        .eq('user_id', userId);
      if (error) throw error;
      await onRefresh();
      setBillToDelete(null);
      onToast('success', 'Tagihan rutin berhasil dihapus.');
    } catch (error: unknown) {
      onToast('error', getErrorMessage(error, 'Gagal menghapus tagihan rutin.'));
    } finally {
      setSavingBill(false);
    }
  };

  return (
    <>
      <section className="rounded-2xl border border-white/[0.08] bg-slate-800/90 p-5 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)] sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-sky-500/15 p-2.5 text-sky-300">
              <Receipt className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-50">Tagihan Rutin Siklus Ini</h2>
              <p className="mt-1 text-xs text-slate-400">
                Siklus {cycleKey} · tersisa {formatRupiah(totalTagihanBelumBayar)} belum dibayar
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={openNewBillModal}
            disabled={accounts.length === 0 || expenseCategories.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-slate-700/70 px-3 py-2 text-xs font-semibold text-slate-100 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            Tagihan Rutin
          </button>
        </div>

        {bills.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-slate-700 px-4 py-6 text-center text-sm text-slate-400">
            Belum ada tagihan rutin. Tambahkan listrik, kuota, cicilan, atau kewajiban lainnya.
          </p>
        ) : (
          <div className="mt-4 grid gap-3 lg:grid-cols-2">
            {bills
              .slice()
              .sort((first, second) => first.due_day - second.due_day)
              .map((bill) => {
                const isPaid = isBillPaid(bill);
                const category = bill.category_id ? categoryById.get(bill.category_id) : undefined;
                const account = bill.account_id ? accountById.get(bill.account_id) : undefined;
                const isBusy = payingBillId === bill.id;

                return (
                  <article
                    key={bill.id}
                    className="rounded-xl border border-white/[0.07] bg-slate-900/50 p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="truncate text-sm font-bold text-slate-100">{bill.name}</h3>
                          {!bill.is_active ? (
                            <span className="rounded-full border border-slate-600 bg-slate-700/60 px-2 py-0.5 text-[10px] font-semibold text-slate-400">
                              Nonaktif
                            </span>
                          ) : isPaid ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                              <CheckCircle2 className="h-3 w-3" />
                              Lunas
                            </span>
                          ) : (
                            <span className="rounded-full border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                              Belum Bayar
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-slate-400">
                          Jatuh tempo tanggal {bill.due_day} · {category?.name ?? 'Kategori tidak tersedia'}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {account?.name ?? 'Dompet tidak tersedia'}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          aria-label={`Edit ${bill.name}`}
                          onClick={() => openEditBillModal(bill)}
                          className="rounded-lg p-2 text-slate-400 transition hover:bg-white/[0.06] hover:text-slate-100"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Hapus ${bill.name}`}
                          onClick={() => setBillToDelete(bill)}
                          className="rounded-lg p-2 text-slate-500 transition hover:bg-rose-500/10 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-lg font-extrabold tabular-nums text-slate-50">
                        {formatRupiah(Number(bill.amount))}
                      </p>
                      {bill.is_active && !isPaid && (
                        <button
                          type="button"
                          disabled={isBusy || !account || !category}
                          onClick={() => void handlePayBill(bill)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <CalendarCheck className="h-3.5 w-3.5" />
                          {isBusy ? 'Memproses...' : 'Bayar'}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
          </div>
        )}
      </section>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="recurring-bill-title"
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-white/10 bg-slate-800 text-slate-100 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
              <h2 id="recurring-bill-title" className="text-lg font-bold text-slate-50">
                {editingBill ? 'Edit Tagihan Rutin' : 'Tagihan Rutin Baru'}
              </h2>
              <button
                type="button"
                aria-label="Tutup"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-2 text-slate-400 transition hover:bg-white/[0.06] hover:text-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveBill} className="space-y-4 p-5">
              <label className="block space-y-1.5">
                <span className="text-sm font-medium text-slate-300">Nama Tagihan</span>
                <input
                  required
                  value={billName}
                  onChange={(event) => setBillName(event.target.value)}
                  placeholder="Contoh: Listrik, Kuota, Cicilan"
                  className="w-full rounded-xl border border-white/[0.08] bg-slate-950/60 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500/50 focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-sm font-medium text-slate-300">Nominal (Rp)</span>
                <RupiahInput
                  value={amount}
                  onChange={setAmount}
                  required
                  className={darkRupiahInputClass}
                />
              </label>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-1.5">
                  <span className="text-sm font-medium text-slate-300">
                    Tanggal Jatuh Tempo
                  </span>
                  <select
                    value={dueDay}
                    onChange={(event) => setDueDay(Number(event.target.value))}
                    className="w-full rounded-xl border border-white/[0.08] bg-slate-950/60 px-3.5 py-2.5 text-sm text-slate-100 focus:border-emerald-500/50 focus:outline-none"
                  >
                    {Array.from({ length: 31 }, (_, index) => index + 1).map((day) => (
                      <option key={day} value={day}>
                        Tanggal {day}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1.5">
                  <span className="text-sm font-medium text-slate-300">Kategori Pengeluaran</span>
                  <select
                    required
                    value={categoryId}
                    onChange={(event) => setCategoryId(event.target.value)}
                    className="w-full rounded-xl border border-white/[0.08] bg-slate-950/60 px-3.5 py-2.5 text-sm text-slate-100 focus:border-emerald-500/50 focus:outline-none"
                  >
                    <option value="">Pilih kategori</option>
                    {expenseCategories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block space-y-1.5">
                <span className="text-sm font-medium text-slate-300">Dompet Default</span>
                <select
                  required
                  value={accountId}
                  onChange={(event) => setAccountId(event.target.value)}
                  className="w-full rounded-xl border border-white/[0.08] bg-slate-950/60 px-3.5 py-2.5 text-sm text-slate-100 focus:border-emerald-500/50 focus:outline-none"
                >
                  <option value="">Pilih dompet</option>
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name}
                    </option>
                  ))}
                </select>
              </label>

              {editingBill && (
                <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-white/[0.08] bg-slate-900/50 p-3 text-sm text-slate-200">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(event) => setIsActive(event.target.checked)}
                    className="accent-emerald-500"
                  />
                  Tagihan aktif
                </label>
              )}

              <p className="rounded-xl border border-sky-500/20 bg-sky-500/10 p-3 text-xs leading-relaxed text-sky-200">
                Tagihan hanya menjadi transaksi pengeluaran saat tombol Bayar digunakan.
              </p>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={savingBill}
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-white/[0.1] px-4 py-2.5 text-sm font-semibold text-slate-300 transition hover:bg-white/[0.05] disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingBill}
                  className="rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
                >
                  {savingBill ? 'Menyimpan...' : editingBill ? 'Simpan Perubahan' : 'Simpan Tagihan'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {billToDelete && (
        <ConfirmDialog
          title="Hapus tagihan rutin?"
          message={`Hapus "${billToDelete.name}" dari daftar tagihan? Transaksi pembayaran yang sudah tercatat tetap tersimpan.`}
          isBusy={savingBill}
          onCancel={() => setBillToDelete(null)}
          onConfirm={handleDeleteBill}
        />
      )}
    </>
  );
}
