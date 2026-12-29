import { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  PolarAngleAxis,
  RadialBar,
  RadialBarChart,
  XAxis,
  YAxis,
} from 'recharts';
import { Link } from 'react-router-dom';
import { Activity, Pencil, ShieldCheck, Sparkles, Wallet } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { LanguageCode, OverviewPeriod } from '@contracts/types';
import { useAppState } from '@/context/AppStateContext';
import { useAdvisorRecommendations, useInventoryOverview, useOverviewSummary } from '@/api/hooks';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  ChartWrapper,
  StatCard,
  StateBoundary,
  type ChartConfig,
} from '@/components/ui';
import { useTranslatedRecommendations } from '@/hooks/useTranslatedCopy';
import { getAnnualAnalytics } from '@/services/seasonalIntelligence';
import { applyInventoryLedgerOverlays, useStoreLedger } from '@/services/storeLedger';
import { formatINR, formatINRCompact, formatPctDelta } from '@/utils/formatters';

const DONUT_COLORS = ['#172554', '#4F46E5', '#0F9D8A', '#CBD5E1'];

const revenueConfig: ChartConfig = {
  net_sales_inr: { label: 'Net Sales (INR)', color: '#4F46E5' },
};

const targetConfig: ChartConfig = {
  progress: { label: 'Target progress', color: '#0F9D8A' },
};

const categoryConfig: ChartConfig = {
  value: { label: 'Share' },
};

const weeklyConfig: ChartConfig = {
  net_sales_inr: { label: 'Net Sales', color: '#172554' },
  gross_profit_inr: { label: 'Gross Profit', color: '#0F9D8A' },
};

