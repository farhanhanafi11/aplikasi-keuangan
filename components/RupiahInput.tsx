'use client';

import { formatNumberInput, parseNumberInput } from '@/lib/format';

interface RupiahInputProps {
  value: number;
  onChange: (value: number) => void;
  placeholder?: string;
  required?: boolean;
  id?: string;
  className?: string;
  autoFocus?: boolean;
}

export function RupiahInput({
  value,
  onChange,
  placeholder = '0',
  required = false,
  id,
  className = '',
  autoFocus = false,
}: RupiahInputProps) {
  const displayValue = value > 0 ? formatNumberInput(value) : '';

  return (
    <div className="relative">
      <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-500 select-none">
        Rp
      </span>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        required={required}
        autoFocus={autoFocus}
        value={displayValue}
        onChange={(e) => onChange(parseNumberInput(e.target.value))}
        placeholder={placeholder}
        className={`w-full pl-10 pr-3.5 py-2.5 border border-slate-300 rounded-xl text-slate-800 font-medium placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 bg-white ${className}`}
      />
    </div>
  );
}
