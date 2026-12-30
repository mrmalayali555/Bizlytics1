import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CalendarClock,
  CheckCircle2,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  Square,
  TicketPercent,
  Volume2,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { HighValueCustomer, LanguageCode } from '@contracts/types';
import { WhatsAppButton } from '@/components/ui';
import { useAppState } from '@/context/AppStateContext';
import {
  buildCustomerWhatsAppMessage,
  deriveCustomerBehavior,
} from '@/services/customerIntelligenceEngine';
import {
  analyzeCustomerWithAi,
  type CustomerAiAnalysisResult,
} from '@/services/geminiAgent';
import { playTtsAudio, stopActiveTts } from '@/services/sarvam';
import { formatINR } from '@/utils/formatters';

interface CustomerDetailAnalyzerProps {
  customer: HighValueCustomer;
  onClose: () => void;
  onUpdateCustomer: (updated: HighValueCustomer) => void;
}

export function CustomerDetailAnalyzer({
  customer,
  onClose,
  onUpdateCustomer,
}: CustomerDetailAnalyzerProps) {
  const { i18n } = useTranslation();
  const { triggerAiAgent } = useAppState();
  const lang = (i18n.language || 'en') as LanguageCode;

  const [aiResult, setAiResult] = useState<CustomerAiAnalysisResult | null>(null);
  const [loadingAi, setLoadingAi] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [waDraft, setWaDraft] = useState(() => buildCustomerWhatsAppMessage(customer));
  const [simNotice, setSimNotice] = useState<string | null>(null);

  useEffect(() => {
    setWaDraft(buildCustomerWhatsAppMessage(customer));
    setSimNotice(null);
    let active = true;
    setLoadingAi(true);
    setAiResult(null);

    void analyzeCustomerWithAi(customer, lang).then((res) => {
      if (!active) return;
      setAiResult(res);
      setWaDraft(res.whatsapp_message || buildCustomerWhatsAppMessage(customer));
      setLoadingAi(false);
    });

    return () => {
      active = false;
    };
  }, [customer.customer_id, customer.days_since_last_visit, customer.cadence_status, lang]);

  useEffect(() => {
    return () => stopActiveTts();
  }, []);

  const handleReanalyze = async () => {
    setLoadingAi(true);
    try {
      const res = await analyzeCustomerWithAi(customer, lang);
      setAiResult(res);
      if (res.whatsapp_message) setWaDraft(res.whatsapp_message);
    } finally {
      setLoadingAi(false);
    }
  };

  // Interactive Simulation: Mark customer as came on Sunday vs missed Sunday -> escalate Next Saturday
  const handleSimulateVisitedSunday = () => {
    const favItem = customer.top_items_purchased?.[0];
    const secondItem = customer.top_items_purchased?.[1];
    const newBill = {
      bill_id: `SIM-${Date.now().toString().slice(-4)}`,
      date: '2026-12-27',
      weekday: 'Sunday',
      total_inr: favItem ? Math.max(350, Math.round(favItem.total_spend_inr / Math.max(1, favItem.buy_count)) + 190) : 740,
      discount_inr: 50,
      items: [
        {
          name: favItem?.name || 'Palakkad Matta Rice (5 kg)',
          qty: 1,
          amount_inr: favItem ? Math.round(favItem.total_spend_inr / Math.max(1, favItem.buy_count)) : 335,
        },
        {
          name: secondItem?.name || 'Milma Rich Milk (500 ml)',
          qty: 2,
          amount_inr: 160,
        },
      ],
    };
    const updated = deriveCustomerBehavior({
      ...customer,
      whatsapp_campaign_stage: 'ready_saturday_send',
      purchase_history: [newBill, ...(customer.purchase_history || [])],
    });
    onUpdateCustomer(updated);
    setSimNotice(`Recorded Sunday visit for ${customer.name}. Next personalized offer queued for Saturday before next Sunday.`);
  };

  const handleSimulateMissedSunday = () => {
    // Shift bills back 10 days to reflect missed expected Sunday -> triggers Next Saturday escalated offer
    const shiftedBills = (customer.purchase_history || []).map((b) => {
      const dt = new Date(`${b.date}T00:00:00Z`);
      dt.setUTCDate(dt.getUTCDate() - 10);
      return { ...b, date: dt.toISOString().slice(0, 10) };
    });
    const updated = deriveCustomerBehavior({
      ...customer,
      whatsapp_campaign_stage: 'missed_followup_next_sat',
      purchase_history: shiftedBills,
    });
    updated.cadence_status = 'missed_expected_next_saturday';
    updated.whatsapp_campaign_stage = 'missed_followup_next_sat';
    onUpdateCustomer(updated);
    setSimNotice(`Marked Sunday missed! Escalated coupon ${updated.coupon_code} scheduled for Next Saturday WhatsApp follow-up.`);
  };

  const handleMarkSent = () => {
    const updated: HighValueCustomer = {
      ...customer,
      whatsapp_campaign_stage: 'sent',
    };
    onUpdateCustomer(updated);
    setSimNotice(`WhatsApp coupon ${customer.coupon_code} marked as Sent.`);
  };

  const billChartData = [...(customer.purchase_history || [])]
    .slice(0, 10)
    .reverse()
    .map((b) => ({
      label: b.date.slice(5),
      total_inr: b.total_inr,
      weekday: b.weekday,
    }));

  const isChurned = customer.cadence_status === 'churned_60d' || customer.days_since_last_visit >= 55;
  const isMissed = customer.cadence_status === 'missed_expected_next_saturday';

  return (
    <section
      aria-label={`Customer AI Analysis for ${customer.name}`}
      className="card-surface border-2 border-accent/30 p-5 space-y-5"
    >
      {/* Header */}
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[18px] font-bold text-primary">{customer.name}</h3>
            <span className="rounded-full bg-surface-subtle px-2.5 py-0.5 text-[11px] font-semibold text-on-surface-subtle">
              {customer.phone_e164}
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                isChurned
                  ? 'bg-error-soft text-on-error-soft'
                  : isMissed
                  ? 'bg-warning-soft text-on-warning-soft'
                  : 'bg-success-soft text-on-success-soft'
              }`}
            >
              {isChurned
                ? `Inactive ${customer.days_since_last_visit}d (~2 Months)`
                : isMissed
                ? `Missed Expected ${customer.preferred_visit_day || 'Sunday'} · Follow Up Next Sat`
                : `${customer.preferred_visit_day || 'Weekly'} Regular (${customer.preferred_day_share_pct || 75}%)`}
            </span>
          </div>
          <p className="text-[12px] text-text-secondary">
            Top Category: <strong className="text-on-surface">{customer.favorite_category}</strong> · Last visited{' '}
            <strong className="text-on-surface">{customer.last_visit_date || `${customer.days_since_last_visit}d ago`}</strong>{' '}
            ({customer.days_since_last_visit}d ago) · Expected next:{' '}
            <strong className="text-accent">{customer.next_expected_visit || customer.preferred_visit_day}</strong>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              triggerAiAgent(
                `Analyze customer ${customer.name} (${customer.customer_id}) purchase history, why they stopped or Sunday/Saturday WhatsApp coupon strategy with a chart`
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-accent bg-accent-soft px-3 py-1.5 text-[12px] font-semibold text-on-accent-soft hover:opacity-90"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Open in AI Chat</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close customer analysis"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border text-text-secondary hover:bg-surface-subtle hover:text-on-surface"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* 4 Behavioral Metrics */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-border bg-surface p-3">
          <p className="text-[11px] font-medium text-text-secondary">Total Spend (90D)</p>
          <p className="mt-0.5 text-[18px] font-bold text-primary tabular-nums">
            {formatINR(customer.total_spend_inr)}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-3">
          <p className="text-[11px] font-medium text-text-secondary">Avg Basket Value</p>
          <p className="mt-0.5 text-[18px] font-bold text-on-surface tabular-nums">
            {formatINR(customer.avg_bill_inr)}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-3">
          <p className="text-[11px] font-medium text-text-secondary">Visit Frequency</p>
          <p className="mt-0.5 text-[18px] font-bold text-teal tabular-nums">
            {customer.visits_90d}× <span className="text-[12px] font-medium text-text-secondary">(Every {customer.avg_gap_days || 7}d)</span>
          </p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-3">
          <p className="text-[11px] font-medium text-text-secondary">Last Seen</p>
          <p className={`mt-0.5 text-[18px] font-bold tabular-nums ${isChurned ? 'text-error' : isMissed ? 'text-warning' : 'text-on-surface'}`}>
            {customer.days_since_last_visit}d ago
          </p>
        </div>
      </div>

      {simNotice && (
        <div role="status" className="flex items-center justify-between gap-2 rounded-xl border border-teal/30 bg-teal-soft px-3.5 py-2.5 text-[12px] font-medium text-on-teal-soft">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {simNotice}
          </span>
          <button type="button" onClick={() => setSimNotice(null)} className="text-[11px] underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Split Layout: Live AI Churn & Purchase Diagnosis + Saturday -> Sunday WhatsApp Coupon Studio */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Live Gemini 3 Diagnosis Card */}
        <article className="xl:col-span-6 rounded-xl border border-accent/25 bg-accent-soft/35 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-accent" />
              <h4 className="text-[14px] font-bold text-primary">
                AI Purchase &amp; Churn Diagnosis
              </h4>
            </div>
            <div className="flex items-center gap-1.5">
              {aiResult && (
                <button
                  type="button"
                  onClick={() => {
                    if (speaking) {
                      stopActiveTts();
                      setSpeaking(false);
                    } else {
                      setSpeaking(true);
                      void playTtsAudio(
                        `${aiResult.headline}. ${aiResult.why_stopped_or_cadence_reason}`,
                        lang,
                        () => setSpeaking(false)
                      );
                    }
                  }}
                  aria-label={speaking ? 'Stop reading diagnosis' : 'Listen to customer diagnosis'}
                  className={`inline-flex h-7 w-7 items-center justify-center rounded-lg ${
                    speaking ? 'bg-teal-soft text-on-teal-soft' : 'bg-white border border-border text-text-secondary hover:text-on-surface'
                  }`}
                >
                  {speaking ? <Square className="h-3.5 w-3.5" /> : <Volume2 className="h-4 w-4" />}
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleReanalyze()}
                disabled={loadingAi}
                className="inline-flex items-center gap-1 rounded-lg bg-white border border-border px-2.5 py-1 text-[11px] font-semibold text-on-surface hover:border-accent disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${loadingAi ? 'animate-spin' : ''}`} />
                <span>{loadingAi ? 'Analyzing...' : 'Re-Analyze'}</span>
              </button>
            </div>
          </div>

          {loadingAi && !aiResult ? (
            <div className="space-y-2">
              <div className="h-4 w-48 animate-pulse rounded bg-white" />
              <div className="h-16 w-full animate-pulse rounded bg-white" />
              <div className="h-10 w-full animate-pulse rounded bg-white" />
            </div>
          ) : (
            aiResult && (
              <div className="space-y-2.5 text-[12px]">
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-accent border border-accent/20">
                    {aiResult.engine === 'gemini' || aiResult.engine === 'openrouter'
                      ? `Live AI · ${aiResult.engine}${aiResult.modelUsed ? ` (${aiResult.modelUsed})` : ''}`
                      : 'Store Behavior Engine'}
                  </span>
                  <span className="font-semibold text-primary">{aiResult.headline}</span>
                </div>

                <div className="rounded-lg bg-white p-3 border border-border space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
                    {isChurned ? 'Why Customer Stopped Purchasing' : 'Behavioral Pattern & Risk'}
                  </p>
                  <p className="leading-relaxed text-on-surface">{aiResult.why_stopped_or_cadence_reason}</p>
                </div>

                <div className="rounded-lg bg-white p-3 border border-border space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
                    Last Purchased Basket
                  </p>
                  <p className="leading-relaxed text-on-surface">{aiResult.last_purchase_breakdown}</p>
                </div>

                <div className="rounded-lg bg-teal-soft/60 p-3 border border-teal/20 space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-on-teal-soft">
                    Recommended Action
                  </p>
                  <p className="font-medium text-on-teal-soft">{aiResult.recommended_action}</p>
                </div>
              </div>
            )
          )}
        </article>

        {/* Saturday -> Sunday Personalized Coupon & WhatsApp Scheduler */}
        <article className="xl:col-span-6 rounded-xl border border-border bg-surface p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TicketPercent className="h-4 w-4 text-teal" />
              <h4 className="text-[14px] font-bold text-primary">
                Saturday → Sunday Personalized WhatsApp Offer
              </h4>
            </div>
            <span className="rounded-full bg-primary px-2.5 py-0.5 font-mono text-[11px] font-semibold text-white">
              {customer.coupon_code || 'SUN-OFFER'}
            </span>
          </div>

          <p className="text-[12px] text-on-surface-subtle leading-relaxed">
            {aiResult?.saturday_whatsapp_plan ||
              (isMissed
                ? `Customer missed expected ${customer.preferred_visit_day || 'Sunday'} visit. Escalated coupon ${customer.coupon_code} scheduled for Next Saturday.`
                : isChurned
                ? `Customer last shopped 2 months ago. Send win-back coupon ${customer.coupon_code} via WhatsApp.`
                : `Expected on ${customer.preferred_visit_day || 'Sunday'} — personalized Saturday pre-visit offer ready.`)}
          </p>

          <div className="rounded-lg border border-border bg-white p-2.5 flex items-center justify-between gap-2 text-[12px]">
            <span className="font-semibold text-on-surface">{customer.coupon_offer_text}</span>
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                customer.whatsapp_campaign_stage === 'sent'
                  ? 'bg-success-soft text-on-success-soft'
                  : customer.whatsapp_campaign_stage === 'missed_followup_next_sat'
                  ? 'bg-warning-soft text-on-warning-soft'
                  : 'bg-accent-soft text-on-accent-soft'
              }`}
            >
              {customer.whatsapp_campaign_stage === 'sent'
                ? 'Sent ✓'
                : customer.whatsapp_campaign_stage === 'missed_followup_next_sat'
                ? 'Next Saturday Queue'
                : customer.whatsapp_campaign_stage === 'churn_recovery_ready'
                ? '2-Mo Win-Back Ready'
                : 'Saturday Send Ready'}
            </span>
          </div>

          <div className="space-y-1">
            <label htmlFor={`wa-msg-${customer.customer_id}`} className="text-[11px] font-semibold text-text-secondary">
              Personalized WhatsApp Offer Message (editable)
            </label>
            <textarea
              id={`wa-msg-${customer.customer_id}`}
              rows={3}
              value={waDraft}
              onChange={(e) => setWaDraft(e.target.value)}
              className="w-full rounded-lg border border-border bg-white p-2.5 text-[12px] text-on-surface focus:border-accent focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <WhatsAppButton
              phone={customer.phone_e164}
              message={waDraft}
              label={`Send ${customer.coupon_code} on WhatsApp`}
              className="flex-1 py-2 text-[12px]"
            />
            <button
              type="button"
              onClick={handleMarkSent}
              className="rounded-xl border border-border bg-white px-3 py-2 text-[12px] font-semibold text-on-surface hover:border-teal"
            >
              Mark Sent ✓
            </button>
          </div>

          {/* Interactive Sunday Cadence Test Buttons */}
          <div className="border-t border-border pt-2.5 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-text-secondary">
              <CalendarClock className="h-3.5 w-3.5" />
              Test Sunday Rule:
            </span>
            <button
              type="button"
              onClick={handleSimulateVisitedSunday}
              className="rounded-lg bg-success-soft px-2.5 py-1 text-[11px] font-semibold text-on-success-soft hover:opacity-90"
            >
              Came on Sunday ✓
            </button>
            <button
              type="button"
              onClick={handleSimulateMissedSunday}
              className="rounded-lg bg-warning-soft px-2.5 py-1 text-[11px] font-semibold text-on-warning-soft hover:opacity-90"
            >
              Missed Sunday → Next Saturday Offer
            </button>
          </div>
        </article>
      </div>

      {/* Bottom 3-Part Breakdown: Spend Trend Chart + Top Purchased Items + Full Bill History */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Spend Per Visit Chart */}
        <article className="xl:col-span-5 rounded-xl border border-border bg-white p-4 space-y-2">
          <div>
            <h4 className="text-[14px] font-semibold text-on-surface">Spend per Bill (₹)</h4>
            <p className="text-[11px] text-text-secondary">Chronological basket totals showing visit drops</p>
          </div>
          <div className="h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={billChartData} margin={{ top: 8, right: 10, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748B' }} />
                <YAxis tick={{ fontSize: 10, fill: '#64748B' }} width={42} tickFormatter={(v: number) => `₹${v}`} />
                <Tooltip
                  formatter={(v: unknown) => [formatINR(Number(v)), 'Bill Total']}
                  labelFormatter={(l, payload) => `${l} (${payload?.[0]?.payload?.weekday || ''})`}
                />
                <Bar dataKey="total_inr" fill="#4F46E5" radius={[4, 4, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </article>

        {/* Top Purchased Products */}
        <article className="xl:col-span-7 rounded-xl border border-border bg-white p-4 space-y-2.5">
          <div className="flex items-center gap-2">
            <ShoppingBag className="h-4 w-4 text-accent" />
            <h4 className="text-[14px] font-semibold text-on-surface">Top Items Purchased by {customer.name}</h4>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[12px]">
              <thead className="border-b border-border text-[11px] font-semibold text-text-secondary">
                <tr>
                  <th className="py-2 pr-2">Product</th>
                  <th className="py-2 px-2 text-right">Qty</th>
                  <th className="py-2 px-2 text-right">Orders</th>
                  <th className="py-2 px-2 text-right">Spend</th>
                  <th className="py-2 pl-2 text-right">Last Bought</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(customer.top_items_purchased || []).slice(0, 6).map((item) => (
                  <tr key={item.product_id + item.name}>
                    <td className="py-2 pr-2 font-medium text-on-surface">{item.name}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{item.total_qty}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{item.buy_count}×</td>
                    <td className="py-2 px-2 text-right font-semibold tabular-nums">
                      {formatINR(item.total_spend_inr)}
                    </td>
                    <td className="py-2 pl-2 text-right text-text-secondary tabular-nums">
                      {item.last_bought_date}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
      </div>

      {/* Purchase History Bills Timeline (Last Bill Highlighted) */}
      <article className="rounded-xl border border-border bg-white p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <h4 className="text-[14px] font-semibold text-on-surface">
            Recent Purchase Bills ({(customer.purchase_history || []).length} Bills Tracked)
          </h4>
          <span className="text-[11px] text-text-secondary">Newest bill first</span>
        </div>
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-3">
          {(customer.purchase_history || []).slice(0, 6).map((bill, idx) => (
            <div
              key={bill.bill_id}
              className={`rounded-xl border p-3 space-y-1.5 text-[12px] ${
                idx === 0 ? 'border-accent/40 bg-accent-soft/25' : 'border-border bg-surface'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-on-surface">
                  {bill.date} ({bill.weekday.slice(0, 3)})
                </span>
                <div className="flex items-center gap-1.5">
                  {idx === 0 && (
                    <span className="rounded bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-white">
                      Last Visit
                    </span>
                  )}
                  <span className="font-bold text-primary tabular-nums">{formatINR(bill.total_inr)}</span>
                </div>
              </div>
              <ul className="space-y-0.5 text-[11px] text-text-secondary">
                {bill.items.map((it, i) => (
                  <li key={i} className="flex justify-between gap-2">
                    <span className="truncate">
                      {it.qty}× {it.name}
                    </span>
                    <span className="shrink-0 tabular-nums">{formatINR(it.amount_inr)}</span>
                  </li>
                ))}
              </ul>
              {bill.discount_inr > 0 && (
                <p className="text-[10px] font-semibold text-teal">Discount applied: −{formatINR(bill.discount_inr)}</p>
              )}
            </div>
          ))}
        </div>
      </article>
    </section>
  );
}
