import { useEffect, useMemo, useState } from 'react';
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
import {
  Activity,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  ListChecks,
  Pencil,
  ShieldCheck,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { LanguageCode, OverviewPeriod, StructuredRecommendation } from '@contracts/types';

const EMPTY_RECS: StructuredRecommendation[] = [];
import { useAppState } from '@/context/AppStateContext';
import {
  useAdvisorRecommendations,
  useInventoryOverview,
  useOverviewSummary,
  useProfitIntelligence,
} from '@/api/hooks';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  ChartWrapper,
  CustomPeriodFilter,
  StatCard,
  StateBoundary,
  type ChartConfig,
} from '@/components/ui';
import {
  createPeriodFilter,
  sliceDailyLedgerByPeriod,
  type PeriodFilterValue,
} from '@/utils/dateFilter';
import { useTranslatedRecommendations, useTranslatedTextMap } from '@/hooks/useTranslatedCopy';
import { getAnnualAnalytics } from '@/services/seasonalIntelligence';
import {
  applyInventoryLedgerOverlays,
  classifyVelocity,
  setActionPlanTaskStatus,
  useStoreLedger,
  type ActionPlanStatus,
} from '@/services/storeLedger';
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

interface ActionPlanTask {
  id: string;
  priority: 'Urgent' | 'High' | 'Medium';
  title: string;
  evidence: string;
  recommendedAction: string;
  relatedTarget: string;
  impactNote?: string;
  route: string;
}

