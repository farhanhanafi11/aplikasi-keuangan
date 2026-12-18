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
import { addSavingsGoalReference } from '@/lib/transactionUtils';
import type { Account, SavingsGoal } from '@/types/finance';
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
  const [goalDeleteOption, setGoalDeleteOption] = useState<'delete-transactions' | 'archive-transactions'>(
    'delete-transactions'
  );

  // Add Fund modal
  const [fundModalGoal, setFundModalGoal] = useState<SavingsGoal | null>(null);
  const [fundAmount, setFundAmount] = useState(0);
  const [fundAccountId, setFundAccountId] = useState('');
  const [fundDate, setFundDate] = useState(getTodayDate());
  const [fundNote, setFundNote] = useState('');
  const [savingFund, setSavingFund] = useState(false);
  const [simulationGoalId, setSimulationGoalId] = useState(
    () =>
      savingsGoals.find(
        (goal) => Number(goal.current_amount) < Number(goal.target_amount)
      )?.id ?? ''
  );
  const [simulationMonthlyAmount, setSimulationMonthlyAmount] = useState(100_000);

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

  const handleDeleteGoal = async (
    goal: SavingsGoal,
    archiveTransactions: boolean
  ): Promise<boolean> => {
    setDeletingGoalId(goal.id);
    try {
      const { data: transactionCount, error } = await supabase.rpc('delete_savings_goal', {
        p_goal_id: goal.id,
        p_archive_transactions: archiveTransactions,
      });
      if (error) throw error;
      if (typeof transactionCount !== 'number') {
        throw new Error('Jumlah transaksi terkait tidak diterima dari server.');
      }

      setGoalToDelete(null);
      onToast(
        'success',
        archiveTransactions
          ? `Target "${goal.name}" dihapus; ${transactionCount} transaksi disimpan sebagai arsip.`
          : `Target "${goal.name}" dan ${transactionCount} transaksi setoran dihapus; saldo dompet dikoreksi oleh basis data.`
      );
      try {
        await onRefresh();
      } catch (refreshError: unknown) {
        const message =
          refreshError instanceof Error
            ? refreshError.message
            : 'Gagal memuat ulang data setelah target dihapus.';
        onToast('error', `Target telah dihapus, tetapi data belum berhasil diperbarui: ${message}`);
      }
      return true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal menghapus target tabungan.';
      onToast('error', msg);
      return false;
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
      const { data: currentGoal, error: currentGoalError } = await supabase
        .from('savings_goals')
        .select('current_amount')
        .eq('id', fundModalGoal.id)
        .eq('user_id', userId)
        .single();
      if (currentGoalError) throw currentGoalError;

      // Catat sebagai transaksi pengeluaran agar trigger_update_balance otomatis memotong saldo dompet
      const { data: insertedTx, error: txError } = await supabase
        .from('transactions')
        .insert({
          user_id: userId,
          account_id: fundAccountId,
          to_account_id: null,
          category_id: null,
          savings_goal_id: fundModalGoal.id,
          type: 'expense',
          amount: fundAmount,
          date: fundDate,
          note: addSavingsGoalReference(
            fundNote.trim() || `Setoran Tabungan: ${fundModalGoal.name}`,
            fundModalGoal.id
          ),
        })
        .select('id')
        .single();

      if (txError) throw txError;
      insertedTxId = insertedTx?.id ?? null;

      const nextAmount = Number(currentGoal.current_amount) + fundAmount;
      const { data: updatedGoal, error: goalError } = await supabase
        .from('savings_goals')
        .update({ current_amount: nextAmount })
        .eq('id', fundModalGoal.id)
        .eq('user_id', userId)
        .select('id')
        .maybeSingle();

      if (goalError || !updatedGoal) {
        if (insertedTxId) {
          const { data: rolledBackTransaction, error: rollbackError } = await supabase
            .from('transactions')
            .delete()
            .eq('id', insertedTxId)
            .eq('user_id', userId)
            .select('id')
            .maybeSingle();
          if (rollbackError || !rolledBackTransaction) {
            throw new Error(
              `${goalError?.message ?? 'Target tabungan tidak ditemukan.'} Setoran transaksi juga gagal dibatalkan: ${rollbackError?.message ?? 'Transaksi tidak ditemukan.'}`
            );
          }
        }
        throw goalError ?? new Error('Target tabungan tidak ditemukan.');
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
  const unfinishedGoals = savingsGoals.filter(
    (goal) => Number(goal.current_amount) < Number(goal.target_amount)
  );
  const simulationGoal =
    unfinishedGoals.find((goal) => goal.id === simulationGoalId) ?? unfinishedGoals[0];
  const simulationRemaining = simulationGoal
    ? Math.max(
        0,
        Number(simulationGoal.target_amount) - Number(simulationGoal.current_amount)
      )
    : 0;
  const simulationMaxAmount = Math.max(
    100_000,
    Math.min(10_000_000, Math.ceil(simulationRemaining / 100_000) * 100_000)
  );
  const effectiveSimulationAmount = Math.min(simulationMonthlyAmount, simulationMaxAmount);
  const simulationMonths =
    simulationGoal && effectiveSimulationAmount > 0
      ? Math.ceil(simulationRemaining / effectiveSimulationAmount)
      : null;
  const simulationDate = simulationMonths
    ? (() => {
        const today = new Date();
        const targetMonth = today.getMonth() + simulationMonths;
        const lastDay = new Date(today.getFullYear(), targetMonth + 1, 0).getDate();
        const estimatedDate = new Date(
          today.getFullYear(),
          targetMonth,
          Math.min(today.getDate(), lastDay)
        );
        const year = estimatedDate.getFullYear();
        const month = String(estimatedDate.getMonth() + 1).padStart(2, '0');
        const day = String(estimatedDate.getDate()).padStart(2, '0');
        return formatDateIndo(`${year}-${month}-${day}`);
      })()
    : null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-100">Target Tabungan</h1>
          <p className="text-sm text-slate-400 mt-0.5">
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
        <div className="bg-slate-800 border border-slate-700 rounded-2xl p-5 shadow-sm">
          <p className="text-xs font-medium text-slate-400">Total Terkumpul</p>
          <p className="text-2xl font-bold text-emerald-400 mt-1">{formatRupiah(totalSaved)}</p>
        </div>
        <div className="bg-slate-800 border border-slate-700 rounded-2xl p-5 shadow-sm">
          <p className="text-xs font-medium text-slate-400">Total Target</p>
          <p className="text-2xl font-bold text-slate-100 mt-1">{formatRupiah(totalTarget)}</p>
        </div>
        <div className="bg-slate-800 border border-slate-700 rounded-2xl p-5 shadow-sm">
          <p className="text-xs font-medium text-slate-400">Jumlah Target Aktif</p>
          <p className="text-2xl font-bold text-slate-100 mt-1">{savingsGoals.length} Target</p>
        </div>
      </div>

      <section className="rounded-2xl border border-slate-700 bg-slate-800 p-5 shadow-sm sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-100">Simulasi Setoran Bulanan</h2>
            <p className="mt-1 text-xs text-slate-400">
              Perkiraan mengasumsikan setoran tetap setiap bulan mulai sekarang.
            </p>
          </div>
          {unfinishedGoals.length > 0 && (
            <select
              value={simulationGoal?.id ?? ''}
              onChange={(event) => setSimulationGoalId(event.target.value)}
              aria-label="Pilih target untuk simulasi tabungan"
              className="w-full rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none sm:max-w-xs"
            >
              {unfinishedGoals.map((goal) => (
                <option key={goal.id} value={goal.id}>
                  {goal.name}
                </option>
              ))}
            </select>
          )}
        </div>
        {simulationGoal ? (
          <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(220px,0.65fr)] lg:items-center">
            <div>
              <div className="mb-2 flex items-center justify-between gap-3 text-xs">
                <span className="font-medium text-slate-300">
                  Setoran untuk <strong className="text-slate-100">{simulationGoal.name}</strong>
                </span>
                <span className="shrink-0 font-bold tabular-nums text-emerald-300">
                  {formatRupiah(effectiveSimulationAmount)} / bulan
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={simulationMaxAmount}
                step={10_000}
                value={effectiveSimulationAmount}
                onChange={(event) => setSimulationMonthlyAmount(Number(event.target.value))}
                aria-label="Jumlah simulasi setoran bulanan"
                className="h-2 w-full cursor-pointer accent-emerald-400"
              />
              <div className="mt-1 flex justify-between text-[10px] text-slate-400">
                <span>Rp 0</span>
                <span>{formatRupiah(simulationMaxAmount)}</span>
              </div>
            </div>
            <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-4">
              <p className="text-xs font-medium text-slate-300">
                Jika menabung {formatRupiah(effectiveSimulationAmount)} per bulan
              </p>
              <p className="mt-1 text-sm font-bold text-emerald-300">
                {effectiveSimulationAmount === 0
                  ? 'Belum ada tanggal estimasi'
                  : `Estimasi tercapai ${simulationDate}`}
              </p>
              {simulationMonths !== null && (
                <p className="mt-1 text-[11px] text-slate-400">
                  Sekitar {simulationMonths} bulan lagi · sisa {formatRupiah(simulationRemaining)}
                </p>
              )}
            </div>
          </div>
        ) : (
          <p className="mt-4 rounded-xl border border-slate-700 bg-slate-900/60 p-4 text-sm text-slate-400">
            {savingsGoals.length > 0
              ? 'Semua target tabungan telah tercapai.'
              : 'Buat target tabungan untuk mulai mencoba simulasi setoran.'}
          </p>
        )}
      </section>

      {/* Goals Grid */}
      {savingsGoals.length === 0 ? (
        <div className="bg-slate-800 border border-slate-700 rounded-2xl p-10 text-center">
          <Target className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <p className="font-semibold text-slate-300">Belum ada target tabungan</p>
          <p className="text-sm text-slate-400 mt-1">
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
                className="bg-slate-800 border border-slate-700 rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`p-2.5 rounded-xl shrink-0 ${
                          est.isCompleted
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-sky-500/10 text-sky-400'
                        }`}
                      >
                        {est.isCompleted ? (
                          <CheckCircle2 className="w-5 h-5" />
                        ) : (
                          <Target className="w-5 h-5" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-bold text-lg text-slate-100 truncate">{goal.name}</h3>
                        <p className="text-xs text-slate-400 flex items-center gap-1 mt-0.5">
                          <Calendar className="w-3.5 h-3.5" />
                          Target: {goal.deadline ? formatDateIndo(goal.deadline) : 'Belum ditentukan'}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`text-xs font-bold px-2.5 py-1 rounded-full shrink-0 ${
                        est.isCompleted
                          ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/30'
                          : est.isOverdue
                            ? 'bg-rose-500/10 text-rose-300 border border-rose-500/30'
                            : 'bg-sky-500/10 text-sky-300 border border-sky-500/30'
                      }`}
                    >
                      {est.percent.toFixed(1)}%
                    </span>
                  </div>

                  {/* Progress Bar */}
                  <div className="mt-4 space-y-2">
                    <div className="flex items-baseline justify-between">
                      <span className="text-xl font-bold text-slate-100">
                        {formatRupiah(Number(goal.current_amount))}
                      </span>
                      <span className="text-xs text-slate-400">
                        dari {formatRupiah(Number(goal.target_amount))}
                      </span>
                    </div>
                    <div className="w-full h-3 bg-slate-700 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          est.isCompleted ? 'bg-emerald-500' : 'bg-blue-600'
                        }`}
                        style={{ width: `${Math.min(est.percent, 100)}%` }}
                      />
                    </div>
                  </div>

                  {/* Monthly Deposit Estimate */}
                  <div className="mt-4 p-3.5 rounded-xl bg-slate-900 border border-slate-700">
                    {est.isCompleted ? (
                      <p className="text-xs font-semibold text-emerald-300">
                        Target tabungan telah tercapai!
                      </p>
                    ) : est.isOverdue ? (
                      <p className="text-xs text-rose-400 font-medium">
                        Tenggat waktu sudah lewat. Sisa dana yang dibutuhkan:{' '}
                        <strong>{formatRupiah(est.remaining)}</strong>
                      </p>
                    ) : (
                      est.monthsLeft === null ? (
                        <p className="text-xs text-slate-400">Tenggat waktu belum ditentukan.</p>
                      ) : (
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                          <span className="text-xs text-slate-400">
                            Estimasi setoran ({est.monthsLeft} bulan lagi):
                          </span>
                          <span className="text-sm font-bold text-slate-100">
                            {formatRupiah(est.monthlyNeeded)} / bulan
                          </span>
                        </div>
                      )
                    )}
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-700">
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
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-400 hover:text-emerald-300 hover:bg-emerald-500/10 rounded-lg transition cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={deletingGoalId === goal.id}
                      onClick={() => {
                        setGoalDeleteOption('delete-transactions');
                        setGoalToDelete(goal);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-400 hover:bg-rose-500/10 rounded-lg transition disabled:opacity-50 cursor-pointer"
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
          <div className="bg-slate-800 rounded-2xl shadow-xl w-full max-w-md border border-slate-700 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-700 flex items-center justify-between">
              <h3 className="font-bold text-lg text-slate-100">
                {editingGoal ? 'Edit Target Tabungan' : 'Buat Target Tabungan'}
              </h3>
              <button
                type="button"
                onClick={() => setGoalModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-200 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveGoal} className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1.5">
                  Nama Target
                </label>
                <input
                  type="text"
                  required
                  value={goalName}
                  onChange={(e) => setGoalName(e.target.value)}
                  placeholder="Contoh: Dana Darurat, Laptop Baru"
                  className="w-full px-3.5 py-2.5 border border-slate-600 rounded-xl text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1.5">
                  Target Nominal (Rupiah)
                </label>
                <RupiahInput value={targetAmount} onChange={setTargetAmount} required />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1.5">
                  Dana Awal Terkumpul (Opsional)
                </label>
                <RupiahInput value={currentAmount} onChange={setCurrentAmount} />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1.5">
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
                  className="px-4 py-2.5 text-sm font-medium text-slate-400 hover:bg-slate-700 rounded-xl transition cursor-pointer"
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
          <div className="bg-slate-800 rounded-2xl shadow-xl w-full max-w-md border border-slate-700 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-700 flex items-center justify-between">
              <h3 className="font-bold text-lg text-slate-100">Tambah Dana Tabungan</h3>
              <button
                type="button"
                onClick={() => setFundModalGoal(null)}
                className="p-1.5 text-slate-400 hover:text-slate-200 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddFund} className="p-6 space-y-4">
              <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/30 rounded-xl">
                <p className="text-xs text-emerald-300 font-medium">Target Tujuan</p>
                <p className="font-bold text-emerald-300">{fundModalGoal.name}</p>
                <p className="text-xs text-emerald-300 mt-0.5">
                  Terkumpul {formatRupiah(Number(fundModalGoal.current_amount))} dari{' '}
                  {formatRupiah(Number(fundModalGoal.target_amount))}
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1.5">
                  Ambil dari Dompet
                </label>
                <select
                  required
                  value={fundAccountId}
                  onChange={(e) => setFundAccountId(e.target.value)}
                  className="w-full px-3.5 py-2.5 pr-9 border border-slate-600 rounded-xl text-slate-100 bg-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({formatRupiah(Number(acc.balance))})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1.5">
                  Nominal Setoran (Rupiah)
                </label>
                <RupiahInput value={fundAmount} onChange={setFundAmount} required autoFocus />
                {selectedFundAccount && fundAmount > Number(selectedFundAccount.balance) && (
                  <p className="text-xs text-amber-400 font-medium mt-1">
                    Perhatian: Nominal melebihi saldo dompet {selectedFundAccount.name} saat ini.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-1.5">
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
                  <label className="block text-sm font-medium text-slate-300 mb-1.5">
                    Catatan
                  </label>
                  <input
                    type="text"
                    value={fundNote}
                    onChange={(e) => setFundNote(e.target.value)}
                    className="w-full px-3.5 py-2.5 border border-slate-600 rounded-xl text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <p className="text-xs text-slate-400">
                Setoran ini akan dicatat sebagai transaksi pengeluaran dari dompet terpilih sehingga saldo dompet otomatis terpotong.
              </p>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setFundModalGoal(null)}
                  className="px-4 py-2.5 text-sm font-medium text-slate-400 hover:bg-slate-700 rounded-xl transition cursor-pointer"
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
      {goalToDelete && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-goal-dialog-title"
            className="w-full max-w-lg space-y-5 rounded-2xl border border-slate-700 bg-slate-800 p-5 text-slate-100 shadow-2xl"
          >
            <div>
              <h2 id="delete-goal-dialog-title" className="text-base font-bold text-slate-50">
                Hapus Target Tabungan
              </h2>
              <p className="mt-1.5 text-sm text-slate-300">
                Pilih apa yang harus dilakukan pada transaksi setoran untuk “{goalToDelete.name}”.
              </p>
            </div>

            <fieldset className="space-y-3">
              <legend className="sr-only">Pilihan penghapusan target tabungan</legend>
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5">
                <input
                  type="radio"
                  name="goal-delete-option"
                  value="delete-transactions"
                  checked={goalDeleteOption === 'delete-transactions'}
                  onChange={() => setGoalDeleteOption('delete-transactions')}
                  disabled={deletingGoalId === goalToDelete.id}
                  className="mt-1 accent-rose-400"
                />
                <span>
                  <span className="block text-sm font-semibold text-slate-100">
                    Opsi 1 (Default): Hapus target &amp; transaksi setoran terkait
                  </span>
                  <span className="mt-1 block text-xs leading-relaxed text-slate-300">
                    Baris transaksi dihapus; saldo dompet dikoreksi sekali oleh trigger basis data.
                  </span>
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-600 bg-slate-900/60 p-3.5">
                <input
                  type="radio"
                  name="goal-delete-option"
                  value="archive-transactions"
                  checked={goalDeleteOption === 'archive-transactions'}
                  onChange={() => setGoalDeleteOption('archive-transactions')}
                  disabled={deletingGoalId === goalToDelete.id}
                  className="mt-1 accent-emerald-400"
                />
                <span>
                  <span className="block text-sm font-semibold text-slate-100">
                    Opsi 2: Hapus target saja, simpan riwayat transaksi sebagai arsip
                  </span>
                  <span className="mt-1 block text-xs leading-relaxed text-slate-300">
                    Tautan target dilepas dan transaksi tetap ada; saldo dompet tidak berubah.
                  </span>
                </span>
              </label>
            </fieldset>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deletingGoalId === goalToDelete.id}
                onClick={() => setGoalToDelete(null)}
                className="rounded-xl border border-slate-600 px-4 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingGoalId === goalToDelete.id}
                onClick={async () => {
                  await handleDeleteGoal(
                    goalToDelete,
                    goalDeleteOption === 'archive-transactions'
                  );
                }}
                className="rounded-xl border border-rose-500/30 bg-rose-500/15 px-4 py-2 text-xs font-bold text-rose-300 transition hover:bg-rose-500/25 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {deletingGoalId === goalToDelete.id ? 'Menghapus...' : 'Hapus Target'}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
