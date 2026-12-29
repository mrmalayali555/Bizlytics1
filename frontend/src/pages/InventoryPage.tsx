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
import { Calculator, Clock, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import type { InventoryFilter } from '@contracts/types';
import { useInventoryOverview } from '@/api/hooks';
import { ChartWrapper, RecommendationPanel, StatCard, StateBoundary } from '@/components/ui';
import { formatINR, formatINRCompact, formatShortDate } from '@/utils/formatters';

const FILTER_OPTIONS: Array<{ id: InventoryFilter; label: string }> = [
  { id: 'all', label: 'All SKUs' },
  { id: 'stockout_risk', label: 'Stockout Risk' },
  { id: 'low_stock', label: 'Low Stock & Reorder' },
  { id: 'expiring', label: 'Expiring Soon' },
  { id: 'expired', label: 'Expired' },
  { id: 'slow_moving', label: 'Slow Moving' },
  { id: 'dead_stock', label: 'Dead Stock' },
];

export function InventoryPage() {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const initialFilter = (searchParams.get('filter') as InventoryFilter) || 'all';

  const [filter, setFilter] = useState<InventoryFilter>(initialFilter);
  const [category, setCategory] = useState<string>('all');
  const [search, setSearch] = useState<string>('');

  const invQ = useInventoryOverview({
    filter,
    category,
    search: search.trim() || undefined,
    page: 1,
    limit: 100,
  });

  const data = invQ.data;
  const isEmpty = !invQ.isLoading && !invQ.isError && (!data || (data.items.length === 0 && !search && filter === 'all'));

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-xl font-extrabold text-slate-900 sm:text-2xl">{t('inventory.title')}</h1>
        <p className="text-sm text-slate-600">{t('inventory.subtitle')}</p>
      </header>

      <StateBoundary
        isLoading={invQ.isLoading}
        isError={invQ.isError}
        isEmpty={isEmpty}
        dataQuality={data?.data_quality}
        onRetry={() => void invQ.refetch()}
      >
        {data && (
          <>
            {/* Formula Transparency Bar */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-700">
              <span className="inline-flex items-center gap-1.5 font-bold text-slate-900">
                <Calculator className="h-4 w-4 text-brand-600" />
                Inventory Formulas:
              </span>
              <span>
                <code>Days of Cover = Current Stock ÷ Avg Daily Demand</code>
              </span>
              <span>
                <code>Reorder Point = Avg Daily Demand × Lead Time + Safety Stock</code>
              </span>
            </div>

            {/* Summary KPIs */}
            <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <StatCard
                label="Stock Valuation"
                value={formatINRCompact(data.summary.total_stock_valuation_inr)}
                helperText={`${data.summary.total_products} active SKUs`}
              />
              <StatCard
                label="Stockout Risk"
                value={`${data.summary.stockout_risk_count} SKUs`}
                helperText="Cover ≤ Supplier Lead Time"
                tone="danger"
              />
              <StatCard
                label="Low Stock (Reorder)"
                value={`${data.summary.low_stock_count} SKUs`}
                helperText={`PO est. ${formatINRCompact(data.summary.recommended_po_total_inr)}`}
                tone="warn"
              />
              <StatCard
                label="Expiring ≤14 Days"
                value={`${data.summary.approaching_expiry_count} batches`}
                helperText="Markdown recommended"
                tone="warn"
              />
              <StatCard
                label="Expired Batches"
                value={`${data.summary.expired_count} batches`}
                helperText="Remove from shelves"
                tone="danger"
              />
              <StatCard
                label="Slow & Dead Capital"
                value={formatINRCompact(data.summary.dead_stock_value_inr)}
                helperText={`${data.summary.slow_moving_count + data.summary.dead_stock_count} slow SKUs`}
              />
            </section>

            {/* Inventory & Expiry Charts */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <ChartWrapper
                title="Category Stock Valuation vs At-Risk Capital"
                subtitle="Compares total stock value against low-stock / stockout exposure"
              >
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.category_breakdown} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis
                        dataKey="category"
                        tick={{ fontSize: 9 }}
                        tickFormatter={(c: string) => c.split(' ')[0]}
                      />
                      <YAxis
                        tick={{ fontSize: 10 }}
                        width={48}
                        tickFormatter={(v: number) => `₹${Math.round(v / 1000)}k`}
                      />
                      <Tooltip formatter={(val: unknown, name: string) => [formatINR(Number(val)), name]} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="stock_valuation_inr" fill="#0f766e" radius={[4, 4, 0, 0]} name="Total Stock Value" />
                      <Bar dataKey="at_risk_value_inr" fill="#f59e0b" radius={[4, 4, 0, 0]} name="Low-Stock Value" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </ChartWrapper>

              <ChartWrapper
                title="Batch Expiry Risk Buckets"
                subtitle="Stock value across expired and 14-day expiring grocery/dairy batches"
              >
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.expiry_buckets} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis
                        tick={{ fontSize: 10 }}
                        width={48}
                        tickFormatter={(v: number) => `₹${Math.round(v / 1000)}k`}
                      />
                      <Tooltip formatter={(val: unknown) => [formatINR(Number(val)), 'Value at Risk']} />
                      <Bar dataKey="value_inr" fill="#e11d48" radius={[6, 6, 0, 0]} name="Batch Value (INR)" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </ChartWrapper>
            </div>

            {/* Batch Expiry Table */}
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3 overflow-x-auto">
              <div className="flex items-center gap-2">
                <Clock className="h-5 w-5 text-rose-600" />
                <h2 className="text-base font-bold text-slate-900">Batch-Level Expiry Tracker</h2>
              </div>
              <table className="min-w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3 font-semibold">Batch</th>
                    <th className="py-2 pr-3 font-semibold">Product</th>
                    <th className="py-2 px-2 font-semibold text-right">Qty</th>
                    <th className="py-2 px-2 font-semibold">Expiry Date</th>
                    <th className="py-2 px-2 font-semibold text-right">Value</th>
                    <th className="py-2 pl-2 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.expiring_batches.map((b) => (
                    <tr key={b.batch_id}>
                      <td className="py-2 pr-3 font-mono font-semibold text-slate-700">{b.batch_no}</td>
                      <td className="py-2 pr-3 font-semibold text-slate-900">{b.product_name}</td>
                      <td className="py-2 px-2 text-right tabular-nums">
                        {b.quantity} {b.unit}
                      </td>
                      <td className="py-2 px-2 whitespace-nowrap">{formatShortDate(b.expiry_date)}</td>
                      <td className="py-2 px-2 text-right tabular-nums font-semibold">
                        {formatINR(b.stock_value_inr)}
                      </td>
                      <td className="py-2 pl-2">
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ${
                            b.status === 'expired'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          {b.days_to_expiry < 0
                            ? `${Math.abs(b.days_to_expiry)}d expired`
                            : b.days_to_expiry === 0
                            ? 'Expires today'
                            : `${b.days_to_expiry}d left`}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            {/* Filterable Reorder & Product Stock Table */}
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap gap-1.5">
                  {FILTER_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setFilter(opt.id)}
                      className={`touch-target rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                        filter === opt.id
                          ? 'border-brand-600 bg-brand-600 text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="flex gap-2">
                  <div className="relative flex-1 sm:w-52">
                    <Search className="pointer-events-none absolute left-2.5 top-3 h-4 w-4 text-slate-400" />
                    <input
                      type="search"
                      placeholder="Search product, SKU, supplier..."
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      className="touch-target w-full rounded-lg border border-slate-300 pl-8 pr-3 py-2 text-xs"
                    />
                  </div>
                  <select
                    aria-label="Category filter"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="touch-target rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold"
                  >
                    <option value="all">All Categories</option>
                    {data.category_breakdown.map((c) => (
                      <option key={c.category} value={c.category}>
                        {c.category}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 pr-3 font-semibold">Product &amp; Supplier</th>
                      <th className="py-2 px-2 font-semibold text-right">Stock</th>
                      <th className="py-2 px-2 font-semibold text-right">Days Cover</th>
                      <th className="py-2 px-2 font-semibold text-right">Reorder Pt</th>
                      <th className="py-2 px-2 font-semibold text-right">In Transit</th>
                      <th className="py-2 px-2 font-semibold text-right">Order Qty</th>
                      <th className="py-2 pl-2 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.items.slice(0, 30).map((item) => (
                      <tr key={item.product_id}>
                        <td className="py-2.5 pr-3">
                          <p className="font-bold text-slate-900">{item.name}</p>
                          <p className="text-[11px] text-slate-500">
                            {item.category} · {item.supplier_name} ({item.supplier_lead_time_days}d lead)
                          </p>
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums">
                          {item.current_stock} {item.unit}
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums font-bold">
                          {item.days_of_cover > 90 ? '90+' : `${item.days_of_cover}d`}
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums">
                          {item.reorder_point} {item.unit}
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums text-slate-600">
                          {item.stock_in_transit}
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums font-extrabold text-brand-700">
                          {item.suggested_purchase_qty > 0
                            ? `${item.suggested_purchase_qty} ${item.unit}`
                            : '—'}
                        </td>
                        <td className="py-2.5 pl-2">
                          <span
                            className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                              item.status === 'stockout_risk'
                                ? 'bg-rose-100 text-rose-800'
                                : item.status === 'low_stock'
                                ? 'bg-amber-100 text-amber-900'
                                : item.status === 'dead_stock' || item.status === 'slow_moving'
                                ? 'bg-slate-200 text-slate-700'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {item.status.replace('_', ' ')}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <RecommendationPanel recommendation={data.top_recommendation} />
          </>
        )}
      </StateBoundary>
    </div>
  );
}
