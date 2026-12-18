import type { Account, AccountType, Category, Transaction } from '@/types/finance';

export function formatRupiah(amount: number): string {
  const num = Number(amount) || 0;
  const isNegative = num < 0;
  const formatted = Math.abs(Math.round(num)).toLocaleString('id-ID');
  return `${isNegative ? '-' : ''}Rp ${formatted}`;
}

export function getErrorMessage(
  error: unknown,
  fallback = 'Terjadi kesalahan yang tidak diketahui.'
): string {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = error.message;
    if (typeof message === 'string') return message;
  }
  return fallback;
}

export function formatCycleRangeLabel(range: {
  startDate: string;
  endDate: string;
}): string {
  const [startYear, startMonth, startDay] = range.startDate.split('-').map(Number);
  const [endYear, endMonth, endDay] = range.endDate.split('-').map(Number);
  const start = new Date(startYear, startMonth - 1, startDay);
  const end = new Date(endYear, endMonth - 1, endDay);
  const startOptions: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
    ...(startYear !== endYear ? { year: 'numeric' } : {}),
  };
  const endOptions: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  };
  const startLabel = new Intl.DateTimeFormat('id-ID', startOptions).format(start);
  const endLabel = new Intl.DateTimeFormat('id-ID', endOptions).format(end);
  return `${startLabel} – ${endLabel}`;
}

export function formatNumberInput(value: number | string): string {
  const digits = String(value).replace(/\D/g, '');
  if (!digits) return '';
  return Number(digits).toLocaleString('id-ID');
}

export function parseNumberInput(value: string): number {
  const digits = value.replace(/\D/g, '');
  return digits ? Number(digits) : 0;
}

