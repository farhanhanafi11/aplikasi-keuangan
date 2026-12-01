'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';

interface CustomDatePickerProps {
  mode: 'date' | 'month';
  value?: string | Date | null;
  onChange: (value: string) => void;
  className?: string;
}

interface CalendarView {
  year: number;
  month: number;
}

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

const WEEKDAYS = ['MIN', 'SEN', 'SEL', 'RAB', 'KAM', 'JUM', 'SAB'];

function getTodayDate(): string {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(
    today.getDate()
  ).padStart(2, '0')}`;
}

export function normalizeDateString(raw: unknown, mode: 'date' | 'month'): string {
  const today = getTodayDate();
  const fallback = mode === 'date' ? today : today.slice(0, 7);

  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return fallback;
    const date = `${raw.getFullYear()}-${String(raw.getMonth() + 1).padStart(2, '0')}-${String(
      raw.getDate()
    ).padStart(2, '0')}`;
    return mode === 'date' ? date : date.slice(0, 7);
  }

  if (typeof raw !== 'string' || raw.trim() === '') return fallback;

  const trimmed = raw.trim();
  const datePart = trimmed.includes('T') ? trimmed.slice(0, trimmed.indexOf('T')) : trimmed;
  const normalized = mode === 'month' ? datePart.slice(0, 7) : datePart.slice(0, 10);
  if (mode === 'month') {
    const match = /^(\d{4})-(\d{2})$/.exec(normalized);
    if (match && Number(match[2]) >= 1 && Number(match[2]) <= 12) return normalized;
    return fallback;
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(normalized);
  if (!match) return fallback;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(year, month - 1, day);
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    return fallback;
  }
  return normalized;
}

function getCalendarView(raw: unknown, mode: 'date' | 'month'): CalendarView {
  const safeValue = normalizeDateString(raw, mode);
  const parts = safeValue.split('-').map(Number);
  const year = parts[0];
  const month = parts[1];
  return { year, month };
}

function formatMonth(year: number, month: number): string {
  return new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' }).format(
    new Date(year, month - 1, 1)
  );
}

function formatDate(value: string): string {
  const [year, month, day] = value.split('-').map(Number);
  if (!year || !month || !day) return 'Pilih tanggal';
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(year, month - 1, day));
}

function formatMonthValue(value: string): string {
  const [year, month] = value.split('-').map(Number);
  if (!year || !month || month < 1 || month > 12) return 'Pilih bulan';
  return formatMonth(year, month);
}

function toDateValue(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;
}

export function CustomDatePicker({
  mode,
  value,
  onChange,
  className,
}: CustomDatePickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [view, setView] = useState(() => getCalendarView(value, mode));

  useEffect(() => {
    const safeValue = normalizeDateString(value, mode);
    if (!isOpen) setView(getCalendarView(safeValue, mode));
  }, [isOpen, mode, value]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  const today = getTodayDate();
  const safeValue = normalizeDateString(value, mode);
  const triggerLabel =
    mode === 'date' ? formatDate(safeValue) : formatMonthValue(safeValue);
  const triggerButton = (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-expanded={isOpen}
      onClick={() => setIsOpen(true)}
      className={`inline-flex min-w-0 cursor-pointer items-center gap-2 text-left tabular-nums text-slate-100 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
        className ?? 'w-full justify-between rounded-xl px-3 py-2.5 text-sm'
      }`}
    >
      <span className="min-w-0 flex-1 truncate">{triggerLabel}</span>
      <Calendar className="h-4 w-4 shrink-0 text-emerald-400" />
    </button>
  );

  if (!isOpen) return triggerButton;
  if (typeof document === 'undefined') return triggerButton;

  const firstWeekday = new Date(view.year, view.month - 1, 1).getDay();
  const daysInMonth = new Date(view.year, view.month, 0).getDate();
  const calendarCellCount = Math.ceil((firstWeekday + daysInMonth) / 7) * 7;
  const calendarDateCells = Array.from({ length: calendarCellCount }, (_, index) => {
    const date = new Date(view.year, view.month - 1, index - firstWeekday + 1);
    return {
      date: toDateValue(date),
      day: date.getDate(),
      inViewMonth: date.getMonth() === view.month - 1,
    };
  });

  const moveView = (delta: number) => {
    if (mode === 'month') {
      setView((current) => ({ ...current, year: current.year + delta }));
      return;
    }
    setView((current) => {
      const next = new Date(current.year, current.month - 1 + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() + 1 };
    });
  };

  const selectDate = (date: string) => {
    onChange(date);
    setIsOpen(false);
  };

  const selectMonth = (year: number, month: number) => {
    onChange(`${year}-${String(month).padStart(2, '0')}`);
    setIsOpen(false);
  };

  return (
    <>
      {triggerButton}
      {createPortal(
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[3px]"
          onClick={(event) => {
            if (event.target === event.currentTarget) setIsOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label={mode === 'date' ? 'Pilih tanggal' : 'Pilih bulan'}
            className="w-full max-w-[320px] rounded-2xl border border-white/[0.1] bg-slate-800 p-5 text-slate-100 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="flex items-center justify-between gap-2">
              <button
                type="button"
                aria-label={mode === 'date' ? 'Bulan sebelumnya' : 'Tahun sebelumnya'}
                onClick={() => moveView(-1)}
                className="rounded-lg p-2 text-slate-300 transition hover:bg-white/[0.08] hover:text-slate-50"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <h2 className="text-sm font-bold text-slate-50">
                {mode === 'date' ? formatMonth(view.year, view.month) : view.year}
              </h2>
              <button
                type="button"
                aria-label={mode === 'date' ? 'Bulan berikutnya' : 'Tahun berikutnya'}
                onClick={() => moveView(1)}
                className="rounded-lg p-2 text-slate-300 transition hover:bg-white/[0.08] hover:text-slate-50"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </header>

            {mode === 'date' ? (
              <>
                <div className="mt-3 grid grid-cols-7">
                  {WEEKDAYS.map((weekday) => (
                    <span
                      key={weekday}
                      className="py-2 text-center text-[11px] font-semibold text-slate-400"
                    >
                      {weekday}
                    </span>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-y-1">
                  {calendarDateCells.map(({ date, day, inViewMonth }) => {
                    const isSelected = safeValue === date;
                    const isToday = today === date;
                    return (
                      <button
                        key={date}
                        type="button"
                        aria-label={formatDate(date)}
                        aria-pressed={isSelected}
                        onClick={() => selectDate(date)}
                        className={`mx-auto flex h-9 w-9 items-center justify-center rounded-full text-xs transition ${
                          isSelected
                            ? 'bg-emerald-500 font-bold text-slate-950'
                            : isToday
                              ? 'text-emerald-400 ring-1 ring-emerald-400/60 hover:bg-white/[0.08]'
                              : `${inViewMonth ? 'text-slate-200' : 'text-slate-500'} hover:bg-white/[0.08]`
                        }`}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIsOpen(false)}
                    className="rounded-xl bg-slate-700/80 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={() => selectDate(today)}
                    className="rounded-xl border border-emerald-500/30 bg-emerald-500/15 py-2 text-xs font-semibold text-emerald-400 transition hover:bg-emerald-500/25"
                  >
                    Hari Ini
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="my-3 grid grid-cols-3 gap-2">
                  {MONTHS_SHORT.map((monthName, index) => {
                    const month = index + 1;
                    const isSelected =
                      Number(safeValue.split('-')[0]) === view.year &&
                      Number(safeValue.split('-')[1]) === month;
                    return (
                      <button
                        key={monthName}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => selectMonth(view.year, month)}
                        className={`rounded-xl py-2.5 text-xs transition ${
                          isSelected
                            ? 'bg-emerald-500 font-bold text-slate-950'
                            : 'bg-slate-900/50 text-slate-200 hover:bg-white/[0.08]'
                        }`}
                      >
                        {monthName}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIsOpen(false)}
                    className="rounded-xl bg-slate-700/80 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={() => selectMonth(Number(today.slice(0, 4)), Number(today.slice(5, 7)))}
                    className="rounded-xl border border-emerald-500/30 bg-emerald-500/15 py-2 text-xs font-semibold text-emerald-400 transition hover:bg-emerald-500/25"
                  >
                    Bulan Ini
                  </button>
                </div>
              </>
            )}
          </section>
        </div>,
        document.body
      )}
    </>
  );
}
