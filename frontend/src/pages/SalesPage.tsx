import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  XAxis,
  YAxis,
} from 'recharts';
import { Link } from 'react-router-dom';
import type { OverviewPeriod } from '@contracts/types';
import { useInventoryOverview, useOverviewSummary } from '@/api/hooks';
import {
  AiPageBar,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  ChartWrapper,
  CustomPeriodFilter,
  StatCard,
  StateBoundary,
  type ChartConfig,
} from '@/components/ui';
import { getAnnualAnalytics } from '@/services/seasonalIntelligence';
import { applyInventoryLedgerOverlays, useStoreLedger } from '@/services/storeLedger';
import {
  createPeriodFilter,
  sliceDailyLedgerByPeriod,
  type PeriodFilterValue,
} from '@/utils/dateFilter';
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
  net_sales_inr: { label: '2026 (Year 3)', color: '#0F9D8A' },
  prev_year_sales_inr: { label: '2025 (Year 2)', color: '#6366F1' },
  y2024_sales_inr: { label: '2024 (Year 1)', color: '#CBD5E1' },
};

const sevenDayCompareConfig: ChartConfig = {
  current_7d_inr: { label: 'Latest 7 Days', color: '#4F46E5' },
  previous_7d_inr: { label: 'Previous 7 Days', color: '#CBD5E1' },
};