export function getTodayDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getCurrentMonthYear(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function formatDateIndo(dateStr: string): string {
  if (!dateStr) return '-';
  const [year, month, day] = dateStr.split('-').map(Number);
  if (!year || !month || !day) return dateStr;
  const date = new Date(year, month - 1, day);
  return date.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatMonthLabel(monthYear: string, short = false): string {
  const [year, month] = monthYear.split('-').map(Number);
  if (!year || !month) return monthYear;
  const date = new Date(year, month - 1, 1);
  return date.toLocaleDateString('id-ID', {
    month: short ? 'short' : 'long',
    year: 'numeric',
  });
}

export function getLastNMonths(endMonthYear: string, count: number): string[] {
  const [year, month] = endMonthYear.split('-').map(Number);
  const result: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(year, month - 1 - i, 1);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    result.push(`${y}-${m}`);
  }
  return result;
}

export function shiftMonthYear(monthYear: string, delta: number): string {
  const [year, month] = monthYear.split('-').map(Number);
  const d = new Date(year, month - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function getDaysInMonth(monthYear: string): number {
  const [year, month] = monthYear.split('-').map(Number);
  if (!year || !month) return 30;
  return new Date(year, month, 0).getDate();
}

export function formatCompactRupiah(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${(abs / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (abs >= 1_000_000) return `${(abs / 1_000_000).toFixed(1).replace(/\.0$/, '')}Jt`;
  if (abs >= 1_000) return `${Math.round(abs / 1_000)}Rb`;
  return String(Math.round(abs));
}

export function formatCompactIDR(amount: number): string {
  const abs = Math.abs(amount);
  if (abs >= 1_000_000) {
    return `${(abs / 1_000_000).toFixed(1).replace(/\.0$/, '').replace('.', ',')}Jt`;
  }
  if (abs >= 1_000) return `${Math.round(abs / 1_000)}Rb`;
  return String(amount);
}

export const ACCOUNT_TYPE_META: Record<
  AccountType,
  {
    label: string;
    groupTitle: string;
    description: string;
    householdRole: string;
    badgeClass: string;
    iconBg: string;
  }
> = {
  bank: {
    label: 'Bank',
    groupTitle: 'Rekening Bank',
    description: 'Rekening tabungan, gaji, dan dana darurat',
    householdRole: 'Termasuk Dana Likuid & Runway Dana Darurat rumah tangga.',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
    iconBg: 'bg-blue-100 text-blue-700',
  },
  ewallet: {
    label: 'E-Wallet',
    groupTitle: 'Dompet Digital',
    description: 'Saldo transaksi harian & pembayaran instan',
    householdRole: 'Termasuk Dana Likuid operasional belanja harian.',
    badgeClass: 'bg-purple-50 text-purple-700 border-purple-200',
    iconBg: 'bg-purple-100 text-purple-700',
  },
  cash: {
    label: 'Tunai',
    groupTitle: 'Uang Tunai',
    description: 'Uang fisik di dompet atau kas rumah',
    householdRole: 'Termasuk Dana Likuid fisik untuk kebutuhan mendesak.',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
    iconBg: 'bg-amber-100 text-amber-700',
  },
  investment: {
    label: 'Investasi',
    groupTitle: 'Investasi & Aset',
    description: 'Reksa dana, deposito, emas, atau saham',
    householdRole: 'Aset produktif jangka panjang untuk kekayaan bersih keluarga.',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    iconBg: 'bg-emerald-100 text-emerald-700',
  },
};

export const ACCOUNT_GROUP_ORDER: AccountType[] = ['bank', 'ewallet', 'cash', 'investment'];

export const QUICK_PICK_ACCOUNTS: Record<AccountType, string[]> = {
  bank: [
    'BCA',
    'Mandiri',
    'BNI',
    'BRI',
    'Bank Jago',
    'BSI',
    'CIMB Niaga',
    'SeaBank',
    'Permata',
    'Danamon',
    'BTN',
    'OCBC',
  ],
  ewallet: [
    'DANA',
    'OVO',
    'GoPay',
    'ShopeePay',
    'LinkAja',
    'AstraPay',
    'i.saku',
  ],
  cash: [
    'Dompet Tunai',
    'Kas Rumah Tangga',
    'Uang Belanja Harian',
    'Brankas Darurat',
  ],
  investment: [
    'Bibit Reksa Dana',
    'Deposito Bank',
    'Emas Antam',
    'RDN Saham',
    'SBN Ritel',
  ],
};

export const CHART_COLORS = [
  '#10b981',
  '#3b82f6',
  '#f59e0b',
  '#ef4444',
  '#8b5cf6',
  '#ec4899',
  '#06b6d4',
  '#84cc16',
  '#f97316',
  '#6366f1',
];

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportRowsToCsv(
  headers: readonly string[],
  rows: readonly (string | number)[][],
  fileName: string
): void {
  const csvContent =
    '\uFEFF' +
    [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName.toLowerCase().endsWith('.csv') ? fileName : `${fileName}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

type ExportableTransaction = Pick<Transaction, 'date' | 'type' | 'account_id' | 'amount'> &
  Partial<Pick<Transaction, 'to_account_id' | 'category_id' | 'note'>>;

export function exportTransactionsToCsv(
  transactions: readonly ExportableTransaction[],
  accounts: readonly Pick<Account, 'id' | 'name'>[],
  categories: readonly Pick<Category, 'id' | 'name'>[],
  monthYear: string
): void {
  const accountMap = new Map(accounts.map((a) => [a.id, a.name]));
  const categoryMap = new Map(categories.map((c) => [c.id, c.name]));

  const typeLabel: Record<string, string> = {
    income: 'Pemasukan',
    expense: 'Pengeluaran',
    transfer: 'Transfer',
  };

  const headers = ['Tanggal', 'Tipe', 'Dompet', 'Ke Dompet', 'Kategori', 'Jumlah (Rp)', 'Catatan'];
  const rows = transactions
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((tx) => [
      tx.date,
      typeLabel[tx.type] ?? tx.type,
      accountMap.get(tx.account_id) ?? '-',
      tx.to_account_id ? (accountMap.get(tx.to_account_id) ?? '-') : '-',
      tx.type === 'transfer'
        ? 'Transfer Antar Dompet'
        : tx.category_id
          ? (categoryMap.get(tx.category_id) ?? 'Lainnya')
          : 'Tanpa Kategori',
      Number(tx.amount),
      tx.note ?? '',
    ]);

  exportRowsToCsv(headers, rows, `transaksi-${monthYear}.csv`);
}