export function OverviewPage() {
  const { t, i18n } = useTranslation();
  const lang = (i18n.language || 'en') as LanguageCode;
  const { triggerAiAgent } = useAppState();
  const [period, setPeriod] = useState<OverviewPeriod>('30d');
  const [monthlyBaseGoal, setMonthlyBaseGoal] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('bizlytics_monthly_sales_target_inr'));
      return saved > 0 ? saved : 5000000;
    } catch {
      return 5000000;
    }
  });
  const [editingGoal, setEditingGoal] = useState(false);
  const [goalDraft, setGoalDraft] = useState(String(monthlyBaseGoal));

  useEffect(() => {
    setGoalDraft(String(monthlyBaseGoal));
  }, [monthlyBaseGoal]);

  const overviewQ = useOverviewSummary(period);
  const invQ = useInventoryOverview({ filter: 'all', page: 1, limit: 100 });
  const advQ = useAdvisorRecommendations();
  const ledger = useStoreLedger();

  const data = overviewQ.data;
  const inv = invQ.data;
  const liveInvItems = inv ? applyInventoryLedgerOverlays(inv.items, ledger) : [];
  const rawRecs = advQ.data?.recommendations || [];
  const recs = useTranslatedRecommendations(rawRecs, lang);
  const isEmpty = !overviewQ.isLoading && !overviewQ.isError && (!data || data.daily_revenue_series.length === 0);

  // Coherent 365d & 7d metrics + live verified OCR additions
  const annual = getAnnualAnalytics();
  const ledger365 = annual.daily_ledger_365d;
  const ocrSaleRows = ledger.ocrImports.filter((r) => r.record_type === 'sale');
  const ocrTodaySalesInr = ocrSaleRows.reduce((s, r) => s + r.total_inr, 0);
  const todayLedger = ledger365[ledger365.length - 1];
  const yesterdayLedger = ledger365[ledger365.length - 2];
  const todaysSalesLive = (data?.kpis.todays_sales_inr || todayLedger?.net_sales_inr || 0) + ocrTodaySalesInr;
  const todaysBillsLive = (todayLedger?.bills_count || 0) + (ocrSaleRows.length > 0 ? 1 : 0);
  const yesterdaysSales = yesterdayLedger?.net_sales_inr || 0;
  const vsYesterdayPct =
    yesterdaysSales > 0 ? Number((((todaysSalesLive - yesterdaysSales) / yesterdaysSales) * 100).toFixed(1)) : 0;

  const cur7dSales = ledger365.slice(-7).reduce((s, d) => s + d.net_sales_inr, 0) + ocrTodaySalesInr;
  const prev7dSales = ledger365.slice(-14, -7).reduce((s, d) => s + d.net_sales_inr, 0);
  const weekOverWeekPct =
    prev7dSales > 0 ? Number((((cur7dSales - prev7dSales) / prev7dSales) * 100).toFixed(1)) : 0;
  const last30dSales = ledger365.slice(-30).reduce((s, d) => s + d.net_sales_inr, 0) + ocrTodaySalesInr;

  const strongestMonth = annual.monthly_series.reduce(
    (best, cur) => (cur.net_sales_inr > best.net_sales_inr ? cur : best),
    annual.monthly_series[0]
  );
  const weakestMonth = annual.monthly_series.reduce(
    (low, cur) => (cur.net_sales_inr < low.net_sales_inr ? cur : low),
    annual.monthly_series[0]
  );
  const leastSellingProducts = [...liveInvItems]
    .sort((a, b) => a.avg_daily_demand * a.selling_price_inr - b.avg_daily_demand * b.selling_price_inr)
    .slice(0, 3);
  const leastCategory = data?.top_categories[data.top_categories.length - 1];
  const bestCategory = data?.top_categories[0];

  const top3Cats = data?.top_categories.slice(0, 3) || [];
  const otherShare = Math.max(
    0,
    Number((100 - top3Cats.reduce((acc, c) => acc + c.share_pct, 0)).toFixed(1))
  );
  const donutData = [
    ...top3Cats.map((c) => ({ name: c.category, value: c.share_pct })),
    ...(otherShare > 0 ? [{ name: 'Other Departments', value: otherShare }] : []),
  ];

  const peakDay =
    data?.daily_revenue_series.reduce(
      (best, cur) => (cur.net_sales_inr > best.net_sales_inr ? cur : best),
      data.daily_revenue_series[0]
    ) || null;

  // Configurable Sales Target & Pace Intelligence
  const periodDaysTotal = period === '7d' ? 7 : period === '90d' ? 90 : period === '365d' ? 365 : 30;
  const elapsedDays = period === '7d' ? 5 : period === '90d' ? 78 : period === '365d' ? 344 : 26;
  const daysRemaining = Math.max(1, periodDaysTotal - elapsedDays);
  const periodTarget =
    period === '7d'
      ? Math.round((monthlyBaseGoal / 30) * 7)
      : period === '90d'
      ? monthlyBaseGoal * 3
      : period === '365d'
      ? monthlyBaseGoal * 12
      : monthlyBaseGoal;
  const periodLabel = period === '365d' ? '1Y' : period.toUpperCase();
  const achievedSales = data?.kpis.period_sales_inr || 0;
  const targetPct = data ? Math.min(100, Math.round((achievedSales / Math.max(1, periodTarget)) * 100)) : 0;
  const remainingTargetInr = Math.max(0, periodTarget - achievedSales);
  const requiredDailyAvgInr = Math.round(remainingTargetInr / daysRemaining);
  const projectedPeriodInr = data
    ? Math.round((achievedSales / Math.max(1, elapsedDays)) * periodDaysTotal)
    : 0;

  // Dynamic Business Health Score calculated strictly from live store ratios
  const healthMetrics = (() => {
    if (!data || !inv) return null;
    const revScore = Math.max(35, Math.min(100, Math.round(72 + data.kpis.sales_vs_previous_period_pct * 2.5)));
    const marginScore = Math.max(30, Math.min(100, Math.round(data.kpis.gross_margin_pct * 3.8)));
    const invScore = Math.max(25, Math.min(100, Math.round(100 - (inv.summary.stockout_risk_count / Math.max(1, inv.summary.total_products)) * 160)));
    const expScore = Math.max(25, Math.min(100, Math.round(100 - inv.summary.expired_count * 10 - inv.summary.approaching_expiry_count * 2)));
    const capScore = Math.max(30, Math.min(100, Math.round(100 - (inv.summary.dead_stock_value_inr / Math.max(1, inv.summary.total_stock_valuation_inr)) * 240)));
    const overall = Math.round(revScore * 0.25 + marginScore * 0.25 + invScore * 0.2 + expScore * 0.15 + capScore * 0.15);
    const status = overall >= 78 ? 'Healthy' : overall >= 60 ? 'Needs Attention' : 'At Risk';
    return { overall, status, revScore, marginScore, invScore, expScore, capScore };
  })();

  // Cash-Flow & Working Capital metrics separated from profit earned
  const netSalesInr = data?.kpis.period_sales_inr || 0;
  const cogsOutflowInr = data ? netSalesInr - data.kpis.gross_profit_inr : 0;
  const operatingSurplusInr = data?.kpis.gross_profit_inr || 0;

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
          {/* Section 2A: Compact Business Health Summary (Calculated from Revenue, Margin, Stockout Risk, Expiry & Locked Capital) */}
          {healthMetrics && inv && (
            <section
              aria-label="Business Health Summary"
              className="card-surface p-4 flex flex-wrap items-center justify-between gap-4 border-l-4 border-l-accent"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
                  <Activity className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[14px] font-bold text-primary">
                      {lang === 'ml' ? 'ബിസിനസ് ആരോഗ്യ നിലവാരം' : 'Store Business Health'}: {healthMetrics.overall}/100
                    </h2>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        healthMetrics.status === 'Healthy'
                          ? 'bg-success-soft text-on-success-soft'
                          : healthMetrics.status === 'Needs Attention'
                          ? 'bg-warning-soft text-on-warning-soft'
                          : 'bg-error-soft text-on-error-soft'
                      }`}
                    >
                      {healthMetrics.status}
                    </span>
                  </div>
                  <p className="text-[12px] text-text-secondary">
                    Revenue {formatPctDelta(data.kpis.sales_vs_previous_period_pct)} · Margin {data.kpis.gross_margin_pct}% · {inv.summary.stockout_risk_count} stockout risk · {inv.summary.expired_count} expired / {inv.summary.approaching_expiry_count} near expiry · {formatINRCompact(inv.summary.dead_stock_value_inr)} slow capital
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                <span className="rounded-lg bg-surface px-2.5 py-1 border border-border text-on-surface">
                  Rev: {healthMetrics.revScore}
                </span>
                <span className="rounded-lg bg-surface px-2.5 py-1 border border-border text-on-surface">
                  Margin: {healthMetrics.marginScore}
                </span>
                <span className="rounded-lg bg-surface px-2.5 py-1 border border-border text-warning">
                  Stock: {healthMetrics.invScore}
                </span>
                <span className="rounded-lg bg-surface px-2.5 py-1 border border-border text-on-teal-soft">
                  Capital: {healthMetrics.capScore}
                </span>
              </div>
            </section>
          )}

          {/* Top 4 KPI Cards (2x2 when right AI sidebar docked at 1280px, 4-col on ultra-wide) */}
          <section aria-label="Key performance metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 2xl:grid-cols-4">
            <StatCard
              label={t('overview.todaysRevenue')}
              value={formatINR(todaysSalesLive)}
              badgeText={`${vsYesterdayPct >= 0 ? '↑' : '↓'} ${formatPctDelta(vsYesterdayPct)} vs Yesterday`}
              badgeTone={vsYesterdayPct >= 0 ? 'teal' : 'warning'}
              helperText={`Yesterday: ${formatINR(yesterdaysSales)} · ${todaysBillsLive} bills today`}
            />
            <StatCard
              label={`${t('overview.grossProfit')} (${periodLabel})`}
              value={formatINR(data.kpis.gross_profit_inr)}
              badgeText={formatPctDelta(data.kpis.profit_vs_previous_period_pct)}
              badgeTone={data.kpis.profit_vs_previous_period_pct >= 0 ? 'teal' : 'warning'}
              helperText={`${data.kpis.gross_margin_pct}% ${t('overview.grossMarginHelper')}`}
            />
            <StatCard
              label="7-Day vs 30-Day Sales"
              value={formatINRCompact(cur7dSales)}
              badgeText={`7D: ${formatPctDelta(weekOverWeekPct)}`}
              badgeTone={weekOverWeekPct >= 0 ? 'teal' : 'error'}
              helperText={`30D: ${formatINRCompact(last30dSales)} · Avg bill ${formatINR(data.kpis.avg_bill_value_inr)}`}
            />
            <StatCard
              label={t('overview.stockAlerts')}
              value={
                inv
                  ? `${liveInvItems.filter((i) => i.status === 'stockout_risk').length + inv.summary.approaching_expiry_count} Items`
                  : '—'
              }
              badgeText={inv ? `${inv.summary.expired_count} ${t('overview.expiredBadge')}` : undefined}
              badgeTone="warning"
              helperText={
                inv
                  ? `${liveInvItems.filter((i) => i.status === 'stockout_risk').length} stockout · ${inv.summary.approaching_expiry_count} near expiry`
                  : t('overview.checkingInventory')
              }
            />
          </section>

          {/* Row 2: Sales Performance Over Time (8 cols) + Target Ring & Category Donut (4 cols) */}
          <section className="grid grid-cols-1 gap-4 2xl:grid-cols-12">
            <div className="min-w-0 2xl:col-span-8">
              <ChartWrapper
                title={t('overview.salesOverTime')}
                subtitle={t('overview.dailyPosSubtitle')}
                rightSlot={
                  <div className="inline-flex rounded-lg border border-border bg-surface p-0.5">
                    {(['7d', '30d', '90d', '365d'] as OverviewPeriod[]).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setPeriod(p)}
                        className={`rounded-md px-2.5 py-1 text-[12px] font-semibold uppercase transition-colors ${
                          period === p ? 'bg-surface-card text-on-surface shadow-sm' : 'text-text-secondary hover:text-on-surface'
                        }`}
                      >
                        {p === '365d' ? '1Y' : p}
                      </button>
                    ))}
                  </div>
                }
                footerSlot={
                  <>
                    <div className="flex items-center gap-4">
                      <span className="inline-flex items-center gap-1.5 font-medium text-on-surface">
                        <span className="h-0.5 w-3.5 bg-accent inline-block" />
                        {t('overview.netSalesInr')}
                      </span>
                    </div>
                    {peakDay && (
                      <span className="font-semibold text-on-teal-soft tabular-nums">
                        {t('overview.peakDay')}: {formatINR(peakDay.net_sales_inr)} ({peakDay.label})
                      </span>
                    )}
                  </>
                }
              >
                <ChartContainer config={revenueConfig} className="h-64 w-full">
                  <AreaChart data={data.daily_revenue_series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="indigoFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#4F46E5" stopOpacity={0.14} />
                        <stop offset="95%" stopColor="#4F46E5" stopOpacity={0.01} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} minTickGap={18} />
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
                      fill="url(#indigoFill)"
                    />
                  </AreaChart>
                </ChartContainer>
              </ChartWrapper>
            </div>

            <div className="min-w-0 2xl:col-span-4 grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-1 gap-4">
              {/* Period Sales Target Intelligence Card (Configurable + Pace Projections) */}
              <article className="card-surface p-5 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-[13px] font-semibold text-on-surface">
                        {periodLabel} {t('overview.salesTarget')}
                      </p>
                      <button
                        type="button"
                        onClick={() => setEditingGoal((v) => !v)}
                        aria-label="Edit sales target"
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold text-accent bg-accent-soft hover:opacity-90"
                      >
                        <Pencil className="h-2.5 w-2.5" />
                        <span>Edit</span>
                      </button>
                    </div>
                    <p className="mt-1 text-[22px] font-bold tracking-tight text-primary tabular-nums">
                      {formatINR(data.kpis.period_sales_inr)}
                    </p>
                    <p className="mt-0.5 text-[12px] text-text-secondary">
                      of {formatINR(periodTarget)} {t('overview.ofGoal')} (Demo benchmark)
                    </p>
                  </div>

                  <div className="relative flex h-16 w-16 shrink-0 items-center justify-center">
                    <ChartContainer config={targetConfig} className="h-16 w-16">
                      <RadialBarChart
                        data={[{ name: 'target', progress: targetPct }]}
                        innerRadius="74%"
                        outerRadius="100%"
                        startAngle={90}
                        endAngle={-270}
                      >
                        <PolarAngleAxis type="number" domain={[0, 100]} tick={false} />
                        <RadialBar
                          dataKey="progress"
                          background={{ fill: '#E2E8F0' }}
                          cornerRadius={8}
                          fill="#0F9D8A"
                        />
                      </RadialBarChart>
                    </ChartContainer>
                    <span className="pointer-events-none absolute text-[13px] font-bold text-on-surface tabular-nums">
                      {targetPct}%
                    </span>
                  </div>
                </div>

                {editingGoal && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const val = Number(goalDraft.replace(/[^0-9]/g, ''));
                      if (val >= 100000) {
                        setMonthlyBaseGoal(val);
                        try {
                          localStorage.setItem('bizlytics_monthly_sales_target_inr', String(val));
                        } catch {
                          // ignore
                        }
                      }
                      setEditingGoal(false);
                    }}
                    className="flex items-center gap-2 rounded-lg border border-border bg-surface p-2"
                  >
                    <input
                      type="number"
                      min={100000}
                      step={50000}
                      value={goalDraft}
                      onChange={(e) => setGoalDraft(e.target.value)}
                      className="min-w-0 flex-1 rounded border border-border bg-white px-2.5 py-1 text-[12px]"
                      placeholder="Monthly target ₹"
                    />
                    <button type="submit" className="rounded bg-primary px-2.5 py-1 text-[11px] font-semibold text-white">
                      Save Goal
                    </button>
                  </form>
                )}

                <div className="grid grid-cols-2 gap-2 border-t border-border pt-2.5 text-[11px]">
                  <div>
                    <span className="text-text-secondary">Remaining Target:</span>
                    <p className="font-semibold text-on-surface tabular-nums">{formatINR(remainingTargetInr)}</p>
                  </div>
                  <div>
                    <span className="text-text-secondary">Days Remaining:</span>
                    <p className="font-semibold text-on-surface tabular-nums">{daysRemaining} days left</p>
                  </div>
                  <div>
                    <span className="text-text-secondary">Required Daily Avg:</span>
                    <p className="font-semibold text-accent tabular-nums">{formatINR(requiredDailyAvgInr)}/day</p>
                  </div>
                  <div>
                    <span className="text-text-secondary">Projected Period Total:</span>
                    <p className="font-semibold text-teal tabular-nums">{formatINRCompact(projectedPeriodInr)}</p>
                  </div>
                </div>
              </article>

              {/* Sales by Category Donut */}
              <article className="card-surface flex flex-1 flex-col justify-between gap-3 p-5">
                <div>
                  <h3 className="text-[15px] font-semibold text-on-surface">{t('overview.salesByCategory')}</h3>
                  <p className="text-[12px] text-text-secondary">{t('overview.shareOfRevenue')} ({periodLabel})</p>
                </div>

                <div className="flex items-center gap-4">
                  <ChartContainer config={categoryConfig} className="h-32 w-32 shrink-0">
                    <PieChart>
                      <Pie
                        data={donutData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={36}
                        outerRadius={56}
                        paddingAngle={2}
                      >
                        {donutData.map((_, idx) => (
                          <Cell key={idx} fill={DONUT_COLORS[idx % DONUT_COLORS.length]} />
                        ))}
                      </Pie>
                      <ChartTooltip
                        content={({ active, payload }) => (
                          <ChartTooltipContent
                            active={active}
                            payload={payload as never[]}
                            hideLabel
                            formatter={(val) => `${val}%`}
                          />
                        )}
                      />
                    </PieChart>
                  </ChartContainer>

                  <ul className="min-w-0 flex-1 space-y-2 text-[12px]">
                    {donutData.map((d, idx) => (
                      <li key={d.name} className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: DONUT_COLORS[idx % DONUT_COLORS.length] }}
                          />
                          <span className="truncate text-on-surface-subtle">{d.name}</span>
                        </span>
                        <span className="font-semibold text-on-surface tabular-nums">{d.value}%</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </article>
            </div>
          </section>

          {/* Row 3: Revenue vs Gross Profit Bars (6 cols) + Bizlytics AI Insights & Store Alerts (6 cols) */}
          <section className="grid grid-cols-1 gap-4 2xl:grid-cols-12">
            <div className="min-w-0 2xl:col-span-6">
              <ChartWrapper
                title={t('overview.revenueVsProfit')}
                subtitle={t('overview.weeklyNetVsProfit')}
                rightSlot={
                  <Link to="/profit" className="text-[12px] font-semibold text-accent hover:underline">
                    {t('nav.finance')} →
                  </Link>
                }
                footerSlot={
                  <div className="flex items-center gap-4">
                    <span className="inline-flex items-center gap-1.5 font-medium text-on-surface">
                      <span className="h-2.5 w-2.5 rounded-full bg-primary inline-block" />
                      {t('overview.netSalesInr')}
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-medium text-on-surface">
                      <span className="h-2.5 w-2.5 rounded-full bg-teal inline-block" />
                      {t('overview.grossProfitInr')}
                    </span>
                  </div>
                }
              >
                <ChartContainer config={weeklyConfig} className="h-60 w-full">
                  <BarChart data={data.weekly_revenue_series.slice(-6)} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748B' }} tickFormatter={(l: string) => l.split(' ')[0]} />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      width={46}
                      tickFormatter={(v: number) => `${(v / 100000).toFixed(0)}L`}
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
                    <Bar dataKey="net_sales_inr" fill="#172554" radius={[4, 4, 0, 0]} barSize={18} />
                    <Bar dataKey="gross_profit_inr" fill="#0F9D8A" radius={[4, 4, 0, 0]} barSize={18} />
                  </BarChart>
                </ChartContainer>
              </ChartWrapper>
            </div>

            <article className="min-w-0 2xl:col-span-6 card-surface flex flex-col justify-between gap-4 p-5">
              <header className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-accent" />
                  <h3 className="text-[15px] font-semibold text-on-surface">
                    {t('overview.aiInsightsTitle')}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => triggerAiAgent('Analyze our live store overview, customer retention, slow-moving stock, and profit priorities with a chart')}
                  className="text-[12px] font-semibold text-accent hover:underline"
                >
                  {t('overview.askBizlyticsAi')}
                </button>
              </header>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {recs.slice(0, 4).map((rec, i) => {
                  const boxStyles = [
                    'border-accent/20 bg-accent-soft/50',
                    'border-error/20 bg-error-soft/55',
                    'border-warning/25 bg-warning-soft/55',
                    'border-teal/20 bg-teal-soft/55',
                  ];
                  const pillStyles = [
                    'bg-accent-soft text-on-accent-soft',
                    'bg-error-soft text-on-error-soft',
                    'bg-warning-soft text-on-warning-soft',
                    'bg-teal-soft text-on-teal-soft',
                  ];
                  return (
                    <div
                      key={rec.action_id}
                      className={`flex flex-col justify-between gap-2 rounded-xl border p-3.5 ${boxStyles[i % 4]}`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold truncate ${pillStyles[i % 4]}`}>
                              {rec.category}
                            </span>
                            <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-bold text-primary border border-border">
                              {i < 2 ? 'High' : 'Medium'}
                            </span>
                          </div>
                          {rec.expected_impact_inr && (
                            <span className="text-[11px] font-semibold text-text-secondary tabular-nums shrink-0">
                              Est. +{formatINRCompact(rec.expected_impact_inr)}
                            </span>
                          )}
                        </div>
                        <p className="text-[12px] leading-snug text-on-surface">{rec.observed}</p>
                        <p className="inline-flex items-center gap-1 text-[10px] text-text-secondary">
                          <ShieldCheck className="h-3 w-3 text-teal" />
                          <span>Confidence: High ({data.data_quality.score}% data score) · Estimate</span>
                        </p>
                      </div>
                      <Link
                        to={rec.route}
                        className="text-[12px] font-semibold text-accent hover:underline"
                      >
                        {rec.title} →
                      </Link>
                    </div>
                  );
                })}
              </div>
            </article>
          </section>

          {/* Sections 2G & 2H: Cash-Flow & Working Capital Overview (Strictly Grounded — Zero Fabricated Payables) */}
          {inv && (
            <section className="card-surface p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Wallet className="h-4 w-4 text-primary" />
                  <h3 className="text-[15px] font-semibold text-on-surface">
                    Cash-Flow &amp; Working Capital Summary ({periodLabel})
                  </h3>
                </div>
                <span className="text-[11px] text-text-secondary">
                  Inventory value released is working capital freed, not gross profit earned.
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-border bg-surface p-3.5">
                  <p className="text-[11px] font-medium text-text-secondary">Gross Sales Cash Inflow</p>
                  <p className="mt-0.5 text-[18px] font-bold text-primary tabular-nums">{formatINRCompact(netSalesInr)}</p>
                  <p className="text-[11px] text-text-secondary">POS &amp; UPI/Card collections</p>
                </div>
                <div className="rounded-xl border border-border bg-surface p-3.5">
                  <p className="text-[11px] font-medium text-text-secondary">Variable Stock Cost Outflow</p>
                  <p className="mt-0.5 text-[18px] font-bold text-on-surface tabular-nums">{formatINRCompact(cogsOutflowInr)}</p>
                  <p className="text-[11px] text-text-secondary">Gross Margin Surplus: {formatINRCompact(operatingSurplusInr)}</p>
                </div>
                <div className="rounded-xl border border-border bg-surface p-3.5">
                  <p className="text-[11px] font-medium text-text-secondary">Recommended PO Cash Commitment</p>
                  <p className="mt-0.5 text-[18px] font-bold text-accent tabular-nums">
                    {formatINR(inv.summary.recommended_po_total_inr)}
                  </p>
                  <p className="text-[11px] text-text-secondary">Stock tied up: {formatINRCompact(inv.summary.total_stock_valuation_inr)}</p>
                </div>
                <div className="rounded-xl border border-border bg-surface p-3.5">
                  <p className="text-[11px] font-medium text-text-secondary">Payables, Receivables &amp; Fixed Expenses</p>
                  <p className="mt-0.5 text-[13px] font-semibold text-warning">Credit Ledger Not Uploaded</p>
                  <p className="text-[11px] text-text-secondary">
                    Upload supplier bills &amp; expense CSV to unlock payable dues (never fabricated).
                  </p>
                </div>
              </div>
            </section>
          )}

          {/* Priority 2: Best/Least Products & Categories + 7-Day Trend Explanation + Strongest/Weakest Month */}
          <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            <article className="card-surface p-4 space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-teal">Best-Selling Products (30D)</p>
              {data.best_performing_products.slice(0, 3).map((p, idx) => (
                <div key={p.product_id} className="flex justify-between gap-2 text-[12px]">
                  <span className="truncate font-medium text-on-surface">{idx + 1}. {p.name}</span>
                  <span className="shrink-0 font-semibold text-primary tabular-nums">{formatINRCompact(p.net_sales_inr)}</span>
                </div>
              ))}
            </article>

            <article className="card-surface p-4 space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-warning">Least-Selling Products</p>
              {leastSellingProducts.map((p, idx) => (
                <div key={p.product_id} className="flex justify-between gap-2 text-[12px]">
                  <span className="truncate font-medium text-on-surface">{idx + 1}. {p.name}</span>
                  <span className="shrink-0 text-text-secondary tabular-nums">{p.avg_daily_demand}/d · {p.current_stock} left</span>
                </div>
              ))}
            </article>

            <article className="card-surface p-4 space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-primary">Categories &amp; 365D Extremes</p>
              {bestCategory && (
                <p className="text-[12px] text-on-surface">
                  <strong>Best Dept:</strong> {bestCategory.category} ({formatINRCompact(bestCategory.net_sales_inr)})
                </p>
              )}
              {leastCategory && (
                <p className="text-[12px] text-text-secondary">
                  <strong>Lowest Dept:</strong> {leastCategory.category} ({formatINRCompact(leastCategory.net_sales_inr)})
                </p>
              )}
              {strongestMonth && weakestMonth && (
                <p className="text-[11px] text-text-secondary pt-1 border-t border-border">
                  Peak month: <strong>{strongestMonth.month_label}</strong> ({formatINRCompact(strongestMonth.net_sales_inr)}) · Lean: <strong>{weakestMonth.month_label}</strong> ({formatINRCompact(weakestMonth.net_sales_inr)})
                </p>
              )}
            </article>

            <article className="card-surface p-4 space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-accent">7-Day Trend Explanation</p>
              <p className="text-[12px] font-semibold text-on-surface">
                {weekOverWeekPct < 0 ? `Sales decreased ${Math.abs(weekOverWeekPct)}%` : `Sales grew ${weekOverWeekPct}%`} vs prior 7 days
              </p>
              <p className="text-[11px] text-text-secondary leading-relaxed">
                {weekOverWeekPct < 0
                  ? 'Post-Christmas bill normalization combined with low Rice/Dairy shelf cover softened 7D turnover.'
                  : 'Weekend and staple basket volume lifted recent 7D POS billing above prior week.'}
              </p>
              <Link to="/sales" className="inline-block text-[11px] font-semibold text-accent hover:underline">
                Open 7-Day Sales Breakdown →
              </Link>
            </article>
          </section>
        </div>
      )}
    </StateBoundary>
  );
}
