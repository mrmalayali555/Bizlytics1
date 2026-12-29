import type React from 'react';

interface ChartWrapperProps {
  title: string;
  subtitle?: string;
  rightSlot?: React.ReactNode;
  footerSlot?: React.ReactNode;
  children: React.ReactNode;
}

export function ChartWrapper({
  title,
  subtitle,
  rightSlot,
  footerSlot,
  children,
}: ChartWrapperProps) {
  return (
    <section className="card-surface flex flex-col gap-4 p-5">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold text-on-surface">{title}</h3>
          {subtitle && <p className="mt-0.5 text-[13px] text-text-secondary">{subtitle}</p>}
        </div>
        {rightSlot}
      </header>
      <div className="w-full min-w-0 overflow-hidden">{children}</div>
      {footerSlot && (
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-[12px] text-text-secondary">
          {footerSlot}
        </footer>
      )}
    </section>
  );
}
