import { renderCategoryIcon } from '@/lib/categoryIcons';

interface CategoryIconProps {
  icon?: string | null;
  categoryName?: string | null;
  className?: string;
}

export function CategoryIcon({
  icon,
  categoryName,
  className = 'w-4 h-4',
}: CategoryIconProps) {
  return <>{renderCategoryIcon(icon, categoryName, className)}</>;
}
