'use client';

import { useState, type FormEvent } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  HandCoins,
  Plus,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatRupiah } from '@/lib/format';
import type { Account, Debt } from '@/types/finance';
import { ConfirmDialog } from './ConfirmDialog';
import { RupiahInput } from './RupiahInput';

interface DebtsViewProps {
  accounts: Account[];
  debts: Debt[];
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error', text: string) => void;
}

type DebtType = Debt['type'];
type DebtFilter = 'active' | 'settled';

function getRemainingAmount(debt: Debt): number {
  return Math.max(0, Number(debt.total_amount) - Number(debt.paid_amount));
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = error.message;
    if (typeof message === 'string') return message;
  }
  return fallback;
}

export function DebtsView({ accounts, debts, onRefresh, onToast }: DebtsViewProps) {
  const [activeFilter, setActiveFilter] = useState<DebtFilter>('active');
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [paymentDebt, setPaymentDebt] = useState<Debt | null>(null);
  const [debtToDelete, setDebtToDelete] = useState<Debt | null>(null);
  const [formType, setFormType] = useState<DebtType>('receivable');
  const [counterpartyName, setCounterpartyName] = useState('');
  const [totalAmount, setTotalAmount] = useState(0);
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? '');
  const [dueDate, setDueDate] = useState('');
  const [note, setNote] = useState('');
  const [adjustBalance, setAdjustBalance] = useState(true);
  const [paymentAmount, setPaymentAmount] = useState(0);
  const [paymentAccountId, setPaymentAccountId] = useState(accounts[0]?.id ?? '');
  const [saving, setSaving] = useState(false);

  const activeDebts = debts.filter((debt) => debt.status === 'active');
  const totalReceivable = activeDebts
    .filter((debt) => debt.type === 'receivable')
    .reduce((sum, debt) => sum + getRemainingAmount(debt), 0);
  const totalPayable = activeDebts
    .filter((debt) => debt.type === 'payable')
    .reduce((sum, debt) => sum + getRemainingAmount(debt), 0);
  const netPosition = totalReceivable - totalPayable;
  const displayedDebts = debts
    .filter((debt) => debt.status === activeFilter)
    .sort((first, second) => second.created_at.localeCompare(first.created_at));
  const accountById = new Map(accounts.map((account) => [account.id, account]));

  const openCreateModal = () => {
    setFormType('receivable');
    setCounterpartyName('');
    setTotalAmount(0);
    setAccountId(accounts[0]?.id ?? '');
    setDueDate('');
    setNote('');
    setAdjustBalance(true);
    setCreateModalOpen(true);
  };

  const openPaymentModal = (debt: Debt) => {
    setPaymentDebt(debt);
    setPaymentAmount(0);
    setPaymentAccountId(accounts[0]?.id ?? '');
  };

  const handleCreateDebt = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!counterpartyName.trim()) {
      onToast('error', 'Nama orang atau pihak wajib diisi.');
      return;
    }
    if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
      onToast('error', 'Nominal harus lebih dari Rp 0.');
      return;
    }
    if (!accountId || !accounts.some((account) => account.id === accountId)) {
      onToast('error', 'Pilih dompet yang terkait dengan catatan ini.');
      return;
    }

    setSaving(true);
    try {
      const { error } = await supabase.rpc('create_debt_record', {
        p_type: formType,
        p_counterparty_name: counterpartyName.trim(),
        p_total_amount: totalAmount,
        p_account_id: accountId,
        p_due_date: dueDate || null,
        p_note: note.trim() || null,
        p_adjust_balance: adjustBalance,
      });
      if (error) throw error;
      await onRefresh();
      setCreateModalOpen(false);
      onToast('success', 'Catatan hutang atau piutang berhasil disimpan.');
    } catch (error: unknown) {
      onToast('error', getErrorMessage(error, 'Gagal menyimpan catatan hutang atau piutang.'));
    } finally {
      setSaving(false);
    }
  };

  const handleRecordPayment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!paymentDebt) return;
    const remaining = getRemainingAmount(paymentDebt);
    if (!Number.isFinite(paymentAmount) || paymentAmount <= 0 || paymentAmount > remaining) {
      onToast('error', `Masukkan pembayaran lebih dari Rp 0 dan tidak melebihi ${formatRupiah(remaining)}.`);
      return;
    }
    if (!paymentAccountId || !accounts.some((account) => account.id === paymentAccountId)) {
      onToast('error', 'Pilih dompet untuk mencatat pembayaran.');
      return;
    }

    setSaving(true);
    try {
      const { error } = await supabase.rpc('record_debt_payment', {
        p_debt_id: paymentDebt.id,
        p_account_id: paymentAccountId,
        p_amount: paymentAmount,
      });
      if (error) throw error;
      await onRefresh();
      setPaymentDebt(null);
      onToast('success', 'Pembayaran berhasil dicatat dan saldo dompet diperbarui.');
    } catch (error: unknown) {
      onToast('error', getErrorMessage(error, 'Gagal mencatat pembayaran.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteDebt = async () => {
    if (!debtToDelete) return;
    setSaving(true);
    try {
      const { error } = await supabase.rpc('delete_debt_record', {
        p_debt_id: debtToDelete.id,
      });
      if (error) throw error;
      await onRefresh();
      setDebtToDelete(null);
      onToast('success', 'Catatan berhasil dihapus dan penyesuaian saldonya dibatalkan.');
    } catch (error: unknown) {
      onToast('error', getErrorMessage(error, 'Gagal menghapus catatan.'));
    } finally {
      setSaving(false);
    }
  };

  const renderDebtCard = (debt: Debt) => {
    const total = Number(debt.total_amount);
    const paid = Number(debt.paid_amount);
    const remaining = getRemainingAmount(debt);
    const percent = total > 0 ? Math.min(100, (paid / total) * 100) : 0;
    const isReceivable = debt.type === 'receivable';
    const accountName = debt.account_id ? accountById.get(debt.account_id)?.name : undefined;
    const dueDateLabel = debt.due_date
      ? new Intl.DateTimeFormat('id-ID', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        }).format(new Date(`${debt.due_date}T00:00:00`))
      : 'Tanpa jatuh tempo';

    return (
      <article
        key={debt.id}
        className="rounded-2xl border border-white/[0.08] bg-slate-800 p-5 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)]"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <div
              className={`rounded-xl p-2.5 ${
                isReceivable
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-amber-500/15 text-amber-300'
              }`}
            >
              {isReceivable ? (
                <ArrowDownLeft className="h-5 w-5" />
              ) : (
                <ArrowUpRight className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="truncate text-base font-bold text-slate-50">
                  {debt.counterparty_name}
                </h3>
                <span
                  className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold ${
                    isReceivable
                      ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
                      : 'border-amber-500/25 bg-amber-500/10 text-amber-300'
                  }`}
                >
                  {isReceivable ? 'Piutang' : 'Hutang'}
                </span>
                {debt.status === 'settled' && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/25 bg-sky-500/10 px-2.5 py-1 text-[10px] font-semibold text-sky-300">
                    <CheckCircle2 className="h-3 w-3" />
                    Lunas
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-400">
                {accountName ?? 'Dompet tidak tersedia'} · {dueDateLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label={`Hapus catatan ${debt.counterparty_name}`}
            onClick={() => setDebtToDelete(debt)}
            className="rounded-lg p-2 text-slate-500 transition hover:bg-rose-500/10 hover:text-rose-300"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>

        {debt.note && <p className="mt-3 text-sm text-slate-300">{debt.note}</p>}

        <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[11px] font-medium text-slate-400">
              {isReceivable ? 'Sisa piutang' : 'Sisa hutang'}
            </p>
            <p
              className={`mt-0.5 text-xl font-extrabold tabular-nums ${
                isReceivable ? 'text-emerald-300' : 'text-rose-300'
              }`}
            >
              {formatRupiah(remaining)}
            </p>
          </div>
          <p className="text-right text-xs text-slate-400">
            Dibayar {formatRupiah(paid)} dari {formatRupiah(total)}
          </p>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-700">
          <div
            className={`h-full rounded-full transition-all ${
              isReceivable ? 'bg-emerald-400' : 'bg-amber-400'
            }`}
            style={{ width: `${percent}%` }}
          />
        </div>
        {debt.status === 'active' && (
          <button
            type="button"
            onClick={() => openPaymentModal(debt)}
            disabled={accounts.length === 0}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <HandCoins className="h-4 w-4" />
            Catat Bayar / Cicil
          </button>
        )}
      </article>
    );
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-50">Hutang &amp; Piutang</h1>
          <p className="mt-1 text-sm text-slate-400">
            Catat kewajiban dan dana yang masih dipinjam pihak lain.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          disabled={accounts.length === 0}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Plus className="h-4 w-4" />
          Catat Hutang / Piutang
        </button>
      </header>

      {accounts.length === 0 && (
        <p className="rounded-xl border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          Tambahkan dompet terlebih dahulu untuk mencatat hutang dan piutang.
        </p>
      )}

      <section className="grid gap-4 md:grid-cols-3">
        <article className="rounded-2xl border border-emerald-500/20 bg-gradient-to-br from-slate-800 to-emerald-950/30 p-5 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)]">
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
            Total Piutang Aktif
          </p>
          <p className="mt-2 text-2xl font-extrabold tabular-nums text-emerald-300">
            {formatRupiah(totalReceivable)}
          </p>
        </article>
        <article className="rounded-2xl border border-rose-500/20 bg-gradient-to-br from-slate-800 to-rose-950/30 p-5 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)]">
          <p className="text-xs font-semibold uppercase tracking-wider text-rose-300">
            Total Hutang Aktif
          </p>
          <p className="mt-2 text-2xl font-extrabold tabular-nums text-rose-300">
            {formatRupiah(totalPayable)}
          </p>
        </article>
        <article className="rounded-2xl border border-white/[0.08] bg-slate-800 p-5 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)]">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Posisi Bersih (Piutang − Hutang)
          </p>
          <p
            className={`mt-2 text-2xl font-extrabold tabular-nums ${
              netPosition >= 0 ? 'text-sky-300' : 'text-rose-300'
            }`}
          >
            {formatRupiah(netPosition)}
          </p>
        </article>
      </section>

      <section>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl border border-white/[0.08] bg-slate-800 p-1">
            {([
              ['active', 'Aktif'],
              ['settled', 'Lunas'],
            ] as const).map(([filter, label]) => (
              <button
                key={filter}
                type="button"
                aria-pressed={activeFilter === filter}
                onClick={() => setActiveFilter(filter)}
                className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
                  activeFilter === filter
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-300 hover:bg-slate-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="text-xs text-slate-400">{displayedDebts.length} catatan</p>
        </div>

        {displayedDebts.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-800/50 px-5 py-12 text-center">
            <Wallet className="mx-auto h-8 w-8 text-slate-500" />
            <p className="mt-3 text-sm font-semibold text-slate-200">
              {activeFilter === 'active' ? 'Belum ada hutang atau piutang aktif' : 'Belum ada catatan lunas'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Catatan ini tidak dimasukkan ke transaksi dan tidak memengaruhi anggaran.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">{displayedDebts.map(renderDebtCard)}</div>
        )}
      </section>

      {createModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="debt-create-title"
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-white/10 bg-slate-800 text-slate-100 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4 sm:px-6">
              <h2 id="debt-create-title" className="text-lg font-bold text-slate-50">
                Catat Hutang / Piutang
              </h2>
              <button
                type="button"
                aria-label="Tutup"
                onClick={() => setCreateModalOpen(false)}
                className="rounded-lg p-2 text-slate-400 transition hover:bg-white/[0.06] hover:text-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreateDebt} className="space-y-4 p-5 sm:p-6">
              <label className="block space-y-1.5">
                <span className="text-sm font-medium text-slate-300">Jenis Catatan</span>
                <select
                  value={formType}
                  onChange={(event) => setFormType(event.target.value as DebtType)}
                  className="w-full rounded-xl border border-white/[0.08] bg-slate-950/60 px-3.5 py-2.5 text-sm text-slate-100 focus:border-emerald-500/50 focus:outline-none"
                >
                  <option value="receivable">Piutang (Orang Pinjam / Talangan)</option>
                  <option value="payable">Hutang (Saya Pinjam)</option>
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="text-sm font-medium text-slate-300">Nama Orang/Pihak</span>
                <input
                  required
                  value={counterpartyName}
                  onChange={(event) => setCounterpartyName(event.target.value)}
                  placeholder="Nama orang atau pihak"
                  className="w-full rounded-xl border border-white/[0.08] bg-slate-950/60 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500/50 focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-sm font-medium text-slate-300">Nominal (Rp)</span>
                <RupiahInput
                  value={totalAmount}
                  onChange={setTotalAmount}
                  required
                  className="!border-white/[0.08] !bg-slate-950/60 !text-slate-100 placeholder:!text-slate-500 focus:!border-emerald-500/50 focus:!ring-emerald-500/50"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-sm font-medium text-slate-300">Dompet Terkait</span>
                <select
                  required
                  value={accountId}
                  onChange={(event) => setAccountId(event.target.value)}
                  className="w-full rounded-xl border border-white/[0.08] bg-slate-950/60 px-3.5 py-2.5 text-sm text-slate-100 focus:border-emerald-500/50 focus:outline-none"
                >
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name} · {formatRupiah(Number(account.balance ?? 0))}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-1.5">
                  <span className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-300">
                    <CalendarDays className="h-4 w-4" />
                    Jatuh Tempo (Opsional)
                  </span>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(event) => setDueDate(event.target.value)}
                    className="w-full rounded-xl border border-white/[0.08] bg-slate-950/60 px-3.5 py-2.5 text-sm text-slate-100 focus:border-emerald-500/50 focus:outline-none"
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="text-sm font-medium text-slate-300">Keterangan</span>
                  <input
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    placeholder="Catatan tambahan"
                    className="w-full rounded-xl border border-white/[0.08] bg-slate-950/60 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500/50 focus:outline-none"
                  />
                </label>
              </div>

              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-white/[0.08] bg-slate-900/50 p-3.5">
                <input
                  type="checkbox"
                  checked={adjustBalance}
                  onChange={(event) => setAdjustBalance(event.target.checked)}
                  className="mt-0.5 accent-emerald-500"
                />
                <span>
                  <span className="block text-sm font-semibold text-slate-200">
                    Sesuaikan saldo dompet otomatis
                  </span>
                  <span className="mt-0.5 block text-xs text-slate-400">
                    Piutang mengurangi saldo; hutang menambah saldo. Catatan ini tidak menjadi transaksi anggaran.
                  </span>
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setCreateModalOpen(false)}
                  className="rounded-xl border border-white/[0.1] px-4 py-2.5 text-sm font-semibold text-slate-300 transition hover:bg-white/[0.05] disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Catatan'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {paymentDebt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="debt-payment-title"
            className="w-full max-w-md rounded-2xl border border-white/10 bg-slate-800 text-slate-100 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
              <div>
                <h2 id="debt-payment-title" className="text-lg font-bold text-slate-50">
                  Catat Bayar / Cicil
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  {paymentDebt.counterparty_name} · Sisa {formatRupiah(getRemainingAmount(paymentDebt))}
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup"
                onClick={() => setPaymentDebt(null)}
                className="rounded-lg p-2 text-slate-400 transition hover:bg-white/[0.06] hover:text-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleRecordPayment} className="space-y-4 p-5">
              <label className="block space-y-1.5">
                <span className="text-sm font-medium text-slate-300">Nominal Pembayaran (Rp)</span>
                <RupiahInput
                  value={paymentAmount}
                  onChange={setPaymentAmount}
                  required
                  className="!border-white/[0.08] !bg-slate-950/60 !text-slate-100 placeholder:!text-slate-500 focus:!border-emerald-500/50 focus:!ring-emerald-500/50"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-sm font-medium text-slate-300">Dompet Pembayaran</span>
                <select
                  required
                  value={paymentAccountId}
                  onChange={(event) => setPaymentAccountId(event.target.value)}
                  className="w-full rounded-xl border border-white/[0.08] bg-slate-950/60 px-3.5 py-2.5 text-sm text-slate-100 focus:border-emerald-500/50 focus:outline-none"
                >
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name} · {formatRupiah(Number(account.balance ?? 0))}
                    </option>
                  ))}
                </select>
              </label>
              <p className="rounded-xl border border-sky-500/20 bg-sky-500/10 p-3 text-xs leading-relaxed text-sky-200">
                {paymentDebt.type === 'receivable'
                  ? 'Pembayaran dari pihak lain akan menambah saldo dompet pilihan.'
                  : 'Cicilan akan mengurangi saldo dompet pilihan.'}
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setPaymentDebt(null)}
                  className="rounded-xl border border-white/[0.1] px-4 py-2.5 text-sm font-semibold text-slate-300 transition hover:bg-white/[0.05] disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Pembayaran'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {debtToDelete && (
        <ConfirmDialog
          title="Hapus catatan hutang/piutang?"
          message="Penyesuaian saldo saat pencatatan dan seluruh cicilan terkait akan dibatalkan dari dompet. Tindakan ini tidak dapat diurungkan."
          isBusy={saving}
          onCancel={() => setDebtToDelete(null)}
          onConfirm={handleDeleteDebt}
        />
      )}
    </div>
  );
}
