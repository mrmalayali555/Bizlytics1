import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { CheckCircle2, Search } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import type { InventoryFilter } from '@contracts/types';
import { useInventoryOverview } from '@/api/hooks';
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
import { formatINR, formatINRCompact, formatShortDate } from '@/utils/formatters';

const expiryConfig: ChartConfig = {
  value_inr: { label: 'Batch Value', color: '#0F9D8A' },
};

export function InventoryPage() {
  const [searchParams] = useSearchParams();
  const initialFilter = (searchParams.get('filter') as InventoryFilter) || 'all';

  const [filter, setFilter] = useState<InventoryFilter>(initialFilter);
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [poToast, setPoToast] = useState<string | null>(null);

  const invQ = useInventoryOverview({ filter, search: search.trim() || undefined, page: 1, limit: 100 });
  const data = invQ.data;
  const isEmpty = !invQ.isLoading && !invQ.isError && (!data || (data.items.length === 0 && !search && filter === 'all'));

  const totalCatValuation = Math.max(
    1,
    data?.category_breakdown.reduce((a, c) => a + c.stock_valuation_inr, 0) || 1
  );

  const criticalItems =
    data?.items.filter((i) => i.status === 'stockout_risk').slice(0, 4) || [];
  const reorderQueue =
    data?.items.filter((i) => i.suggested_purchase_qty > 0) || [];

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCreatePo = () => {
    const count = selectedIds.size || Math.min(3, reorderQueue.length);
    setPoToast(`Purchase Order draft prepared for ${count} selected SKU(s) using Reorder Point calculations.`);
  };

  return (
    <StateBoundary
      isLoading={invQ.isLoading}
      isError={invQ.isError}
      isEmpty={isEmpty}
      dataQuality={data?.data_quality}
      onRetry={() => void invQ.refetch()}
    >
      {data && (
        <div className="flex flex-col gap-6">
          {poToast && (
            <div role="status" className="flex items-center justify-between rounded-xl border border-success/30 bg-success-soft px-4 py-3 text-[13px] font-medium text-on-success-soft">
              <span className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-success" />
                {poToast}
              </span>
              <button type="button" onClick={() => setPoToast(null)} className="text-xs font-semibold underline">
                Dismiss
              </button>
            </div>
          )}

          {/* Live AI Analysis Bar */}
          <AiPageBar
            moduleTitle="Inventory & Expiry Control"
            liveData={{
              filter,
              total_products: data.summary.total_products,
              stockout_risk_count: data.summary.stockout_risk_count,
              expired_count: data.summary.expired_count,
              approaching_expiry_count: data.summary.approaching_expiry_count,
              dead_stock_value_inr: data.summary.dead_stock_value_inr,
              recommended_po_total_inr: data.summary.recommended_po_total_inr,
              top_filtered_items: data.items.slice(0, 6).map((i) => ({
                name: i.name,
                stock: i.current_stock,
                cover_days: i.days_of_cover,
                reorder_qty: i.suggested_purchase_qty,
                status: i.status,
              })),
            }}
            sideAgentPrompt="Which products should I reorder tomorrow and which dead-stock or expiring items should I clear with a graph?"
          />

          {/* Top 4 KPIs */}
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Total Stock Value"
              value={formatINR(data.summary.total_stock_valuation_inr)}
              helperText={`Across ${data.summary.total_products} active SKUs`}
            />
            <StatCard
              label="Stockout & Low-Stock Count"
              value={`${data.summary.stockout_risk_count + data.summary.low_stock_count} SKUs`}
              valueTone="error"
              helperText={`${data.summary.stockout_risk_count} critical within lead time`}
            />
            <StatCard
              label="Slow & Dead Stock"
              value={`${data.summary.slow_moving_count + data.summary.dead_stock_count} SKUs`}
              helperText={`${formatINR(data.summary.dead_stock_value_inr)} tied up ≥45 days`}
            />
            <StatCard
              label="Near-Expiry Batches"
              value={`${data.summary.approaching_expiry_count} Batches`}
              valueTone="warning"
              helperText={`${data.summary.expired_count} expired batch(es) to quarantine`}
            />
          </section>

          {/* Row 2: Stock Distribution by Category + Fast vs Slow SKUs */}
          <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            <article className="xl:col-span-6 card-surface p-5 space-y-4">
              <div>
                <h3 className="text-[15px] font-semibold text-on-surface">Stock Distribution by Category</h3>
                <p className="text-[12px] text-text-secondary">Closing inventory valuation in ₹</p>
              </div>
              <div className="space-y-3">
                {data.category_breakdown.slice(0, 5).map((cat, idx) => {
                  const pct = Math.round((cat.stock_valuation_inr / totalCatValuation) * 100);
                  const colors = ['bg-primary', 'bg-accent', 'bg-teal', 'bg-primary', 'bg-teal'];
                  return (
                    <div key={cat.category} className="space-y-1">
                      <div className="flex items-center justify-between text-[13px]">
                        <span className="font-medium text-on-surface">{cat.category}</span>
                        <span className="font-semibold text-on-surface tabular-nums">
                          {formatINRCompact(cat.stock_valuation_inr)} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-surface-subtle">
                        <div
                          className={`h-full rounded-full ${colors[idx % colors.length]}`}
                          style={{ width: `${Math.max(8, pct * 2)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </article>

            <article className="xl:col-span-6 card-surface p-5 space-y-4">
              <div>
                <h3 className="text-[15px] font-semibold text-on-surface">Fast-Moving vs Slow-Moving SKUs</h3>
                <p className="text-[12px] text-text-secondary">
                  Inventory turnover velocity (`Days of Cover = Current Stock ÷ Avg Daily Demand`)
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-teal/20 bg-teal-soft/50 p-3.5">
                  <p className="text-[12px] font-semibold text-on-teal-soft">Fast-Moving (&lt;7d cover)</p>
                  <p className="mt-1 text-[22px] font-bold text-on-surface tabular-nums">
                    {data.items.filter((i) => i.days_of_cover < 7).length} SKUs
                  </p>
                  <p className="text-[12px] text-text-secondary">Daily staples &amp; fresh items</p>
                </div>
                <div className="rounded-xl border border-border bg-surface p-3.5">
                  <p className="text-[12px] font-semibold text-text-secondary">Slow-Moving (&gt;45d idle)</p>
                  <p className="mt-1 text-[22px] font-bold text-on-surface tabular-nums">
                    {data.summary.slow_moving_count + data.summary.dead_stock_count} SKUs
                  </p>
                  <p className="text-[12px] text-text-secondary">
                    {formatINRCompact(data.summary.dead_stock_value_inr)} capital locked
                  </p>
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <p className="text-[12px] font-semibold text-on-surface">
                  Current Stock vs Reorder Point (Critical Items)
                </p>
                {criticalItems.map((item) => (
                  <div
                    key={item.product_id}
                    className="flex items-center justify-between gap-2 text-[13px] border-b border-border/60 pb-1.5"
                  >
                    <span className="truncate text-on-surface">{item.name}</span>
                    <span className="shrink-0 font-semibold text-error tabular-nums">
                      {item.current_stock} / {item.reorder_point} {item.unit}
                    </span>
                  </div>
                ))}
              </div>
            </article>
          </section>

          {/* Row 3: Batch Expiry Risk Chart + Stockout & Expiry Risk Panel */}
          <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            <div className="xl:col-span-7">
              <ChartWrapper
                title="Batch Expiry Risk Timeline (Distinct Windows)"
                subtitle="Non-overlapping batch totals (Already Expired, 0–3d, 4–7d, 8–14d) — zero double-counting"
                footerSlot={
                  <span className="text-[11px] text-text-secondary">
                    Cumulative ≤7 days: {formatINR(data.expiry_buckets.filter((b) => b.bucket === '0-3d' || b.bucket === '4-7d').reduce((s, b) => s + b.value_inr, 0))} · Cumulative ≤14 days: {formatINR(data.expiry_buckets.filter((b) => b.bucket !== 'expired').reduce((s, b) => s + b.value_inr, 0))}
                  </span>
                }
              >
                <ChartContainer config={expiryConfig} className="h-56 w-full">
                  <BarChart data={data.expiry_buckets} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#64748B' }}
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
                    <Bar dataKey="value_inr" fill="#0F9D8A" radius={[6, 6, 0, 0]} barSize={36} />
                  </BarChart>
                </ChartContainer>
              </ChartWrapper>
            </div>

            <article className="xl:col-span-5 card-surface p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[15px] font-semibold text-on-surface">Stockout &amp; Expiry Risk Panel</h3>
                <span className="rounded-full bg-error-soft px-2.5 py-0.5 text-[11px] font-semibold text-on-error-soft">
                  Action Needed
                </span>
              </div>

              <div className="rounded-xl border border-error/20 bg-error-soft/55 p-3.5 space-y-1">
                <div className="flex items-center justify-between">
                  <p className="text-[13px] font-semibold text-on-surface">
                    Stockout Risk: {data.summary.stockout_risk_count} Fast-Moving SKUs
                  </p>
                  <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-error">
                    Critical
                  </span>
                </div>
                <p className="text-[12px] text-on-surface-subtle">
                  {criticalItems.map((i) => i.name).slice(0, 2).join(' & ')} have cover ≤ supplier lead time.
                </p>
              </div>

              <div className="rounded-xl border border-warning/25 bg-warning-soft/55 p-3.5 space-y-1">
                <div className="flex items-center justify-between">
                  <p className="text-[13px] font-semibold text-on-surface">
                    Expiry Risk: {data.summary.approaching_expiry_count} Chilled &amp; Bakery Batches
                  </p>
                  <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-warning">
                    ≤14 Days
                  </span>
                </div>
                <p className="text-[12px] text-on-surface-subtle">
                  {data.expiring_batches
                    .slice(0, 2)
                    .map((b) => `${b.product_name} (${formatShortDate(b.expiry_date)})`)
                    .join(' · ')}
                </p>
              </div>
            </article>
          </section>

          {/* Row 4: Reorder Recommendations Table */}
          <section className="card-surface overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
              <div>
                <h3 className="text-[15px] font-semibold text-on-surface">Reorder Recommendations</h3>
                <p className="text-[12px] text-text-secondary">
                  Calculated from average daily demand, supplier lead time, safety stock, and stock in transit
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-text-secondary" />
                  <input
                    type="search"
                    placeholder="Filter SKU..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="rounded-lg border border-border bg-surface pl-8 pr-3 py-1.5 text-[12px]"
                  />
                </div>
                <select
                  aria-label="Filter inventory"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value as InventoryFilter)}
                  className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[12px] font-medium"
                >
                  <option value="all">All Status</option>
                  <option value="stockout_risk">Stockout Risk</option>
                  <option value="low_stock">Low Stock</option>
                  <option value="expiring">Expiring Soon</option>
                  <option value="expired">Expired</option>
                  <option value="dead_stock">Dead Stock</option>
                </select>
                <button
                  type="button"
                  onClick={handleCreatePo}
                  className="rounded-lg bg-accent px-3.5 py-2 text-[12px] font-semibold text-white hover:bg-primary"
                >
                  Create Reorder PO ({selectedIds.size || Math.min(3, reorderQueue.length)} Selected)
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] border-collapse text-left text-[13px]">
                <thead className="border-b border-border bg-surface-subtle text-[12px] font-semibold text-on-surface-subtle">
                  <tr>
                    <th className="w-10 px-4 py-3"></th>
                    <th className="px-4 py-3">Product</th>
                    <th className="px-4 py-3 text-right">Current Stock</th>
                    <th className="px-4 py-3 text-right">Days of Cover</th>
                    <th className="px-4 py-3 text-right">Avg Daily Demand</th>
                    <th className="px-4 py-3 text-right">Lead / Safety</th>
                    <th className="px-4 py-3 text-right">Reorder Point</th>
                    <th className="px-4 py-3 text-right">Suggested Reorder Qty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.items.slice(0, 20).map((item) => (
                    <tr key={item.product_id} className="hover:bg-surface">
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          aria-label={`Select ${item.name}`}
                          checked={selectedIds.has(item.product_id)}
                          onChange={() => toggleSelect(item.product_id)}
                          className="h-4 w-4 rounded border-border-strong text-accent"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-on-surface">{item.name}</p>
                        <p className="text-[11px] text-text-secondary">
                          {item.supplier_name}
                          {item.stock_in_transit > 0 ? ` · ${item.stock_in_transit} in transit` : ''}
                        </p>
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-semibold tabular-nums ${
                          item.status === 'stockout_risk' ? 'text-error' : 'text-on-surface'
                        }`}
                      >
                        {item.current_stock} {item.unit}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-semibold tabular-nums ${
                          item.days_of_cover <= item.supplier_lead_time_days ? 'text-error' : 'text-on-surface'
                        }`}
                      >
                        {item.days_of_cover}d
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-text-secondary">
                        {item.avg_daily_demand} / day
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-text-secondary">
                        {item.supplier_lead_time_days}d · +{item.safety_stock}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {item.reorder_point} {item.unit}
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-primary tabular-nums">
                        {item.suggested_purchase_qty > 0
                          ? `${item.suggested_purchase_qty} ${item.unit}`
                          : 'Healthy'}
                      </td>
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
