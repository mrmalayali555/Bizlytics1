import { useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts';
import type { OverviewPeriod } from '@contracts/types';
import { useInventoryOverview, useOverviewSummary, useProfitIntelligence } from '@/api/hooks';
import {
  AiPageBar,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  ChartWrapper,
  RecommendationPanel,
  StatCard,
  StateBoundary,
  type ChartConfig,
} from '@/components/ui';
import { formatINR, formatINRCompact } from '@/utils/formatters';

const profitTrendConfig: ChartConfig = {
  net_sales_inr: { label: 'Net Sales', color: '#172554' },
  cogs_inr: { label: 'COGS', color: '#64748B' },
  gross_profit_inr: { label: 'Gross Profit', color: '#0F9D8A' },
};

export function ProfitPage() {
  const [period, setPeriod] = useState<OverviewPeriod>('30d');
  const [productLens, setProductLens] = useState<'best_selling' | 'lowest_selling' | 'highest_margin' | 'lowest_margin' | 'declining'>('best_selling');

  const profitQ = useProfitIntelligence(period);
  const overviewQ = useOverviewSummary(period);
  const invQ = useInventoryOverview({ filter: 'all', page: 1, limit: 100 });

  const data = profitQ.data;
  const overview = overviewQ.data;
  const isEmpty = !profitQ.isLoading && !profitQ.isError && (!data || data.category_profits.length === 0);

  const skuAnalytics = useMemo(() => {
    const items = invQ.data?.items || [];
    const scaleDays = period === '7d' ? 7 : period === '90d' ? 90 : period === '365d' ? 365 : 30;
    return items.map((item) => {
      const unitMarginPct =
        item.selling_price_inr > 0
          ? Number((((item.selling_price_inr - item.purchase_cost_inr) / item.selling_price_inr) * 100).toFixed(1))
          : 0;
      const estUnits = Math.round(item.avg_daily_demand * scaleDays);
      const estRevenueInr = estUnits * item.selling_price_inr;
      const estProfitInr = estUnits * (item.selling_price_inr - item.purchase_cost_inr);
      return {
        product_id: item.product_id,
        name: item.name,
        category: item.category,
        unit: item.unit,
        avgDaily: item.avg_daily_demand,
        estUnits,
        estRevenueInr,
        estProfitInr,
        marginPct: unitMarginPct,
      };
    });
  }, [invQ.data, period]);

  const lensRows = useMemo(() => {
    if (productLens === 'declining' && data) {
      return data.declining_margin_products.map((p) => ({
        id: p.product_id,
        name: p.name,
        category: p.category,
        revenueInr: p.net_sales_inr,
        profitInr: p.gross_profit_inr,
        marginPct: p.margin_pct,
        note: `Margin shift ${p.margin_change_pct}% (Disc + Ret: ${formatINR(p.discount_given_inr + p.return_loss_inr)})`,
      }));
    }
    const sorted = [...skuAnalytics].sort((a, b) => {
      if (productLens === 'lowest_selling') return a.estRevenueInr - b.estRevenueInr;
      if (productLens === 'highest_margin') return b.marginPct - a.marginPct;
      if (productLens === 'lowest_margin') return a.marginPct - b.marginPct;
      return b.estRevenueInr - a.estRevenueInr;
    });
    return sorted.slice(0, 8).map((s) => ({
      id: s.product_id,
      name: s.name,
      category: s.category,
      revenueInr: s.estRevenueInr,
      profitInr: s.estProfitInr,
      marginPct: s.marginPct,
      note:
        s.marginPct < 17
          ? `High-turn / low-margin (${s.avgDaily}/d) — avoid flat discounts`
          : `${s.avgDaily} ${s.unit}/day run-rate`,
    }));
  }, [productLens, data, skuAnalytics]);

  const maxCatProfit = Math.max(1, ...(data?.category_profits.map((c) => c.gross_profit_inr) || [1]));

  const trendSeries =
    overview?.weekly_revenue_series.slice(-6).map((w) => ({
      label: w.label.split(' ')[0],
      net_sales_inr: w.net_sales_inr,
      cogs_inr: w.net_sales_inr - w.gross_profit_inr,
      gross_profit_inr: w.gross_profit_inr,
    })) || [];

  return (
    <StateBoundary
      isLoading={profitQ.isLoading}
      isError={profitQ.isError}
      isEmpty={isEmpty}
      dataQuality={data?.data_quality}
      onRetry={() => void profitQ.refetch()}
    >
      {data && (
        <div className="flex flex-col gap-6">
          {/* Header Filter */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[18px] font-semibold text-on-surface">Profit &amp; Margin Intelligence</h2>
              <p className="text-[13px] text-text-secondary">
                Gross Profit = Net Sales − COGS · Revenue and profit are always tracked separately
              </p>
            </div>
            <div className="inline-flex rounded-lg border border-border bg-surface-card p-1">
              {(['7d', '30d', '90d'] as OverviewPeriod[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPeriod(p)}
                  className={`rounded-md px-3 py-1 text-[12px] font-semibold uppercase ${
                    period === p ? 'bg-primary text-white' : 'text-text-secondary'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          <AiPageBar
            moduleTitle={`Profit & Margins (${period.toUpperCase()})`}
            liveData={{
              period,
              summary: data.summary,
              top_profit_categories: data.category_profits.slice(0, 5),
              declining_margins: data.declining_margin_products.slice(0, 4),
              slow_capital_total: data.summary.slow_moving_capital_inr,
            }}
            sideAgentPrompt="Compare category profit margins and find why profit dropped with a graph"
          />

          {/* 6 KPI Strip */}
          <section className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-6">
            <StatCard label="Net Sales" value={formatINRCompact(data.summary.net_sales_inr)} />
            <StatCard label="Cost of Goods (COGS)" value={formatINRCompact(data.summary.cogs_inr)} />
            <StatCard
              label="Gross Profit"
              value={formatINRCompact(data.summary.gross_profit_inr)}
              valueTone="teal"
              helperText="Net Sales − COGS"
            />
            <StatCard label="Gross Margin" value={`${data.summary.gross_margin_pct}%`} helperText="Profit ÷ Net Sales" />
            <StatCard
              label="Discount Impact"
              value={formatINR(data.summary.discount_impact_inr)}
              valueTone="warning"
            />
            <StatCard
              label="Returns & Spoilage"
              value={formatINR(data.summary.return_impact_inr)}
              valueTone="error"
            />
          </section>

          {/* 2-Col Highlight Cards (Capital Separation) */}
          <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <article className="card-surface p-5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="rounded-full bg-warning-soft px-2.5 py-0.5 text-[11px] font-semibold text-on-warning-soft">
                  Margin Erosion Sources
                </span>
                <span className="text-[20px] font-bold text-warning tabular-nums">
                  {formatINR(data.summary.discount_impact_inr + data.summary.return_impact_inr)}
                </span>
              </div>
              <h3 className="text-[15px] font-semibold text-on-surface">Discounts &amp; Perishable Returns</h3>
              <div className="flex justify-between text-[13px] text-text-secondary">
                <span>POS &amp; promo discounts given</span>
                <span className="font-semibold text-on-surface tabular-nums">
                  {formatINR(data.summary.discount_impact_inr)}
                </span>
              </div>
              <div className="flex justify-between text-[13px] text-text-secondary">
                <span>Produce &amp; dairy return / spoilage loss</span>
                <span className="font-semibold text-error tabular-nums">
                  {formatINR(data.summary.return_impact_inr)}
                </span>
              </div>
            </article>

            <article className="card-surface p-5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="rounded-full bg-teal-soft px-2.5 py-0.5 text-[11px] font-semibold text-on-teal-soft">
                  Working Capital Locked
                </span>
                <span className="text-[20px] font-bold text-primary tabular-nums">
                  {formatINR(data.summary.slow_moving_capital_inr)}
                </span>
              </div>
              <h3 className="text-[15px] font-semibold text-on-surface">Slow-Moving Inventory Capital</h3>
              <p className="text-[13px] text-text-secondary">
                {data.slow_moving_capital.length} slow/dead-stock items sitting ≥45 days restrict cash for daily staples.
              </p>
            </article>
          </section>

          {/* Chart Row: Multi-Line Revenue/COGS/Profit + Category Gross Profit Bars */}
          <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            <div className="xl:col-span-7">
              <ChartWrapper
                title="Revenue vs COGS & Gross Profit Trend"
                subtitle="Weekly trajectory separating total billing from actual store profit"
                footerSlot={
                  <div className="flex flex-wrap items-center gap-4">
                    <span className="inline-flex items-center gap-1.5 font-medium text-on-surface">
                      <span className="h-0.5 w-3.5 bg-primary inline-block" />
                      Net Sales
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-medium text-text-secondary">
                      <span className="h-0.5 w-3.5 border-t-2 border-dashed border-text-secondary inline-block" />
                      COGS
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-medium text-teal">
                      <span className="h-0.5 w-3.5 bg-teal inline-block" />
                      Gross Profit
                    </span>
                  </div>
                }
              >
                <ChartContainer config={profitTrendConfig} className="h-60 w-full">
                  <LineChart data={trendSeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} />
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
                    <Line type="monotone" dataKey="net_sales_inr" stroke="#172554" strokeWidth={2.5} dot={{ r: 3 }} />
                    <Line type="monotone" dataKey="cogs_inr" stroke="#64748B" strokeWidth={2} strokeDasharray="4 4" dot={false} />
                    <Line type="monotone" dataKey="gross_profit_inr" stroke="#0F9D8A" strokeWidth={2.5} dot={{ r: 3 }} />
                  </LineChart>
                </ChartContainer>
              </ChartWrapper>
            </div>

            <article className="xl:col-span-5 card-surface p-5 space-y-4">
              <div>
                <h3 className="text-[15px] font-semibold text-on-surface">Gross Profit by Category</h3>
                <p className="text-[12px] text-text-secondary">Margin % &amp; rupee profit contribution</p>
              </div>
              <div className="space-y-3">
                {data.category_profits.slice(0, 6).map((cat, idx) => {
                  const pct = Math.round((cat.gross_profit_inr / maxCatProfit) * 100);
                  const colors = ['bg-primary', 'bg-accent', 'bg-teal', 'bg-primary', 'bg-teal', 'bg-accent'];
                  return (
                    <div key={cat.category} className="space-y-1">
                      <div className="flex items-center justify-between text-[12px]">
                        <span className="font-medium text-on-surface truncate">{cat.category}</span>
                        <span className="font-semibold text-on-surface tabular-nums shrink-0">
                          {formatINRCompact(cat.gross_profit_inr)} ({cat.margin_pct}%)
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-surface-subtle">
                        <div className={`h-full rounded-full ${colors[idx % colors.length]}`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </article>
          </section>

          {/* Declining Margin Products & Slow Capital Tables */}
          <section className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <div className="card-surface overflow-hidden">
              <div className="border-b border-border p-4">
                <h3 className="text-[15px] font-semibold text-on-surface">Products with Declining Margins</h3>
                <p className="text-[12px] text-text-secondary">Margin erosion from discounts and spoilage</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead className="border-b border-border bg-surface-subtle text-[12px] text-on-surface-subtle">
                    <tr>
                      <th className="px-4 py-2.5">Product</th>
                      <th className="px-4 py-2.5 text-right">Margin</th>
                      <th className="px-4 py-2.5 text-right">Shift</th>
                      <th className="px-4 py-2.5 text-right">Disc + Ret</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {data.declining_margin_products.map((p) => (
                      <tr key={p.product_id} className="hover:bg-surface">
                        <td className="px-4 py-2.5 font-medium text-on-surface">{p.name}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{p.margin_pct}%</td>
                        <td className="px-4 py-2.5 text-right font-semibold text-error tabular-nums">
                          {p.margin_change_pct}%
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-text-secondary">
                          {formatINR(p.discount_given_inr + p.return_loss_inr)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card-surface overflow-hidden">
              <div className="border-b border-border p-4">
                <h3 className="text-[15px] font-semibold text-on-surface">Slow-Moving Capital Tied Up</h3>
                <p className="text-[12px] text-text-secondary">Stock idle ≥45 days locking store cash</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead className="border-b border-border bg-surface-subtle text-[12px] text-on-surface-subtle">
                    <tr>
                      <th className="px-4 py-2.5">Product</th>
                      <th className="px-4 py-2.5 text-right">Days Idle</th>
                      <th className="px-4 py-2.5 text-right">Capital Tied</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {data.slow_moving_capital.map((s) => (
                      <tr key={s.product_id} className="hover:bg-surface">
                        <td className="px-4 py-2.5">
                          <p className="font-medium text-on-surface">{s.name}</p>
                          <p className="text-[11px] text-text-secondary">{s.suggested_clearance_action}</p>
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold text-warning tabular-nums">
                          {s.days_since_last_sale}d
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold text-on-surface tabular-nums">
                          {formatINR(s.tied_up_capital_inr)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* Section 2F: High Revenue, Low Profitability Watchlist */}
          {(() => {
            const highVolLowMargin = data.top_profit_products.filter((p) => p.margin_pct < 17);
            return (
              <section className="card-surface p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[15px] font-semibold text-on-surface">
                      High-Revenue, Low-Margin Staples Watchlist
                    </h3>
                    <p className="text-[12px] text-text-secondary">
                      Do NOT apply flat discounts on these traffic-builder staples; recover margin by bundling with high-margin snacks or dairy.
                    </p>
                  </div>
                  <span className="rounded-full bg-warning-soft px-2.5 py-0.5 text-[11px] font-semibold text-on-warning-soft">
                    Protect Margin
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {highVolLowMargin.slice(0, 6).map((p) => (
                    <div key={p.product_id} className="rounded-xl border border-border bg-surface p-3 text-[12px] space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-on-surface truncate">{p.name}</span>
                        <span className="font-bold text-warning tabular-nums shrink-0">{p.margin_pct}%</span>
                      </div>
                      <p className="text-text-secondary tabular-nums">
                        Sales {formatINR(p.net_sales_inr)} · Profit {formatINR(p.gross_profit_inr)} · Avoid flat discounting
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            );
          })()}

          <RecommendationPanel recommendation={data.top_recommendation} />

          {/* Section 5: Complete 5-Lens Product Profitability Breakdown */}
          <section className="card-surface overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
              <div>
                <h3 className="text-[15px] font-semibold text-on-surface">Product Profitability Explorer (5 Lenses)</h3>
                <p className="text-[12px] text-text-secondary">
                  Derived from catalog costs &amp; daily demand run-rates · Payment ledgers / fixed expenses require separate accounting upload
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
                {(
                  [
                    { id: 'best_selling', label: 'Best-Selling' },
                    { id: 'lowest_selling', label: 'Lowest-Selling' },
                    { id: 'highest_margin', label: 'Highest Margin %' },
                    { id: 'lowest_margin', label: 'Lowest Margin %' },
                    { id: 'declining', label: 'Declining Margins' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setProductLens(t.id)}
                    className={`rounded-lg border px-2.5 py-1 transition ${
                      productLens === t.id
                        ? 'border-primary bg-primary text-white'
                        : 'border-border bg-surface text-text-secondary hover:text-on-surface'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="border-b border-border bg-surface-subtle text-[12px] text-on-surface-subtle">
                  <tr>
                    <th className="px-4 py-2.5">Product</th>
                    <th className="px-4 py-2.5">Category</th>
                    <th className="px-4 py-2.5 text-right">Est. Revenue</th>
                    <th className="px-4 py-2.5 text-right">Est. Gross Profit</th>
                    <th className="px-4 py-2.5 text-right">Margin %</th>
                    <th className="px-4 py-2.5">Analytical Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {lensRows.map((row) => (
                    <tr key={row.id} className="hover:bg-surface">
                      <td className="px-4 py-2.5 font-semibold text-on-surface">{row.name}</td>
                      <td className="px-4 py-2.5 text-text-secondary">{row.category}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(row.revenueInr)}</td>
                      <td className="px-4 py-2.5 text-right font-semibold text-teal tabular-nums">
                        {formatINR(row.profitInr)}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-bold tabular-nums ${
                          row.marginPct < 17 ? 'text-warning' : 'text-primary'
                        }`}
                      >
                        {row.marginPct}%
                      </td>
                      <td className="px-4 py-2.5 text-[12px] text-text-secondary">{row.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </StateBoundary>
  );
}
