import {
  ArrowLeftRight,
  BarChart3,
  HandCoins,
  Landmark,
  LayoutDashboard,
  PieChart,
  Target,
  Wallet,
} from 'lucide-react';
import type { NavTab } from '@/types/finance';

export type MobileMenuId = Exclude<NavTab, 'dashboard'>;

interface NavigationItem {
  id: NavTab;
  label: string;
  shortLabel: string;
  icon: typeof LayoutDashboard;
}

interface FeatureNavigationItem extends Omit<NavigationItem, 'id'> {
  id: MobileMenuId;
}

export const FEATURE_NAV_ITEMS: FeatureNavigationItem[] = [
  { id: 'analysis', label: 'Analisis', shortLabel: 'Analisis', icon: BarChart3 },
  { id: 'transactions', label: 'Transaksi', shortLabel: 'Transaksi', icon: ArrowLeftRight },
  { id: 'wallets', label: 'Dompet', shortLabel: 'Dompet', icon: Wallet },
  { id: 'budgets', label: 'Anggaran', shortLabel: 'Anggaran', icon: PieChart },
  { id: 'assets', label: 'Dashboard Aset', shortLabel: 'Aset', icon: Landmark },
  { id: 'savings', label: 'Target Tabungan', shortLabel: 'Target', icon: Target },
  { id: 'debts', label: 'Hutang & Piutang', shortLabel: 'Hutang', icon: HandCoins },
];

export const NAV_ITEMS: NavigationItem[] = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Beranda', icon: LayoutDashboard },
  ...FEATURE_NAV_ITEMS,
];

export const DEFAULT_MOBILE_GRID_MENUS: MobileMenuId[] = FEATURE_NAV_ITEMS.map(
  ({ id }) => id
);

export const DEFAULT_MOBILE_BOTTOM_MENUS: MobileMenuId[] = [
  'transactions',
  'analysis',
  'wallets',
];

export function normalizeMobileMenuSelection(
  value: unknown,
  fallback: readonly MobileMenuId[],
  maxItems = FEATURE_NAV_ITEMS.length
): MobileMenuId[] {
  if (value === null || value === undefined || !Array.isArray(value)) {
    return [...fallback];
  }

  const validIds = new Set<string>(FEATURE_NAV_ITEMS.map(({ id }) => id));
  const uniqueIds = value.filter(
    (item, index): item is MobileMenuId =>
      typeof item === 'string' &&
      validIds.has(item) &&
      value.indexOf(item) === index
  );

  return uniqueIds.slice(0, maxItems);
}
