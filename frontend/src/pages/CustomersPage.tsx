import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { Info, Search } from 'lucide-react';
import { useCustomerIntelligence } from '@/api/hooks';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  ChartWrapper,
  RecommendationPanel,
  StatCard,
  StateBoundary,
  WhatsAppButton,
  type ChartConfig,
} from '@/components/ui';
import { formatINR } from '@/utils/formatters';

const basketConfig: ChartConfig = {
  confidence_pct: { label: 'Confidence', color: '#0F9D8A' },
};

export function CustomersPage() {
  const [search, setSearch] = useState('');
  const custQ = useCustomerIntelligence();
  const data = custQ.data;
  const isEmpty = !custQ.isLoading && !custQ.isError && (!data || !data.customer_data_available);

  const filteredCustomers = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.high_value_customers.filter(
      (c) => !q || c.name.toLowerCase().includes(q) || c.phone_e164.includes(q) || c.favorite_category.toLowerCase().includes(q)
    );
  }, [data, search]);

  const totalSegRev = Math.max(
    1,
    data?.segments.reduce((a, s) => a + s.revenue_inr, 0) || 1
  );

  return (
    <StateBoundary
      isLoading={custQ.isLoading}
      isError={custQ.isError}
      isEmpty={isEmpty}
      dataQuality={data?.data_quality}
      onRetry={() => void custQ.refetch()}
    >
      {data && (
        <div className="flex flex-col gap-6">
          {/* Honest Coverage Notice */}
          <div className="flex items-center gap-2 rounded-lg border border-border bg-surface-card px-4 py-2.5 text-[12px] text-text-secondary">
            <Info className="h-4 w-4 shrink-0 text-accent" />
            <span>
              <strong className="text-on-surface">Customer Data Coverage:</strong> {data.customer_coverage_pct}% of POS bills include a loyalty phone/ID; anonymous walk-in bills are excluded rather than invented.
            </span>
          </div>

          {/* 5 Top Metrics */}
          <section className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-5">
            <StatCard
              label="Total Customers"
              value={data.summary.total_identified_customers.toLocaleString('en-IN')}
              helperText="Registered phone / loyalty"
            />
            <StatCard
              label="New Customers (30D)"
              value={data.summary.new_customers.toLocaleString('en-IN')}
              valueTone="accent"
              helperText="First purchase in last 30d"
            />
            <StatCard
              label="Repeat Customers"
              value={data.summary.repeat_customers.toLocaleString('en-IN')}
              helperText={`${Math.round(
                (data.summary.repeat_customers / Math.max(1, data.summary.total_identified_customers)) * 100
              )}% of active base`}
            />
            <StatCard
              label="Avg Basket Value"
              value={formatINR(data.summary.avg_purchase_value_inr)}
              helperText="Per loyalty bill"
            />
            <StatCard
              label="Avg Purchase Frequency"
              value={`${data.summary.avg_purchase_frequency_30d}×`}
              valueTone="teal"
              helperText="Visits per 30 days"
            />
          </section>

          {/* RFM Segments (left) + Market Basket Chart & Pairs (right) */}
          <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            <article className="xl:col-span-5 card-surface p-5 space-y-3">
              <div>
                <h3 className="text-[15px] font-semibold text-on-surface">RFM Customer Segments</h3>
                <p className="text-[12px] text-text-secondary">Recency, frequency, and monthly spend</p>
              </div>
              <div className="space-y-2.5">
                {data.segments.map((seg) => {
                  const isAtRisk = seg.name.toLowerCase().includes('inactive') || seg.name.toLowerCase().includes('risk');
                  const revShare = Math.round((seg.revenue_inr / totalSegRev) * 100);
                  return (
                    <div
                      key={seg.segment_id}
                      className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 ${
                        isAtRisk
                          ? 'border-warning/30 bg-warning-soft/55'
                          : 'border-border bg-surface'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold text-on-surface">{seg.name}</p>
                        <p className="text-[12px] text-text-secondary">
                          {seg.customer_count} customers · avg {formatINR(seg.avg_bill_value_inr)}/bill
                        </p>
                      </div>
                      <span
                        className={`shrink-0 text-[13px] font-bold tabular-nums ${
                          isAtRisk ? 'text-warning' : 'text-primary'
                        }`}
                      >
                        {revShare}% Rev
                      </span>
                    </div>
                  );
                })}
              </div>
            </article>

            <div className="xl:col-span-7 flex flex-col gap-4">
              <ChartWrapper
                title="Market-Basket Associations (Confidence %)"
                subtitle="Products frequently bought together in the same supermarket bill"
              >
                <ChartContainer config={basketConfig} className="h-44 w-full">
                  <BarChart
                    data={data.basket_associations.map((b) => ({
                      pair: `${b.item_a.split(' ')[0]} + ${b.item_b.split(' ')[0]}`,
                      confidence_pct: b.confidence_pct,
                    }))}
                    margin={{ top: 6, right: 8, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="pair" tick={{ fontSize: 11, fill: '#64748B' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748B' }} tickFormatter={(v: number) => `${v}%`} />
                    <ChartTooltip
                      content={({ active, payload, label }) => (
                        <ChartTooltipContent
                          active={active}
                          payload={payload as never[]}
                          label={label}
                          formatter={(val) => `${val}%`}
                        />
                      )}
                    />
                    <Bar dataKey="confidence_pct" fill="#0F9D8A" radius={[6, 6, 0, 0]} barSize={42} />
                  </BarChart>
                </ChartContainer>
              </ChartWrapper>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {data.basket_associations.slice(0, 4).map((b) => (
                  <div key={b.pair_id} className="card-surface p-3.5 space-y-1">
                    <p className="text-[13px] font-semibold text-on-surface">
                      {b.confidence_pct}% {b.item_a.split('(')[0].trim()} + {b.item_b.split('(')[0].trim()}
                    </p>
                    <p className="text-[12px] text-text-secondary">
                      {b.co_occurrence_bills} bills · {b.lift}x lift · {b.merchandising_tip}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Top Customers Table */}
          <section className="card-surface overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
              <h3 className="text-[15px] font-semibold text-on-surface">Top Customers by Purchase Value</h3>
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-text-secondary" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search customer name or phone..."
                  className="w-full rounded-lg border border-border bg-surface pl-9 pr-3 py-1.5 text-[13px]"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-left text-[13px]">
                <thead className="border-b border-border bg-surface-subtle text-[12px] font-semibold text-on-surface-subtle">
                  <tr>
                    <th className="px-4 py-3">Customer Name</th>
                    <th className="px-4 py-3">Segment</th>
                    <th className="px-4 py-3 text-right">Purchase Frequency</th>
                    <th className="px-4 py-3 text-right">Total Spend (90D)</th>
                    <th className="px-4 py-3">Last Visit</th>
                    <th className="px-4 py-3 text-right">WhatsApp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredCustomers.map((c) => (
                    <tr key={c.customer_id} className="hover:bg-surface">
                      <td className="px-4 py-3 font-semibold text-on-surface">
                        {c.name} <span className="font-normal text-text-secondary">({c.phone_e164})</span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            c.segment.includes('Inactive')
                              ? 'bg-warning-soft text-on-warning-soft'
                              : c.segment.includes('Weekly')
                              ? 'bg-success-soft text-on-success-soft'
                              : 'bg-accent-soft text-on-accent-soft'
                          }`}
                        >
                          {c.segment}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">{c.visits_90d} visits</td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums">
                        {formatINR(c.total_spend_inr)}
                      </td>
                      <td className="px-4 py-3 text-text-secondary tabular-nums">
                        {c.days_since_last_visit}d ago
                      </td>
                      <td className="px-4 py-3 text-right">
                        <WhatsAppButton
                          phone={c.phone_e164}
                          message={`Namaskaram ${c.name}, Malabar Fresh Mart has fresh ${c.favorite_category} arrivals this week!`}
                          label="WhatsApp"
                          className="py-1.5 px-3 text-xs"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <RecommendationPanel recommendation={data.top_recommendation} />
        </div>
      )}
    </StateBoundary>
  );
}