export function OverviewPage() {
  const { t, i18n } = useTranslation();
  const lang = (i18n.language || 'en') as LanguageCode;
  const { triggerAiAgent } = useAppState();
  const annual = getAnnualAnalytics();
  const ledger365 = annual.daily_ledger_1095d || annual.daily_ledger_730d || annual.daily_ledger_365d;
  const ledgerMinDate = ledger365[0]?.date || '';
  const ledgerMaxDate = ledger365[ledger365.length - 1]?.date || '';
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
  const computedDefaultGoal =
    annual.annual_summary?.net_sales_inr > 0
      ? Math.round(annual.annual_summary.net_sales_inr / 12 / 100000) * 100000
      : 0;
  const [monthlyBaseGoal, setMonthlyBaseGoal] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('bizlytics_monthly_sales_target_inr'));
      return saved > 0 ? saved : computedDefaultGoal;
    } catch {
      return computedDefaultGoal;
    }
  });
  const [editingGoal, setEditingGoal] = useState(false);
  const [goalDraft, setGoalDraft] = useState(String(monthlyBaseGoal));
  const [healthExpanded, setHealthExpanded] = useState(false);
  const [actionFilter, setActionFilter] = useState<'all' | ActionPlanStatus>('all');

  useEffect(() => {
    setGoalDraft(String(monthlyBaseGoal));
  }, [monthlyBaseGoal]);

  const overviewQ = useOverviewSummary(period);
  const invQ = useInventoryOverview({ filter: 'all', page: 1, limit: 100 });
  const advQ = useAdvisorRecommendations();
  const profitQ = useProfitIntelligence('30d');
  const ledger = useStoreLedger();

  const data = overviewQ.data;
  const inv = invQ.data;
  const liveInvItems = useMemo(
    () => (inv ? applyInventoryLedgerOverlays(inv.items, ledger) : []),
    [inv, ledger]
  );
  const rawRecs = advQ.data?.recommendations ?? EMPTY_RECS;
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

  // Reconciled 365d & 7d POS figures + verified OCR sales + Custom Date Range support
  const ocrSaleRows = ledger.ocrImports.filter((r) => r.record_type === 'sale');
  const ocrTodaySalesInr = ocrSaleRows.reduce((s, r) => s + r.total_inr, 0);
  const slicedPeriod = useMemo(
    () =>
      sliceDailyLedgerByPeriod(
        ledger365,
        periodFilter,
        ocrTodaySalesInr,
        ocrSaleRows.length > 0 ? 1 : 0
      ),
    [ledger365, periodFilter, ocrTodaySalesInr, ocrSaleRows.length]
  );
  const isCustomPeriod =
    periodFilter.mode === 'custom' ||
    periodFilter.mode === 'all' ||
    periodFilter.mode === '730d' ||
    periodFilter.mode === '1095d';
  const displayDailySeries = isCustomPeriod
    ? slicedPeriod.dailySeries
    : data?.daily_revenue_series || [];
  const displayWeeklySeries = isCustomPeriod
    ? slicedPeriod.weeklySeries
    : data?.weekly_revenue_series || [];
  const displaySalesInr = isCustomPeriod
    ? slicedPeriod.salesInr
    : data?.kpis.period_sales_inr || 0;
  const displayProfitInr = isCustomPeriod
    ? slicedPeriod.profitInr
    : data?.kpis.gross_profit_inr || 0;
  const displayMarginPct = isCustomPeriod
    ? slicedPeriod.marginPct
    : data?.kpis.gross_margin_pct || 0;
  const displayProfitDeltaPct = isCustomPeriod
    ? slicedPeriod.profitVsPrevPct
    : data?.kpis.profit_vs_previous_period_pct || 0;
  const displayBillsCount = isCustomPeriod
    ? slicedPeriod.billsCount
    : data?.kpis.bills_count || 0;
  const displayAvgBillInr = isCustomPeriod
    ? slicedPeriod.avgBillValueInr
    : data?.kpis.avg_bill_value_inr || 0;

  const peakDay =
    displayDailySeries.reduce(
      (best, cur) => (cur.net_sales_inr > best.net_sales_inr ? cur : best),
      displayDailySeries[0]
    ) || null;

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

  // Configurable Sales Target & Pace Intelligence
  const periodDaysTotal = isCustomPeriod
    ? slicedPeriod.dayCount
    : period === '7d'
    ? 7
    : period === '90d'
    ? 90
    : period === '365d'
    ? 365
    : 30;
  const elapsedDays = isCustomPeriod
    ? Math.max(
        1,
        periodFilter.endDate < ledgerMaxDate
          ? periodDaysTotal
          : Math.max(1, Math.round(periodDaysTotal * 0.87))
      )
    : period === '7d'
    ? 5
    : period === '90d'
    ? 78
    : period === '365d'
    ? 344
    : 26;
  const daysRemaining = isCustomPeriod && periodFilter.endDate < ledgerMaxDate ? 0 : Math.max(1, periodDaysTotal - elapsedDays);
  const periodTarget = isCustomPeriod
    ? Math.round((monthlyBaseGoal / 30) * periodDaysTotal)
    : period === '7d'
    ? Math.round((monthlyBaseGoal / 30) * 7)
    : period === '90d'
    ? monthlyBaseGoal * 3
    : period === '365d'
    ? monthlyBaseGoal * 12
    : monthlyBaseGoal;
  const periodLabel = isCustomPeriod
    ? slicedPeriod.periodLabel
    : period === '365d'
    ? '1Y'
    : period.toUpperCase();
  const achievedSales = displaySalesInr;
  const targetPct = data ? Math.min(100, Math.round((achievedSales / Math.max(1, periodTarget)) * 100)) : 0;
  const remainingTargetInr = Math.max(0, periodTarget - achievedSales);
  const requiredDailyAvgInr = daysRemaining > 0 ? Math.round(remainingTargetInr / daysRemaining) : 0;
  const projectedPeriodInr = data
    ? Math.round((achievedSales / Math.max(1, elapsedDays)) * periodDaysTotal)
    : 0;

  // Dynamic Store Business Health calculated strictly from live store metrics (revenue, margin, stockout/expiry, capital)
  const healthMetrics = useMemo(() => {
    if (!data || !inv) return null;
    const totalValuation = Math.max(
      1,
      liveInvItems.reduce((s, i) => s + i.stock_valuation_inr, 0)
    );
    const totalSkus = Math.max(1, liveInvItems.length);
    const stockoutCount = liveInvItems.filter((i) => i.status === 'stockout_risk').length;
    const lowStockCount = liveInvItems.filter((i) => i.status === 'low_stock').length;
    const slowDeadValuation = liveInvItems
      .filter((i) => i.status === 'slow_moving' || i.status === 'dead_stock')
      .reduce((s, i) => s + i.stock_valuation_inr, 0);
    const overstockedCount = liveInvItems.filter((i) => classifyVelocity(i) === 'overstocked').length;

    const revScore = Math.max(30, Math.min(100, Math.round(74 + weekOverWeekPct * 1.4 + data.kpis.sales_vs_previous_period_pct * 0.8)));
    const profitScore = Math.max(30, Math.min(100, Math.round(data.kpis.gross_margin_pct * 3.7)));
    const invPenalty =
      (stockoutCount / totalSkus) * 140 +
      inv.summary.expired_count * 7 +
      inv.summary.approaching_expiry_count * 1.2 +
      (lowStockCount / totalSkus) * 20;
    const inventoryScore = Math.max(20, Math.min(100, Math.round(100 - invPenalty)));
    const slowPct = (slowDeadValuation / totalValuation) * 100;
    const capitalScore = Math.max(
      25,
      Math.min(100, Math.round(98 - slowPct * 3.2 - overstockedCount * 1.5))
    );

    const overall = Math.round(
      revScore * 0.25 + profitScore * 0.25 + inventoryScore * 0.3 + capitalScore * 0.2
    );
    const status = overall >= 78 ? 'Healthy' : overall >= 60 ? 'Needs Attention' : 'At Risk';

    // Baseline comparison using static seeded snapshot vs live stock ledger adjustments
    const baselineStockoutCount = inv.summary.stockout_risk_count;
    const baselineInvScore = Math.max(
      20,
      Math.min(
        100,
        Math.round(
          100 -
            ((baselineStockoutCount / totalSkus) * 140 +
              inv.summary.expired_count * 7 +
              inv.summary.approaching_expiry_count * 1.2 +
              (inv.summary.low_stock_count / totalSkus) * 20)
        )
      )
    );
    const baselineOverall = Math.round(
      revScore * 0.25 + profitScore * 0.25 + baselineInvScore * 0.3 + capitalScore * 0.2
    );
    const ledgerScoreDelta = overall - baselineOverall;

    return {
      overall,
      status,
      revScore,
      profitScore,
      inventoryScore,
      capitalScore,
      stockoutCount,
      slowDeadValuation,
      slowPct: Number(slowPct.toFixed(1)),
      overstockedCount,
      ledgerScoreDelta,
    };
  }, [data, inv, liveInvItems, weekOverWeekPct]);

  // Priority 2C: Today's Action Plan generated strictly from live analytics
  const actionPlanTasks = useMemo<ActionPlanTask[]>(() => {
    if (!inv) return [];
    const tasks: ActionPlanTask[] = [];
    const expiredBatches = inv.expiring_batches.filter((b) => b.status === 'expired' || b.days_to_expiry <= 0);
    const nearExpiry7d = inv.expiring_batches.filter((b) => b.days_to_expiry >= 1 && b.days_to_expiry <= 7);
    const stockoutItems = liveInvItems.filter((i) => i.status === 'stockout_risk');
    const lowRopItems = liveInvItems.filter((i) => i.status === 'low_stock' && i.suggested_purchase_qty > 0);
    const slowDeadItems = liveInvItems.filter((i) => i.status === 'slow_moving' || i.status === 'dead_stock');
    const declining = profitQ.data?.declining_margin_products || [];

    if (expiredBatches.length > 0) {
      const val = expiredBatches.reduce((s, b) => s + b.stock_value_inr, 0);
      tasks.push({
        id: 'plan_remove_expired',
        priority: 'Urgent',
        title: `Remove ${expiredBatches.length} already-expired batch(es) from sale`,
        evidence: `${expiredBatches.map((b) => `${b.product_name} (${b.batch_no})`).join(', ')} have passed expiry.`,
        recommendedAction: 'Quarantine from display shelves immediately to avoid food-safety compliance risk.',
        relatedTarget: `${expiredBatches[0].product_name} · ${formatINR(val)} write-off cost`,
        route: '/inventory?filter=expired',
      });
    }

    if (stockoutItems.length > 0) {
      const poBudget = stockoutItems.reduce((s, i) => s + i.suggested_purchase_qty * i.purchase_cost_inr, 0);
      tasks.push({
        id: 'plan_stockout_risk',
        priority: 'Urgent',
        title: `Review & reorder ${stockoutItems.length} stockout-risk product(s)`,
        evidence: `Days of cover ≤ supplier lead time (led by ${stockoutItems.slice(0, 2).map((i) => `${i.name} at ${i.days_of_cover}d`).join(' & ')}).`,
        recommendedAction: `Schedule Purchase Orders totaling ${formatINR(poBudget)} using Reorder Point formulas.`,
        relatedTarget: `${stockoutItems[0].name} + ${Math.max(0, stockoutItems.length - 1)} SKU(s)`,
        impactNote: 'Protects staple basket continuity (sales impact unlogged if stocked out)',
        route: '/inventory?filter=stockout_risk',
      });
    }

    if (nearExpiry7d.length > 0) {
      const riskVal = nearExpiry7d.reduce((s, b) => s + b.stock_value_inr, 0);
      tasks.push({
        id: 'plan_near_expiry',
        priority: 'High',
        title: `Check ${nearExpiry7d.length} batch(es) expiring within 7 days`,
        evidence: `${nearExpiry7d[0].product_name} (${nearExpiry7d[0].quantity} ${nearExpiry7d[0].unit}) expires in ${nearExpiry7d[0].days_to_expiry}d.`,
        recommendedAction: 'Move 1–7 day dairy/bakery batches to front shelves with a 15–20% markdown tag.',
        relatedTarget: `${formatINR(riskVal)} total batch cost at risk`,
        impactNote: `Est. ~${formatINR(Math.round(riskVal * 0.72))} cost recovery if cleared before expiry`,
        route: '/inventory?filter=expiring',
      });
    }

    if (lowRopItems.length > 0) {
      const lowPoCost = lowRopItems.reduce((s, i) => s + i.suggested_purchase_qty * i.purchase_cost_inr, 0);
      tasks.push({
        id: 'plan_below_rop',
        priority: 'High',
        title: `Reorder ${lowRopItems.length} SKU(s) below Reorder Point`,
        evidence: `Current stock + transit dropped below (Daily Demand × Lead Time + Safety Stock).`,
        recommendedAction: `Confirm scheduled replenishment batch (${formatINR(lowPoCost)} PO draft value).`,
        relatedTarget: `${lowRopItems[0].name} (${lowRopItems[0].current_stock}/${lowRopItems[0].reorder_point} ${lowRopItems[0].unit})`,
        route: '/inventory?filter=low_stock',
      });
    }

    if (slowDeadItems.length > 0) {
      const lockedVal = slowDeadItems.reduce((s, i) => s + i.stock_valuation_inr, 0);
      tasks.push({
        id: 'plan_slow_moving',
        priority: 'Medium',
        title: `Review ${slowDeadItems.length} slow/dead-stock SKU(s) locking cash`,
        evidence: `${slowDeadItems.map((i) => i.name.split('(')[0].trim()).slice(0, 2).join(', ')} have not moved in 45–112 days.`,
        recommendedAction: 'Set repeat Purchase Order qty to 0 and bundle slow specialty stock near billing counters.',
        relatedTarget: `${formatINR(lockedVal)} working capital tied up`,
        impactNote: 'Working capital freed into cash upon clearance (distinct from gross profit)',
        route: '/inventory?filter=dead_stock',
      });
    }

    if (declining.length > 0) {
      const topDecline = declining[0];
      const erosion = declining.reduce((s, p) => s + p.discount_given_inr + p.return_loss_inr, 0);
      tasks.push({
        id: 'plan_declining_margins',
        priority: 'Medium',
        title: `Investigate ${declining.length} declining-margin product(s)`,
        evidence: `${topDecline.name} dropped ${topDecline.margin_change_pct}% due to discounts/returns (${formatINR(erosion)} across group).`,
        recommendedAction: 'Audit unapproved promo discounts on low-margin staples and review produce handling.',
        relatedTarget: `${topDecline.name} (${topDecline.margin_pct}% margin)`,
        route: '/profit',
      });
    }

    return tasks;
  }, [inv, liveInvItems, profitQ.data]);

  const actionSummaryCounts = useMemo(() => {
    const counts = { pending: 0, completed: 0, postponed: 0, dismissed: 0 };
    for (const task of actionPlanTasks) {
      const st = ledger.actionPlanStatuses[task.id]?.status || 'pending';
      counts[st] += 1;
    }
    return counts;
  }, [actionPlanTasks, ledger.actionPlanStatuses]);

  const visibleActionTasks = useMemo(() => {
    return actionPlanTasks.filter((t) => {
      const st = ledger.actionPlanStatuses[t.id]?.status || 'pending';
      return actionFilter === 'all' || st === actionFilter;
    });
  }, [actionPlanTasks, actionFilter, ledger.actionPlanStatuses]);

  // Financial figures strictly scoped to accrual POS & inventory records (no fabricated bank cash flow)
  const netSalesInr = displaySalesInr;
  const grossProfitInr = displayProfitInr;
  const cogsInr = Math.max(0, netSalesInr - grossProfitInr);
  const liveStockValuationInr = liveInvItems.reduce((s, i) => s + i.stock_valuation_inr, 0) || (inv?.summary.total_stock_valuation_inr ?? 0);
  const livePoCommitmentInr = liveInvItems.reduce((s, i) => s + i.suggested_purchase_qty * i.purchase_cost_inr, 0) || (inv?.summary.recommended_po_total_inr ?? 0);

  // Batch-translate ALL Overview dynamic strings, labels, and Action Plan tasks seamlessly when non-English UI is active
  const vsYesterdayHelper = `Yesterday: ${formatINR(yesterdaysSales)} · ${todaysBillsLive} bills today`;
  const gpHelper = `${formatPctDelta(displayProfitDeltaPct)} vs prev period · Sales − COGS`;
  const sales7dHelper = `${periodLabel}: ${formatINRCompact(displaySalesInr)} · ${displayBillsCount.toLocaleString('en-IN')} bills · Avg ${formatINR(displayAvgBillInr)}`;
  const expiryHelper7d = inv
    ? `${inv.expiring_batches.filter((b) => b.days_to_expiry >= 1 && b.days_to_expiry <= 7).length} batches expire in ≤7 days`
    : '';
  const stockoutSkusVal = `${liveInvItems.filter((i) => i.status === 'stockout_risk').length} Stockout SKUs`;
  const wowHeadline = `${weekOverWeekPct < 0 ? `7D revenue down ${Math.abs(weekOverWeekPct)}%` : `7D revenue up ${weekOverWeekPct}%`} vs prior 7 days`;

  const dynamicOverviewStrings = useMemo(() => {
    const list: string[] = [
      healthMetrics?.status || '',
      'Revenue',
      'Profitability',
      'Inventory',
      'Working Capital',
      'Formula & Weights (Actual Ratios)',
      'Why the Score Stands Here',
      'How to Improve This Score',
      "Today's vs Yesterday's Sales",
      '7-Day & 30-Day Sales',
      'Stockout & Expiry Risk',
      vsYesterdayHelper,
      gpHelper,
      sales7dHelper,
      expiryHelper7d,
      stockoutSkusVal,
      'All',
      'Pending',
      'Completed',
      'Postponed',
      'Dismissed',
      'Urgent',
      'High',
      'Medium',
      'pending',
      'completed',
      'postponed',
      'dismissed',
      'Complete',
      'Reopen',
      'Postpone',
      'Dismiss',
      'Evidence',
      'Action',
      'Focus',
      'Inspect Module →',
      'Edit',
      'Save Goal',
      'Remaining Target',
      'Days Remaining',
      'Required Daily Avg',
      'Projected Pace Total',
      'Other Departments',
      'Derived from analytics',
      'Estimate',
      'Est.',
      'POS accrual accounting — Net Sales & COGS are not bank cash flow or paid supplier vouchers.',
      'Net Sales (POS Billed Revenue)',
      'After discounts; settlement mode unlogged',
      'Cost of Goods Sold (COGS) & Margin',
      'Inventory Valuation & PO Draft',
      'Payables, Receivables & Fixed Expenses',
      'Payment Ledgers Not Uploaded',
      'Actual supplier dues, credit sales & rent/power expenses require accounting upload (never fabricated).',
      'Best Dept',
      'Lowest Dept',
      wowHeadline,
      'Separates measured bill/ticket/stockout facts from hypotheses and unknown factors.',
      'Investigate “Why did sales change?” →',
      ...actionPlanTasks.flatMap((tItem) => [
        tItem.title,
        tItem.evidence,
        tItem.recommendedAction,
        tItem.relatedTarget,
        tItem.impactNote || '',
      ]),
    ];
    return list.filter(Boolean);
  }, [
    healthMetrics?.status,
    vsYesterdayHelper,
    gpHelper,
    sales7dHelper,
    expiryHelper7d,
    stockoutSkusVal,
    wowHeadline,
    actionPlanTasks,
  ]);

  const txMap = useTranslatedTextMap(dynamicOverviewStrings, lang);
  const tr = (text: string) => txMap[text] || text;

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
          {/* 1. Store Business Health + Expandable Calculation Breakdown */}
          {healthMetrics && inv && (
            <section aria-label="Store Business Health" className="card-surface p-4 border-l-4 border-l-accent space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
                    <Activity className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-[15px] font-bold text-primary">
                        {t('overview.businessHealthTitle')}: {healthMetrics.overall}/100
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
                        {tr(healthMetrics.status)}
                      </span>
                      {healthMetrics.ledgerScoreDelta !== 0 && (
                        <span className="rounded-full bg-teal-soft px-2 py-0.5 text-[11px] font-semibold text-on-teal-soft">
                          {healthMetrics.ledgerScoreDelta > 0 ? `+${healthMetrics.ledgerScoreDelta}` : healthMetrics.ledgerScoreDelta} pts
                        </span>
                      )}
                    </div>
                    <p className="text-[12px] text-text-secondary">
                      {t('overview.businessHealthSubtitle')}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                  <span className="rounded-lg bg-surface px-2.5 py-1 border border-border text-on-surface">
                    {tr('Revenue')}: {healthMetrics.revScore}/100
                  </span>
                  <span className="rounded-lg bg-surface px-2.5 py-1 border border-border text-on-surface">
                    {tr('Profitability')}: {healthMetrics.profitScore}/100
                  </span>
                  <span className="rounded-lg bg-surface px-2.5 py-1 border border-border text-warning">
                    {tr('Inventory')}: {healthMetrics.inventoryScore}/100
                  </span>
                  <span className="rounded-lg bg-surface px-2.5 py-1 border border-border text-on-teal-soft">
                    {tr('Working Capital')}: {healthMetrics.capitalScore}/100
                  </span>
                  <button
                    type="button"
                    aria-expanded={healthExpanded}
                    onClick={() => setHealthExpanded((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-white px-2.5 py-1 text-[11px] font-semibold text-accent hover:bg-surface"
                  >
                    <span>{healthExpanded ? t('overview.hideDetails') : t('overview.howCalculated')}</span>
                    {healthExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>

              {healthExpanded && (
                <div className="grid grid-cols-1 gap-3 border-t border-border pt-3 text-[12px] md:grid-cols-3">
                  <div className="rounded-lg bg-surface p-3 space-y-1">
                    <p className="font-bold text-primary">{tr('Formula & Weights (Actual Ratios)')}</p>
                    <p className="text-text-secondary leading-relaxed">
                      <strong>25%</strong> {tr('Revenue')} ({healthMetrics.revScore}) + <strong>25%</strong> {tr('Profitability')} ({healthMetrics.profitScore}) +{' '}
                      <strong>30%</strong> {tr('Inventory')} ({healthMetrics.inventoryScore}) + <strong>20%</strong> {tr('Working Capital')} ({healthMetrics.capitalScore}) ={' '}
                      <strong>{healthMetrics.overall}/100</strong>.
                    </p>
                  </div>
                  <div className="rounded-lg bg-surface p-3 space-y-1">
                    <p className="font-bold text-on-surface">{tr('Why the Score Stands Here')}</p>
                    <p className="text-text-secondary leading-relaxed">
                      7D {formatPctDelta(weekOverWeekPct)} (30D: {formatPctDelta(data.kpis.sales_vs_previous_period_pct)}) ·{' '}
                      <strong>{data.kpis.gross_margin_pct}%</strong> · <strong>{healthMetrics.stockoutCount}</strong> SKU ·{' '}
                      <strong>{inv.summary.expired_count}</strong> exp · <strong>{healthMetrics.slowPct}%</strong> idle.
                    </p>
                  </div>
                  <div className="rounded-lg bg-surface p-3 space-y-1">
                    <p className="font-bold text-teal">{tr('How to Improve This Score')}</p>
                    <p className="text-text-secondary leading-relaxed">
                      Quarantine {inv.summary.expired_count} expired, reorder {healthMetrics.stockoutCount} stockouts, clear {formatINR(healthMetrics.slowDeadValuation)} slow stock (&gt;80/100).
                    </p>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* 2. KPI Summary Cards */}
          <section aria-label="Key performance metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 2xl:grid-cols-4">
            <StatCard
              label={tr("Today's vs Yesterday's Sales")}
              value={formatINR(todaysSalesLive)}
              badgeText={`${vsYesterdayPct >= 0 ? '↑' : '↓'} ${formatPctDelta(vsYesterdayPct)}`}
              badgeTone={vsYesterdayPct >= 0 ? 'teal' : 'warning'}
              helperText={tr(vsYesterdayHelper)}
            />
            <StatCard
              label={`${t('overview.grossProfit')} (${periodLabel})`}
              value={formatINR(displayProfitInr)}
              badgeText={`${displayMarginPct}%`}
              badgeTone={displayProfitDeltaPct >= 0 ? 'teal' : 'warning'}
              helperText={tr(gpHelper)}
            />
            <StatCard
              label={tr('7-Day & 30-Day Sales')}
              value={formatINRCompact(isCustomPeriod ? displaySalesInr : cur7dSales)}
              badgeText={
                isCustomPeriod
                  ? `${slicedPeriod.dayCount}D: ${formatPctDelta(slicedPeriod.salesVsPrevPct)}`
                  : `7D: ${formatPctDelta(weekOverWeekPct)}`
              }
              badgeTone={(isCustomPeriod ? slicedPeriod.salesVsPrevPct : weekOverWeekPct) >= 0 ? 'teal' : 'error'}
              helperText={tr(sales7dHelper)}
            />
            <StatCard
              label={tr('Stockout & Expiry Risk')}
              value={tr(stockoutSkusVal)}
              badgeText={inv ? `${inv.summary.expired_count} Exp · ${inv.summary.approaching_expiry_count} ≤14d` : undefined}
              badgeTone="warning"
              helperText={
                inv
                  ? tr(expiryHelper7d)
                  : t('overview.checkingInventory')
              }
            />
          </section>

          {/* 3. Today's Action Plan (Prioritised, Live Analytics-Backed, Persistent Status) */}
          {actionPlanTasks.length > 0 && (
            <section aria-label={t('overview.actionPlanTitle')} className="card-surface p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-white">
                    <ListChecks className="h-4 w-4" />
                  </span>
                  <div>
                    <h2 className="text-[15px] font-bold text-on-surface">{t('overview.actionPlanTitle')}</h2>
                    <p className="text-[12px] text-text-secondary">
                      {t('overview.actionPlanSubtitle')}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                  {(
                    [
                      { id: 'all', label: `${tr('All')} (${actionPlanTasks.length})` },
                      { id: 'pending', label: `${tr('Pending')} (${actionSummaryCounts.pending})` },
                      { id: 'completed', label: `${tr('Completed')} (${actionSummaryCounts.completed})` },
                      { id: 'postponed', label: `${tr('Postponed')} (${actionSummaryCounts.postponed})` },
                      { id: 'dismissed', label: `${tr('Dismissed')} (${actionSummaryCounts.dismissed})` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setActionFilter(f.id)}
                      className={`rounded-lg border px-2.5 py-1 transition ${
                        actionFilter === f.id
                          ? 'border-primary bg-primary text-white'
                          : 'border-border bg-surface text-text-secondary hover:text-on-surface'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {visibleActionTasks.length === 0 ? (
                <p className="rounded-lg border border-border bg-surface p-4 text-[12px] text-text-secondary">
                  {tr(actionFilter)} (0)
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  {visibleActionTasks.map((task) => {
                    const currentStatus: ActionPlanStatus =
                      ledger.actionPlanStatuses[task.id]?.status || 'pending';
                    const isDone = currentStatus === 'completed';
                    const isMuted = currentStatus === 'dismissed';
                    return (
                      <article
                        key={task.id}
                        className={`flex flex-col justify-between gap-2.5 rounded-xl border p-4 transition ${
                          isDone
                            ? 'border-success/30 bg-success-soft/30'
                            : isMuted
                            ? 'border-border bg-surface/60 opacity-75'
                            : 'border-border bg-white'
                        }`}
                      >
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                                  task.priority === 'Urgent'
                                    ? 'bg-error-soft text-on-error-soft'
                                    : task.priority === 'High'
                                    ? 'bg-warning-soft text-on-warning-soft'
                                    : 'bg-accent-soft text-accent'
                                }`}
                              >
                                {tr(task.priority)}
                              </span>
                              <Link to={task.route} className="text-[13px] font-semibold text-primary hover:underline truncate">
                                {tr(task.title)}
                              </Link>
                            </div>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                currentStatus === 'completed'
                                  ? 'bg-success-soft text-on-success-soft'
                                  : currentStatus === 'postponed'
                                  ? 'bg-warning-soft text-on-warning-soft'
                                  : currentStatus === 'dismissed'
                                  ? 'bg-surface-subtle text-text-secondary'
                                  : 'bg-accent-soft text-accent'
                              }`}
                            >
                              {tr(currentStatus)}
                            </span>
                          </div>

                          <p className="text-[12px] text-on-surface-subtle">
                            <strong>{tr('Evidence')}:</strong> {tr(task.evidence)}
                          </p>
                          <p className="text-[12px] text-text-secondary">
                            <strong>{tr('Action')}:</strong> {tr(task.recommendedAction)}
                          </p>
                          <p className="text-[11px] text-text-secondary">
                            <strong>{tr('Focus')}:</strong> {tr(task.relatedTarget)}
                            {task.impactNote ? ` · ${tr(task.impactNote)}` : ''}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setActionPlanTaskStatus(task.id, currentStatus === 'completed' ? 'pending' : 'completed')}
                              className="inline-flex items-center gap-1 rounded border border-teal/30 bg-teal-soft/60 px-2 py-1 text-[11px] font-semibold text-on-teal-soft hover:bg-teal-soft"
                            >
                              <Check className="h-3 w-3" />
                              <span>{currentStatus === 'completed' ? tr('Reopen') : tr('Complete')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setActionPlanTaskStatus(task.id, 'postponed')}
                              className="inline-flex items-center gap-1 rounded border border-border bg-surface px-2 py-1 text-[11px] font-semibold text-text-secondary hover:text-on-surface"
                            >
                              <Clock className="h-3 w-3" />
                              <span>{tr('Postpone')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setActionPlanTaskStatus(task.id, 'dismissed')}
                              className="inline-flex items-center gap-1 rounded border border-border bg-surface px-2 py-1 text-[11px] font-semibold text-text-secondary hover:text-error"
                            >
                              <X className="h-3 w-3" />
                              <span>{tr('Dismiss')}</span>
                            </button>
                          </div>
                          <Link to={task.route} className="text-[12px] font-semibold text-accent hover:underline">
                            {tr('Inspect Module →')}
                          </Link>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* 4. Sales Performance Over Time + Target Ring & Category Donut */}
          <section className="grid grid-cols-1 gap-4 2xl:grid-cols-12">
            <div className="min-w-0 2xl:col-span-8">
              <ChartWrapper
                title={t('overview.salesOverTime')}
                subtitle={`${t('overview.dailyPosSubtitle')} · ${periodLabel}`}
                rightSlot={
                  <CustomPeriodFilter
                    compact
                    value={periodFilter}
                    onChange={setPeriodFilter}
                    minDate={ledgerMinDate}
                    maxDate={ledgerMaxDate}
                  />
                }
                footerSlot={
                  <>
                    <span className="inline-flex items-center gap-1.5 font-medium text-on-surface">
                      <span className="h-2.5 w-2.5 rounded-full bg-accent inline-block" />
                      {t('overview.netSalesInr')}
                    </span>
                    {peakDay && (
                      <span>
                        {t('overview.peakDay')}: {formatINR(peakDay.net_sales_inr)} ({peakDay.label})
                      </span>
                    )}
                  </>
                }
              >
                <ChartContainer config={revenueConfig} className="h-64 w-full">
                  <AreaChart data={displayDailySeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="overviewSalesFill" x1="0" y1="0" x2="0" y2="1">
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
                      fill="url(#overviewSalesFill)"
                    />
                  </AreaChart>
                </ChartContainer>
              </ChartWrapper>
            </div>

            <div className="min-w-0 2xl:col-span-4 grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-1 gap-4">
              {/* Period Sales Target Intelligence Card */}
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
                        <span>{tr('Edit')}</span>
                      </button>
                    </div>
                    <p className="mt-1 text-[22px] font-bold tracking-tight text-primary tabular-nums">
                      {formatINR(achievedSales)}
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
                      {tr('Save Goal')}
                    </button>
                  </form>
                )}

                <div className="grid grid-cols-2 gap-2 border-t border-border pt-2.5 text-[11px]">
                  <div>
                    <span className="text-text-secondary">{tr('Remaining Target')}:</span>
                    <p className="font-semibold text-on-surface tabular-nums">{formatINR(remainingTargetInr)}</p>
                  </div>
                  <div>
                    <span className="text-text-secondary">{tr('Days Remaining')}:</span>
                    <p className="font-semibold text-on-surface tabular-nums">{daysRemaining} d</p>
                  </div>
                  <div>
                    <span className="text-text-secondary">{tr('Required Daily Avg')}:</span>
                    <p className="font-semibold text-accent tabular-nums">{formatINR(requiredDailyAvgInr)}/d</p>
                  </div>
                  <div>
                    <span className="text-text-secondary">{tr('Projected Pace Total')}:</span>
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
                            formatter={(v) => `${v}%`}
                          />
                        )}
                      />
                    </PieChart>
                  </ChartContainer>

                  <div className="min-w-0 flex-1 space-y-2 text-[12px]">
                    {donutData.map((d, idx) => (
                      <div key={d.name} className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 truncate text-on-surface-subtle">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: DONUT_COLORS[idx % DONUT_COLORS.length] }}
                          />
                          <span className="truncate">{d.name === 'Other Departments' ? tr('Other Departments') : d.name}</span>
                        </span>
                        <span className="font-semibold text-on-surface tabular-nums">{d.value}%</span>
                      </div>
                    ))}
                  </div>
                </div>
              </article>
            </div>
          </section>

          {/* 5. Weekly Revenue vs Gross Profit + AI Insights Snapshot */}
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
                  <BarChart data={displayWeeklySeries.slice(-8)} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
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
                  onClick={() => triggerAiAgent('Analyze our 7-day sales drop (-7.4%), stockout items, and profit priorities')}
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
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold truncate ${pillStyles[i % 4]}`}>
                            {rec.category}
                          </span>
                          {rec.expected_impact_inr && (
                            <span className="text-[11px] font-semibold text-text-secondary tabular-nums shrink-0">
                              {tr('Est.')} +{formatINRCompact(rec.expected_impact_inr)}
                            </span>
                          )}
                        </div>
                        <p className="text-[12px] leading-snug text-on-surface">{rec.observed}</p>
                        <p className="inline-flex items-center gap-1 text-[10px] text-text-secondary">
                          <ShieldCheck className="h-3 w-3 text-teal" />
                          <span>{tr('Derived from analytics')} ({data.data_quality.score}%) · {tr('Estimate')}</span>
                        </p>
                      </div>
                      <Link to={rec.route} className="text-[12px] font-semibold text-accent hover:underline">
                        {rec.title} →
                      </Link>
                    </div>
                  );
                })}
              </div>
            </article>
          </section>

          {/* 6. Sales & Inventory Financial Snapshot (Strictly honest — no bank cash-flow claims without payment ledger) */}
          {inv && (
            <section className="card-surface p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Wallet className="h-4 w-4 text-primary" />
                  <h3 className="text-[15px] font-semibold text-on-surface">
                    {t('overview.financialSnapshotTitle')} ({periodLabel})
                  </h3>
                </div>
                <span className="text-[11px] text-text-secondary">
                  {tr('POS accrual accounting — Net Sales & COGS are not bank cash flow or paid supplier vouchers.')}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-border bg-surface p-3.5">
                  <p className="text-[11px] font-medium text-text-secondary">{tr('Net Sales (POS Billed Revenue)')}</p>
                  <p className="mt-0.5 text-[18px] font-bold text-primary tabular-nums">{formatINRCompact(netSalesInr)}</p>
                  <p className="text-[11px] text-text-secondary">{tr('After discounts; settlement mode unlogged')}</p>
                </div>
                <div className="rounded-xl border border-border bg-surface p-3.5">
                  <p className="text-[11px] font-medium text-text-secondary">{tr('Cost of Goods Sold (COGS) & Margin')}</p>
                  <p className="mt-0.5 text-[18px] font-bold text-on-surface tabular-nums">{formatINRCompact(cogsInr)}</p>
                  <p className="text-[11px] text-text-secondary">{t('overview.grossProfit')}: {formatINRCompact(grossProfitInr)} ({displayMarginPct}%)</p>
                </div>
                <div className="rounded-xl border border-border bg-surface p-3.5">
                  <p className="text-[11px] font-medium text-text-secondary">{tr('Inventory Valuation & PO Draft')}</p>
                  <p className="mt-0.5 text-[18px] font-bold text-accent tabular-nums">
                    {formatINRCompact(liveStockValuationInr)}
                  </p>
                  <p className="text-[11px] text-text-secondary">
                    PO: {formatINR(livePoCommitmentInr)}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-surface p-3.5">
                  <p className="text-[11px] font-medium text-text-secondary">{tr('Payables, Receivables & Fixed Expenses')}</p>
                  <p className="mt-0.5 text-[13px] font-semibold text-warning">{tr('Payment Ledgers Not Uploaded')}</p>
                  <p className="text-[11px] text-text-secondary">
                    {tr('Actual supplier dues, credit sales & rent/power expenses require accounting upload (never fabricated).')}
                  </p>
                </div>
              </div>
            </section>
          )}

          {/* 7. Best/Least Products & Categories + 365D Extremes + 7-Day Trend Link */}
          <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            <article className="card-surface p-4 space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-teal">{t('overview.bestSellingProducts30d')}</p>
              {data.best_performing_products.slice(0, 3).map((p, idx) => (
                <div key={p.product_id} className="flex justify-between gap-2 text-[12px]">
                  <span className="truncate font-medium text-on-surface">{idx + 1}. {p.name}</span>
                  <span className="shrink-0 font-semibold text-primary tabular-nums">{formatINRCompact(p.net_sales_inr)}</span>
                </div>
              ))}
            </article>

            <article className="card-surface p-4 space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-warning">{t('overview.leastSellingProducts')}</p>
              {leastSellingProducts.map((p, idx) => (
                <div key={p.product_id} className="flex justify-between gap-2 text-[12px]">
                  <span className="truncate font-medium text-on-surface">{idx + 1}. {p.name}</span>
                  <span className="shrink-0 text-text-secondary tabular-nums">{p.avg_daily_demand}/d · {p.current_stock}</span>
                </div>
              ))}
            </article>

            <article className="card-surface p-4 space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-primary">{t('overview.categories365dExtremes')}</p>
              {bestCategory && (
                <p className="text-[12px] text-on-surface">
                  <strong>{tr('Best Dept')}:</strong> {bestCategory.category} ({formatINRCompact(bestCategory.net_sales_inr)})
                </p>
              )}
              {leastCategory && (
                <p className="text-[12px] text-text-secondary">
                  <strong>{tr('Lowest Dept')}:</strong> {leastCategory.category} ({formatINRCompact(leastCategory.net_sales_inr)})
                </p>
              )}
              {strongestMonth && weakestMonth && (
                <p className="text-[11px] text-text-secondary pt-1 border-t border-border">
                  Peak: <strong>{strongestMonth.month_label}</strong> ({formatINRCompact(strongestMonth.net_sales_inr)}) · Lean: <strong>{weakestMonth.month_label}</strong> ({formatINRCompact(weakestMonth.net_sales_inr)})
                </p>
              )}
            </article>

            <article className="card-surface p-4 space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-accent">{t('overview.sevenDayInvestigation')}</p>
              <p className="text-[12px] font-semibold text-on-surface">
                {tr(wowHeadline)}
              </p>
              <p className="text-[11px] text-text-secondary leading-relaxed">
                {tr('Separates measured bill/ticket/stockout facts from hypotheses and unknown factors.')}
              </p>
              <Link to="/sales" className="inline-block text-[11px] font-semibold text-accent hover:underline">
                {tr('Investigate “Why did sales change?” →')}
              </Link>
            </article>
          </section>
        </div>
      )}
    </StateBoundary>
  );
}
