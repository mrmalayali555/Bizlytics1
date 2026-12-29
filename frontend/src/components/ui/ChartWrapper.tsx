import type React from 'react';

interface ChartWrapperProps {
  title: string;
  subtitle?: string;
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
}

export function ChartWrapper({ title, subtitle, rightSlot, children }: ChartWrapperProps) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-base font-bold text-slate-900">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-slate-600">{subtitle}</p>}
        </div>
        {rightSlot}
      </div>
      <div className="w-full min-w-0 overflow-hidden">{children}</div>
    </section>
  );
}
