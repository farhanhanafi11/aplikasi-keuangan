'use client';

import { useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Coins,
  Loader2,
  Pencil,
  Plus,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatDateIndo, formatRupiah, getTodayDate } from '@/lib/format';
import type { Account, SavingsGoal } from '@/types/finance';
import { ConfirmDialog } from './ConfirmDialog';
import { CustomDatePicker } from './CustomDatePicker';
import { RupiahInput } from './RupiahInput';

interface SavingsGoalsViewProps {
  userId: string;
  accounts: Account[];
  savingsGoals: SavingsGoal[];
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error', text: string) => void;
}

function getGoalEstimate(goal: SavingsGoal) {
  const target = Number(goal.target_amount);
  const current = Number(goal.current_amount);
  const remaining = Math.max(0, target - current);
  const percent = target > 0 ? Math.min(100, (current / target) * 100) : 0;

  if (remaining <= 0) {
    return {
      remaining: 0,
      percent: 100,
      isCompleted: true,
      isOverdue: false,
      monthsLeft: 0,
      monthlyNeeded: 0,
    };
  }

  if (!goal.deadline) {
    return {
      remaining,
      percent,
      isCompleted: false,
      isOverdue: false,
      monthsLeft: null,
      monthlyNeeded: 0,
    };
  }

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const [y, m, d] = goal.deadline.split('-').map(Number);
  const deadlineDate = new Date(y, m - 1, d);
  const diffMs = deadlineDate.getTime() - today.getTime();
  const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    return {
      remaining,
      percent,
      isCompleted: false,
      isOverdue: true,
      monthsLeft: 0,
      monthlyNeeded: remaining,
    };
  }

  const monthsLeft = Math.max(1, Math.ceil(diffDays / 30));
  const monthlyNeeded = Math.ceil(remaining / monthsLeft);

  return {
    remaining,
    percent,
    isCompleted: false,
    isOverdue: false,
    monthsLeft,
    monthlyNeeded,
  };
}

