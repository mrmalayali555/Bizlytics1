import { useEffect, useState } from 'react';
import { Calendar, SlidersHorizontal, X } from 'lucide-react';
import {
  clampIsoDate,
  computeCustomRangeFromDays,
  createPeriodFilter,
  formatIsoShort,
  getInclusiveDayCount,
  type PeriodFilterValue,
  type PeriodMode,
} from '@/utils/dateFilter';

interface CustomPeriodFilterProps {
  value: PeriodFilterValue;
  onChange: (next: PeriodFilterValue) => void;
  minDate?: string;
  maxDate?: string;
  modes?: PeriodMode[];
  compact?: boolean;
  className?: string;
}

const DEFAULT_MODES: PeriodMode[] = ['7d', '30d', '90d', '365d', '730d', '1095d', 'custom'];

function labelForMode(mode: PeriodMode): string {
  if (mode === '1095d') return '3Y';
  if (mode === '730d') return '2Y';
  if (mode === '365d') return '1Y';
  if (mode === 'all') return 'All';
  if (mode === 'custom') return 'Custom';
  return mode.toUpperCase();
}

/**
 * Unified preset + customizable Date Range & Last-N-Days filter control.
 */
export function CustomPeriodFilter({
  value,
  onChange,
  minDate = '2023-12-31',
  maxDate = '2026-12-29',
  modes = DEFAULT_MODES,
  compact = false,
  className = '',
}: CustomPeriodFilterProps) {
  const [panelOpen, setPanelOpen] = useState(value.mode === 'custom');
  const [customDaysInput, setCustomDaysInput] = useState(() =>
    String(getInclusiveDayCount(value.startDate, value.endDate))
  );

  useEffect(() => {
    setCustomDaysInput(String(getInclusiveDayCount(value.startDate, value.endDate)));
    if (value.mode === 'custom') setPanelOpen(true);
  }, [value.mode, value.startDate, value.endDate]);

  const activeDayCount = getInclusiveDayCount(value.startDate, value.endDate);

  const handlePresetClick = (mode: PeriodMode) => {
    if (mode === 'custom') {
      setPanelOpen((prev) => (value.mode === 'custom' ? !prev : true));
      if (value.mode !== 'custom') {
        onChange({
          mode: 'custom',
          startDate: value.startDate || minDate,
          endDate: value.endDate || maxDate,
        });
      }
      return;
    }
    setPanelOpen(false);
    onChange(createPeriodFilter(mode, minDate, maxDate));
  };

  const handleDateChange = (which: 'start' | 'end', rawDate: string) => {
    if (!rawDate) return;
    const clamped = clampIsoDate(rawDate, minDate, maxDate);
    let nextStart = which === 'start' ? clamped : value.startDate;
    let nextEnd = which === 'end' ? clamped : value.endDate;
    if (nextStart > nextEnd) {
      if (which === 'start') nextEnd = nextStart;
      else nextStart = nextEnd;
    }
    onChange({
      mode: 'custom',
      startDate: nextStart,
      endDate: nextEnd,
    });
  };

  const handleApplyDays = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number(customDaysInput);
    if (!Number.isFinite(parsed) || parsed < 1) return;
    onChange(computeCustomRangeFromDays(parsed, minDate, maxDate));
  };

  return (
    <div className={`relative inline-flex flex-col items-end gap-2 ${className}`}>
      <div className="flex flex-wrap items-center gap-1.5">
        <div className="inline-flex flex-wrap items-center rounded-lg border border-border bg-surface p-0.5">
          {modes.map((m) => {
            const active = value.mode === m;
            return (
              <button
                key={m}
                type="button"
                onClick={() => handlePresetClick(m)}
                aria-pressed={active}
                className={`inline-flex items-center gap-1 rounded-md font-semibold transition ${
                  compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1 text-[11px]'
                } ${
                  active
                    ? 'bg-surface-card text-on-surface shadow-sm'
                    : 'text-text-secondary hover:text-on-surface'
                }`}
              >
                {m === 'custom' && <SlidersHorizontal className="h-3 w-3" />}
                <span>
                  {m === 'custom' && active
                    ? `Custom (${activeDayCount}D)`
                    : labelForMode(m)}
                </span>
              </button>
            );
          })}
        </div>

        {value.mode === 'custom' && (
          <button
            type="button"
            onClick={() => setPanelOpen((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md border border-accent/30 bg-accent-soft px-2 py-1 text-[10px] font-semibold text-accent"
            title="Edit custom date range"
          >
            <Calendar className="h-3 w-3" />
            <span>
              {formatIsoShort(value.startDate)}–{formatIsoShort(value.endDate)}
            </span>
          </button>
        )}
      </div>

      {panelOpen && (
        <div
          role="region"
          aria-label="Custom date range customization"
          className={`${
            compact ? 'z-30 sm:absolute sm:right-0 sm:top-full sm:mt-1.5 w-full sm:w-[360px] shadow-lg' : 'w-full'
          } rounded-xl border border-border bg-white p-3 space-y-2.5 text-[11px]`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-primary flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-accent" />
              Customize Analysis Window
            </span>
            <button
              type="button"
              onClick={() => setPanelOpen(false)}
              aria-label="Close custom filter panel"
              className="rounded p-0.5 text-text-secondary hover:bg-surface-subtle hover:text-on-surface"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="flex flex-col gap-1 font-semibold text-text-secondary">
              <span>From Date</span>
              <input
                type="date"
                aria-label="Custom start date"
                min={minDate}
                max={value.endDate || maxDate}
                value={value.startDate}
                onChange={(e) => handleDateChange('start', e.target.value)}
                className="h-8 rounded-md border border-border bg-surface px-2 text-[12px] font-medium text-on-surface"
              />
            </label>
            <label className="flex flex-col gap-1 font-semibold text-text-secondary">
              <span>To Date</span>
              <input
                type="date"
                aria-label="Custom end date"
                min={value.startDate || minDate}
                max={maxDate}
                value={value.endDate}
                onChange={(e) => handleDateChange('end', e.target.value)}
                className="h-8 rounded-md border border-border bg-surface px-2 text-[12px] font-medium text-on-surface"
              />
            </label>
          </div>

          <form onSubmit={handleApplyDays} className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-2">
            <span className="font-semibold text-text-secondary">Or last</span>
            <input
              type="number"
              aria-label="Custom trailing days"
              min={1}
              max={1095}
              value={customDaysInput}
              onChange={(e) => setCustomDaysInput(e.target.value)}
              className="h-7 w-16 rounded-md border border-border bg-surface px-2 text-center text-[12px] font-semibold text-on-surface tabular-nums"
            />
            <span className="font-semibold text-text-secondary">days</span>
            <button
              type="submit"
              className="rounded-md bg-primary px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-accent"
            >
              Apply
            </button>
            <span className="ml-auto text-[10px] text-text-secondary tabular-nums">
              {activeDayCount} day(s) selected
            </span>
          </form>
        </div>
      )}
    </div>
  );
}
