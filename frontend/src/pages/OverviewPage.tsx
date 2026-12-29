import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useTranslation } from 'react-i18next';
import type { OverviewPeriod } from '@contracts/types';
import { useOverviewSummary } from '@/api/hooks';
import { ChartWrapper, RecommendationPanel, StatCard, StateBoundary } from '@/components/ui';
import { formatINR, formatINRCompact, formatPctDelta } from '@/utils/formatters';

export function OverviewPage() {
  const { t } = useTranslation();
  const [period, setPeriod] = useState<OverviewPeriod>('30d');
  const [chartGranularity, setChartGranularity] = useState<'daily' | 'weekly'>('daily');

  const overviewQ = useOverviewSummary(period);
  const data = overviewQ.data;

  const isEmpty = !overviewQ.isLoading && !overviewQ.isError && (!data || data.daily_revenue_series.length === 0);
  const revenueSeries =
    chartGranularity === 'weekly' ? data?.weekly_revenue_series || [] : data?.daily_revenue_series || [];

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 sm:text-2xl">{t('overview.title')}</h1>
          <p className="text-sm text-slate-600">{data?.store_name || t('overview.subtitle')}</p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
          {(['7d', '30d', '90d'] as OverviewPeriod[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={`touch-target rounded-md px-3 py-1.5 text-xs font-bold uppercase ${
                period === p ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {p}
            </button>
          ))}
        </div>
      </header>

      <StateBoundary
        isLoading={overviewQ.isLoading}
        isError={overviewQ.isError}
        isEmpty={isEmpty}
        dataQuality={data?.data_quality}
        errorMessage={overviewQ.error?.message}
        onRetry={() => void overviewQ.refetch()}
      >
        {data && (
          <>
            {/* 6 Calculated KPIs */}
            <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <StatCard
                label="Today's Sales"
                value={formatINRCompact(data.kpis.todays_sales_inr)}
                helperText="Latest POS close"
              />
              <StatCard
                label={`Total Sales (${period})`}
                value={formatINRCompact(data.kpis.period_sales_inr)}
                deltaText={formatPctDelta(data.kpis.sales_vs_previous_period_pct)}
                deltaPositive={data.kpis.sales_vs_previous_period_pct >= 0}
                helperText="vs previous period"
              />
              <StatCard
                label="Gross Profit"
                value={formatINRCompact(data.kpis.gross_profit_inr)}
                deltaText={formatPctDelta(data.kpis.profit_vs_previous_period_pct)}
                deltaPositive={data.kpis.profit_vs_previous_period_pct >= 0}
                helperText="Net Sales − COGS"
                tone="good"
              />
              <StatCard
                label="Gross Margin"
                value={`${data.kpis.gross_margin_pct}%`}
                helperText="Profit / Net Sales"
              />
              <StatCard
                label="Number of Bills"
                value={data.kpis.bills_count.toLocaleString('en-IN')}
                helperText={`Selected ${period}`}
              />
              <StatCard
                label="Avg Bill Value"
                value={formatINR(data.kpis.avg_bill_value_inr)}
                helperText="Per customer checkout"
              />
            </section>

            {/* Charts Row 1: Daily/Weekly Revenue & Top Categories */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <ChartWrapper
                title="Revenue & Gross Profit Trend"
                subtitle="Compares net sales against actual gross profit across days or weeks"
                rightSlot={
                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                    {(['daily', 'weekly'] as const).map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => setChartGranularity(g)}
                        className={`rounded px-2.5 py-1 text-xs font-semibold capitalize ${
                          chartGranularity === g ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                        }`}
                      >
                        {g}
                      </button>
                    ))}
                  </div>
                }
              >
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={revenueSeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="label" tick={{ fontSize: 10 }} minTickGap={16} />
                      <YAxis
                        tick={{ fontSize: 11 }}
                        width={52}
                        tickFormatter={(v: number) =>
                          v >= 100000 ? `₹${(v / 100000).toFixed(1)}L` : `₹${Math.round(v / 1000)}k`
                        }
                      />
                      <Tooltip formatter={(val: unknown, name: string) => [formatINR(Number(val)), name]} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="net_sales_inr" fill="#0f766e" radius={[4, 4, 0, 0]} name="Net Sales" />
                      <Line
                        type="monotone"
                        dataKey="gross_profit_inr"
                        stroke="#d97706"
                        strokeWidth={2.5}
                        dot={false}
                        name="Gross Profit"
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </ChartWrapper>

              <ChartWrapper
                title="Top-Selling Categories"
                subtitle="30-day Net Sales vs Gross Profit across 8 supermarket categories"
              >
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={data.top_categories}
                      layout="vertical"
                      margin={{ top: 4, right: 12, left: 8, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis
                        type="number"
                        tick={{ fontSize: 10 }}
                        tickFormatter={(v: number) => `₹${(v / 100000).toFixed(1)}L`}
                      />
                      <YAxis dataKey="category" type="category" width={128} tick={{ fontSize: 10 }} />
                      <Tooltip formatter={(val: unknown, name: string) => [formatINR(Number(val)), name]} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="net_sales_inr" fill="#0f766e" radius={[0, 4, 4, 0]} name="Net Sales" />
                      <Bar dataKey="gross_profit_inr" fill="#34d399" radius={[0, 4, 4, 0]} name="Gross Profit" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </ChartWrapper>
            </div>

            {/* Best-Performing Products Chart & Table */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <ChartWrapper
                title="Best-Performing Products (Net Sales)"
                subtitle="Highest revenue contributors in the supermarket"
              >
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={data.best_performing_products.slice(0, 6)}
                      layout="vertical"
                      margin={{ top: 4, right: 12, left: 8, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis
                        type="number"
                        tick={{ fontSize: 10 }}
                        tickFormatter={(v: number) => `₹${Math.round(v / 1000)}k`}
                      />
                      <YAxis
                        dataKey="name"
                        type="category"
                        width={145}
                        tick={{ fontSize: 10 }}
                        tickFormatter={(n: string) => (n.length > 22 ? `${n.slice(0, 20)}…` : n)}
                      />
                      <Tooltip formatter={(val: unknown, name: string) => [formatINR(Number(val)), name]} />
                      <Bar dataKey="net_sales_inr" fill="#0284c7" radius={[0, 4, 4, 0]} name="Net Sales" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </ChartWrapper>

              <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm overflow-x-auto">
                <h3 className="text-base font-bold text-slate-900">Top Product Breakdown</h3>
                <p className="mb-3 text-xs text-slate-600">Units sold, revenue, and actual gross profit</p>
                <table className="min-w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 pr-2 font-semibold">Product</th>
                      <th className="py-2 px-2 font-semibold text-right">Qty</th>
                      <th className="py-2 px-2 font-semibold text-right">Sales</th>
                      <th className="py-2 px-2 font-semibold text-right">Profit</th>
                      <th className="py-2 pl-2 font-semibold text-right">Margin</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.best_performing_products.map((prod) => (
                      <tr key={prod.product_id}>
                        <td className="py-2 pr-2 font-semibold text-slate-900">{prod.name}</td>
                        <td className="py-2 px-2 text-right tabular-nums text-slate-700">
                          {prod.units_sold.toLocaleString('en-IN')} {prod.unit}
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums font-medium">
                          {formatINR(prod.net_sales_inr)}
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums font-bold text-emerald-700">
                          {formatINR(prod.gross_profit_inr)}
                        </td>
                        <td className="py-2 pl-2 text-right tabular-nums">{prod.margin_pct}%</td>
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
