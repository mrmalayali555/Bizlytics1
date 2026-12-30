import { useEffect, useMemo, useRef, useState } from 'react';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import {
  CalendarClock,
  Info,
  RotateCcw,
  Search,
  Shuffle,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import type { HighValueCustomer } from '@contracts/types';
import { queryKeys, useCustomerIntelligence } from '@/api/hooks';
import { CustomerDetailAnalyzer } from '@/components/customers/CustomerDetailAnalyzer';
import {
  AiPageBar,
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
import {
  buildCustomerWhatsAppMessage,
  buildRandomCustomer,
  generateRandomCustomersCohort,
  getLiveCustomers,
  isUsingRandomCustomerCohort,
  resetLiveCustomers,
  saveLiveCustomers,
} from '@/services/customerIntelligenceEngine';
import { formatINR } from '@/utils/formatters';

const basketConfig: ChartConfig = {
  confidence_pct: { label: 'Confidence', color: '#0F9D8A' },
};

type CadenceFilter = 'all' | 'saturday_queue' | 'missed_sunday' | 'churned_60d';

export function CustomersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [cadenceFilter, setCadenceFilter] = useState<CadenceFilter>('all');
  const [preferredDayFilter, setPreferredDayFilter] = useState<'all' | 'Sunday' | 'Saturday' | 'Weekday'>('all');
  const [minAbsentDays, setMinAbsentDays] = useState('');
  const [minSpendInr, setMinSpendInr] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(
    () => searchParams.get('customer')
  );
  const inspectorRef = useRef<HTMLDivElement | null>(null);

  const custQ = useCustomerIntelligence();
  const data = custQ.data;
  const isEmpty = !custQ.isLoading && !custQ.isError && (!data || !data.customer_data_available);
  const usingRandom = isUsingRandomCustomerCohort();

  useEffect(() => {
    const paramId = searchParams.get('customer');
    if (paramId) setSelectedCustomerId(paramId);
  }, [searchParams]);

  const customers = data?.high_value_customers || [];

  const counts = useMemo(() => {
    return {
      saturday: customers.filter((c) => c.cadence_status === 'due_sunday_saturday_offer').length,
      missed: customers.filter((c) => c.cadence_status === 'missed_expected_next_saturday').length,
      churned: customers.filter((c) => c.cadence_status === 'churned_60d' || c.days_since_last_visit >= 55).length,
    };
  }, [customers]);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const minAbs = minAbsentDays.trim() ? Number(minAbsentDays) : null;
    const minSpd = minSpendInr.trim() ? Number(minSpendInr) : null;
    return customers.filter((c) => {
      const matchQuery =
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.phone_e164.includes(q) ||
        c.favorite_category.toLowerCase().includes(q) ||
        (c.coupon_code || '').toLowerCase().includes(q);
      if (!matchQuery) return false;
      if (cadenceFilter === 'saturday_queue' && c.cadence_status !== 'due_sunday_saturday_offer') return false;
      if (cadenceFilter === 'missed_sunday' && c.cadence_status !== 'missed_expected_next_saturday') return false;
      if (cadenceFilter === 'churned_60d' && c.cadence_status !== 'churned_60d' && c.days_since_last_visit < 55) return false;
      if (preferredDayFilter === 'Sunday' && c.preferred_visit_day !== 'Sunday') return false;
      if (preferredDayFilter === 'Saturday' && c.preferred_visit_day !== 'Saturday') return false;
      if (preferredDayFilter === 'Weekday' && (c.preferred_visit_day === 'Sunday' || c.preferred_visit_day === 'Saturday')) return false;
      if (minAbs !== null && Number.isFinite(minAbs) && c.days_since_last_visit < minAbs) return false;
      if (minSpd !== null && Number.isFinite(minSpd) && c.total_spend_inr < minSpd) return false;
      return true;
    });
  }, [customers, search, cadenceFilter, preferredDayFilter, minAbsentDays, minSpendInr]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.customer_id === selectedCustomerId) || null,
    [customers, selectedCustomerId]
  );

  const selectCustomer = (c: HighValueCustomer) => {
    setSelectedCustomerId(c.customer_id);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('customer', c.customer_id);
      return next;
    });
    setTimeout(() => {
      inspectorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
  };

  const handleGenerateRandomCohort = () => {
    const cohort = generateRandomCustomersCohort(8);
    setSelectedCustomerId(cohort[0]?.customer_id || null);
    void qc.invalidateQueries({ queryKey: queryKeys.customers });
  };

  const handleAddRandomCustomer = () => {
    const cur = getLiveCustomers();
    const added = buildRandomCustomer();
    saveLiveCustomers([added, ...cur], true);
    setSelectedCustomerId(added.customer_id);
    void qc.invalidateQueries({ queryKey: queryKeys.customers });
  };

  const handleResetDefault = () => {
    const seeded = resetLiveCustomers();
    setSelectedCustomerId(seeded[0]?.customer_id || null);
    void qc.invalidateQueries({ queryKey: queryKeys.customers });
  };

  const handleUpdateCustomer = (updated: HighValueCustomer) => {
    const cur = getLiveCustomers().map((c) => (c.customer_id === updated.customer_id ? updated : c));
    saveLiveCustomers(cur, usingRandom);
    void qc.invalidateQueries({ queryKey: queryKeys.customers });
  };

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
          {/* Random Cohort Controls & Honest Coverage Notice */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-card px-4 py-3">
            <div className="flex items-center gap-2 text-[12px] text-text-secondary min-w-0">
              <Info className="h-4 w-4 shrink-0 text-accent" />
              <span>
                <strong className="text-on-surface">
                  {usingRandom ? 'Live Random Shopper Cohort Active:' : 'Customer Data Coverage:'}
                </strong>{' '}
                Click any customer below to inspect purchase bills, frequency, 2-month churn AI root-cause, and Saturday→Sunday WhatsApp coupons.
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleGenerateRandomCohort}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-accent transition-colors"
              >
                <Shuffle className="h-3.5 w-3.5" />
                <span>Generate Random Customers</span>
              </button>
              <button
                type="button"
                onClick={handleAddRandomCustomer}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-[12px] font-semibold text-on-surface hover:border-accent"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>+ Add Random User</span>
              </button>
              {usingRandom && (
                <button
                  type="button"
                  onClick={handleResetDefault}
                  className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-[12px] font-medium text-text-secondary hover:text-on-surface"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset</span>
                </button>
              )}
            </div>
          </div>

          {/* Live AI Analysis Bar Over Current Customer Cohort */}
          <AiPageBar
            moduleTitle="Customer Retention & WhatsApp Coupons"
            liveData={{
              total_customers_tracked: customers.length,
              due_sunday_saturday_offers: counts.saturday,
              missed_sunday_next_saturday: counts.missed,
              churned_60d: counts.churned,
              customers_preview: customers.map((c) => ({
                name: c.name,
                preferred_day: c.preferred_visit_day,
                days_since_last: c.days_since_last_visit,
                spend_inr: c.total_spend_inr,
                coupon: c.coupon_code,
                cadence_status: c.cadence_status,
              })),
            }}
            sideAgentPrompt="Analyze our Sunday customers for Saturday coupons, missed Sundays for Next Saturday, and 2-month churned shoppers"
          />

          {/* 5 Top Metrics */}
          <section className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-5">
            <StatCard
              label="Total Customers"
              value={data.summary.total_identified_customers.toLocaleString('en-IN')}
              helperText="Registered phone / loyalty"
            />
            <StatCard
              label="Saturday → Sunday Queue"
              value={`${counts.saturday}`}
              valueTone="teal"
              helperText="Sunday regulars due tomorrow"
            />
            <StatCard
              label="Missed Sun → Next Sat"
              value={`${counts.missed}`}
              valueTone="warning"
              helperText="Need Next Saturday follow-up"
            />
            <StatCard
              label="Inactive 2 Months (60d+)"
              value={`${counts.churned}`}
              valueTone="error"
              helperText="High churn win-back targets"
            />
            <StatCard
              label="Avg Basket Value"
              value={formatINR(data.summary.avg_purchase_value_inr)}
              helperText={`${data.summary.avg_purchase_frequency_30d}× avg visits/30d`}
            />
          </section>

          {/* Clickable Customers Table with Filter Pills */}
          <section className="card-surface overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
              <div className="space-y-1">
                <h3 className="text-[15px] font-semibold text-on-surface flex items-center gap-2">
                  <CalendarClock className="h-4 w-4 text-accent" />
                  <span>Customer Directory &amp; Behavioral Cadence (Click Any User to Analyze)</span>
                </h3>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {[
                    { id: 'all', label: `All (${customers.length})` },
                    { id: 'saturday_queue', label: `Saturday Offers -> Sun (${counts.saturday})` },
                    { id: 'missed_sunday', label: `Missed Sun -> Next Sat (${counts.missed})` },
                    { id: 'churned_60d', label: `Came 2 Months Ago (${counts.churned})` },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setCadenceFilter(tab.id as CadenceFilter)}
                      className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                        cadenceFilter === tab.id
                          ? 'bg-primary text-white'
                          : 'border border-border bg-surface text-on-surface-subtle hover:border-accent'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter preferred visit day"
                  value={preferredDayFilter}
                  onChange={(e) => setPreferredDayFilter(e.target.value as typeof preferredDayFilter)}
                  className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[12px] font-medium text-on-surface"
                >
                  <option value="all">All Visit Days</option>
                  <option value="Sunday">Sunday Shoppers</option>
                  <option value="Saturday">Saturday Shoppers</option>
                  <option value="Weekday">Weekday Shoppers</option>
                </select>

                <label className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2 py-1 text-[11px] text-text-secondary">
                  <span>Absent ≥</span>
                  <input
                    type="number"
                    min={0}
                    placeholder="d"
                    value={minAbsentDays}
                    onChange={(e) => setMinAbsentDays(e.target.value)}
                    aria-label="Minimum days since last visit"
                    className="w-12 rounded border border-border bg-white px-1 py-0.5 text-center text-[11px] text-on-surface"
                  />
                  <span>d</span>
                </label>

                <label className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2 py-1 text-[11px] text-text-secondary">
                  <span>Spend ≥ ₹</span>
                  <input
                    type="number"
                    min={0}
                    step={500}
                    placeholder="0"
                    value={minSpendInr}
                    onChange={(e) => setMinSpendInr(e.target.value)}
                    aria-label="Minimum total customer spend INR"
                    className="w-16 rounded border border-border bg-white px-1 py-0.5 text-center text-[11px] text-on-surface"
                  />
                </label>

                <div className="relative w-full sm:w-56">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-text-secondary" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search name, phone, coupon..."
                    className="w-full rounded-lg border border-border bg-surface pl-9 pr-3 py-1.5 text-[13px]"
                  />
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] border-collapse text-left text-[13px]">
                <thead className="border-b border-border bg-surface-subtle text-[12px] font-semibold text-on-surface-subtle">
                  <tr>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Visit Day &amp; Cadence</th>
                    <th className="px-4 py-3 text-right">Frequency</th>
                    <th className="px-4 py-3 text-right">Total Spend</th>
                    <th className="px-4 py-3">Last Visit</th>
                    <th className="px-4 py-3">Coupon</th>
                    <th className="px-4 py-3 text-right">Analyze / WhatsApp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredCustomers.map((c) => {
                    const isSelected = c.customer_id === selectedCustomer?.customer_id;
                    const isChurned = c.cadence_status === 'churned_60d' || c.days_since_last_visit >= 55;
                    const isMissed = c.cadence_status === 'missed_expected_next_saturday';
                    return (
                      <tr
                        key={c.customer_id}
                        onClick={() => selectCustomer(c)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-accent-soft/60' : 'hover:bg-surface'
                        }`}
                      >
                        <td className="px-4 py-3">
                          <p className="font-semibold text-on-surface">{c.name}</p>
                          <p className="text-[11px] text-text-secondary">
                            {c.phone_e164} · {c.favorite_category}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                              isChurned
                                ? 'bg-error-soft text-on-error-soft'
                                : isMissed
                                ? 'bg-warning-soft text-on-warning-soft'
                                : c.preferred_visit_day === 'Sunday'
                                ? 'bg-success-soft text-on-success-soft'
                                : 'bg-accent-soft text-on-accent-soft'
                            }`}
                          >
                            {isChurned
                              ? 'Inactive 60d+ (Churn Risk)'
                              : isMissed
                              ? 'Missed Sun → Next Sat Offer'
                              : c.preferred_visit_day === 'Sunday'
                              ? 'Sunday Regular → Sat Offer'
                              : c.segment}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          <span className="font-semibold">{c.visits_90d}×</span>{' '}
                          <span className="text-[11px] text-text-secondary">({c.avg_gap_days || 7}d gap)</span>
                        </td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums">
                          {formatINR(c.total_spend_inr)}
                          <p className="text-[11px] font-normal text-text-secondary">
                            Avg {formatINR(c.avg_bill_inr)}
                          </p>
                        </td>
                        <td className="px-4 py-3 tabular-nums">
                          <span className={isChurned ? 'font-bold text-error' : isMissed ? 'font-semibold text-warning' : 'text-on-surface'}>
                            {c.days_since_last_visit}d ago
                          </span>
                          {c.last_visit_date && (
                            <p className="text-[11px] text-text-secondary">{c.last_visit_date}</p>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span className="rounded bg-surface-subtle px-2 py-0.5 font-mono text-[11px] font-semibold text-primary">
                            {c.coupon_code || 'VIP10'}
                          </span>
                        </td>
                        <td
                          className="px-4 py-3 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => selectCustomer(c)}
                              className="inline-flex items-center gap-1 rounded-lg border border-accent bg-white px-2.5 py-1.5 text-[11px] font-semibold text-accent hover:bg-accent-soft"
                            >
                              <Sparkles className="h-3 w-3" />
                              <span>Analyze</span>
                            </button>
                            <WhatsAppButton
                              phone={c.phone_e164}
                              message={buildCustomerWhatsAppMessage(c)}
                              label="WhatsApp"
                              className="py-1.5 px-2.5 text-[11px]"
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Click-Through Customer 360 AI Deep-Dive Inspector */}
          <div ref={inspectorRef}>
            {selectedCustomer ? (
              <CustomerDetailAnalyzer
                customer={selectedCustomer}
                onClose={() => {
                  setSelectedCustomerId(null);
                  setSearchParams((prev) => {
                    const next = new URLSearchParams(prev);
                    next.delete('customer');
                    return next;
                  });
                }}
                onUpdateCustomer={handleUpdateCustomer}
              />
            ) : (
              <div className="rounded-xl border border-dashed border-border-strong bg-surface-card p-5 text-center space-y-2">
                <p className="text-[13px] font-semibold text-on-surface">
                  Select any customer row above (or click &ldquo;Analyze&rdquo;) to inspect their itemized bills, purchase frequency, 2-month churn diagnosis, and Saturday→Sunday WhatsApp coupon!
                </p>
                {customers[0] && (
                  <button
                    type="button"
                    onClick={() => selectCustomer(customers[0])}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-1.5 text-[12px] font-semibold text-white hover:opacity-95"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Inspect {customers[0].name} Now</span>
                  </button>
                )}
              </div>
            )}
          </div>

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

          <RecommendationPanel recommendation={data.top_recommendation} />
        </div>
      )}
    </StateBoundary>
  );
}
