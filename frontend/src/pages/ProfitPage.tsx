import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useTranslation } from 'react-i18next';
import type { OverviewPeriod } from '@contracts/types';
import { useProfitIntelligence } from '@/api/hooks';
import { ChartWrapper, RecommendationPanel, StatCard, StateBoundary } from '@/components/ui';
import { formatINR, formatINRCompact } from '@/utils/formatters';

export function ProfitPage() {
  const { t } = useTranslation();
  const [period, setPeriod] = useState<OverviewPeriod>('30d');

  const profitQ = useProfitIntelligence(period);
  const data = profitQ.data;
  const isEmpty = !profitQ.isLoading && !profitQ.isError && (!data || data.category_profits.length === 0);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 sm:text-2xl">{t('profit.title')}</h1>
          <p className="text-sm text-slate-600">{t('profit.subtitle')}</p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
          {(['7d', '30d', '90d'] as OverviewPeriod[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={`touch-target rounded-md px-3 py-1.5 text-xs font-bold uppercase ${
                period === p ? 'bg-brand-600 text-white' : 'text-slate-600'
              }`}
            >
              {p}
            </button>
          ))}
        </div>
      </header>

      <StateBoundary
        isLoading={profitQ.isLoading}
        isError={profitQ.isError}
        isEmpty={isEmpty}
        dataQuality={data?.data_quality}
        onRetry={() => void profitQ.refetch()}
      >
        {data && (
          <>
            <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <StatCard label="Net Sales" value={formatINRCompact(data.summary.net_sales_inr)} />
              <StatCard label="Cost of Goods (COGS)" value={formatINRCompact(data.summary.cogs_inr)} />
              <StatCard
                label="Gross Profit"
                value={formatINRCompact(data.summary.gross_profit_inr)}
                helperText="Net Sales − COGS"
                tone="good"
              />
              <StatCard
                label="Gross Margin"
                value={`${data.summary.gross_margin_pct}%`}
                helperText="Profit / Net Sales"
              />
              <StatCard
                label="Discount Impact"
                value={formatINRCompact(data.summary.discount_impact_inr)}
                tone="warn"
              />
              <StatCard
                label="Returns + Slow Capital"
                value={formatINRCompact(data.summary.return_impact_inr + data.summary.slow_moving_capital_inr)}
                helperText={`Returns ${formatINRCompact(data.summary.return_impact_inr)}`}
                tone="danger"
              />
            </section>

            {/* Category Revenue vs Gross Profit vs Margin */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <ChartWrapper
                title="Category Revenue vs Gross Profit"
                subtitle="Distinguishes high-revenue staples from high-profit categories"
              >
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.category_profits} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis
                        dataKey="category"
                        tick={{ fontSize: 9 }}
                        tickFormatter={(c: string) => c.split(' ')[0]}
                      />
                      <YAxis
                        tick={{ fontSize: 10 }}
                        width={48}
                        tickFormatter={(v: number) => `₹${(v / 100000).toFixed(1)}L`}
                      />
                      <Tooltip formatter={(val: unknown, name: string) => [formatINR(Number(val)), name]} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="net_sales_inr" fill="#94a3b8" radius={[4, 4, 0, 0]} name="Net Sales" />
                      <Bar dataKey="gross_profit_inr" fill="#059669" radius={[4, 4, 0, 0]} name="Gross Profit" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </ChartWrapper>

              <ChartWrapper
                title="Category Gross Margin (%)"
                subtitle="Margin percentage earned per category"
              >
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={data.category_profits}
                      layout="vertical"
                      margin={{ top: 4, right: 16, left: 8, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis type="number" tick={{ fontSize: 10 }} tickFormatter={(v: number) => `${v}%`} />
                      <YAxis dataKey="category" type="category" width={128} tick={{ fontSize: 10 }} />
                      <Tooltip formatter={(val: unknown) => [`${val}%`, 'Gross Margin']} />
                      <Bar dataKey="margin_pct" fill="#0284c7" radius={[0, 4, 4, 0]} name="Margin %" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </ChartWrapper>
            </div>

            {/* Declining Margin Products & Top Profit Products */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <section className="rounded-2xl border border-rose-200 bg-white p-4 shadow-sm overflow-x-auto">
                <h2 className="text-base font-bold text-slate-900">Products with Declining Margins</h2>
                <p className="mb-3 text-xs text-slate-600">Margin erosion caused by discounting &amp; spoilage returns</p>
                <table className="min-w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 pr-2 font-semibold">Product</th>
                      <th className="py-2 px-2 font-semibold text-right">Margin</th>
                      <th className="py-2 px-2 font-semibold text-right">Shift</th>
                      <th className="py-2 pl-2 font-semibold text-right">Disc + Ret</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.declining_margin_products.map((p) => (
                      <tr key={p.product_id}>
                        <td className="py-2 pr-2 font-semibold text-slate-900">{p.name}</td>
                        <td className="py-2 px-2 text-right tabular-nums">{p.margin_pct}%</td>
                        <td className="py-2 px-2 text-right tabular-nums font-bold text-rose-700">
                          {p.margin_change_pct}%
                        </td>
                        <td className="py-2 pl-2 text-right tabular-nums text-slate-700">
                          {formatINR(p.discount_given_inr + p.return_loss_inr)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm overflow-x-auto">
                <h2 className="text-base font-bold text-slate-900">Slow-Moving Capital Tied Up</h2>
                <p className="mb-3 text-xs text-slate-600">Stock sitting unsold ≥45 days that restricts cash</p>
                <table className="min-w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 pr-2 font-semibold">Product</th>
                      <th className="py-2 px-2 font-semibold text-right">Days Idle</th>
                      <th className="py-2 pl-2 font-semibold text-right">Capital Tied</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.slow_moving_capital.map((s) => (
                      <tr key={s.product_id}>
                        <td className="py-2 pr-2">
                          <p className="font-semibold text-slate-900">{s.name}</p>
                          <p className="text-[11px] text-slate-500">{s.suggested_clearance_action}</p>
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums font-bold text-amber-800">
                          {s.days_since_last_sale}d
                        </td>
                        <td className="py-2 pl-2 text-right tabular-nums font-bold text-slate-900">
                          {formatINR(s.tied_up_capital_inr)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            </div>

            <RecommendationPanel recommendation={data.top_recommendation} />
          </>
        )}
      </StateBoundary>
    </div>
  );
}