export function SavingsGoalsView({
  userId,
  accounts,
  savingsGoals,
  onRefresh,
  onToast,
}: SavingsGoalsViewProps) {
  // Goal CRUD modal
  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<SavingsGoal | null>(null);
  const [goalName, setGoalName] = useState('');
  const [targetAmount, setTargetAmount] = useState(0);
  const [currentAmount, setCurrentAmount] = useState(0);
  const [deadline, setDeadline] = useState('');
  const [savingGoal, setSavingGoal] = useState(false);
  const [deletingGoalId, setDeletingGoalId] = useState<string | null>(null);
  const [goalToDelete, setGoalToDelete] = useState<SavingsGoal | null>(null);

  // Add Fund modal
  const [fundModalGoal, setFundModalGoal] = useState<SavingsGoal | null>(null);
  const [fundAmount, setFundAmount] = useState(0);
  const [fundAccountId, setFundAccountId] = useState('');
  const [fundDate, setFundDate] = useState(getTodayDate());
  const [fundNote, setFundNote] = useState('');
  const [savingFund, setSavingFund] = useState(false);

  const openAddGoal = () => {
    const defaultDeadline = new Date();
    defaultDeadline.setMonth(defaultDeadline.getMonth() + 6);
    const y = defaultDeadline.getFullYear();
    const m = String(defaultDeadline.getMonth() + 1).padStart(2, '0');
    const d = String(defaultDeadline.getDate()).padStart(2, '0');

    setEditingGoal(null);
    setGoalName('');
    setTargetAmount(0);
    setCurrentAmount(0);
    setDeadline(`${y}-${m}-${d}`);
    setGoalModalOpen(true);
  };

  const openEditGoal = (goal: SavingsGoal) => {
    setEditingGoal(goal);
    setGoalName(goal.name);
    setTargetAmount(Number(goal.target_amount));
    setCurrentAmount(Number(goal.current_amount));
    setDeadline(goal.deadline ?? '');
    setGoalModalOpen(true);
  };

  const handleSaveGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goalName.trim()) {
      onToast('error', 'Nama target tabungan wajib diisi.');
      return;
    }
    if (targetAmount <= 0) {
      onToast('error', 'Target dana harus lebih dari Rp 0.');
      return;
    }
    if (!deadline) {
      onToast('error', 'Tanggal tenggat waktu wajib diisi.');
      return;
    }

    setSavingGoal(true);
    try {
      if (editingGoal) {
        const { error } = await supabase
          .from('savings_goals')
          .update({
            name: goalName.trim(),
            target_amount: targetAmount,
            current_amount: currentAmount,
            deadline,
          })
          .eq('id', editingGoal.id)
          .eq('user_id', userId);
        if (error) throw error;
        onToast('success', 'Target tabungan berhasil diperbarui.');
      } else {
        const { error } = await supabase.from('savings_goals').insert({
          user_id: userId,
          name: goalName.trim(),
          target_amount: targetAmount,
          current_amount: currentAmount,
          deadline,
        });
        if (error) throw error;
        onToast('success', 'Target tabungan baru berhasil dibuat.');
      }

      setGoalModalOpen(false);
      await onRefresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan target tabungan.';
      onToast('error', msg);
    } finally {
      setSavingGoal(false);
    }
  };

  const handleDeleteGoal = async (goal: SavingsGoal) => {
    setDeletingGoalId(goal.id);
    try {
      const { error } = await supabase
        .from('savings_goals')
        .delete()
        .eq('id', goal.id)
        .eq('user_id', userId);
      if (error) throw error;
      onToast('success', `Target "${goal.name}" berhasil dihapus.`);
      await onRefresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal menghapus target tabungan.';
      onToast('error', msg);
    } finally {
      setDeletingGoalId(null);
    }
  };

  const openAddFundModal = (goal: SavingsGoal) => {
    setFundModalGoal(goal);
    setFundAmount(0);
    setFundAccountId(accounts[0]?.id ?? '');
    setFundDate(getTodayDate());
    setFundNote(`Setoran Tabungan: ${goal.name}`);
  };

  const handleAddFund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fundModalGoal) return;
    if (!fundAccountId) {
      onToast('error', 'Pilih dompet sumber dana terlebih dahulu.');
      return;
    }
    if (fundAmount <= 0) {
      onToast('error', 'Nominal setoran harus lebih dari Rp 0.');
      return;
    }

    setSavingFund(true);
    let insertedTxId: string | null = null;
    try {
      // Catat sebagai transaksi pengeluaran agar trigger_update_balance otomatis memotong saldo dompet
      const { data: insertedTx, error: txError } = await supabase
        .from('transactions')
        .insert({
          user_id: userId,
          account_id: fundAccountId,
          to_account_id: null,
          category_id: null,
          type: 'expense',
          amount: fundAmount,
          date: fundDate,
          note: fundNote.trim() || `Setoran Tabungan: ${fundModalGoal.name}`,
        })
        .select('id')
        .single();

      if (txError) throw txError;
      insertedTxId = insertedTx?.id ?? null;

      const nextAmount = Number(fundModalGoal.current_amount) + fundAmount;
      const { error: goalError } = await supabase
        .from('savings_goals')
        .update({ current_amount: nextAmount })
        .eq('id', fundModalGoal.id)
        .eq('user_id', userId);

      if (goalError) {
        if (insertedTxId) {
          await supabase.from('transactions').delete().eq('id', insertedTxId).eq('user_id', userId);
        }
        throw goalError;
      }

      onToast(
        'success',
        `Dana ${formatRupiah(fundAmount)} berhasil ditambahkan ke "${fundModalGoal.name}".`
      );
      setFundModalGoal(null);
      await onRefresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal menambahkan dana tabungan.';
      onToast('error', msg);
    } finally {
      setSavingFund(false);
    }
  };

  const totalTarget = savingsGoals.reduce((sum, g) => sum + Number(g.target_amount), 0);
  const totalSaved = savingsGoals.reduce((sum, g) => sum + Number(g.current_amount), 0);
  const selectedFundAccount = accounts.find((a) => a.id === fundAccountId);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">Target Tabungan</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Rencanakan impian finansial Anda dan pantau estimasi setoran bulanan.
          </p>
        </div>

        <button
          type="button"
          onClick={openAddGoal}
          className="inline-flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-4 py-2.5 rounded-xl transition shadow-sm cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          Buat Target Baru
        </button>
      </div>

      {/* Summary Banner */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Total Terkumpul</p>
          <p className="text-2xl font-bold text-emerald-600 mt-1">{formatRupiah(totalSaved)}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Total Target</p>
          <p className="text-2xl font-bold text-slate-800 mt-1">{formatRupiah(totalTarget)}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Jumlah Target Aktif</p>
          <p className="text-2xl font-bold text-slate-800 mt-1">{savingsGoals.length} Target</p>
        </div>
      </div>

      {/* Goals Grid */}
      {savingsGoals.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center">
          <Target className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <p className="font-semibold text-slate-700">Belum ada target tabungan</p>
          <p className="text-sm text-slate-500 mt-1">
            Buat target seperti Dana Darurat, Liburan, atau DP Rumah untuk mulai menabung.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {savingsGoals.map((goal) => {
            const est = getGoalEstimate(goal);
            return (
              <div
                key={goal.id}
                className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`p-2.5 rounded-xl shrink-0 ${
                          est.isCompleted
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-blue-50 text-blue-600'
                        }`}
                      >
                        {est.isCompleted ? (
                          <CheckCircle2 className="w-5 h-5" />
                        ) : (
                          <Target className="w-5 h-5" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-bold text-lg text-slate-800 truncate">{goal.name}</h3>
                        <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                          <Calendar className="w-3.5 h-3.5" />
                          Target: {goal.deadline ? formatDateIndo(goal.deadline) : 'Belum ditentukan'}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`text-xs font-bold px-2.5 py-1 rounded-full shrink-0 ${
                        est.isCompleted
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : est.isOverdue
                            ? 'bg-red-50 text-red-700 border border-red-200'
                            : 'bg-blue-50 text-blue-700 border border-blue-200'
                      }`}
                    >
                      {est.percent.toFixed(1)}%
                    </span>
                  </div>

                  {/* Progress Bar */}
                  <div className="mt-4 space-y-2">
                    <div className="flex items-baseline justify-between">
                      <span className="text-xl font-bold text-slate-900">
                        {formatRupiah(Number(goal.current_amount))}
                      </span>
                      <span className="text-xs text-slate-500">
                        dari {formatRupiah(Number(goal.target_amount))}
                      </span>
                    </div>
                    <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          est.isCompleted ? 'bg-emerald-500' : 'bg-blue-600'
                        }`}
                        style={{ width: `${Math.min(est.percent, 100)}%` }}
                      />
                    </div>
                  </div>

                  {/* Monthly Deposit Estimate */}
                  <div className="mt-4 p-3.5 rounded-xl bg-slate-50 border border-slate-100">
                    {est.isCompleted ? (
                      <p className="text-xs font-semibold text-emerald-700">
                        Target tabungan telah tercapai!
                      </p>
                    ) : est.isOverdue ? (
                      <p className="text-xs text-red-600 font-medium">
                        Tenggat waktu sudah lewat. Sisa dana yang dibutuhkan:{' '}
                        <strong>{formatRupiah(est.remaining)}</strong>
                      </p>
                    ) : (
                      est.monthsLeft === null ? (
                        <p className="text-xs text-slate-600">Tenggat waktu belum ditentukan.</p>
                      ) : (
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                          <span className="text-xs text-slate-600">
                            Estimasi setoran ({est.monthsLeft} bulan lagi):
                          </span>
                          <span className="text-sm font-bold text-slate-800">
                            {formatRupiah(est.monthlyNeeded)} / bulan
                          </span>
                        </div>
                      )
                    )}
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    disabled={accounts.length === 0}
                    onClick={() => openAddFundModal(goal)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl transition disabled:opacity-50 cursor-pointer"
                  >
                    <Coins className="w-3.5 h-3.5" />
                    Tambah Dana
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditGoal(goal)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={deletingGoalId === goal.id}
                      onClick={() => setGoalToDelete(goal)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 rounded-lg transition disabled:opacity-50 cursor-pointer"
                    >
                      {deletingGoalId === goal.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                      Hapus
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Goal CRUD Modal */}
      {goalModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-bold text-lg text-slate-800">
                {editingGoal ? 'Edit Target Tabungan' : 'Buat Target Tabungan'}
              </h3>
              <button
                type="button"
                onClick={() => setGoalModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveGoal} className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Nama Target
                </label>
                <input
                  type="text"
                  required
                  value={goalName}
                  onChange={(e) => setGoalName(e.target.value)}
                  placeholder="Contoh: Dana Darurat, Laptop Baru"
                  className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Target Nominal (Rupiah)
                </label>
                <RupiahInput value={targetAmount} onChange={setTargetAmount} required />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Dana Awal Terkumpul (Opsional)
                </label>
                <RupiahInput value={currentAmount} onChange={setCurrentAmount} />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Tenggat Waktu (Deadline)
                </label>
                <CustomDatePicker
                  mode="date"
                  value={deadline}
                  onChange={setDeadline}
                  className="w-full justify-between rounded-xl border border-slate-600 bg-slate-900/80 px-3.5 py-2.5 text-sm text-slate-100"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setGoalModalOpen(false)}
                  className="px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingGoal}
                  className="px-5 py-2.5 text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl transition flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  {savingGoal && <Loader2 className="w-4 h-4 animate-spin" />}
                  Simpan Target
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Fund Modal */}
      {fundModalGoal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-bold text-lg text-slate-800">Tambah Dana Tabungan</h3>
              <button
                type="button"
                onClick={() => setFundModalGoal(null)}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddFund} className="p-6 space-y-4">
              <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl">
                <p className="text-xs text-emerald-700 font-medium">Target Tujuan</p>
                <p className="font-bold text-emerald-900">{fundModalGoal.name}</p>
                <p className="text-xs text-emerald-700 mt-0.5">
                  Terkumpul {formatRupiah(Number(fundModalGoal.current_amount))} dari{' '}
                  {formatRupiah(Number(fundModalGoal.target_amount))}
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Ambil dari Dompet
                </label>
                <select
                  required
                  value={fundAccountId}
                  onChange={(e) => setFundAccountId(e.target.value)}
                  className="w-full px-3.5 py-2.5 pr-9 border border-slate-300 rounded-xl text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({formatRupiah(Number(acc.balance))})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Nominal Setoran (Rupiah)
                </label>
                <RupiahInput value={fundAmount} onChange={setFundAmount} required autoFocus />
                {selectedFundAccount && fundAmount > Number(selectedFundAccount.balance) && (
                  <p className="text-xs text-amber-600 font-medium mt-1">
                    Perhatian: Nominal melebihi saldo dompet {selectedFundAccount.name} saat ini.
                  </p>
                )}
                {goalToDelete && (
                  <ConfirmDialog
                    title="Hapus Target Tabungan"
                    message={`Hapus target tabungan "${goalToDelete.name}"?`}
                    isBusy={deletingGoalId === goalToDelete.id}
                    onCancel={() => setGoalToDelete(null)}
                    onConfirm={async () => {
                      await handleDeleteGoal(goalToDelete);
                      setGoalToDelete(null);
                    }}
                  />
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5">
                    Tanggal
                  </label>
                  <CustomDatePicker
                    mode="date"
                    value={fundDate}
                    onChange={setFundDate}
                    className="w-full justify-between rounded-xl border border-slate-600 bg-slate-900/80 px-3.5 py-2.5 text-sm text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5">
                    Catatan
                  </label>
                  <input
                    type="text"
                    value={fundNote}
                    onChange={(e) => setFundNote(e.target.value)}
                    className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <p className="text-xs text-slate-500">
                Setoran ini akan dicatat sebagai transaksi pengeluaran dari dompet terpilih sehingga saldo dompet otomatis terpotong.
              </p>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setFundModalGoal(null)}
                  className="px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingFund}
                  className="px-5 py-2.5 text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl transition flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  {savingFund && <Loader2 className="w-4 h-4 animate-spin" />}
                  Setor Dana
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
