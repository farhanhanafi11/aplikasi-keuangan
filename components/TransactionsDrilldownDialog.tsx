'use client';

import { X } from 'lucide-react';
import { formatDateIndo, formatRupiah } from '@/lib/format';
import type { Account, Category, Transaction } from '@/types/finance';

interface TransactionsDrilldownDialogProps {
  title: string;
  subtitle: string;
  transactions: Transaction[];
  accounts: Account[];
  categories: Category[];
  onClose: () => void;
}

export function TransactionsDrilldownDialog({
  title,
  subtitle,
  transactions,
  accounts,
  categories,
  onClose,
}: TransactionsDrilldownDialogProps) {
  const accountById = new Map(accounts.map((account) => [account.id, account.name]));
  const categoryById = new Map(categories.map((category) => [category.id, category.name]));
  const sortedTransactions = [...transactions].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="transaction-drilldown-title"
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-700 px-5 py-4">
          <div>
            <h2 id="transaction-drilldown-title" className="text-base font-bold text-slate-100">
              {title}
            </h2>
            <p className="mt-1 text-xs text-slate-400">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup rincian transaksi"
            className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="min-h-0 overflow-y-auto p-4">
          {sortedTransactions.length === 0 ? (
            <p className="rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-8 text-center text-sm text-slate-400">
              Tidak ada transaksi untuk kategori dan siklus ini.
            </p>
          ) : (
            <ul className="space-y-2">
              {sortedTransactions.map((transaction) => {
                const amountColor =
                  transaction.type === 'income'
                    ? 'text-emerald-400'
                    : transaction.type === 'expense'
                      ? 'text-rose-400'
                      : 'text-sky-300';
                const typeLabel =
                  transaction.type === 'income'
                    ? 'Pemasukan'
                    : transaction.type === 'expense'
                      ? 'Pengeluaran'
                      : 'Transfer';
                const accountLabel = accountById.get(transaction.account_id) ?? 'Dompet';
                const destinationLabel = transaction.to_account_id
                  ? accountById.get(transaction.to_account_id)
                  : undefined;
                const categoryLabel = transaction.category_id
                  ? categoryById.get(transaction.category_id) ?? 'Kategori'
                  : 'Tanpa kategori';

                return (
                  <li
                    key={transaction.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/50 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-100">
                        {transaction.note?.trim() || categoryLabel}
                      </p>
                      <p className="mt-1 text-xs text-slate-400">
                        {formatDateIndo(transaction.date.slice(0, 10))} · {typeLabel} ·{' '}
                        {accountLabel}
                        {destinationLabel ? ` → ${destinationLabel}` : ''}
                      </p>
                    </div>
                    <p className={`shrink-0 text-sm font-bold tabular-nums ${amountColor}`}>
                      {transaction.type === 'expense' ? '−' : transaction.type === 'income' ? '+' : ''}
                      {formatRupiah(Number(transaction.amount))}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
