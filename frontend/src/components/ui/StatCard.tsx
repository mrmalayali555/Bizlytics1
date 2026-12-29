interface StatCardProps {
  label: string;
  value: string;
  badgeText?: string;
  badgeTone?: 'teal' | 'warning' | 'error' | 'accent' | 'neutral';
  helperText?: string;
  valueTone?: 'default' | 'error' | 'warning' | 'accent' | 'teal';
}

const BADGE_CLASSES = {
  teal: 'bg-teal-soft text-on-teal-soft',
  warning: 'bg-warning-soft text-on-warning-soft',
  error: 'bg-error-soft text-on-error-soft',
  accent: 'bg-accent-soft text-on-accent-soft',
  neutral: 'bg-surface-subtle text-on-surface-subtle',
};

const VALUE_CLASSES = {
  default: 'text-on-surface',
  error: 'text-error',
  warning: 'text-warning',
  accent: 'text-accent',
  teal: 'text-teal',
};

export function StatCard({
  label,
  value,
  badgeText,
  badgeTone = 'teal',
  helperText,
  valueTone = 'default',
}: StatCardProps) {
  return (
    <article className="card-surface flex h-full flex-col justify-between gap-2 p-5">
      <header className="flex items-center justify-between gap-2">
        <h2 className="text-[13px] font-semibold text-text-secondary truncate">{label}</h2>
        {badgeText && (
          <span
            className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-[12px] font-medium tabular-nums ${BADGE_CLASSES[badgeTone]}`}
          >
            {badgeText}
          </span>
        )}
      </header>
      <p className={`text-[26px] font-bold leading-tight tracking-tight tabular-nums lg:text-[30px] ${VALUE_CLASSES[valueTone]}`}>
        {value}
      </p>
      {helperText && <p className="text-[13px] text-text-secondary">{helperText}</p>}
    </article>
  );
}
