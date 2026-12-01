import {
  Award,
  Book,
  Briefcase,
  Car,
  Coffee,
  Film,
  Gamepad2,
  Gift,
  GraduationCap,
  Heart,
  Home,
  Plane,
  PlusCircle,
  PiggyBank,
  Shirt,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Tag,
  TrendingUp,
  Utensils,
  Wallet,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';

export const CATEGORY_ICON_OPTIONS: Array<{ id: string; label: string; shortLabel?: string }> = [
  { id: 'utensils', label: 'Makan & Minum', shortLabel: 'Makan' },
  { id: 'car', label: 'Transportasi', shortLabel: 'Transp.' },
  { id: 'zap', label: 'Tagihan & Listrik', shortLabel: 'Tagihan' },
  { id: 'shopping-bag', label: 'Belanja' },
  { id: 'heart', label: 'Kesehatan', shortLabel: 'Sehat' },
  { id: 'home', label: 'Rumah' },
  { id: 'coffee', label: 'Kopi & Jajan', shortLabel: 'Kopi' },
  { id: 'film', label: 'Hiburan' },
  { id: 'book', label: 'Edukasi' },
  { id: 'plane', label: 'Travel' },
  { id: 'gift', label: 'Hadiah' },
  { id: 'smartphone', label: 'Pulsa & Data', shortLabel: 'Pulsa' },
  { id: 'shirt', label: 'Pakaian' },
  { id: 'sparkles', label: 'Perawatan', shortLabel: 'Rawat' },
  { id: 'briefcase', label: 'Gaji' },
  { id: 'trending-up', label: 'Investasi', shortLabel: 'Invest.' },
  { id: 'award', label: 'Bonus' },
  { id: 'piggy-bank', label: 'Tabungan' },
  { id: 'wallet', label: 'Dompet' },
  { id: 'tag', label: 'Umum' },
];

const ICON_MAP: Record<string, LucideIcon> = {
  utensils: Utensils,
  car: Car,
  zap: Zap,
  'shopping-bag': ShoppingBag,
  heart: Heart,
  home: Home,
  coffee: Coffee,
  film: Film,
  book: Book,
  plane: Plane,
  gift: Gift,
  smartphone: Smartphone,
  shirt: Shirt,
  sparkles: Sparkles,
  briefcase: Briefcase,
  'trending-up': TrendingUp,
  award: Award,
  'piggy-bank': PiggyBank,
  wallet: Wallet,
  tag: Tag,
  'gamepad-2': Gamepad2,
  'graduation-cap': GraduationCap,
  wrench: Wrench,
  'plus-circle': PlusCircle,
};

const ICON_ALIASES: Record<string, string> = {
  makan: 'utensils',
  'makan-minum': 'utensils',
  'makan-&-minum': 'utensils',
  transportasi: 'car',
  transport: 'car',
  tagihan: 'zap',
  listrik: 'zap',
  'tagihan-listrik': 'zap',
  'tagihan-&-listrik': 'zap',
  belanja: 'shopping-bag',
  kesehatan: 'heart',
  rumah: 'home',
  kopi: 'coffee',
  'kopi-jajan': 'coffee',
  'kopi-&-jajan': 'coffee',
  hiburan: 'film',
  edukasi: 'book',
  pendidikan: 'book',
  travel: 'plane',
  hadiah: 'gift',
  'pulsa-data': 'smartphone',
  'pulsa-&-data': 'smartphone',
  'pulsa/data': 'smartphone',
  pakaian: 'shirt',
  perawatan: 'sparkles',
  gaji: 'briefcase',
  investasi: 'trending-up',
  bonus: 'award',
  tabungan: 'piggy-bank',
  dompet: 'wallet',
  umum: 'tag',
  lainnya: 'tag',
};

const CATEGORY_NAME_RULES: Array<{ pattern: RegExp; icon: string }> = [
  { pattern: /makan|minum|food|dining|restoran|restaurant/, icon: 'utensils' },
  { pattern: /transport|kendaraan|bensin|bbm|ojek|taxi|grab|gojek/, icon: 'car' },
  { pattern: /tagihan|listrik|utilitas|utility|bill|air bersih/, icon: 'zap' },
  { pattern: /belanja|sembako|grocery|shopping/, icon: 'shopping-bag' },
  { pattern: /kesehatan|sehat|obat|medis|health/, icon: 'heart' },
  { pattern: /rumah|sewa|kos|properti|home/, icon: 'home' },
  { pattern: /kopi|jajan|snack|cafe|kafe/, icon: 'coffee' },
  { pattern: /hiburan|film|game|entertainment/, icon: 'film' },
  { pattern: /edukasi|pendidikan|sekolah|buku|kursus|education/, icon: 'book' },
  { pattern: /travel|liburan|pesawat|hotel|wisata/, icon: 'plane' },
  { pattern: /hadiah|kado|gift/, icon: 'gift' },
  { pattern: /pulsa|data seluler|paket data/, icon: 'smartphone' },
  { pattern: /pakaian|baju|fashion|clothing/, icon: 'shirt' },
  { pattern: /perawatan|salon|skincare|kecantikan|beauty/, icon: 'sparkles' },
  { pattern: /gaji|salary|payroll/, icon: 'briefcase' },
  { pattern: /investasi|investment|saham|reksa dana/, icon: 'trending-up' },
  { pattern: /bonus|reward|penghargaan/, icon: 'award' },
  { pattern: /tabungan|saving|dana darurat/, icon: 'piggy-bank' },
  { pattern: /dompet|wallet/, icon: 'wallet' },
];

function normalizeIconName(value?: string | null): string {
  return value?.trim().toLowerCase().replace(/[\s_]+/g, '-') ?? '';
}

function inferIconFromCategoryName(categoryName?: string | null): string | undefined {
  const normalizedName = categoryName?.trim().toLowerCase();
  if (!normalizedName) return undefined;
  return CATEGORY_NAME_RULES.find(({ pattern }) => pattern.test(normalizedName))?.icon;
}

export function renderCategoryIcon(
  iconName?: string | null,
  categoryName?: string | null,
  className = 'h-4 w-4'
) {
  const resolvedIcon = resolveCategoryIconName(iconName, categoryName);
  const Icon = ICON_MAP[resolvedIcon] ?? Tag;
  return <Icon className={className} aria-hidden="true" />;
}

export function resolveCategoryIconName(
  iconName?: string | null,
  categoryName?: string | null
): string {
  const normalizedIcon = normalizeIconName(iconName);
  return (
    ICON_ALIASES[normalizedIcon] ??
    (ICON_MAP[normalizedIcon] ? normalizedIcon : inferIconFromCategoryName(categoryName)) ??
    'tag'
  );
}
