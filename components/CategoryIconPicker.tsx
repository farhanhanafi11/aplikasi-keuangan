'use client';

import { CATEGORY_ICON_OPTIONS, renderCategoryIcon } from '@/lib/categoryIcons';

interface CategoryIconPickerProps {
  value: string;
  onChange: (iconName: string) => void;
}

export function CategoryIconPicker({ value, onChange }: CategoryIconPickerProps) {
  return (
    <div className="grid max-h-56 grid-cols-4 gap-2 overflow-y-auto p-1 sm:grid-cols-5">
      {CATEGORY_ICON_OPTIONS.map((option) => {
        const selected = value === option.id;
        return (
          <button
            key={option.id}
            type="button"
            aria-label={`Pilih ikon ${option.label}`}
            aria-pressed={selected}
            onClick={() => onChange(option.id)}
            className={`flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl border p-2 text-center transition ${
              selected
                ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
            title={option.label}
          >
            {renderCategoryIcon(option.id, option.label, 'h-5 w-5')}
            <span className="w-full truncate text-[10px] font-medium leading-tight">
              {option.shortLabel ?? option.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
