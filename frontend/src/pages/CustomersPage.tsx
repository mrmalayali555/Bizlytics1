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
import { Info, ShoppingBag } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useCustomerIntelligence } from '@/api/hooks';
import { ChartWrapper, RecommendationPanel, StatCard, StateBoundary, WhatsAppButton } from '@/components/ui';
import { formatINR, formatINRCompact } from '@/utils/formatters';

export function CustomersPage() {
  const { t } = useTranslation();
  const custQ = useCustomerIntelligence();
  const data = custQ.data;
  const isEmpty = !custQ.isLoading && !custQ.isError && (!data || !data.customer_data_available);

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-xl font-extrabold text-slate-900 sm:text-2xl">{t('customers.title')}</h1>
        <p className="text-sm text-slate-600">{t('customers.subtitle')}</p>
      </header>

      <StateBoundary
        isLoading={custQ.isLoading}
        isError={custQ.isError}
        isEmpty={isEmpty}
        dataQuality={data?.data_quality}
        onRetry={() => void custQ.refetch()}
      >
        {data && (
          <>
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-700">
              <Info className="h-4 w-4 shrink-0 text-brand-600" />
              <span>
                <strong>Customer Data Coverage:</strong> {data.customer_coverage_pct}% of POS bills carry a
                loyalty phone/ID. Anonymous walk-in bills are never guessed or fabricated in RFM counts.
              </span>
            </div>

            <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <StatCard
                label="Repeat Customers"
                value={data.summary.repeat_customers.toLocaleString('en-IN')}
                tone="good"
              />
              <StatCard label="New Customers" value={data.summary.new_customers.toLocaleString('en-IN')} />
              <StatCard
                label="Inactive (30d+)"
                value={data.summary.inactive_customers.toLocaleString('en-IN')}
                tone="warn"
              />
              <StatCard label="Avg Visits / 30d" value={`${data.summary.avg_purchase_frequency_30d}×`} />
              <StatCard label="Avg Purchase Value" value={formatINR(data.summary.avg_purchase_value_inr)} />
            </section>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <ChartWrapper
                title="RFM Customer Segments (Revenue & Count)"
                subtitle="Segmented across identified supermarket households"
              >
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.segments} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis
                        dataKey="name"
                        tick={{ fontSize: 10 }}
                        tickFormatter={(n: string) => n.split(' ')[0]}
                      />
                      <YAxis
                        tick={{ fontSize: 10 }}
                        width={48}
                        tickFormatter={(v: number) => `₹${(v / 100000).toFixed(1)}L`}
                      />
                      <Tooltip formatter={(val: unknown) => [formatINR(Number(val)), 'Segment Revenue']} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="revenue_inr" fill="#0f766e" radius={[6, 6, 0, 0]} name="Revenue (INR)" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </ChartWrapper>

              <ChartWrapper
                title="Market-Basket Associations (Confidence %)"
                subtitle="Items frequently purchased together in the same supermarket bill"
              >
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={data.basket_associations.map((b) => ({
                        pair: `${b.item_a.split(' ')[0]} + ${b.item_b.split(' ')[0]}`,
                        confidence_pct: b.confidence_pct,
                        lift: b.lift,
                      }))}
                      margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="pair" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 10 }} tickFormatter={(v: number) => `${v}%`} />
                      <Tooltip />
                      <Bar dataKey="confidence_pct" fill="#0284c7" radius={[6, 6, 0, 0]} name="Confidence %" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </ChartWrapper>
            </div>

            {/* Market Basket Recommendations */}
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
              <div className="flex items-center gap-2">
                <ShoppingBag className="h-5 w-5 text-brand-600" />
                <h2 className="text-base font-bold text-slate-900">Product Combinations Bought Together</h2>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {data.basket_associations.map((pair) => (
                  <div key={pair.pair_id} className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1.5">
                    <p className="text-sm font-bold text-slate-900">
                      {pair.item_a} + {pair.item_b}
                    </p>
                    <p className="text-xs font-semibold text-brand-800">
                      {pair.co_occurrence_bills} bills · {pair.confidence_pct}% confidence · {pair.lift}x lift
                    </p>
                    <p className="text-xs text-slate-700">{pair.merchandising_tip}</p>
                  </div>
                ))}
              </div>
            </section>

            {/* High Value & Win-Back Customers */}
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
              <h2 className="text-base font-bold text-slate-900">High-Value &amp; Inactive Loyalty Shoppers</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {data.high_value_customers.map((c) => (
                  <div key={c.customer_id} className="rounded-xl border border-slate-200 p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-slate-900">{c.name}</p>
                        <p className="text-xs text-slate-600">
                          {c.segment} · {c.visits_90d} visits (90d) · Top: {c.favorite_category}
                        </p>
                      </div>
                      <span className="text-sm font-extrabold text-brand-800">
                        {formatINRCompact(c.total_spend_inr)}
                      </span>
                    </div>
                    <WhatsAppButton
                      phone={c.phone_e164}
                      message={`Namaskaram ${c.name}, Malabar Fresh Mart (Edappally) has fresh ${c.favorite_category} offers ready this week!`}
                      label="Send WhatsApp Greeting"
                      className="w-full"
                    />
                  </div>
                ))}
              </div>
            </section>

            <RecommendationPanel recommendation={data.top_recommendation} />
          </>
        )}
      </StateBoundary>
    </div>
  );
}
