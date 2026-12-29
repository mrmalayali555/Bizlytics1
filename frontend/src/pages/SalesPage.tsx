import { useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  XAxis,
  YAxis,
} from 'recharts';
import type { OverviewPeriod } from '@contracts/types';
import { useOverviewSummary } from '@/api/hooks';
import {
  AiPageBar,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  ChartWrapper,
  StatCard,
  StateBoundary,
  type ChartConfig,
} from '@/components/ui';
import { getAnnualAnalytics } from '@/services/seasonalIntelligence';
import { formatINR, formatINRCompact, formatPctDelta } from '@/utils/formatters';

const revenueConfig: ChartConfig = {
  net_sales_inr: { label: 'Net Sales', color: '#4F46E5' },
};

const productsConfig: ChartConfig = {
  net_sales_inr: { label: 'Net Sales', color: '#172554' },
};

const trafficConfig: ChartConfig = {
  avg_bills_count: { label: 'This Year Traffic', color: '#4F46E5' },
  prev_year_avg_bills: { label: 'Previous Year Traffic', color: '#CBD5E1' },
};

const annualSalesConfig: ChartConfig = {
  net_sales_inr: { label: 'This Year (2026)', color: '#0F9D8A' },
  prev_year_sales_inr: { label: 'Previous Year (2025)', color: '#CBD5E1' },
};

