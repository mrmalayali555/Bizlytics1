import { useState } from 'react';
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
import { Sparkles } from 'lucide-react';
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

  const overviewQ = useOverviewSummary(period);
  const invQ = useInventoryOverview({ filter: 'all', page: 1, limit: 100 });
  const advQ = useAdvisorRecommendations();

  const data = overviewQ.data;
  const inv = invQ.data;
  const rawRecs = advQ.data?.recommendations || [];
  const recs = useTranslatedRecommendations(rawRecs, lang);
  const isEmpty = !overviewQ.isLoading && !overviewQ.isError && (!data || data.daily_revenue_series.length === 0);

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

  // Target calculation grounded in period goal (1Y goal ₹6,00,00,000, 30d goal ₹50,00,000)
  const periodTarget =
    period === '7d' ? 1250000 : period === '90d' ? 15000000 : period === '365d' ? 60000000 : 5000000;
  const periodLabel = period === '365d' ? '1Y' : period.toUpperCase();
  const targetPct = data
    ? Math.min(100, Math.round((data.kpis.period_sales_inr / periodTarget) * 100))
    : 0;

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
          {/* Top 4 KPI Cards (2x2 when right AI sidebar docked at 1280px, 4-col on ultra-wide) */}
          <section aria-label="Key performance metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 2xl:grid-cols-4">
            <StatCard
              label={t('overview.todaysRevenue')}
              value={formatINR(data.kpis.todays_sales_inr)}
              badgeText={`↑ ${formatPctDelta(data.kpis.sales_vs_previous_period_pct)}`}
              badgeTone="teal"
              helperText={`${t('overview.vsDailyAvg')} (${periodLabel})`}
            />
            <StatCard
              label={`${t('overview.grossProfit')} (${periodLabel})`}
              value={formatINR(data.kpis.gross_profit_inr)}
              badgeText={formatPctDelta(data.kpis.profit_vs_previous_period_pct)}
              badgeTone={data.kpis.profit_vs_previous_period_pct >= 0 ? 'teal' : 'warning'}
              helperText={`${data.kpis.gross_margin_pct}% ${t('overview.grossMarginHelper')}`}
            />
            <StatCard
              label={t('overview.totalBills')}
              value={data.kpis.bills_count.toLocaleString('en-IN')}
              badgeText={`Avg ${formatINR(data.kpis.avg_bill_value_inr)}`}
              badgeTone="accent"
              helperText={`${t('overview.acrossPosCheckouts')} (${periodLabel})`}
            />
            <StatCard
              label={t('overview.stockAlerts')}
              value={
                inv
                  ? `${inv.summary.stockout_risk_count + inv.summary.approaching_expiry_count} Items`
                  : '—'
              }
              badgeText={inv ? `${inv.summary.expired_count} ${t('overview.expiredBadge')}` : undefined}
              badgeTone="warning"
              helperText={
                inv
                  ? `${inv.summary.stockout_risk_count} / ${inv.summary.approaching_expiry_count} ${t('overview.stockoutNearExpiry')}`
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
              {/* Period Sales Target Donut Card */}
              <article className="card-surface flex flex-wrap items-center justify-between gap-4 p-5">
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-on-surface">
                    {periodLabel} {t('overview.salesTarget')}
                  </p>
                  <p className="mt-1 text-[24px] font-bold tracking-tight text-primary tabular-nums">
                    {formatINR(data.kpis.period_sales_inr)}
                  </p>
                  <p className="mt-0.5 text-[12px] text-text-secondary">
                    {formatINR(periodTarget)} {t('overview.ofGoal')}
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
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${pillStyles[i % 4]}`}>
                            {rec.category}
                          </span>
                          {rec.expected_impact_inr && (
                            <span className="text-[11px] font-semibold text-text-secondary tabular-nums">
                              +{formatINRCompact(rec.expected_impact_inr)}
                            </span>
                          )}
                        </div>
                        <p className="text-[12px] leading-snug text-on-surface">{rec.observed}</p>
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
        </div>
      )}
    </StateBoundary>
  );
}
