interface StatCardProps {
  label: string;
  value: string;
  deltaText?: string;
  deltaPositive?: boolean;
  helperText?: string;
  tone?: 'default' | 'good' | 'warn' | 'danger';
}

const TONE_RING = {
  default: 'border-slate-200 bg-white',
  good: 'border-emerald-200 bg-emerald-50/40',
  warn: 'border-amber-200 bg-amber-50/40',
  danger: 'border-rose-200 bg-rose-50/40',
};

export function StatCard({
  label,
  value,
  deltaText,
  deltaPositive,
  helperText,
  tone = 'default',
}: StatCardProps) {
  return (
    <div className={`rounded-xl border p-3.5 shadow-sm ${TONE_RING[tone]}`}>
      <p className="text-xs font-medium text-slate-600 truncate">{label}</p>
      <div className="mt-1.5 flex items-baseline justify-between gap-2">
        <p className="text-xl font-extrabold tracking-tight text-slate-900 tabular-nums">{value}</p>
        {deltaText && (
          <span
            className={`text-xs font-bold tabular-nums ${
              deltaPositive === undefined
                ? 'text-slate-600'
                : deltaPositive
                ? 'text-emerald-700'
                : 'text-rose-700'
            }`}
          >
            {deltaText}
          </span>
        )}
      </div>
      {helperText && <p className="mt-1 text-[11px] text-slate-500">{helperText}</p>}
    </div>
  );
}