export function SalesPage() {
  const [period, setPeriod] = useState<OverviewPeriod>('30d');
  const [granularity, setGranularity] = useState<'daily' | 'weekly'>('daily');

  const overviewQ = useOverviewSummary(period);
  const data = overviewQ.data;
  const annual = getAnnualAnalytics();
  const isEmpty = !overviewQ.isLoading && !overviewQ.isError && (!data || data.daily_revenue_series.length === 0);

  const series =
    granularity === 'weekly' ? data?.weekly_revenue_series || [] : data?.daily_revenue_series || [];

  const maxCatRev = Math.max(1, ...(data?.top_categories.map((c) => c.net_sales_inr) || [1]));

  return (
    <StateBoundary
      isLoading={overviewQ.isLoading}
      isError={overviewQ.isError}
      isEmpty={isEmpty}
      dataQuality={data?.data_quality}
      onRetry={() => void overviewQ.refetch()}
    >
      {data && (
        <div className="flex flex-col gap-6">
          <AiPageBar
            moduleTitle={`Sales & 1Y Traffic (${period === '365d' ? '1Y (365D)' : period.toUpperCase()})`}
            liveData={{
              period,
              kpis: data.kpis,
              annual_365d_summary: annual.annual_summary,
              festival_traffic_benchmarks: annual.traffic_comparisons,
              top_categories: data.top_categories.slice(0, 5),
            }}
            sideAgentPrompt="Compare our customer traffic across festival seasons (Diwali, Onam, Christmas) vs normal days and previous year with a graph"
          />

          {/* Top 4 KPIs */}
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label={`Total Revenue (${period === '365d' ? '1Y' : period.toUpperCase()})`}
              value={formatINR(data.kpis.period_sales_inr)}
              helperText={`${formatPctDelta(data.kpis.sales_vs_previous_period_pct)} vs ${period === '365d' ? 'previous year' : 'previous period'}`}
            />
            <StatCard
              label="Customer Footfall (Bills)"
              value={data.kpis.bills_count.toLocaleString('en-IN')}
              helperText={`Avg ${Math.round(
                data.kpis.bills_count / (period === '7d' ? 7 : period === '90d' ? 90 : period === '365d' ? 365 : 30)
              )} shoppers / day`}
            />
            <StatCard
              label="Average Order Value"
              value={formatINR(data.kpis.avg_bill_value_inr)}
              helperText="Net sales ÷ bills"
            />
            <StatCard
              label="Sales Growth"
              value={formatPctDelta(data.kpis.sales_vs_previous_period_pct)}
              valueTone={data.kpis.sales_vs_previous_period_pct >= 0 ? 'teal' : 'error'}
              helperText="Period-over-period change"
            />
          </section>

          {/* Revenue Trend + Best Products Bar Chart */}
          <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            <div className="xl:col-span-7">
              <ChartWrapper
                title="Revenue Trend"
                subtitle="Daily and weekly supermarket POS billing"
                rightSlot={
                  <div className="flex gap-2">
                    <div className="inline-flex rounded-lg border border-border bg-surface p-0.5">
                      {(['7d', '30d', '90d', '365d'] as OverviewPeriod[]).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setPeriod(p)}
                          className={`rounded-md px-2.5 py-1 text-[11px] font-semibold uppercase ${
                            period === p ? 'bg-surface-card text-on-surface shadow-sm' : 'text-text-secondary'
                          }`}
                        >
                          {p === '365d' ? '1Y' : p}
                        </button>
                      ))}
                    </div>
                    <div className="inline-flex rounded-lg border border-border bg-surface p-0.5">
                      {(['daily', 'weekly'] as const).map((g) => (
                        <button
                          key={g}
                          type="button"
                          onClick={() => setGranularity(g)}
                          className={`rounded-md px-2.5 py-1 text-[11px] font-semibold capitalize ${
                            granularity === g ? 'bg-surface-card text-on-surface shadow-sm' : 'text-text-secondary'
                          }`}
                        >
                          {g}
                        </button>
                      ))}
                    </div>
                  </div>
                }
              >
                <ChartContainer config={revenueConfig} className="h-60 w-full">
                  <AreaChart data={series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="salesIndigo" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#4F46E5" stopOpacity={0.14} />
                        <stop offset="95%" stopColor="#4F46E5" stopOpacity={0.01} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} minTickGap={16} />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      width={52}
                      tickFormatter={(v: number) =>
                        v >= 100000 ? `₹${(v / 100000).toFixed(1)}L` : `₹${Math.round(v / 1000)}k`
                      }
                    />
                    <ChartTooltip
                      content={({ active, payload, label }) => (
                        <ChartTooltipContent
                          active={active}
                          payload={payload as never[]}
                          label={label}
                          formatter={(val) => formatINR(Number(val))}
                        />
                      )}
                    />
                    <Area
                      type="monotone"
                      dataKey="net_sales_inr"
                      stroke="#4F46E5"
                      strokeWidth={2.5}
                      fill="url(#salesIndigo)"
                    />
                  </AreaChart>
                </ChartContainer>
              </ChartWrapper>
            </div>

            <div className="xl:col-span-5">
              <ChartWrapper
                title="Best-Performing Products"
                subtitle="Top SKUs by 30-day revenue (₹)"
              >
                <ChartContainer config={productsConfig} className="h-60 w-full">
                  <BarChart
                    data={data.best_performing_products.slice(0, 6)}
                    layout="vertical"
                    margin={{ top: 4, right: 12, left: 8, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                    <XAxis
                      type="number"
                      tick={{ fontSize: 10, fill: '#64748B' }}
                      tickFormatter={(v: number) => `₹${Math.round(v / 1000)}k`}
                    />
                    <YAxis
                      dataKey="name"
                      type="category"
                      width={136}
                      tick={{ fontSize: 10, fill: '#334155' }}
                      tickFormatter={(n: string) => (n.length > 20 ? `${n.slice(0, 18)}…` : n)}
                    />
                    <ChartTooltip
                      content={({ active, payload, label }) => (
                        <ChartTooltipContent
                          active={active}
                          payload={payload as never[]}
                          label={label}
                          formatter={(val) => formatINR(Number(val))}
                        />
                      )}
                    />
                    <Bar dataKey="net_sales_inr" fill="#172554" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ChartContainer>
              </ChartWrapper>
            </div>
          </section>

          {/* Top Selling Products (2-col list) + Revenue by Category Progress Bars */}
          <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            <article className="xl:col-span-7 card-surface p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-[15px] font-semibold text-on-surface">Top Selling Products</h3>
                <span className="text-[12px] text-text-secondary">By 30D Revenue</span>
              </div>
              <div className="grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2">
                {data.best_performing_products.map((prod, idx) => (
                  <div
                    key={prod.product_id}
                    className="flex items-center justify-between gap-2 border-b border-border pb-2 text-[13px]"
                  >
                    <span className="truncate font-medium text-on-surface">
                      {idx + 1}. {prod.name}
                    </span>
                    <span className="shrink-0 font-semibold text-on-surface tabular-nums">
                      {formatINR(prod.net_sales_inr)}
                    </span>
                  </div>
                ))}
              </div>
            </article>

            <article className="xl:col-span-5 card-surface p-5 space-y-4">
              <div>
                <h3 className="text-[15px] font-semibold text-on-surface">Revenue by Category</h3>
                <p className="text-[12px] text-text-secondary">Top supermarket departments</p>
              </div>
              <div className="space-y-3">
                {data.top_categories.slice(0, 5).map((cat, idx) => {
                  const pct = Math.round((cat.net_sales_inr / maxCatRev) * 100);
                  const barColors = ['bg-primary', 'bg-accent', 'bg-teal', 'bg-primary', 'bg-teal'];
                  return (
                    <div key={cat.category} className="space-y-1">
                      <div className="flex items-center justify-between text-[13px]">
                        <span className="font-medium text-on-surface">{cat.category}</span>
                        <span className="font-semibold text-on-surface tabular-nums">
                          {formatINRCompact(cat.net_sales_inr)} ({cat.share_pct}%)
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-surface-subtle">
                        <div
                          className={`h-full rounded-full ${barColors[idx % barColors.length]}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </article>
          </section>

          {/* 1-Year (365D) Customer Traffic Comparison: Festival Days vs Weekdays + Previous Year YoY */}
          <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            <div className="xl:col-span-6">
              <ChartWrapper
                title="Customer Traffic: Festival Seasons vs Regular Days"
                subtitle="Average shoppers per day (bills count) — This Year vs Previous Year"
                footerSlot={
                  <span className="text-[12px] font-semibold text-on-teal-soft">
                    Peak Footfall: Onam (+55.8% shoppers) &amp; Diwali Sweets Week (+27.5% shoppers vs weekday)
                  </span>
                }
              >
                <ChartContainer config={trafficConfig} className="h-64 w-full">
                  <BarChart data={annual.traffic_comparisons} margin={{ top: 8, right: 8, left: 0, bottom: 16 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748B' }} interval={0} angle={-12} textAnchor="end" height={42} />
                    <YAxis tick={{ fontSize: 10, fill: '#64748B' }} width={42} />
                    <ChartTooltip
                      content={({ active, payload, label }) => (
                        <ChartTooltipContent
                          active={active}
                          payload={payload as never[]}
                          label={label}
                          formatter={(val) => `${val} shoppers/day`}
                        />
                      )}
                    />
                    <Bar dataKey="avg_bills_count" fill="#4F46E5" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="prev_year_avg_bills" fill="#CBD5E1" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ChartContainer>
              </ChartWrapper>
            </div>

            <div className="xl:col-span-6">
              <ChartWrapper
                title="1-Year (365D) Sales: This Year vs Previous Year"
                subtitle={`Full 12 months · +${annual.annual_summary.yoy_sales_growth_pct}% YoY revenue · +${annual.annual_summary.yoy_traffic_growth_pct}% YoY traffic`}
                footerSlot={
                  <span className="text-[12px] font-semibold text-primary">
                    365D Total: {formatINRCompact(annual.annual_summary.net_sales_inr)} vs Prev Yr {formatINRCompact(annual.annual_summary.prev_year_net_sales_inr)}
                  </span>
                }
              >
                <ChartContainer config={annualSalesConfig} className="h-64 w-full">
                  <BarChart data={annual.monthly_series} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="month_label" tick={{ fontSize: 10, fill: '#64748B' }} />
                    <YAxis tick={{ fontSize: 10, fill: '#64748B' }} width={46} tickFormatter={(v: number) => `₹${Math.round(v / 100000)}L`} />
                    <ChartTooltip
                      content={({ active, payload, label }) => (
                        <ChartTooltipContent
                          active={active}
                          payload={payload as never[]}
                          label={label}
                          formatter={(val) => formatINR(Number(val))}
                        />
                      )}
                    />
                    <Bar dataKey="net_sales_inr" fill="#0F9D8A" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="prev_year_sales_inr" fill="#CBD5E1" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ChartContainer>
              </ChartWrapper>
            </div>
          </section>
        </div>
      )}
    </StateBoundary>
  );
}