export function SalesPage() {
  const annual = getAnnualAnalytics();
  const ledgerDays = annual.daily_ledger_1095d || annual.daily_ledger_730d || annual.daily_ledger_365d;
  const ledgerMinDate = ledgerDays[0]?.date || '2023-12-31';
  const ledgerMaxDate = ledgerDays[ledgerDays.length - 1]?.date || '2026-12-29';

  const [periodFilter, setPeriodFilter] = useState<PeriodFilterValue>(() =>
    createPeriodFilter('30d', ledgerMinDate, ledgerMaxDate)
  );
  const period: OverviewPeriod =
    periodFilter.mode === 'custom' ||
    periodFilter.mode === 'all' ||
    periodFilter.mode === '730d' ||
    periodFilter.mode === '1095d'
      ? '30d'
      : periodFilter.mode;
  const [granularity, setGranularity] = useState<'daily' | 'weekly'>('daily');
  const [yoyChartMode, setYoyChartMode] = useState<'yoy_monthly' | 'continuous_36m'>('yoy_monthly');
  const [diagDays, setDiagDays] = useState<number>(7);
  const [diagCustomInput, setDiagCustomInput] = useState<string>('7');

  const overviewQ = useOverviewSummary(period);
  const invQ = useInventoryOverview({ filter: 'all', page: 1, limit: 100 });
  const ledger = useStoreLedger();
  const data = overviewQ.data;
  const isEmpty = !overviewQ.isLoading && !overviewQ.isError && (!data || data.daily_revenue_series.length === 0);

  const liveInvItems = useMemo(
    () => applyInventoryLedgerOverlays(invQ.data?.items || [], ledger),
    [invQ.data, ledger]
  );

  const ocrSaleRows = ledger.ocrImports.filter((r) => r.record_type === 'sale');
  const ocrSalesBonusInr = ocrSaleRows.reduce((s, r) => s + r.total_inr, 0);

  const slicedPeriod = useMemo(
    () =>
      sliceDailyLedgerByPeriod(
        ledgerDays,
        periodFilter,
        ocrSalesBonusInr,
        ocrSaleRows.length > 0 ? 1 : 0
      ),
    [ledgerDays, periodFilter, ocrSalesBonusInr, ocrSaleRows.length]
  );

  const isCustomPeriod =
    periodFilter.mode === 'custom' ||
    periodFilter.mode === 'all' ||
    periodFilter.mode === '730d' ||
    periodFilter.mode === '1095d';
  const periodLabel = isCustomPeriod
    ? slicedPeriod.periodLabel
    : period === '365d'
    ? '1Y (365D)'
    : period.toUpperCase();
  const shortPeriodBadge = isCustomPeriod
    ? slicedPeriod.periodLabel
    : period === '365d'
    ? '1Y'
    : period.toUpperCase();
  const activeDayCount = isCustomPeriod
    ? slicedPeriod.dayCount
    : period === '7d'
    ? 7
    : period === '90d'
    ? 90
    : period === '365d'
    ? 365
    : 30;
  const displayRevenueInr = isCustomPeriod
    ? slicedPeriod.salesInr
    : data?.kpis.period_sales_inr || 0;
  const displayDeltaPct = isCustomPeriod
    ? slicedPeriod.salesVsPrevPct
    : data?.kpis.sales_vs_previous_period_pct || 0;
  const displayBillsCount = isCustomPeriod
    ? slicedPeriod.billsCount
    : data?.kpis.bills_count || 0;
  const displayAvgBillInr = isCustomPeriod
    ? slicedPeriod.avgBillValueInr
    : data?.kpis.avg_bill_value_inr || 0;
  const customRatio =
    isCustomPeriod && (data?.kpis.period_sales_inr || 0) > 0
      ? displayRevenueInr / Math.max(1, data?.kpis.period_sales_inr || 1)
      : 1;

  // Section 3: Customizable Window Sales Diagnostics (default 7D, supports 14D / 30D / Custom N days)
  const clampedDiagDays = Math.min(180, Math.max(1, Math.round(diagDays) || 7));
  const cur7 = ledgerDays.slice(-clampedDiagDays);
  const prev7 = ledgerDays.slice(-clampedDiagDays * 2, -clampedDiagDays);
  const cur7Sales = cur7.reduce((s, d) => s + d.net_sales_inr, 0) + ocrSalesBonusInr;
  const prev7Sales = prev7.reduce((s, d) => s + d.net_sales_inr, 0);
  const diff7Pct = Number((((cur7Sales - prev7Sales) / Math.max(1, prev7Sales)) * 100).toFixed(1));
  const cur7Bills = cur7.reduce((s, d) => s + d.bills_count, 0) + (ocrSaleRows.length > 0 ? 1 : 0);
  const prev7Bills = prev7.reduce((s, d) => s + d.bills_count, 0);
  const diffBillsPct = Number((((cur7Bills - prev7Bills) / Math.max(1, prev7Bills)) * 100).toFixed(1));
  const cur7Aov = Math.round(cur7Sales / Math.max(1, cur7Bills));
  const prev7Aov = Math.round(prev7Sales / Math.max(1, prev7Bills));
  const diffAovPct = Number((((cur7Aov - prev7Aov) / Math.max(1, prev7Aov)) * 100).toFixed(1));
  const stockoutItems = liveInvItems.filter((i) => i.status === 'stockout_risk');
  const estimatedDailyAtRiskInr = stockoutItems.reduce(
    (s, i) => s + Math.round(i.avg_daily_demand * i.selling_price_inr),
    0
  );
  const stockoutCats = Array.from(
    stockoutItems.reduce((m, it) => {
      m.set(it.category, (m.get(it.category) || 0) + 1);
      return m;
    }, new Map<string, number>())
  )
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count);

  const sevenDayComparisonSeries = cur7.map((d, idx) => {
    const prevDay = prev7[idx];
    const bonus = idx === cur7.length - 1 ? ocrSalesBonusInr : 0;
    return {
      daySlot: `${d.weekday} (${d.label})`,
      current_7d_inr: d.net_sales_inr + bonus,
      previous_7d_inr: prevDay ? prevDay.net_sales_inr : 0,
      prevLabel: prevDay ? `${prevDay.weekday} ${prevDay.label}` : '',
    };
  });
  const steepestDropDay = [...sevenDayComparisonSeries].sort(
    (a, b) => (a.current_7d_inr - a.previous_7d_inr) - (b.current_7d_inr - b.previous_7d_inr)
  )[0];
  const insufficientEvidence = Math.abs(diff7Pct) < 2 && stockoutItems.length === 0;
  const onamBucket = annual.traffic_comparisons.find((t) => t.key === 'onam');
  const diwaliBucket = annual.traffic_comparisons.find((t) => t.key === 'diwali');

  const series = isCustomPeriod
    ? granularity === 'weekly'
      ? slicedPeriod.weeklySeries
      : slicedPeriod.dailySeries
    : granularity === 'weekly'
    ? data?.weekly_revenue_series || []
    : data?.daily_revenue_series || [];

  const scaledTopProducts = useMemo(
    () =>
      (data?.best_performing_products || []).map((prod) => ({
        ...prod,
        net_sales_inr: Math.round(prod.net_sales_inr * customRatio),
      })),
    [data?.best_performing_products, customRatio]
  );

  const scaledTopCategories = useMemo(
    () =>
      (data?.top_categories || []).map((cat) => ({
        ...cat,
        net_sales_inr: Math.round(cat.net_sales_inr * customRatio),
      })),
    [data?.top_categories, customRatio]
  );

  const maxCatRev = Math.max(1, ...(scaledTopCategories.map((c) => c.net_sales_inr) || [1]));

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
            moduleTitle={`Sales & 1Y Traffic (${periodLabel})`}
            liveData={{
              period: periodLabel,
              startDate: slicedPeriod.startDate,
              endDate: slicedPeriod.endDate,
              revenue_inr: displayRevenueInr,
              bills_count: displayBillsCount,
              annual_365d_summary: annual.annual_summary,
              festival_traffic_benchmarks: annual.traffic_comparisons,
              top_categories: scaledTopCategories.slice(0, 5),
            }}
            sideAgentPrompt="Compare our customer traffic across festival seasons (Diwali, Onam, Christmas) vs normal days and previous year with a graph"
          />

          {/* Top 4 KPIs */}
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label={`Total Revenue (${shortPeriodBadge})`}
              value={formatINR(displayRevenueInr)}
              helperText={`${formatPctDelta(displayDeltaPct)} vs ${period === '365d' ? 'previous year' : 'previous period'}`}
            />
            <StatCard
              label="Customer Footfall (Bills)"
              value={displayBillsCount.toLocaleString('en-IN')}
              helperText={`Avg ${Math.round(displayBillsCount / Math.max(1, activeDayCount))} shoppers / day`}
            />
            <StatCard
              label="Average Order Value"
              value={formatINR(displayAvgBillInr)}
              helperText="Net sales ÷ bills"
            />
            <StatCard
              label="Sales Growth"
              value={formatPctDelta(displayDeltaPct)}
              valueTone={displayDeltaPct >= 0 ? 'teal' : 'error'}
              helperText="Period-over-period change"
            />
          </section>

          {/* Revenue Trend + Best Products Bar Chart */}
          <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            <div className="xl:col-span-7">
              <ChartWrapper
                title="Revenue Trend"
                subtitle={`Daily & weekly supermarket POS billing · ${periodLabel}`}
                rightSlot={
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <CustomPeriodFilter
                      compact
                      value={periodFilter}
                      onChange={setPeriodFilter}
                      minDate={ledgerMinDate}
                      maxDate={ledgerMaxDate}
                    />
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
                subtitle={`Top SKUs by ${shortPeriodBadge} revenue (₹)`}
              >
                <ChartContainer config={productsConfig} className="h-60 w-full">
                  <BarChart
                    data={scaledTopProducts.slice(0, 6)}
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
                <span className="text-[12px] text-text-secondary">By {shortPeriodBadge} Revenue</span>
              </div>
              <div className="grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2">
                {scaledTopProducts.map((prod, idx) => (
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
                {scaledTopCategories.slice(0, 5).map((cat, idx) => {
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
                    Peak Footfall: {onamBucket ? `${onamBucket.label} (+${onamBucket.traffic_vs_normal_pct}% shoppers)` : 'Onam'} &amp;{' '}
                    {diwaliBucket ? `${diwaliBucket.label} (+${diwaliBucket.traffic_vs_normal_pct}% vs weekday)` : 'Diwali'}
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
                title={
                  yoyChartMode === 'yoy_monthly'
                    ? '3-Year Monthly Comparison: 2026 vs 2025 vs 2024'
                    : '36-Month Continuous Revenue Trajectory (2024–2026 · 1,095D)'
                }
                subtitle={`Full 1,095-day ledger · +${annual.annual_summary.yoy_sales_growth_pct}% YoY revenue · +${annual.annual_summary.yoy_traffic_growth_pct}% YoY traffic`}
                rightSlot={
                  <div className="inline-flex rounded-lg border border-border bg-surface p-0.5 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => setYoyChartMode('yoy_monthly')}
                      className={`rounded-md px-2 py-1 ${yoyChartMode === 'yoy_monthly' ? 'bg-surface-card text-on-surface shadow-sm' : 'text-text-secondary'}`}
                    >
                      2026 vs 25 vs 24
                    </button>
                    <button
                      type="button"
                      onClick={() => setYoyChartMode('continuous_36m')}
                      className={`rounded-md px-2 py-1 ${yoyChartMode === 'continuous_36m' ? 'bg-surface-card text-on-surface shadow-sm' : 'text-text-secondary'}`}
                    >
                      36M Timeline
                    </button>
                  </div>
                }
                footerSlot={
                  <div className="flex flex-wrap items-center justify-between gap-2 w-full text-[12px]">
                    <span className="font-semibold text-primary">
                      2026: {formatINRCompact(annual.annual_summary.net_sales_inr)} · 2025:{' '}
                      {formatINRCompact(annual.annual_summary.prev_year_net_sales_inr)}
                      {annual.three_year_summary ? ` · 2024: ${formatINRCompact(annual.three_year_summary.y2024.sales_inr)}` : ''}
                    </span>
                    {annual.three_year_summary && (
                      <span className="font-semibold text-teal">
                        3Y Combined: {formatINRCompact(annual.three_year_summary.combined_3y_sales_inr)} (+{annual.three_year_summary.cagr_3y_sales_pct}% vs 2024)
                      </span>
                    )}
                  </div>
                }
              >
                <ChartContainer config={annualSalesConfig} className="h-64 w-full">
                  {yoyChartMode === 'yoy_monthly' ? (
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
                      <Bar dataKey="prev_year_sales_inr" fill="#6366F1" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="y2024_sales_inr" fill="#CBD5E1" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  ) : (
                    <AreaChart
                      data={annual.monthly_series_36m || annual.monthly_series_24m || annual.monthly_series}
                      margin={{ top: 8, right: 8, left: 0, bottom: 4 }}
                    >
                      <defs>
                        <linearGradient id="sales24mGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#0F9D8A" stopOpacity={0.22} />
                          <stop offset="95%" stopColor="#0F9D8A" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="month_label" tick={{ fontSize: 9, fill: '#64748B' }} minTickGap={12} />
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
                      <Area
                        type="monotone"
                        dataKey="net_sales_inr"
                        stroke="#0F9D8A"
                        strokeWidth={2.5}
                        fill="url(#sales24mGrad)"
                      />
                    </AreaChart>
                  )}
                </ChartContainer>
              </ChartWrapper>
            </div>
          </section>

          {/* Section 3: Period-vs-Prior Sales Diagnostics (Customizable 7D / 14D / 30D / Custom N Days) */}
          <section className="card-surface p-5 space-y-5 border-l-4 border-l-warning">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[16px] font-bold text-on-surface">
                  {clampedDiagDays}-Day Sales Diagnostics ({cur7[0]?.label} – {cur7[cur7.length - 1]?.label})
                </h2>
                <p className="text-[12px] text-text-secondary">
                  Day-for-day comparison against prior {clampedDiagDays} days ({prev7[0]?.label} – {prev7[prev7.length - 1]?.label})
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center rounded-lg border border-border bg-surface p-0.5 text-[11px]">
                  {[7, 14, 30].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => {
                        setDiagDays(d);
                        setDiagCustomInput(String(d));
                      }}
                      className={`rounded-md px-2 py-1 font-semibold ${
                        clampedDiagDays === d ? 'bg-surface-card text-on-surface shadow-sm' : 'text-text-secondary'
                      }`}
                    >
                      {d}D
                    </button>
                  ))}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const val = Number(diagCustomInput);
                      if (Number.isFinite(val) && val >= 1) {
                        setDiagDays(Math.min(180, Math.round(val)));
                      }
                    }}
                    className="inline-flex items-center gap-1 pl-1.5 pr-1"
                  >
                    <input
                      type="number"
                      min={1}
                      max={180}
                      value={diagCustomInput}
                      onChange={(e) => setDiagCustomInput(e.target.value)}
                      aria-label="Custom diagnostic window days"
                      className="w-11 rounded border border-border bg-white px-1.5 py-0.5 text-center text-[11px] font-semibold"
                    />
                    <button
                      type="submit"
                      className="rounded bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-white"
                    >
                      D
                    </button>
                  </form>
                </div>
                <span
                  className={`rounded-full px-3 py-1 text-[12px] font-bold ${
                    diff7Pct < 0 ? 'bg-error-soft text-on-error-soft' : 'bg-success-soft text-on-success-soft'
                  }`}
                >
                  {diff7Pct < 0 ? 'Revenue Declined' : 'Revenue Increased'}: {formatPctDelta(diff7Pct)} ({formatINR(cur7Sales - prev7Sales)})
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-border bg-surface p-3.5">
                <p className="text-[11px] font-medium text-text-secondary">Latest vs Previous {clampedDiagDays}D Revenue</p>
                <p className="mt-0.5 text-[16px] font-bold text-primary tabular-nums">{formatINR(cur7Sales)}</p>
                <p className="text-[11px] text-text-secondary">Prev: {formatINR(prev7Sales)} ({formatPctDelta(diff7Pct)})</p>
              </div>
              <div className="rounded-xl border border-border bg-surface p-3.5">
                <p className="text-[11px] font-medium text-text-secondary">Bill Count Change</p>
                <p className="mt-0.5 text-[16px] font-bold text-on-surface tabular-nums">
                  {cur7Bills.toLocaleString('en-IN')} bills
                </p>
                <p className="text-[11px] text-text-secondary">
                  Prev: {prev7Bills.toLocaleString('en-IN')} ({formatPctDelta(diffBillsPct)})
                </p>
              </div>
              <div className="rounded-xl border border-border bg-surface p-3.5">
                <p className="text-[11px] font-medium text-text-secondary">Average Bill Value Change</p>
                <p className="mt-0.5 text-[16px] font-bold text-on-surface tabular-nums">{formatINR(cur7Aov)}</p>
                <p className="text-[11px] text-text-secondary">Prev: {formatINR(prev7Aov)} ({formatPctDelta(diffAovPct)})</p>
              </div>
              <div className="rounded-xl border border-border bg-surface p-3.5">
                <p className="text-[11px] font-medium text-text-secondary">Daily Stockout Exposure (Model Rate)</p>
                <p className="mt-0.5 text-[16px] font-bold text-error tabular-nums">{stockoutItems.length} SKUs</p>
                <p className="text-[11px] text-text-secondary">
                  ~{formatINR(estimatedDailyAtRiskInr)}/day SKU run-rate in {stockoutCats[0]?.category || 'staples'}
                </p>
              </div>
            </div>

            {/* Side-by-Side 7-Day Visual Comparison Chart */}
            <div className="rounded-xl border border-border bg-white p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-[14px] font-semibold text-on-surface">
                    Latest {clampedDiagDays} Days vs Previous {clampedDiagDays} Days (Day-by-Day Revenue)
                  </h3>
                  <p className="text-[11px] text-text-secondary">
                    Steepest day drop: {steepestDropDay?.daySlot} vs {steepestDropDay?.prevLabel} ({formatINR((steepestDropDay?.current_7d_inr || 0) - (steepestDropDay?.previous_7d_inr || 0))})
                  </p>
                </div>
                <div className="flex items-center gap-4 text-[11px] font-medium">
                  <span className="inline-flex items-center gap-1.5 text-on-surface">
                    <span className="h-2.5 w-2.5 rounded-full bg-accent inline-block" />
                    Latest {clampedDiagDays}D
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-text-secondary">
                    <span className="h-2.5 w-2.5 rounded-full bg-slate-300 inline-block" />
                    Previous {clampedDiagDays}D
                  </span>
                </div>
              </div>
              <ChartContainer config={sevenDayCompareConfig} className="h-56 w-full">
                <BarChart data={sevenDayComparisonSeries} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="daySlot" tick={{ fontSize: 10, fill: '#64748B' }} />
                  <YAxis
                    tick={{ fontSize: 10, fill: '#64748B' }}
                    width={46}
                    tickFormatter={(v: number) => `₹${Math.round(v / 1000)}k`}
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
                  <Bar dataKey="current_7d_inr" fill="#4F46E5" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="previous_7d_inr" fill="#CBD5E1" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ChartContainer>
            </div>

            {/* "Why did sales change?" 4-Part Investigation Panel */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[14px] font-bold text-primary">
                  Investigation: Why did sales change?
                </h3>
                {insufficientEvidence && (
                  <span className="rounded bg-warning-soft px-2.5 py-0.5 text-[11px] font-semibold text-on-warning-soft">
                    Variation &lt;2% — no single causal driver determinable from available data
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="rounded-xl border border-border bg-surface p-4 space-y-1.5">
                  <p className="text-[12px] font-bold uppercase tracking-wide text-primary">
                    1. Measured Facts
                  </p>
                  <ul className="list-disc pl-4 space-y-1 text-[12px] text-on-surface-subtle">
                    <li>
                      Revenue changed <strong>{formatPctDelta(diff7Pct)}</strong> ({formatINR(cur7Sales - prev7Sales)}): bill volume shifted <strong>{formatPctDelta(diffBillsPct)}</strong> ({prev7Bills} → {cur7Bills} bills) while ticket size shifted <strong>{formatPctDelta(diffAovPct)}</strong> ({formatINR(prev7Aov)} → {formatINR(cur7Aov)}).
                    </li>
                    <li>
                      Largest day-level drop occurred on <strong>{steepestDropDay?.daySlot}</strong> ({formatINR((steepestDropDay?.current_7d_inr || 0) - (steepestDropDay?.previous_7d_inr || 0))} vs {steepestDropDay?.prevLabel}).
                    </li>
                    <li>
                      <strong>{stockoutItems.length}</strong> active SKUs sit at stockout risk ({stockoutCats.slice(0, 3).map((c) => `${c.category}: ${c.count}`).join(', ') || 'none'}), led by {stockoutItems.slice(0, 2).map((i) => `${i.name} (${i.current_stock} ${i.unit})`).join(', ') || 'healthy stock'}.
                    </li>
                  </ul>
                </div>

                <div className="rounded-xl border border-border bg-surface p-4 space-y-1.5">
                  <p className="text-[12px] font-bold uppercase tracking-wide text-accent">
                    2. Possible Explanations (Hypotheses — Not Proven)
                  </p>
                  <ul className="list-disc pl-4 space-y-1 text-[12px] text-on-surface-subtle">
                    <li>
                      <strong>Post-Festival Normalization Hypothesis:</strong> Footfall after Dec 25 likely normalized compared to Dec 18–22 pre-Christmas shopping, explaining the {formatPctDelta(diffBillsPct)} bill count drop while ticket size stayed resilient.
                    </li>
                    <li>
                      <strong>Stockout Spillover Hypothesis:</strong> Low stock in staples/dairy ({stockoutCats[0]?.category || 'Staples'}) may have triggered unfulfilled walk-aways, though POS only records completed sales.
                    </li>
                  </ul>
                </div>

                <div className="rounded-xl border border-border bg-surface p-4 space-y-1.5">
                  <p className="text-[12px] font-bold uppercase tracking-wide text-warning">
                    3. Unknown Factors (Insufficient Evidence)
                  </p>
                  <ul className="list-disc pl-4 space-y-1 text-[12px] text-text-secondary">
                    <li>
                      Weekly item-by-item bill line history is aggregated in demo mode; exact per-SKU rupee delta over just 7 days requires raw bill-line POS CSV upload.
                    </li>
                    <li>
                      Nearby competitor discounting, shopper walk-aways when shelves are empty, and local weather disruptions are not logged in billing exports.
                    </li>
                  </ul>
                </div>

                <div className="rounded-xl border border-teal/25 bg-teal-soft/35 p-4 space-y-2">
                  <p className="text-[12px] font-bold uppercase tracking-wide text-on-teal-soft">
                    4. Recommended Next Actions
                  </p>
                  <ul className="list-disc pl-4 space-y-1 text-[12px] text-on-surface-subtle">
                    <li>
                      Eliminate observable staple supply bottlenecks first by replenishing {stockoutItems.length} stockout-risk items.
                    </li>
                    <li>
                      Re-engage inactive Sunday shoppers with Saturday WhatsApp offers to recover weekend bill count.
                    </li>
                  </ul>
                  <div className="flex flex-wrap gap-3 pt-1 text-[12px] font-semibold">
                    <Link to="/inventory?filter=stockout_risk" className="text-primary hover:underline">
                      Reorder {stockoutItems.length} Stockout SKUs →
                    </Link>
                    <Link to="/customers" className="text-accent hover:underline">
                      Open Customer Recovery Queue →
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}
    </StateBoundary>
  );
}
