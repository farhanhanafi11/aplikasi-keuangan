'use client';

import React, { useCallback, useState, useEffect, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import { exportTransactionsToCsv, formatRupiah, getErrorMessage } from '@/lib/format';
import {
  addSavingsGoalReference,
  getSavingsGoalDisplayNote,
  getSavingsGoalIdFromNote,
  isSavingsGoalTransaction,
  isTransferTransaction,
} from '@/lib/transactionUtils';
import {
  Plus, Search, RotateCcw, ChevronDown, ChevronUp, Download, Edit2, Trash2,
  ArrowDownLeft, ArrowUpRight,
  PiggyBank, TrendingDown, TrendingUp, ArrowLeftRight, X, AlertCircle, Check,
  ListPlus, Copy
} from 'lucide-react';
import type { BudgetPillar, TransactionType } from '@/types/finance';
import { renderCategoryIcon, CATEGORY_ICON_OPTIONS } from '@/lib/categoryIcons';
import { useExitAnimation } from '@/lib/useExitAnimation';
import { CustomDatePicker, normalizeDateString } from './CustomDatePicker';

interface Account {
  id: string;
  name: string;
  balance: number;
  type?: string;
}

interface Category {
  id: string;
  name: string;
  type?: string;
  icon?: string | null;
  pillar?: BudgetPillar | null;
}

interface SavingsGoal {
  id: string;
  name: string;
  target_amount: number;
  current_amount: number;
}

interface Transaction {
  id: string;
  user_id?: string;
  account_id: string;
  category_id?: string | null;
  type: 'expense' | 'income' | 'transfer';
  amount: number;
  date: string;
  note?: string | null;
  to_account_id?: string | null;
}

type BatchTransactionType = 'expense' | 'income';

interface BatchTransactionRow {
  id: string;
  date: string;
  type: BatchTransactionType;
  account_id: string;
  category_id: string;
  amount: string;
  note: string;
}

interface TransactionsSectionProps {
  userId: string;
  accounts: Account[];
  categories: Category[];
  savingsGoals: SavingsGoal[];
  transactions: Transaction[];
  addToast: (type: 'success' | 'error', text: string) => void;
  onRefreshData: () => Promise<void>;
  pageVisible: boolean;
  externalTransactionRequest?:
    | {
        mode: 'add';
        defaultAccountId?: string;
        type?: TransactionType;
        defaultDate?: string;
      }
    | { mode: 'edit'; transaction: Transaction }
    | null;
  onConsumeExternalTransactionRequest?: () => void;
  onModalOpenChange?: (isOpen: boolean) => void;
}

const PILLAR_LABELS: Record<BudgetPillar, string> = {
  needs: 'Kebutuhan',
  wants: 'Keinginan',
  savings: 'Tabungan',
};

const formatThousands = (val: string): string => {
  const digits = val.replace(/\D/g, '');
  if (!digits) return '';
  return Number(digits).toLocaleString('id-ID');
};

const toLocalDateInput = (dateObj: Date): string => {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const createBatchRow = (
  date: string,
  type: BatchTransactionType,
  accountId: string
): BatchTransactionRow => ({
  id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
  date,
  type,
  account_id: accountId,
  category_id: '',
  amount: '',
  note: '',
});

const getAmountValue = (amount: string): number =>
  Number(amount.replace(/\D/g, '')) || 0;

const isValidDateValue = (value: string): boolean => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
};

function getSavingsGoalIdForTransaction(
  transaction: Transaction,
  savingsGoals: SavingsGoal[]
): string | null {
  const referencedGoalId = getSavingsGoalIdFromNote(transaction.note);
  if (referencedGoalId) return referencedGoalId;

  const note = transaction.note?.trim() ?? '';
  const namedGoal = /^(?:setoran\s+)?tabungan:\s*(.+?)(?:\s+-\s+|$)/i.exec(note)?.[1]?.trim();
  if (namedGoal) {
    return (
      savingsGoals.find(
        (goal) => goal.name.toLocaleLowerCase('id-ID') === namedGoal.toLocaleLowerCase('id-ID')
      )?.id ?? null
    );
  }

  if (transaction.type === 'transfer') {
    const normalizedNote = note.toLocaleLowerCase('id-ID');
    return (
      savingsGoals.find((goal) =>
        normalizedNote.includes(goal.name.toLocaleLowerCase('id-ID'))
      )?.id ?? null
    );
  }
  return null;
}

function isSavingsGoalDeposit(
  transaction: Transaction,
  savingsGoals: SavingsGoal[]
): boolean {
  return (
    isSavingsGoalTransaction(transaction) ||
    (transaction.type === 'transfer' &&
      getSavingsGoalIdForTransaction(transaction, savingsGoals) !== null)
  );
}

export default function TransactionsSection({
  userId,
  accounts,
  categories,
  savingsGoals,
  transactions,
  addToast,
  onRefreshData,
  pageVisible,
  externalTransactionRequest,
  onConsumeExternalTransactionRequest,
  onModalOpenChange,
}: TransactionsSectionProps) {
  const [defaultFilterRange] = useState(() => {
    const today = new Date();
    const thirtyDaysAgo = new Date(today);
    thirtyDaysAgo.setDate(today.getDate() - 30);
    return {
      startDate: toLocalDateInput(thirtyDaysAgo),
      endDate: toLocalDateInput(today),
    };
  });

  // Filter states
  const [startDate, setStartDate] = useState<string>(defaultFilterRange.startDate);
  const [endDate, setEndDate] = useState<string>(defaultFilterRange.endDate);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<Transaction['type'] | 'all'>('all');
  const [accountFilter, setAccountFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [selectedTxId, setSelectedTxId] = useState<string | null>(null);

  // Modal & Form states
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const finishCloseTransactionModal = useCallback(() => {
    setIsModalOpen(false);
    onModalOpenChange?.(false);
  }, [onModalOpenChange]);
  const {
    isExiting: isModalClosing,
    close: closeTransactionModal,
    cancel: cancelTransactionModalClose,
  } = useExitAnimation(finishCloseTransactionModal);
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const [activeTab, setActiveTab] = useState<'expense' | 'income' | 'savings' | 'transfer'>('expense');
  const [formAmount, setFormAmount] = useState<string>('');
  const [formDate, setFormDate] = useState<string>(() =>
    normalizeDateString(new Date(), 'date')
  );
  const [formAccountId, setFormAccountId] = useState<string>(() => accounts[0]?.id ?? '');
  const [formToAccountId, setFormToAccountId] = useState<string>('');
  const [formCategoryId, setFormCategoryId] = useState<string>('');
  const [formSavingsGoalId, setFormSavingsGoalId] = useState<string>('');
  const [formNotes, setFormNotes] = useState<string>('');
  const [formAdminFee, setFormAdminFee] = useState<string>('');
  const [adminFee, setAdminFee] = useState<string>('');
  const [formError, setFormError] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Category quick-manager states
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState<boolean>(false);
  const [newCategoryName, setNewCategoryName] = useState<string>('');
  const [newCategoryIcon, setNewCategoryIcon] = useState<string>('tag');
  const [newCategoryPillar, setNewCategoryPillar] = useState<BudgetPillar>('needs');
  const [localCategories, setLocalCategories] = useState<Category[]>(categories);

  // Confirm state
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    onConfirm: () => Promise<void> | void;
  } | null>(null);

  const [isBatchModalOpen, setIsBatchModalOpen] = useState(false);
  const [batchMode, setBatchMode] = useState<'table' | 'paste'>('table');
  const [batchDefaultDate, setBatchDefaultDate] = useState(() =>
    toLocalDateInput(new Date())
  );
  const [batchDefaultAccountId, setBatchDefaultAccountId] = useState(
    () => accounts[0]?.id || ''
  );
  const [batchDefaultType, setBatchDefaultType] =
    useState<BatchTransactionType>('expense');
  const [batchRows, setBatchRows] = useState<BatchTransactionRow[]>(() =>
    Array.from({ length: 5 }, () =>
      createBatchRow(toLocalDateInput(new Date()), 'expense', accounts[0]?.id || '')
    )
  );
  const [batchPasteText, setBatchPasteText] = useState('');
  const [batchValidationAttempted, setBatchValidationAttempted] = useState(false);
  const [batchError, setBatchError] = useState('');
  const [isSavingBatch, setIsSavingBatch] = useState(false);

  const [previousCategories, setPreviousCategories] = useState(categories);
  if (categories !== previousCategories) {
    setPreviousCategories(categories);
    setLocalCategories(categories);
  }

  const openNewModal = useCallback((
    defaultAccountId?: string,
    type: TransactionType = 'expense',
    defaultDate?: string
  ) => {
    cancelTransactionModalClose();
    setEditingTransaction(null);
    setActiveTab(type === 'transfer' ? 'transfer' : type);
    setFormAmount('');
    setFormDate(normalizeDateString(defaultDate, 'date'));
    setFormAccountId(defaultAccountId || accounts[0]?.id || '');
    setFormToAccountId(
      defaultAccountId
        ? accounts.find((account) => account.id !== defaultAccountId)?.id || ''
        : accounts[1]?.id || ''
    );
    setFormCategoryId('');
    setFormSavingsGoalId(savingsGoals[0]?.id || '');
    setFormNotes(type === 'transfer' ? 'Pindah Pos' : '');
    setFormAdminFee('');
    setAdminFee('');
    setFormError('');
    setIsModalOpen(true);
    onModalOpenChange?.(true);
  }, [accounts, cancelTransactionModalClose, onModalOpenChange, savingsGoals]);

  const openEditModal = useCallback((tx: Transaction) => {
    cancelTransactionModalClose();
    setEditingTransaction(tx);
    const linkedSavingsGoalId = getSavingsGoalIdForTransaction(tx, savingsGoals);
    if (isSavingsGoalDeposit(tx, savingsGoals)) setActiveTab('savings');
    else if (isTransferTransaction(tx)) setActiveTab('transfer');
    else if (tx.type === 'expense') setActiveTab('expense');
    else if (tx.type === 'income') setActiveTab('income');
    else setActiveTab('transfer');

    setFormAmount(tx.amount.toLocaleString('id-ID'));
    setFormDate(normalizeDateString(tx.date, 'date'));
    setFormAccountId(tx.account_id);
    setFormToAccountId(tx.to_account_id || '');
    setFormCategoryId(tx.category_id || '');
    setFormSavingsGoalId(linkedSavingsGoalId ?? '');
    setFormNotes(getSavingsGoalDisplayNote(tx.note));
    setFormAdminFee('');
    setAdminFee('');
    setFormError('');
    setIsModalOpen(true);
    onModalOpenChange?.(true);
  }, [cancelTransactionModalClose, onModalOpenChange, savingsGoals]);

  useEffect(() => {
    if (!externalTransactionRequest) return;

    const timer = window.setTimeout(() => {
      if (externalTransactionRequest.mode === 'edit') {
        openEditModal(externalTransactionRequest.transaction);
      } else {
        openNewModal(
          externalTransactionRequest.defaultAccountId,
          externalTransactionRequest.type,
          externalTransactionRequest.defaultDate
        );
      }
      onConsumeExternalTransactionRequest?.();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [externalTransactionRequest, onConsumeExternalTransactionRequest, openEditModal, openNewModal]);

  const handleQuickAddAmount = (addition: number) => {
    const current = Number(formAmount.replace(/\D/g, '')) || 0;
    setFormAmount((current + addition).toLocaleString('id-ID'));
  };

  const adjustSavingsGoalAmount = async (
    goalId: string,
    amountDelta: number
  ): Promise<number | null> => {
    if (amountDelta === 0) return 0;

    const { data: goal, error: readError } = await supabase
      .from('savings_goals')
      .select('current_amount')
      .eq('id', goalId)
      .eq('user_id', userId)
      .maybeSingle();
    if (readError) throw readError;
    if (!goal) return null;

    const currentAmount = Number(goal.current_amount ?? 0);
    const nextAmount = Math.max(0, currentAmount + amountDelta);
    const appliedDelta = nextAmount - currentAmount;
    const { data: updatedGoal, error: updateError } = await supabase
      .from('savings_goals')
      .update({ current_amount: nextAmount })
      .eq('id', goalId)
      .eq('user_id', userId)
      .select('id')
      .maybeSingle();
    if (updateError) throw updateError;
    if (!updatedGoal) return null;
    return appliedDelta;
  };

  const handleSaveTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const rawAmount = Number(formAmount.replace(/\D/g, ''));
    if (!rawAmount || rawAmount <= 0) {
      setFormError('Nominal transaksi harus lebih besar dari Rp 0.');
      return;
    }

    if (!formAccountId) {
      setFormError('Dompet wajib dipilih.');
      return;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(formDate)) {
      setFormError('Tanggal transaksi tidak valid.');
      return;
    }

    let finalAmount = rawAmount;
    let finalNotes = formNotes.trim();
    const expenseAdminFeeVal = Number(formAdminFee.replace(/\D/g, '')) || 0;
    const transferAdminFeeVal = Number(adminFee.replace(/\D/g, '')) || 0;
    if (!Number.isSafeInteger(transferAdminFeeVal)) {
      setFormError('Biaya admin transfer harus berupa nominal yang valid.');
      return;
    }
    const adminFeeExpenseCategory =
      localCategories.find(
        (category) =>
          category.type === 'expense' &&
          category.name.toLocaleLowerCase('id-ID').includes('tagihan')
      ) ??
      localCategories.find(
        (category) => category.type === 'expense' && category.pillar === 'needs'
      ) ??
      localCategories.find((category) => category.type === 'expense');

    let txType: 'expense' | 'income' | 'transfer' = 'expense';
    let toAccId: string | null = null;
    let catId: string | null = null;

    if (activeTab === 'expense') {
      txType = 'expense';
      if (!formCategoryId) {
        setFormError('Pilih kategori penggunaan terlebih dahulu (wajib diisi).');
        return;
      }
      catId = formCategoryId;
      if (expenseAdminFeeVal > 0) {
        finalAmount += expenseAdminFeeVal;
        finalNotes = finalNotes
          ? `${finalNotes} (Termasuk biaya admin ${formatRupiah(expenseAdminFeeVal)})`
          : `Biaya admin ${formatRupiah(expenseAdminFeeVal)}`;
      }
    } else if (activeTab === 'income') {
      txType = 'income';
      if (!formCategoryId) {
        setFormError('Pilih kategori sumber pemasukan terlebih dahulu.');
        return;
      }
      catId = formCategoryId;
    } else if (activeTab === 'savings') {
      txType = 'expense';
      if (!formSavingsGoalId) {
        setFormError('Pilih target tabungan terlebih dahulu.');
        return;
      }
      const targetGoal = savingsGoals.find((g) => g.id === formSavingsGoalId);
      if (!targetGoal) {
        setFormError('Target tabungan yang dipilih tidak ditemukan.');
        return;
      }
      finalNotes = addSavingsGoalReference(
        finalNotes || `Setoran Tabungan: ${targetGoal.name}`,
        targetGoal.id
      );
    } else if (activeTab === 'transfer') {
      txType = 'transfer';
      if (!formToAccountId) {
        setFormError('Dompet tujuan wajib dipilih.');
        return;
      }
      if (formAccountId === formToAccountId) {
        setFormError('Dompet asal dan dompet tujuan tidak boleh sama.');
        return;
      }
      toAccId = formToAccountId;
      finalNotes = finalNotes || 'Pindah Pos';
      if (transferAdminFeeVal > 0 && !adminFeeExpenseCategory) {
        setFormError('Tambahkan kategori pengeluaran untuk mencatat biaya admin transfer.');
        return;
      }
    }

    const previousSavingsGoalId =
      editingTransaction && isSavingsGoalDeposit(editingTransaction, savingsGoals)
        ? getSavingsGoalIdForTransaction(editingTransaction, savingsGoals)
        : null;
    const nextSavingsGoalId = activeTab === 'savings' ? formSavingsGoalId : null;
    if (
      activeTab !== 'savings' &&
      editingTransaction &&
      isSavingsGoalDeposit(editingTransaction, savingsGoals)
    ) {
      finalNotes = finalNotes
        .replace(/\s*\[savings_goal:[^\]]+\]/gi, '')
        .replace(/^(?:setoran\s+)?tabungan:\s*.+?(?:\s+-\s+|$)/i, '')
        .trim();
    }

    setIsSubmitting(true);
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      const userId = authData.user?.id;
      if (!userId) throw new Error('Sesi pengguna tidak ditemukan. Silakan masuk kembali.');

      const payload = {
        user_id: userId,
        account_id: formAccountId,
        category_id: catId,
        type: txType,
        amount: finalAmount,
        date: formDate,
        note: finalNotes || null,
        to_account_id: toAccId,
      };

      const sourceAccount = accounts.find((account) => account.id === formAccountId);
      const destinationAccount = accounts.find((account) => account.id === toAccId);
      const adminFeePayload =
        activeTab === 'transfer' &&
        !editingTransaction &&
        transferAdminFeeVal > 0 &&
        adminFeeExpenseCategory
          ? {
              ...payload,
              category_id: adminFeeExpenseCategory.id,
              type: 'expense',
              amount: transferAdminFeeVal,
              note: `Biaya Admin Transfer (${sourceAccount?.name ?? 'Dompet'} → ${
                destinationAccount?.name ?? 'Dompet'
              })`,
              to_account_id: null,
            }
          : null;

      const goalAdjustments: { goalId: string; delta: number }[] = [];
      if (previousSavingsGoalId && previousSavingsGoalId === nextSavingsGoalId) {
        goalAdjustments.push({
          goalId: previousSavingsGoalId,
          delta: finalAmount - Number(editingTransaction?.amount ?? 0),
        });
      } else {
        if (previousSavingsGoalId) {
          goalAdjustments.push({
            goalId: previousSavingsGoalId,
            delta: -Number(editingTransaction?.amount ?? 0),
          });
        }
        if (nextSavingsGoalId) {
          goalAdjustments.push({ goalId: nextSavingsGoalId, delta: finalAmount });
        }
      }

      const appliedGoalAdjustments: { goalId: string; delta: number }[] = [];
      let previousGoalWasMissing = Boolean(
        editingTransaction &&
          isSavingsGoalDeposit(editingTransaction, savingsGoals) &&
          !previousSavingsGoalId
      );
      try {
        for (const adjustment of goalAdjustments) {
          const appliedDelta = await adjustSavingsGoalAmount(
            adjustment.goalId,
            adjustment.delta
          );
          if (appliedDelta === null) {
            if (adjustment.goalId === nextSavingsGoalId) {
              throw new Error('Target tabungan yang dipilih sudah tidak tersedia.');
            }
            previousGoalWasMissing = true;
            continue;
          }
          if (appliedDelta !== 0) {
            appliedGoalAdjustments.push({
              goalId: adjustment.goalId,
              delta: appliedDelta,
            });
          }
        }

        if (editingTransaction) {
          const { error } = await supabase
            .from('transactions')
            .update(payload)
            .eq('id', editingTransaction.id)
            .eq('user_id', userId);
          if (error) throw error;
        } else {
          const { error } = await supabase
            .from('transactions')
            .insert(adminFeePayload ? [payload, adminFeePayload] : [payload]);
          if (error) throw error;
        }
      } catch (error: unknown) {
        const rollbackErrors: string[] = [];
        for (const adjustment of appliedGoalAdjustments.reverse()) {
          try {
            const restoredDelta = await adjustSavingsGoalAmount(
              adjustment.goalId,
              -adjustment.delta
            );
            if (restoredDelta === null) {
              rollbackErrors.push(`Target ${adjustment.goalId} tidak ditemukan.`);
            }
          } catch (rollbackError: unknown) {
            rollbackErrors.push(getErrorMessage(rollbackError));
          }
        }
        if (rollbackErrors.length > 0) {
          throw new Error(
            `${getErrorMessage(error)} Gagal memulihkan saldo target tabungan: ${rollbackErrors.join('; ')}`
          );
        }
        throw error;
      }

      await onRefreshData();
      if (previousGoalWasMissing) {
        addToast(
          'error',
          'Transaksi tersimpan, tetapi target tabungan sebelumnya tidak ditemukan sehingga saldonya tidak dapat disesuaikan.'
        );
      }
      setAdminFee('');
      closeTransactionModal();
    } catch (err: unknown) {
      const message =
        typeof err === 'object' &&
        err !== null &&
        'message' in err &&
        typeof err.message === 'string'
          ? err.message
          : 'Terjadi kesalahan saat menyimpan transaksi.';
      setFormError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteTransaction = async (tx: Transaction) => {
    const isSavingsDeposit = isSavingsGoalDeposit(tx, savingsGoals);
    const savingsGoalId = isSavingsDeposit
      ? getSavingsGoalIdForTransaction(tx, savingsGoals)
      : null;
    setConfirmState({
      title: 'Hapus Transaksi',
      message: isSavingsDeposit
        ? savingsGoalId
          ? 'Hapus setoran ini? Saldo dompet dan saldo target tabungan akan disesuaikan kembali.'
          : 'Hapus setoran ini? Setoran tidak terhubung ke target tabungan aktif, jadi saldo target tidak dapat disesuaikan.'
        : 'Hapus transaksi ini? Saldo dompet akan otomatis disesuaikan kembali.',
      onConfirm: async () => {
        let appliedGoalDelta: number | null = savingsGoalId ? 0 : null;
        try {
          if (savingsGoalId) {
            appliedGoalDelta = await adjustSavingsGoalAmount(
              savingsGoalId,
              -Number(tx.amount)
            );
          }

          const { data: deletedTransaction, error } = await supabase
            .from('transactions')
            .delete()
            .eq('id', tx.id)
            .eq('user_id', userId)
            .select('id')
            .maybeSingle();

          if (error) throw error;
          if (!deletedTransaction) {
            throw new Error('Transaksi tidak ditemukan atau sudah dihapus.');
          }
        } catch (err: unknown) {
          if (appliedGoalDelta !== null && appliedGoalDelta !== 0 && savingsGoalId) {
            try {
              const restoredDelta = await adjustSavingsGoalAmount(
                savingsGoalId,
                -appliedGoalDelta
              );
              if (restoredDelta === null) {
                throw new Error('Target tabungan tidak ditemukan.');
              }
            } catch (rollbackError: unknown) {
              addToast(
                'error',
                `Gagal menghapus transaksi: ${getErrorMessage(err)} Saldo target gagal dipulihkan: ${getErrorMessage(rollbackError)}`
              );
              return;
            }
          }
          addToast('error', `Gagal menghapus transaksi: ${getErrorMessage(err)}`);
          return;
        }

        await onRefreshData();
        if (isSavingsDeposit && appliedGoalDelta === null) {
          addToast(
            'error',
            'Transaksi dihapus, tetapi target tabungan terkait tidak ditemukan sehingga saldonya tidak dapat disesuaikan.'
          );
        } else {
          addToast('success', 'Transaksi berhasil dihapus.');
        }
      },
    });
  };

  const handleAddCategory = async () => {
    if (!newCategoryName.trim()) return;
    try {
      const catPayload: {
        name: string;
        type: 'income' | 'expense';
        icon: string;
        pillar: BudgetPillar;
        user_id?: string;
      } = {
        name: newCategoryName.trim(),
        type: activeTab === 'income' ? 'income' : 'expense',
        icon: newCategoryIcon,
        pillar: activeTab === 'income' ? 'needs' : newCategoryPillar,
      };
      if (userId) catPayload.user_id = userId;

      const { data, error } = await supabase
        .from('categories')
        .insert([catPayload])
        .select();

      if (error) throw error;

      if (data && data[0]) {
        setLocalCategories((prev) => [...prev, data[0]]);
        setFormCategoryId(data[0].id);
      }
      setNewCategoryName('');
      setNewCategoryIcon('tag');
      setNewCategoryPillar('needs');
      await onRefreshData();
      addToast('success', 'Kategori berhasil ditambahkan.');
    } catch (err: unknown) {
      addToast('error', `Gagal menambah kategori: ${getErrorMessage(err)}`);
    }
  };

  const handleDeleteCategory = async (categoryId: string) => {
    setConfirmState({
      title: 'Hapus Kategori',
      message: 'Hapus kategori ini?',
      onConfirm: async () => {
        try {
          const { error } = await supabase
            .from('categories')
            .delete()
            .eq('id', categoryId);

          if (error) throw error;

          setLocalCategories((prev) => prev.filter((c) => c.id !== categoryId));
          if (formCategoryId === categoryId) setFormCategoryId('');
          await onRefreshData();
          addToast('success', 'Kategori berhasil dihapus.');
        } catch (err: unknown) {
          addToast(
            'error',
            `Kategori tidak dapat dihapus karena masih digunakan pada transaksi: ${getErrorMessage(err)}`
          );
        }
      },
    });
  };

  // Filtered & Grouped transactions
  const filteredTransactions = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase('id-ID');
    return transactions.filter((tx) => {
      const transactionDate = tx.date.slice(0, 10);
      if (startDate && transactionDate < startDate) return false;
      if (endDate && transactionDate > endDate) return false;
      if (typeFilter !== 'all' && tx.type !== typeFilter) return false;
      if (
        accountFilter !== 'all' &&
        tx.account_id !== accountFilter &&
        tx.to_account_id !== accountFilter
      ) {
        return false;
      }
      if (
        categoryFilter !== 'all' &&
        (categoryFilter === '__uncategorized__'
          ? Boolean(tx.category_id)
          : tx.category_id !== categoryFilter)
      ) {
        return false;
      }
      if (!query) return true;

      const acc = accounts.find((a) => a.id === tx.account_id)?.name.toLowerCase() || '';
      const toAcc = accounts.find((a) => a.id === tx.to_account_id)?.name.toLowerCase() || '';
      const cat = localCategories.find((c) => c.id === tx.category_id)?.name.toLowerCase() || '';
      const note = getSavingsGoalDisplayNote(tx.note).toLowerCase();
      return (
        acc.includes(query) ||
        toAcc.includes(query) ||
        cat.includes(query) ||
        note.includes(query)
      );
    });
  }, [
    transactions,
    startDate,
    endDate,
    searchQuery,
    typeFilter,
    accountFilter,
    categoryFilter,
    accounts,
    localCategories,
  ]);

  const groupedTransactions = useMemo(() => {
    const groups: Record<string, Transaction[]> = {};
    filteredTransactions.forEach((tx) => {
      const dateKey = tx.date.slice(0, 10);
      if (!groups[dateKey]) groups[dateKey] = [];
      groups[dateKey].push(tx);
    });
    return groups;
  }, [filteredTransactions]);

  const sortedDateKeys = useMemo(() => {
    return Object.keys(groupedTransactions).sort((a, b) => b.localeCompare(a));
  }, [groupedTransactions]);

  const getDateLabel = (dateKey: string): string => {
    const now = new Date();
    const todayKey = toLocalDateInput(now);
    const yesterday = new Date();
    yesterday.setDate(now.getDate() - 1);
    const yesterdayKey = toLocalDateInput(yesterday);

    if (dateKey === todayKey) return 'HARI INI';
    if (dateKey === yesterdayKey) return 'KEMARIN';

    const [y, m, d] = dateKey.split('-').map(Number);
    const dateObj = new Date(y, (m || 1) - 1, d || 1);
    return dateObj
      .toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })
      .toUpperCase();
  };

  const getGroupTotal = (txs: Transaction[]): number => {
    return txs.reduce((sum, tx) => {
      if (isTransferTransaction(tx)) return sum;
      if (tx.type === 'income') return sum + Number(tx.amount);
      if (tx.type === 'expense') return sum - Number(tx.amount);
      return sum;
    }, 0);
  };

  const handleCollapseAll = () => {
    const next: Record<string, boolean> = {};
    sortedDateKeys.forEach((k) => {
      next[k] = true;
    });
    setCollapsedGroups(next);
  };

  const handleExpandAll = () => {
    setCollapsedGroups({});
  };

  const handleResetFilters = () => {
    setStartDate(defaultFilterRange.startDate);
    setEndDate(defaultFilterRange.endDate);
    setSearchQuery('');
    setTypeFilter('all');
    setAccountFilter('all');
    setCategoryFilter('all');
  };

  const handleExportFilteredTransactions = () => {
    if (filteredTransactions.length === 0) {
      addToast('error', 'Tidak ada transaksi yang sesuai filter untuk diekspor.');
      return;
    }

    try {
      exportTransactionsToCsv(
        filteredTransactions,
        accounts,
        localCategories,
        `filter-${startDate || 'awal'}-${endDate || 'akhir'}`
      );
      addToast('success', `${filteredTransactions.length} transaksi berhasil diekspor.`);
    } catch (error: unknown) {
      addToast('error', `Gagal mengekspor transaksi: ${getErrorMessage(error)}`);
    }
  };

  const openBatchModal = () => {
    const date = toLocalDateInput(new Date());
    const accountId = accounts[0]?.id || '';
    setBatchMode('table');
    setBatchDefaultDate(date);
    setBatchDefaultAccountId(accountId);
    setBatchDefaultType('expense');
    setBatchRows(Array.from({ length: 5 }, () => createBatchRow(date, 'expense', accountId)));
    setBatchPasteText('');
    setBatchValidationAttempted(false);
    setBatchError('');
    setIsBatchModalOpen(true);
  };

  const getCategoriesForType = (type: BatchTransactionType) =>
    localCategories.filter((category) => !category.type || category.type === type);

  const getBatchRowErrors = (row: BatchTransactionRow): string[] => {
    if (!row.amount.trim() && !row.note.trim()) return [];
    const errors: string[] = [];
    if (getAmountValue(row.amount) <= 0) errors.push('Nominal harus lebih dari Rp 0');
    if (!row.account_id) errors.push('Pilih dompet');
    if (!row.category_id) errors.push('Pilih kategori');
    if (!isValidDateValue(row.date)) errors.push('Tanggal tidak valid');
    return errors;
  };

  const batchReadyRows = batchRows.filter(
    (row) => row.amount.trim() || row.note.trim()
  ).filter((row) => getBatchRowErrors(row).length === 0);
  const batchIncomeTotal = batchReadyRows
    .filter((row) => row.type === 'income')
    .reduce((sum, row) => sum + getAmountValue(row.amount), 0);
  const batchExpenseTotal = batchReadyRows
    .filter((row) => row.type === 'expense')
    .reduce((sum, row) => sum + getAmountValue(row.amount), 0);

  const updateBatchRow = (
    rowId: string,
    updates: Partial<Omit<BatchTransactionRow, 'id'>>
  ) => {
    setBatchRows((currentRows) =>
      currentRows.map((row) => (row.id === rowId ? { ...row, ...updates } : row))
    );
    setBatchError('');
  };

  const applyBatchDefaults = () => {
    const availableCategories = getCategoriesForType(batchDefaultType);
    setBatchRows((currentRows) =>
      currentRows.map((row) => ({
        ...row,
        date: batchDefaultDate,
        type: batchDefaultType,
        account_id: batchDefaultAccountId,
        category_id: availableCategories.some((category) => category.id === row.category_id)
          ? row.category_id
          : '',
      }))
    );
    setBatchValidationAttempted(false);
    setBatchError('');
  };

  const resolveBatchCategory = (
    categoryHint: string,
    note: string,
    type: BatchTransactionType
  ): string => {
    const eligible = getCategoriesForType(type);
    const normalize = (value: string) => value.trim().toLocaleLowerCase('id-ID');
    const normalizedHint = normalize(categoryHint);
    if (normalizedHint) {
      const directMatch = eligible.find((category) => {
        const categoryName = normalize(category.name);
        return (
          categoryName === normalizedHint ||
          normalizedHint.includes(categoryName) ||
          categoryName.includes(normalizedHint)
        );
      });
      if (directMatch) return directMatch.id;
    }

    const normalizedNote = normalize(`${note} ${categoryHint}`);
    const keywordRules = [
      {
        words: ['sarapan', 'makan', 'makanan', 'kopi', 'restoran'],
        categories: ['makan', 'konsumsi', 'restoran', 'food'],
      },
      {
        words: ['bensin', 'bbm', 'transport', 'ojek', 'parkir', 'tol', 'motor'],
        categories: ['transport', 'kendaraan', 'bensin', 'bbm'],
      },
      {
        words: ['listrik', 'air', 'wifi', 'internet', 'tagihan'],
        categories: ['tagihan', 'utilitas', 'listrik', 'internet'],
      },
      {
        words: ['gaji', 'bonus', 'pendapatan', 'salary'],
        categories: ['gaji', 'bonus', 'pendapatan', 'pekerjaan'],
      },
    ];

    for (const rule of keywordRules) {
      if (rule.words.some((word) => normalizedNote.includes(word))) {
        const matched = eligible.find((category) =>
          rule.categories.some((keyword) => normalize(category.name).includes(keyword))
        );
        if (matched) return matched.id;
      }
    }
    return '';
  };

  const handleProcessBatchPaste = () => {
    const lines = batchPasteText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (lines.length === 0) {
      setBatchError('Tempel minimal satu baris transaksi terlebih dahulu.');
      return;
    }

    const parsedRows = lines.map((line) => {
      const parts = line.split('|').map((part) => part.trim());
      let date = batchDefaultDate;
      let amount = '';
      let note = '';
      let categoryHint = '';

      if (/^\d{4}-\d{2}-\d{2}$/.test(parts[0])) {
        date = parts[0];
        note = parts[1] || '';
        amount = (parts[2] || '').replace(/\D/g, '');
        categoryHint = parts.slice(3).join(' | ');
      } else {
        let amountPartIndex = -1;
        let amountMatch: RegExpMatchArray | null = null;
        for (let index = parts.length - 1; index >= 0; index -= 1) {
          const match = /(?:Rp\s*)?([\d][\d.,]*)\s*$/i.exec(parts[index]);
          if (match) {
            amountPartIndex = index;
            amountMatch = match;
            break;
          }
        }

        if (amountPartIndex >= 0 && amountMatch) {
          amount = amountMatch[1].replace(/\D/g, '');
          const beforeAmount = parts.slice(0, amountPartIndex);
          const noteBeforeAmount = parts[amountPartIndex]
            .slice(0, amountMatch.index)
            .trim();
          note = [...beforeAmount, noteBeforeAmount].filter(Boolean).join(' | ');
          categoryHint = parts.slice(amountPartIndex + 1).join(' | ');
        } else {
          note = line;
        }
      }

      return {
        ...createBatchRow(date, batchDefaultType, batchDefaultAccountId),
        category_id: resolveBatchCategory(categoryHint, note, batchDefaultType),
        amount,
        note,
      };
    });

    setBatchRows(parsedRows);
    setBatchValidationAttempted(false);
    setBatchError('');
    setBatchMode('table');
  };

  const handleSaveBatch = async () => {
    const nonEmptyRows = batchRows.filter((row) => row.amount.trim() || row.note.trim());
    setBatchValidationAttempted(true);
    if (nonEmptyRows.length === 0) {
      setBatchError('Isi nominal dan detail minimal satu transaksi.');
      return;
    }

    const invalidRows = nonEmptyRows.filter((row) => getBatchRowErrors(row).length > 0);
    if (invalidRows.length > 0) {
      setBatchError(`Periksa ${invalidRows.length} baris yang ditandai sebelum menyimpan.`);
      return;
    }

    setIsSavingBatch(true);
    setBatchError('');
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      const userId = authData.user?.id;
      if (!userId) throw new Error('Sesi pengguna tidak ditemukan. Silakan masuk kembali.');

      const payloadRows = nonEmptyRows.map((row) => ({
        user_id: userId,
        account_id: row.account_id,
        category_id: row.category_id,
        type: row.type,
        amount: getAmountValue(row.amount),
        date: row.date,
        note: row.note.trim() || (row.type === 'income' ? 'Pemasukan' : 'Pengeluaran'),
        to_account_id: null,
      }));

      const { error } = await supabase.from('transactions').insert(payloadRows);
      if (error) throw error;

      await onRefreshData();
      setIsBatchModalOpen(false);
      addToast('success', `Berhasil menyimpan ${payloadRows.length} transaksi sekaligus!`);
    } catch (error: unknown) {
      const message =
        typeof error === 'object' && error !== null && 'message' in error &&
        typeof error.message === 'string'
          ? error.message
          : 'Terjadi kesalahan saat menyimpan transaksi.';
      setBatchError(message);
    } finally {
      setIsSavingBatch(false);
    }
  };

  const visibleCategories = useMemo(() => {
    const targetType = activeTab === 'income' ? 'income' : 'expense';
    const filtered = localCategories.filter((c) => !c.type || c.type === targetType);
    return filtered;
  }, [localCategories, activeTab]);

  const rawNumericAmount = Number(formAmount.replace(/\D/g, '')) || 0;
  const rawNumericAdmin = Number(formAdminFee.replace(/\D/g, '')) || 0;
  const rawNumericTransferAdmin = Number(adminFee.replace(/\D/g, '')) || 0;
  const isCategoryRequired = activeTab === 'expense' || activeTab === 'income';
  const isSubmitDisabled = isSubmitting || (isCategoryRequired && !formCategoryId);

  return (
    <>
    <div className={pageVisible ? 'space-y-6' : 'hidden'}>
      {/* Header */}
      <div className="flex items-center justify-between gap-3 sm:gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-slate-100">Transaksi</h1>
          <p className="text-sm text-slate-400 mt-0.5">Uangmu lari ke mana aja?</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => openNewModal()}
            className="hidden md:inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 font-semibold text-white shadow-sm transition-all hover:bg-emerald-700"
          >
            <Plus className="h-5 w-5" />
            <span>Transaksi Baru</span>
          </button>
          <button
            type="button"
            onClick={openBatchModal}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-slate-800 px-2.5 py-2 text-xs font-medium text-slate-100 transition hover:bg-slate-700 md:gap-2 md:px-4 md:py-2.5 md:text-sm"
          >
            <ListPlus className="h-4 w-4" />
            <span>Input Massal</span>
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-white/[0.08] bg-slate-800/60 p-3 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)] lg:flex-row lg:items-center">
        <div className="grid min-w-0 grid-cols-[1fr_auto_1fr] items-center gap-1.5 rounded-xl border border-white/[0.06] bg-slate-950/50 px-3 py-2 text-sm focus-within:border-emerald-500/40 md:flex md:flex-wrap md:items-center md:gap-2">
          <span className="hidden font-medium text-slate-400 md:inline">Filter</span>
          <CustomDatePicker
            mode="date"
            value={startDate}
            onChange={setStartDate}
            className="w-full min-w-0 justify-between gap-1 rounded-lg px-1 py-1 text-[11px] md:w-[132px]"
          />
          <span className="whitespace-nowrap text-xs text-slate-400 md:text-sm">s/d</span>
          <CustomDatePicker
            mode="date"
            value={endDate}
            onChange={setEndDate}
            className="w-full min-w-0 justify-between gap-1 rounded-lg px-1 py-1 text-[11px] md:w-[132px]"
          />
        </div>

        <div className="hidden h-6 w-px bg-white/[0.08] lg:block" />

        <div className="relative min-w-[200px] flex-1 rounded-xl border border-white/[0.06] bg-slate-950/50 focus-within:border-emerald-500/40">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari data..."
            className="w-full rounded-xl bg-transparent py-2 pl-9 pr-4 text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
        </div>

        <div className="hidden h-6 w-px bg-white/[0.08] lg:block" />

        <div className="grid grid-cols-3 items-center gap-1.5 md:flex md:flex-wrap md:items-center md:gap-2 lg:ml-auto">
          <button
            onClick={handleResetFilters}
            className="inline-flex w-full items-center justify-center gap-1 rounded-xl border border-rose-500/20 bg-rose-500/10 px-1.5 py-2 text-xs font-medium text-rose-400 transition-colors hover:bg-rose-500/15 cursor-pointer md:w-auto md:justify-start md:gap-1.5 md:px-3.5 md:text-sm"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
          <button
            onClick={handleCollapseAll}
            className="w-full rounded-xl border border-white/[0.06] bg-slate-900/50 px-1.5 py-2 text-xs font-semibold text-slate-300 transition-colors hover:bg-white/[0.05] cursor-pointer md:w-auto md:px-3.5"
          >
            Tutup Semua
          </button>
          <button
            onClick={handleExpandAll}
            className="w-full rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-1.5 py-2 text-xs font-semibold text-emerald-400 transition-colors hover:bg-emerald-500/15 cursor-pointer md:w-auto md:px-3.5"
          >
            Buka Semua
          </button>
        </div>
      </div>

      <div className="grid gap-3 rounded-2xl border border-white/[0.08] bg-slate-800/60 p-3 sm:grid-cols-2 xl:grid-cols-4">
        <label className="space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Tipe transaksi
          </span>
          <select
            value={typeFilter}
            onChange={(event) => {
              const nextType = event.target.value;
              if (
                nextType === 'all' ||
                nextType === 'income' ||
                nextType === 'expense' ||
                nextType === 'transfer'
              ) {
                setTypeFilter(nextType);
              }
            }}
            aria-label="Filter tipe transaksi"
            className="w-full rounded-lg border border-white/[0.1] bg-slate-950/60 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500/50 focus:outline-none"
          >
            <option value="all">Semua</option>
            <option value="income">Pemasukan</option>
            <option value="expense">Pengeluaran</option>
            <option value="transfer">Transfer</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Dompet
          </span>
          <select
            value={accountFilter}
            onChange={(event) => setAccountFilter(event.target.value)}
            aria-label="Filter dompet"
            className="w-full rounded-lg border border-white/[0.1] bg-slate-950/60 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500/50 focus:outline-none"
          >
            <option value="all">Semua Dompet</option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Kategori
          </span>
          <select
            value={categoryFilter}
            onChange={(event) => setCategoryFilter(event.target.value)}
            aria-label="Filter kategori"
            className="w-full rounded-lg border border-white/[0.1] bg-slate-950/60 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500/50 focus:outline-none"
          >
            <option value="all">Semua Kategori</option>
            <option value="__uncategorized__">Tanpa Kategori</option>
            {localCategories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-end">
          <button
            type="button"
            onClick={handleExportFilteredTransactions}
            disabled={filteredTransactions.length === 0}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-sm font-semibold text-emerald-300 transition hover:bg-emerald-500/15 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            Ekspor CSV ({filteredTransactions.length})
          </button>
        </div>
      </div>

      {/* Date-Grouped Transactions */}
      <div className="space-y-4">
        {sortedDateKeys.length === 0 ? (
          <div className="bg-slate-800 p-12 text-center rounded-2xl border border-slate-700 text-slate-400">
            Tidak ada transaksi pada rentang tanggal ini.
          </div>
        ) : (
          sortedDateKeys.map((dateKey, groupIndex) => {
            const txs = groupedTransactions[dateKey];
            const isCollapsed = collapsedGroups[dateKey] || false;
            const groupTotal = getGroupTotal(txs);

            return (
              <div
                key={dateKey}
                className="animate-stagger overflow-hidden rounded-2xl border border-white/[0.08] bg-slate-800/45 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)]"
                style={{ '--stagger-index': Math.min(groupIndex, 5) } as React.CSSProperties}
              >
                {/* Group Header */}
                <div
                  onClick={() =>
                    setCollapsedGroups((prev) => ({ ...prev, [dateKey]: !isCollapsed }))
                  }
                  className="flex cursor-pointer items-center justify-between border-b border-white/[0.06] bg-slate-800/85 px-5 py-3.5 transition-colors hover:bg-slate-800"
                >
                  <div className="flex items-center gap-3">
                    {isCollapsed ? (
                      <ChevronDown className="w-5 h-5 text-slate-400" />
                    ) : (
                      <ChevronUp className="w-5 h-5 text-slate-400" />
                    )}
                    <span className="text-sm font-bold text-slate-100">
                      {getDateLabel(dateKey)}
                    </span>
                    <span className="rounded-full border border-white/[0.06] bg-slate-900/60 px-2.5 py-0.5 text-xs font-medium text-slate-300">
                      {txs.length} item
                    </span>
                  </div>
                  <div
                    className={`font-bold text-sm ${
                      groupTotal >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {groupTotal > 0
                      ? `+${formatRupiah(groupTotal)}`
                      : formatRupiah(groupTotal)}
                  </div>
                </div>

                {/* Group Items */}
                {!isCollapsed && (
                  <div className="py-1">
                    {txs.map((tx, index) => {
                      const account = accounts.find((a) => a.id === tx.account_id);
                      const toAccount = accounts.find((a) => a.id === tx.to_account_id);
                      const category = localCategories.find((c) => c.id === tx.category_id);
                      const isTransfer = isTransferTransaction(tx);

                      let subLabel = '';
                      if (isTransfer) {
                        subLabel = toAccount
                          ? `${account?.name || 'Dompet'} → ${toAccount.name}`
                          : `${account?.name || 'Dompet'} • Transfer`;
                      } else {
                        subLabel = `${account?.name || 'Dompet'} • ${
                          category?.name || 'Tanpa Kategori'
                        }`;
                      }

                      let amountColor = 'text-rose-400';
                      let amountPrefix = '-';
                      if (isTransfer) {
                        amountColor = 'text-sky-400';
                        amountPrefix = '';
                      } else if (tx.type === 'income') {
                        amountColor = 'text-emerald-400';
                        amountPrefix = '+';
                      }
                      const transactionNote = getSavingsGoalDisplayNote(tx.note);
                      const transactionTitle = isTransfer
                        ? transactionNote && !transactionNote.toLowerCase().startsWith('[transfer')
                          ? transactionNote
                          : 'Pindah Pos'
                        : transactionNote ||
                          (tx.type === 'income'
                            ? 'Pemasukan'
                            : tx.type === 'expense'
                              ? 'Pengeluaran'
                              : 'Transfer');

                      return (
                        <div
                          key={tx.id}
                          className="transition-colors hover:bg-white/[0.03]"
                        >
                          {index > 0 && <div className="mx-5 border-t border-white/[0.05]" />}
                          <div className="hidden items-center justify-between px-5 py-4 md:flex">
                            <div className="flex min-w-0 items-center gap-4">
                              <div
                                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
                                  isTransfer
                                    ? 'bg-sky-500/15 text-sky-400'
                                    : tx.type === 'income'
                                    ? 'bg-emerald-500/15 text-emerald-400'
                                    : tx.type === 'expense'
                                      ? 'bg-rose-500/15 text-rose-400'
                                      : 'bg-sky-500/15 text-sky-400'
                                }`}
                              >
                                {isTransfer ? (
                                  <ArrowLeftRight className="w-5 h-5" />
                                ) : tx.type === 'income' ? (
                                  <ArrowDownLeft className="w-5 h-5" />
                                ) : tx.type === 'expense' ? (
                                  <ArrowUpRight className="w-5 h-5" />
                                ) : (
                                  <ArrowLeftRight className="w-5 h-5" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="truncate text-sm font-semibold text-slate-100">
                                  {transactionTitle}
                                </div>
                                <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-slate-400">
                                  <span className="shrink-0 text-slate-400">
                                    {renderCategoryIcon(
                                      category?.icon,
                                      category?.name ?? (isTransfer ? 'Pindah Pos' : undefined),
                                      'h-3.5 w-3.5'
                                    )}
                                  </span>
                                  {isTransfer ? (
                                    <span className="flex min-w-0 items-center gap-1.5">
                                      <span className="shrink-0 rounded-full border border-sky-500/25 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-300">
                                        Pindah Pos
                                      </span>
                                      <span className="truncate">{subLabel}</span>
                                    </span>
                                  ) : (
                                    <span className="truncate">{subLabel}</span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="ml-4 flex shrink-0 items-center gap-2">
                              <span className={`whitespace-nowrap text-sm font-bold tabular-nums ${amountColor}`}>
                                {amountPrefix}
                                {formatRupiah(Number(tx.amount))}
                              </span>
                              <div className="flex items-center gap-2">
                                <button
                                  onClick={() => openEditModal(tx)}
                                  title="Edit"
                                  className="cursor-pointer rounded-lg p-2 text-slate-400 transition-colors hover:bg-white/[0.05] hover:text-slate-200"
                                >
                                  <Edit2 className="w-4 h-4" />
                                </button>
                                <button
                                  onClick={() => handleDeleteTransaction(tx)}
                                  title="Hapus"
                                  className="cursor-pointer rounded-lg p-2 text-slate-400 transition-colors hover:bg-rose-500/10 hover:text-rose-400"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          </div>

                          <div className="md:hidden">
                            <button
                              type="button"
                              aria-expanded={selectedTxId === tx.id}
                              onClick={() =>
                                setSelectedTxId((current) =>
                                  current === tx.id ? null : tx.id
                                )
                              }
                              className="flex w-full items-start justify-between gap-3 px-3 py-3 text-left"
                            >
                              <div className="flex min-w-0 flex-1 items-start gap-3">
                                <div
                                  className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                                    isTransfer
                                      ? 'bg-sky-500/15 text-sky-400'
                                      : tx.type === 'income'
                                        ? 'bg-emerald-500/15 text-emerald-400'
                                        : tx.type === 'expense'
                                          ? 'bg-rose-500/15 text-rose-400'
                                          : 'bg-sky-500/15 text-sky-400'
                                  }`}
                                >
                                  {isTransfer ? (
                                    <ArrowLeftRight className="h-5 w-5" />
                                  ) : tx.type === 'income' ? (
                                    <ArrowDownLeft className="h-5 w-5" />
                                  ) : tx.type === 'expense' ? (
                                    <ArrowUpRight className="h-5 w-5" />
                                  ) : (
                                    <ArrowLeftRight className="h-5 w-5" />
                                  )}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="break-words text-sm font-semibold text-slate-100">
                                    {transactionTitle}
                                  </div>
                                  <div className="mt-1 flex min-w-0 items-start gap-1.5 text-xs text-slate-400">
                                    <span className="mt-0.5 shrink-0 text-slate-400">
                                      {renderCategoryIcon(
                                        category?.icon,
                                        category?.name ?? (isTransfer ? 'Pindah Pos' : undefined),
                                        'h-3.5 w-3.5'
                                      )}
                                    </span>
                                    {isTransfer ? (
                                      <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                                        <span className="shrink-0 rounded-full border border-sky-500/25 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-300">
                                          Pindah Pos
                                        </span>
                                        <span className="min-w-0 break-words">{subLabel}</span>
                                      </span>
                                    ) : (
                                      <span className="min-w-0 break-words">{subLabel}</span>
                                    )}
                                  </div>
                                </div>
                              </div>
                              <span className={`shrink-0 whitespace-nowrap pt-0.5 text-xs font-bold tabular-nums ${amountColor}`}>
                                {amountPrefix}
                                {formatRupiah(Number(tx.amount))}
                              </span>
                            </button>
                            <div
                              aria-hidden={selectedTxId !== tx.id}
                              className={`overflow-hidden transition-all duration-200 ease-out ${
                                selectedTxId === tx.id
                                  ? 'max-h-20 opacity-100'
                                  : 'pointer-events-none max-h-0 opacity-0'
                              }`}
                            >
                              <div className="flex gap-2 px-3 pb-3">
                                <button
                                  type="button"
                                  tabIndex={selectedTxId === tx.id ? 0 : -1}
                                  onClick={() => {
                                    setSelectedTxId(null);
                                    openEditModal(tx);
                                  }}
                                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-slate-900/70 px-3 py-2 text-xs font-semibold text-slate-200"
                                >
                                  <Edit2 className="h-3.5 w-3.5" />
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  tabIndex={selectedTxId === tx.id ? 0 : -1}
                                  onClick={() => {
                                    setSelectedTxId(null);
                                    void handleDeleteTransaction(tx);
                                  }}
                                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-300"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  Hapus
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>

      {/* Modal New / Edit Transaction */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4 overflow-y-auto">
          <div
            className={`bg-slate-800 rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden border border-slate-700 my-8 ${
              isModalClosing
                ? 'animate-[modalOut_160ms_ease-out_both]'
                : 'animate-[modalIn_0.22s_var(--ease-spring)_both]'
            }`}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-5 border-b border-slate-700 bg-slate-900/50">
              <h2 className="text-lg font-bold text-slate-100">
                {editingTransaction ? 'Edit Transaksi' : 'Transaksi Baru'}
              </h2>
              <button
                type="button"
                onClick={closeTransactionModal}
                className="p-2 text-slate-400 hover:text-slate-200 rounded-xl hover:bg-slate-700 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveTransaction} className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
              {/* 4 Transaction Type Tabs */}
              <div className="grid grid-cols-4 gap-1.5 bg-slate-700 p-1.5 rounded-2xl">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('expense');
                    setFormCategoryId('');
                    setFormError('');
                  }}
                  className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    activeTab === 'expense'
                      ? 'bg-slate-800 text-rose-400 shadow-sm'
                      : 'text-slate-400 hover:text-slate-300'
                  }`}
                >
                  <TrendingDown className="w-3.5 h-3.5" />
                  <span>Pengeluaran</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('income');
                    setFormCategoryId('');
                    setFormError('');
                  }}
                  className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    activeTab === 'income'
                      ? 'bg-slate-800 text-emerald-400 shadow-sm'
                      : 'text-slate-400 hover:text-slate-300'
                  }`}
                >
                  <TrendingUp className="w-3.5 h-3.5" />
                  <span>Pemasukan</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('transfer');
                    setFormNotes((notes) => notes.trim() || 'Pindah Pos');
                    setFormError('');
                  }}
                  className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    activeTab === 'transfer'
                      ? 'bg-slate-800 text-sky-400 shadow-sm'
                      : 'text-slate-400 hover:text-slate-300'
                  }`}
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  <span>Transfer</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('savings');
                    setFormError('');
                  }}
                  className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    activeTab === 'savings'
                      ? 'bg-slate-800 text-amber-400 shadow-sm'
                      : 'text-slate-400 hover:text-slate-300'
                  }`}
                >
                  <PiggyBank className="w-3.5 h-3.5" />
                  <span>Tabungan</span>
                </button>
              </div>

              {/* Big Amount Input & Quick-Add Pills */}
              <div className="bg-slate-900 border border-slate-700 rounded-2xl p-4 text-center space-y-3">
                <div className="flex items-center justify-center gap-2">
                  <span className="text-xl font-bold text-slate-400">Rp</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formAmount}
                    onChange={(e) => setFormAmount(formatThousands(e.target.value))}
                    placeholder="0"
                    className="w-48 text-center text-3xl font-extrabold text-slate-100 bg-transparent focus:outline-none"
                  />
                </div>

                {/* Quick Add Buttons */}
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {activeTab === 'expense' &&
                    [
                      { label: '+ 10rb', val: 10000 },
                      { label: '+ 25rb', val: 25000 },
                      { label: '+ 50rb', val: 50000 },
                      { label: '+ 100rb', val: 100000 },
                    ].map((btn) => (
                      <button
                        key={btn.val}
                        type="button"
                        onClick={() => handleQuickAddAmount(btn.val)}
                        className="px-3 py-1 rounded-full text-xs font-semibold bg-slate-800 border border-slate-700 text-slate-400 hover:border-rose-400 hover:text-rose-400 transition-colors cursor-pointer"
                      >
                        {btn.label}
                      </button>
                    ))}

                  {activeTab === 'income' &&
                    [
                      { label: '+ 500rb', val: 500000 },
                      { label: '+ 1jt', val: 1000000 },
                      { label: '+ 2jt', val: 2000000 },
                      { label: '+ 5jt', val: 5000000 },
                    ].map((btn) => (
                      <button
                        key={btn.val}
                        type="button"
                        onClick={() => handleQuickAddAmount(btn.val)}
                        className="px-3 py-1 rounded-full text-xs font-semibold bg-slate-800 border border-slate-700 text-slate-400 hover:border-emerald-400 hover:text-emerald-400 transition-colors cursor-pointer"
                      >
                        {btn.label}
                      </button>
                    ))}

                  {(activeTab === 'savings' || activeTab === 'transfer') &&
                    [
                      { label: '+ 50rb', val: 50000 },
                      { label: '+ 100rb', val: 100000 },
                      { label: '+ 500rb', val: 500000 },
                      { label: '+ 1jt', val: 1000000 },
                    ].map((btn) => (
                      <button
                        key={btn.val}
                        type="button"
                        onClick={() => handleQuickAddAmount(btn.val)}
                        className="px-3 py-1 rounded-full text-xs font-semibold bg-slate-800 border border-slate-700 text-slate-400 hover:border-blue-400 hover:text-sky-400 transition-colors cursor-pointer"
                      >
                        {btn.label}
                      </button>
                    ))}
                </div>
              </div>

              {activeTab === 'transfer' && !editingTransaction && (
                <div className="space-y-2 rounded-2xl border border-sky-500/30 bg-sky-500/10 p-3">
                  <label className="block text-xs font-semibold text-sky-300">
                    Biaya Admin (Opsional)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-semibold text-slate-400">Rp</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={adminFee}
                      onChange={(e) => setAdminFee(formatThousands(e.target.value))}
                      placeholder="0"
                      className="w-full bg-transparent text-sm font-semibold text-slate-300 focus:outline-none"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[0, 1000, 2500, 6500].map((fee) => (
                      <button
                        key={fee}
                        type="button"
                        onClick={() => setAdminFee(fee ? fee.toLocaleString('id-ID') : '')}
                        className="rounded-full border border-sky-500/30 bg-slate-800 px-2.5 py-1 text-xs font-semibold text-sky-300 transition-colors hover:border-blue-400"
                      >
                        {formatRupiah(fee)}
                      </button>
                    ))}
                  </div>
                  {rawNumericTransferAdmin > 0 && (
                    <p className="text-xs font-semibold text-sky-300">
                      Total dipotong dari{' '}
                      {accounts.find((account) => account.id === formAccountId)?.name ??
                        'Dompet'}: {formatRupiah(rawNumericAmount + rawNumericTransferAdmin)}
                    </p>
                  )}
                </div>
              )}

              {/* Date & Account 2-Column Grid */}
              <div className="grid grid-cols-1 gap-3">
                <div className="bg-slate-900 border border-slate-700 rounded-2xl p-3">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    TANGGAL
                  </label>
                  <CustomDatePicker
                    mode="date"
                    value={formDate}
                    onChange={setFormDate}
                    className="w-full justify-between rounded-lg border border-slate-600 bg-slate-900/80 px-3 py-2.5 text-sm font-semibold text-slate-100"
                  />
                </div>

                <div className="bg-slate-900 border border-slate-700 rounded-2xl p-3">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                    {activeTab === 'transfer' ? 'Dari Dompet' : 'Dompet'}
                  </label>
                  <select
                    value={formAccountId}
                    onChange={(e) => {
                      const accountId = e.target.value;
                      setFormAccountId(accountId);
                      if (formToAccountId === accountId) setFormToAccountId('');
                    }}
                    className="w-full pr-9 text-sm font-semibold text-slate-300 bg-transparent focus:outline-none"
                  >
                    <option value="">Pilih Dompet</option>
                    {accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>{acc.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Destination Account (Transfer) or Savings Goal (Tabungan) */}
              {activeTab === 'transfer' && (
                <div className="bg-sky-500/10 border border-sky-500/30 rounded-2xl p-3">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-sky-400 mb-1.5">
                    Ke Dompet Tujuan
                  </label>
                  <select
                    value={formToAccountId}
                    onChange={(e) => setFormToAccountId(e.target.value)}
                    className="w-full pr-9 text-sm font-semibold text-slate-300 bg-transparent focus:outline-none"
                  >
                    <option value="">Pilih Dompet Tujuan</option>
                    {accounts.filter((acc) => acc.id !== formAccountId).map((acc) => (
                      <option key={acc.id} value={acc.id}>{acc.name}</option>
                    ))}
                  </select>
                </div>
              )}

              {activeTab === 'savings' && (
                <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-3">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-amber-300 mb-1.5">
                    Target Tabungan
                  </label>
                  <select
                    value={formSavingsGoalId}
                    onChange={(e) => setFormSavingsGoalId(e.target.value)}
                    className="w-full pr-9 text-sm font-semibold text-slate-300 bg-transparent focus:outline-none"
                  >
                    <option value="">Pilih Target Tabungan</option>
                    {savingsGoals.map((goal) => (
                      <option key={goal.id} value={goal.id}>
                        {goal.name} ({formatRupiah(Number(goal.current_amount))} /{' '}
                        {formatRupiah(Number(goal.target_amount))})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* note Input */}
              <div className="bg-slate-900 border border-slate-700 rounded-2xl p-3">
                <input
                  type="text"
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Catatan transaksi..."
                  className="w-full text-sm text-slate-300 bg-transparent focus:outline-none"
                />
              </div>

              {/* Admin Fee Input (Expense & Transfer) */}
              {activeTab === 'expense' && (
                <div className="bg-slate-900 border border-slate-700 rounded-2xl p-3 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-400">
                      Biaya Admin (Opsional)
                    </label>
                    {rawNumericAdmin > 0 && (
                      <span className="text-xs font-bold text-rose-400">
                        Total dipotong: {formatRupiah(rawNumericAmount + rawNumericAdmin)}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-semibold text-slate-400">Rp</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={formAdminFee}
                      onChange={(e) => setFormAdminFee(formatThousands(e.target.value))}
                      placeholder="0"
                      className="w-full text-sm font-semibold text-slate-300 bg-transparent focus:outline-none"
                    />
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Otomatis ditambahkan ke total nominal transaksi yang memotong saldo dompet.
                  </p>
                </div>
              )}

              {/* Category Visual Grid (Expense & Income) */}
              {isCategoryRequired && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      {activeTab === 'income' ? 'DARI MANA?' : 'UNTUK APA?'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsCategoryModalOpen((prev) => !prev)}
                      className="text-xs font-bold text-emerald-400 hover:text-emerald-300 cursor-pointer"
                    >
                      + Kelola
                    </button>
                  </div>

                  {/* Quick Add / Delete Category Drawer */}
                  {isCategoryModalOpen && (
                    <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-3 space-y-3">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={newCategoryName}
                          onChange={(e) => setNewCategoryName(e.target.value)}
                          placeholder="Nama kategori baru (misal: Food & Dining)..."
                          className="flex-1 px-3 py-1.5 text-xs bg-slate-800 border border-emerald-500/30 rounded-xl focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={handleAddCategory}
                          className="px-3 py-1.5 bg-emerald-600 text-white text-xs font-bold rounded-xl hover:bg-emerald-700 cursor-pointer"
                        >
                          Tambah
                        </button>
                      </div>

                      {activeTab === 'expense' && (
                        <div className="space-y-1.5">
                          <span className="block text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                            Pilar Anggaran
                          </span>
                          <div className="grid grid-cols-3 gap-1.5">
                            {[
                              { id: 'needs', label: 'Kebutuhan' },
                              { id: 'wants', label: 'Keinginan' },
                              { id: 'savings', label: 'Tabungan' },
                            ].map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => setNewCategoryPillar(p.id as BudgetPillar)}
                                className={`py-2 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                                  newCategoryPillar === p.id
                                    ? 'bg-emerald-600 border-emerald-600 text-white shadow-sm'
                                    : 'bg-slate-800 border-emerald-500/30 text-slate-300 hover:bg-emerald-500/10'
                                }`}
                              >
                                {p.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="space-y-1.5">
                        <span className="block text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                          Pilih Ikon
                        </span>
                        <div className="grid max-h-56 grid-cols-6 gap-2 overflow-y-auto p-1 sm:grid-cols-8">
                          {CATEGORY_ICON_OPTIONS.map((option) => {
                            const isSelected = newCategoryIcon === option.id;
                            return (
                              <button
                                key={option.id}
                                type="button"
                                onClick={() => setNewCategoryIcon(option.id)}
                                title={option.label}
                                aria-label={`Pilih ikon ${option.label}`}
                                aria-pressed={isSelected}
                                className={`flex h-10 w-10 items-center justify-center rounded-xl border transition-all cursor-pointer ${
                                  isSelected
                                    ? 'bg-emerald-500/10 border-emerald-500 text-emerald-400 shadow-sm'
                                    : 'bg-slate-800 border-slate-700 text-slate-400 hover:bg-slate-700'
                                }`}
                              >
                                {renderCategoryIcon(option.id, option.label, 'w-5 h-5')}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {visibleCategories.map((cat) => {
                          const catPillarLabel = PILLAR_LABELS[cat.pillar ?? 'needs'];
                          return (
                            <span
                              key={cat.id}
                              className="inline-flex items-center gap-1.5 bg-slate-800 border border-slate-700 px-2.5 py-1 rounded-lg text-xs text-slate-300"
                            >
                              <span>{cat.name}</span>
                              {catPillarLabel && (
                                <span className="text-[10px] bg-slate-700 text-slate-400 px-1.5 py-0.5 rounded font-medium">
                                  {catPillarLabel}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDeleteCategory(cat.id)}
                                className="text-rose-500 hover:text-rose-300 ml-1 cursor-pointer"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    {visibleCategories.map((cat) => {
                      const isSelected = formCategoryId === cat.id;
                      const pillarLabel =
                        activeTab === 'income'
                          ? null
                          : PILLAR_LABELS[cat.pillar ?? 'needs'];
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => {
                            setFormCategoryId(cat.id);
                            setFormError('');
                          }}
                          className={`flex min-h-[96px] flex-col items-center justify-center px-2.5 py-3 rounded-2xl border text-center transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-emerald-500/10 border-emerald-500 text-emerald-300 shadow-sm'
                              : 'bg-slate-900 border-slate-700 text-slate-400 hover:bg-slate-700'
                          }`}
                        >
                          <span className={isSelected ? 'mb-1.5 text-emerald-400' : 'mb-1.5 text-slate-400'}>
                            {renderCategoryIcon(cat.icon, cat.name, 'w-5 h-5')}
                          </span>
                          <span className="break-words text-center text-xs font-semibold leading-snug">{cat.name}</span>
                          {pillarLabel && (
                            <span className="mt-1 rounded-full bg-slate-700 px-2 py-0.5 text-[9px] font-semibold text-slate-400">
                              {pillarLabel}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {!formCategoryId && (
                    <p className="text-xs text-amber-400 flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>Pilih kategori penggunaan terlebih dahulu sebelum menyimpan.</span>
                    </p>
                  )}
                </div>
              )}

              {/* Error Banner */}
              {formError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs font-medium flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Submit Button */}
              <button
                type="submit"
                disabled={isSubmitDisabled}
                className={`w-full py-3.5 rounded-2xl font-bold text-sm text-white transition-all flex items-center justify-center gap-2 ${
                  isSubmitDisabled
                    ? 'bg-slate-300 cursor-not-allowed'
                    : 'bg-emerald-600 hover:bg-emerald-700 shadow-md cursor-pointer'
                }`}
              >
                <Check className="w-4 h-4" />
                <span>{isSubmitting ? 'Menyimpan...' : 'Simpan Transaksi'}</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {isBatchModalOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/70 p-3 backdrop-blur-sm sm:p-5"
          onClick={(event) => {
            if (event.target === event.currentTarget && !isSavingBatch) {
              setIsBatchModalOpen(false);
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="batch-transactions-title"
            className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-slate-800 text-slate-100 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="flex items-start justify-between gap-4 border-b border-white/[0.08] px-5 py-4 sm:px-6">
              <div>
                <h2 id="batch-transactions-title" className="text-lg font-bold text-slate-50">
                  Input Transaksi Massal
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Catat beberapa pemasukan atau pengeluaran sekaligus.
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup input transaksi massal"
                disabled={isSavingBatch}
                onClick={() => setIsBatchModalOpen(false)}
                className="rounded-lg p-2 text-slate-400 transition hover:bg-white/[0.06] hover:text-slate-100 disabled:opacity-50"
              >
                <X className="h-5 w-5" />
              </button>
            </header>

            <div className="space-y-4 overflow-y-auto p-4 sm:p-6">
              <section className="rounded-2xl border border-white/[0.08] bg-slate-900/50 p-4 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)]">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1.2fr_1fr_auto] lg:items-end">
                  <label className="space-y-1.5">
                    <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                      Default Tanggal
                    </span>
                    <CustomDatePicker
                      mode="date"
                      value={batchDefaultDate}
                      onChange={setBatchDefaultDate}
                      className="h-10 w-full justify-between rounded-xl border border-white/[0.08] bg-slate-950/60 px-3 text-xs"
                    />
                  </label>
                  <label className="space-y-1.5">
                    <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                      Default Dompet
                    </span>
                    <select
                      value={batchDefaultAccountId}
                      onChange={(event) => setBatchDefaultAccountId(event.target.value)}
                      className="h-10 w-full rounded-xl border border-white/[0.08] bg-slate-950/60 px-3 pr-8 text-xs text-slate-100 focus:border-emerald-500/50 focus:outline-none"
                    >
                      <option value="">Pilih Dompet</option>
                      {accounts.map((account) => (
                        <option key={account.id} value={account.id}>
                          {account.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1.5">
                    <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                      Default Tipe
                    </span>
                    <select
                      value={batchDefaultType}
                      onChange={(event) =>
                        setBatchDefaultType(event.target.value as BatchTransactionType)
                      }
                      className="h-10 w-full rounded-xl border border-white/[0.08] bg-slate-950/60 px-3 pr-8 text-xs text-slate-100 focus:border-emerald-500/50 focus:outline-none"
                    >
                      <option value="expense">Pengeluaran</option>
                      <option value="income">Pemasukan</option>
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={applyBatchDefaults}
                    className="h-10 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/15"
                  >
                    Terapkan ke Semua Baris
                  </button>
                </div>
              </section>

              <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/[0.06] bg-slate-900/60 p-1">
                <button
                  type="button"
                  onClick={() => setBatchMode('table')}
                  className={`rounded-lg px-3 py-2.5 text-xs font-semibold transition ${
                    batchMode === 'table'
                      ? 'bg-slate-700 text-slate-50 shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Tabel Baris Cepat
                </button>
                <button
                  type="button"
                  onClick={() => setBatchMode('paste')}
                  className={`rounded-lg px-3 py-2.5 text-xs font-semibold transition ${
                    batchMode === 'paste'
                      ? 'bg-slate-700 text-slate-50 shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Tempel Teks Cepat
                </button>
              </div>

              {batchMode === 'paste' ? (
                <section className="space-y-3 rounded-2xl border border-white/[0.08] bg-slate-900/35 p-4">
                  <div>
                    <label
                      htmlFor="batch-quick-paste"
                      className="text-sm font-semibold text-slate-100"
                    >
                      Tempel daftar transaksi
                    </label>
                    <p className="mt-1 text-xs text-slate-400">
                      Nominal diambil dari angka terakhir; kategori dicocokkan otomatis bila
                      ditemukan.
                    </p>
                  </div>
                  <textarea
                    id="batch-quick-paste"
                    rows={8}
                    value={batchPasteText}
                    onChange={(event) => {
                      setBatchPasteText(event.target.value);
                      setBatchError('');
                    }}
                    placeholder={`Contoh per baris:
beli sarapan 15000
bensin motor 30000 | Transportasi
2026-11-30 | bayar listrik | 50000 | Tagihan & Utilitas`}
                    className="w-full resize-y rounded-xl border border-white/[0.08] bg-slate-950/60 px-3.5 py-3 font-mono text-sm leading-6 text-slate-100 placeholder:text-slate-400 focus:border-emerald-500/50 focus:outline-none"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleProcessBatchPaste}
                      className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400"
                    >
                      <ListPlus className="h-4 w-4" />
                      Proses ke Tabel Baris
                    </button>
                  </div>
                </section>
              ) : (
                <section className="space-y-3">
                  <div className="overflow-x-auto rounded-2xl border border-white/[0.08] bg-slate-900/35">
                    <table className="w-full min-w-[1120px] border-collapse text-left">
                      <thead className="bg-slate-900/80">
                        <tr className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                          <th className="px-2.5 py-3">Tanggal</th>
                          <th className="px-2.5 py-3">Tipe</th>
                          <th className="px-2.5 py-3">Dompet</th>
                          <th className="px-2.5 py-3">Kategori</th>
                          <th className="px-2.5 py-3 text-right">Nominal (Rp)</th>
                          <th className="px-2.5 py-3">Catatan</th>
                          <th className="px-2.5 py-3 text-center">Aksi</th>
                        </tr>
                      </thead>
                      <tbody>
                        {batchRows.map((row) => {
                          const rowErrors = getBatchRowErrors(row);
                          const hasError =
                            batchValidationAttempted && rowErrors.length > 0;
                          const rowCellBorder = hasError
                            ? 'border-y border-rose-500/60'
                            : 'border-b border-white/[0.05]';
                          const rowCategories = getCategoriesForType(row.type);

                          return (
                            <React.Fragment key={row.id}>
                              <tr
                                className={
                                  hasError ? 'bg-rose-500/[0.035]' : 'transition-colors hover:bg-white/[0.02]'
                                }
                              >
                                <td
                                  className={`w-[150px] px-2 py-2 align-top ${rowCellBorder} first:border-l ${
                                    hasError ? 'border-l border-rose-500/60' : ''
                                  }`}
                                >
                                  <CustomDatePicker
                                    mode="date"
                                    value={row.date}
                                    onChange={(date) => updateBatchRow(row.id, { date })}
                                    className={`h-9 w-[142px] justify-between rounded-lg border bg-slate-950/60 px-2 text-[11px] ${
                                      hasError && !isValidDateValue(row.date)
                                        ? 'border-rose-500/60'
                                        : 'border-white/[0.08]'
                                    }`}
                                  />
                                </td>
                                <td
                                  className={`w-[132px] px-2 py-2 align-top ${rowCellBorder}`}
                                >
                                  <select
                                    value={row.type}
                                    onChange={(event) => {
                                      const type = event.target.value as BatchTransactionType;
                                      const availableCategories = getCategoriesForType(type);
                                      updateBatchRow(row.id, {
                                        type,
                                        category_id: availableCategories.some(
                                          (category) => category.id === row.category_id
                                        )
                                          ? row.category_id
                                          : '',
                                      });
                                    }}
                                    className={`h-9 w-full rounded-lg border px-2 pr-7 text-[11px] font-semibold focus:outline-none ${
                                      row.type === 'income'
                                        ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
                                        : 'border-rose-500/25 bg-rose-500/10 text-rose-300'
                                    }`}
                                  >
                                    <option value="expense">Pengeluaran</option>
                                    <option value="income">Pemasukan</option>
                                  </select>
                                </td>
                                <td
                                  className={`w-[150px] px-2 py-2 align-top ${rowCellBorder}`}
                                >
                                  <select
                                    value={row.account_id}
                                    onChange={(event) =>
                                      updateBatchRow(row.id, {
                                        account_id: event.target.value,
                                      })
                                    }
                                    className={`h-9 w-full rounded-lg border bg-slate-950/60 px-2 pr-7 text-[11px] text-slate-100 focus:outline-none ${
                                      hasError && !row.account_id
                                        ? 'border-rose-500/60'
                                        : 'border-white/[0.08]'
                                    }`}
                                  >
                                    <option value="">Pilih Dompet</option>
                                    {accounts.map((account) => (
                                      <option key={account.id} value={account.id}>
                                        {account.name}
                                      </option>
                                    ))}
                                  </select>
                                </td>
                                <td
                                  className={`w-[190px] px-2 py-2 align-top ${rowCellBorder}`}
                                >
                                  <select
                                    value={row.category_id}
                                    onChange={(event) =>
                                      updateBatchRow(row.id, {
                                        category_id: event.target.value,
                                      })
                                    }
                                    className={`h-9 w-full rounded-lg border bg-slate-950/60 px-2 pr-7 text-[11px] text-slate-100 focus:outline-none ${
                                      hasError && !row.category_id
                                        ? 'border-rose-500/60'
                                        : 'border-white/[0.08]'
                                    }`}
                                  >
                                    <option value="">Pilih Kategori</option>
                                    {rowCategories.map((category) => (
                                      <option key={category.id} value={category.id}>
                                        {category.name}
                                        {category.pillar
                                          ? ` (${PILLAR_LABELS[category.pillar]})`
                                          : ''}
                                      </option>
                                    ))}
                                  </select>
                                </td>
                                <td
                                  className={`w-[130px] px-2 py-2 align-top ${rowCellBorder}`}
                                >
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    value={row.amount}
                                    onChange={(event) =>
                                      updateBatchRow(row.id, {
                                        amount: formatThousands(event.target.value),
                                      })
                                    }
                                    placeholder="0"
                                    className={`h-9 w-full rounded-lg border bg-slate-950/60 px-2 text-right text-xs tabular-nums text-slate-100 placeholder:text-slate-400 focus:outline-none ${
                                      hasError && getAmountValue(row.amount) <= 0
                                        ? 'border-rose-500/60'
                                        : 'border-white/[0.08]'
                                    }`}
                                  />
                                </td>
                                <td
                                  className={`w-[190px] px-2 py-2 align-top ${rowCellBorder}`}
                                >
                                  <input
                                    type="text"
                                    value={row.note}
                                    onChange={(event) =>
                                      updateBatchRow(row.id, { note: event.target.value })
                                    }
                                    placeholder="Keterangan..."
                                    className={`h-9 w-full rounded-lg border bg-slate-950/60 px-2 text-xs text-slate-100 placeholder:text-slate-400 focus:outline-none ${
                                      hasError ? 'border-rose-500/60' : 'border-white/[0.08]'
                                    }`}
                                  />
                                </td>
                                <td
                                  className={`w-[88px] px-2 py-2 align-top ${rowCellBorder} last:border-r ${
                                    hasError ? 'border-r border-rose-500/60' : ''
                                  }`}
                                >
                                  <div className="flex items-center justify-center gap-1">
                                    <button
                                      type="button"
                                      aria-label="Duplikat baris"
                                      title="Duplikat baris"
                                      onClick={() => {
                                        const duplicate = {
                                          ...row,
                                          id: createBatchRow(
                                            row.date,
                                            row.type,
                                            row.account_id
                                          ).id,
                                        };
                                        setBatchRows((currentRows) => {
                                          const index = currentRows.findIndex(
                                            (currentRow) => currentRow.id === row.id
                                          );
                                          return [
                                            ...currentRows.slice(0, index + 1),
                                            duplicate,
                                            ...currentRows.slice(index + 1),
                                          ];
                                        });
                                      }}
                                      className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/[0.06] hover:text-slate-100"
                                    >
                                      <Copy className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      aria-label="Hapus baris"
                                      title="Hapus baris"
                                      onClick={() =>
                                        setBatchRows((currentRows) =>
                                          currentRows.filter(
                                            (currentRow) => currentRow.id !== row.id
                                          )
                                        )
                                      }
                                      className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-500/10 hover:text-rose-400"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                              {hasError && (
                                <tr>
                                  <td
                                    colSpan={7}
                                    className="border-b border-rose-500/30 bg-rose-500/[0.035] px-3 py-1.5 text-[10px] font-medium text-rose-300"
                                  >
                                    {rowErrors.join(' · ')}
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setBatchRows((currentRows) => [
                          ...currentRows,
                          createBatchRow(
                            batchDefaultDate,
                            batchDefaultType,
                            batchDefaultAccountId
                          ),
                        ])
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-slate-900/50 px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Tambah 1 Baris
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setBatchRows((currentRows) => [
                          ...currentRows,
                          ...Array.from({ length: 5 }, () =>
                            createBatchRow(
                              batchDefaultDate,
                              batchDefaultType,
                              batchDefaultAccountId
                            )
                          ),
                        ])
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-slate-900/50 px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Tambah 5 Baris
                    </button>
                  </div>
                </section>
              )}

              {batchError && (
                <p
                  role="alert"
                  className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-3.5 py-2.5 text-xs font-medium text-rose-300"
                >
                  {batchError}
                </p>
              )}
            </div>

            <footer className="flex flex-col gap-3 border-t border-white/[0.08] bg-slate-800/95 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                <span className="font-semibold text-slate-200">
                  Siap disimpan: {batchReadyRows.length} transaksi
                </span>
                <span className="font-medium tabular-nums text-emerald-300">
                  +{formatRupiah(batchIncomeTotal)}
                </span>
                <span className="font-medium tabular-nums text-rose-300">
                  -{formatRupiah(batchExpenseTotal)}
                </span>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={isSavingBatch}
                  onClick={() => setIsBatchModalOpen(false)}
                  className="rounded-xl border border-white/[0.1] px-4 py-2.5 text-sm font-medium text-slate-300 transition hover:bg-white/[0.05] disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={isSavingBatch}
                  onClick={handleSaveBatch}
                  className="rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isSavingBatch
                    ? 'Menyimpan...'
                    : `Simpan Semua (${batchReadyRows.length})`}
                </button>
              </div>
            </footer>
          </section>
        </div>
      )}

      {/* Confirm Modal */}
      {confirmState && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
          <div className="bg-slate-800 rounded-2xl p-5 shadow-xl max-w-sm w-full space-y-4 border border-slate-700">
            <h3 className="text-base font-bold text-slate-100">{confirmState.title}</h3>
            <p className="text-sm text-slate-400">{confirmState.message}</p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmState(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-700 text-slate-300 hover:bg-slate-600 transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={async () => {
                  const action = confirmState.onConfirm;
                  setConfirmState(null);
                  await action();
                }}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-rose-600 text-white hover:bg-rose-700 transition-colors cursor-pointer shadow-sm"
              >
                Hapus
              </button>
            </div>
          </div>
        </div>
      )}

    </>
  );
}