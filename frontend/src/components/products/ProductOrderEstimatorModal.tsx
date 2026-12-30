import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CalendarHeart,
  CheckCircle2,
  PackageCheck,
  RefreshCw,
  ShoppingCart,
  Sparkles,
  Square,
  TrendingUp,
  Volume2,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { InventoryProductItem, LanguageCode, ProductBatchInfo } from '@contracts/types';
import { BizLineChart } from '@/components/charts/RechartsKit';
import { ErrorBoundary, FormattedAiText } from '@/components/ui';
import {
  runAiProductOrderEstimate,
  type AiProductOrderEstimateResult,
} from '@/services/productOrderEstimator';
import { type FestivalSeasonId } from '@/services/seasonalIntelligence';
import { createPurchaseOrderEntry } from '@/services/storeLedger';
import { playTtsAudio, stopActiveTts } from '@/services/sarvam';
import { formatINR } from '@/utils/formatters';

interface ProductOrderEstimatorModalProps {
  open: boolean;
  onClose: () => void;
  items: InventoryProductItem[];
  expiringBatches: ProductBatchInfo[];
  initialProductId: string;
  initialSeasonId: FestivalSeasonId;
  activeDatasetId?: string;
}

export function ProductOrderEstimatorModal({
  open,
  onClose,
  items,
  expiringBatches,
  initialProductId,
  initialSeasonId,
  activeDatasetId,
}: ProductOrderEstimatorModalProps) {
  const { i18n } = useTranslation();
  const lang = (i18n.language || 'en') as LanguageCode;

  const [selectedProductId, setSelectedProductId] = useState(initialProductId);
  const [horizonDays, setHorizonDays] = useState<number>(15);
  const [seasonId, setSeasonId] = useState<FestivalSeasonId>(initialSeasonId);
  const [customNote, setCustomNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AiProductOrderEstimateResult | null>(null);
  const [poQtyDraft, setPoQtyDraft] = useState<number>(0);
  const [stagedPoId, setStagedPoId] = useState<string | null>(null);
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    if (open && initialProductId) {
      setSelectedProductId(initialProductId);
      setSeasonId(initialSeasonId);
      setStagedPoId(null);
    }
  }, [open, initialProductId, initialSeasonId]);

  useEffect(() => {
    return () => {
      stopActiveTts();
    };
  }, []);

  const selectedItem = items.find((i) => i.product_id === selectedProductId) || items[0];

  const runEstimate = async (overrideQtyNote = customNote) => {
    if (!selectedItem) return;
    setLoading(true);
    setStagedPoId(null);
    try {
      const res = await runAiProductOrderEstimate({
        item: selectedItem,
        expiringBatches,
        horizonDays,
        seasonId,
        language: lang,
        customNote: overrideQtyNote,
        activeDatasetId,
      });
      setResult(res);
      setPoQtyDraft(res.estimatedOrderQty);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open || !selectedItem) return;
    void runEstimate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, selectedProductId, horizonDays, seasonId, lang]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !selectedItem) return null;

  const handleStagePo = () => {
    const qty = Math.max(1, Math.round(poQtyDraft || 0));
    if (!qty) return;
    const scheduled = new Date(Date.now() + Math.max(1, selectedItem.supplier_lead_time_days) * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const created = createPurchaseOrderEntry({
      supplier_name: selectedItem.supplier_name,
      scheduled_date: scheduled,
      status: 'pending',
      items: [
        {
          product_id: selectedItem.product_id,
          name: selectedItem.name,
          unit: selectedItem.unit,
          qty,
          unit_cost_inr: selectedItem.purchase_cost_inr,
        },
      ],
    });
    setStagedPoId(created.po_id);
  };

  const t = result?.telemetry;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="AI Product Order Quantity Estimator"
    >
      <div className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-border bg-surface-card shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-border bg-surface px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-bold text-on-accent-soft">
                <Sparkles className="h-3 w-3" />
                Live AI Restock Estimator
              </span>
              {result && (
                <span
                  className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                    result.engine === 'analytics_fallback'
                      ? 'bg-warning-soft text-on-warning-soft'
                      : 'bg-teal-soft text-on-teal-soft'
                  }`}
                >
                  {result.engine === 'analytics_fallback'
                    ? 'Calculated Baseline (AI Offline)'
                    : `Live AI · ${result.engine} · ${result.modelUsed || 'auto'} · Web + Weather`}
                </span>
              )}
            </div>
            <h2 className="mt-1 text-[17px] font-bold text-on-surface truncate">
              AI Order Quantity Estimator — {selectedItem.name}
            </h2>
            <p className="text-[12px] text-text-secondary">
              Analyses last 15-day selling rate, previous year sales (2025 &amp; 2024), live Kochi festivals &amp; weather, and active PO/expiry buffers.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI order estimator"
            className="rounded-lg border border-border bg-white p-1.5 text-text-secondary hover:text-on-surface"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <ErrorBoundary compact resetKey={`${selectedProductId}:${horizonDays}:${seasonId}`}>
            {/* Controls Bar */}
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-surface p-3.5 sm:grid-cols-12">
              <label className="sm:col-span-5 flex flex-col gap-1 text-[11px] font-semibold text-text-secondary">
                <span>Product SKU</span>
                <select
                  aria-label="Select product to estimate"
                  value={selectedProductId}
                  onChange={(e) => setSelectedProductId(e.target.value)}
                  className="h-9 rounded-lg border border-border bg-white px-2.5 text-[12px] font-semibold text-on-surface"
                >
                  {items.map((it) => (
                    <option key={it.product_id} value={it.product_id}>
                      {it.name} ({it.current_stock} {it.unit} left)
                    </option>
                  ))}
                </select>
              </label>

              <label className="sm:col-span-3 flex flex-col gap-1 text-[11px] font-semibold text-text-secondary">
                <span>Order Planning Days</span>
                <div className="flex items-center gap-1">
                  {[7, 15, 30].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setHorizonDays(d)}
                      className={`h-9 flex-1 rounded-lg px-2 text-[12px] font-semibold transition ${
                        horizonDays === d
                          ? 'bg-primary text-white'
                          : 'border border-border bg-white text-text-secondary hover:border-accent'
                      }`}
                    >
                      {d}D
                    </button>
                  ))}
                  <input
                    type="number"
                    aria-label="Custom order planning days"
                    min={3}
                    max={60}
                    value={horizonDays}
                    onChange={(e) => setHorizonDays(Math.min(60, Math.max(3, Number(e.target.value) || 3)))}
                    className="h-9 w-14 rounded-lg border border-border bg-white px-1.5 text-center text-[12px] font-semibold text-on-surface tabular-nums"
                  />
                </div>
              </label>

              <label className="sm:col-span-4 flex flex-col gap-1 text-[11px] font-semibold text-text-secondary">
                <span>Festival / Season Lens</span>
                <select
                  aria-label="Festival season context"
                  value={seasonId}
                  onChange={(e) => setSeasonId(e.target.value as FestivalSeasonId)}
                  className="h-9 rounded-lg border border-border bg-white px-2.5 text-[12px] font-medium text-on-surface"
                >
                  <option value="auto">Auto Live Internet Festival + Weather</option>
                  <option value="christmas">Christmas &amp; New Year Season</option>
                  <option value="vishu">Vishu &amp; Summer Harvest</option>
                  <option value="onam">Onam Sadhya Peak</option>
                  <option value="diwali">Diwali Sweets &amp; Snacks</option>
                  <option value="all_year">Normal Year-Round Baseline</option>
                </select>
              </label>

              <div className="sm:col-span-12 flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="text"
                  value={customNote}
                  onChange={(e) => setCustomNote(e.target.value)}
                  placeholder="Optional owner note for AI (e.g., temple festival next Friday, school reopen, supplier promo)..."
                  className="h-9 flex-1 min-w-[220px] rounded-lg border border-border bg-white px-3 text-[12px] text-on-surface placeholder:text-text-secondary"
                />
                <button
                  type="button"
                  onClick={() => void runEstimate(customNote)}
                  disabled={loading}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-[12px] font-semibold text-white hover:bg-primary disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                  <span>{loading ? 'AI Estimating...' : 'Re-Estimate with Live AI'}</span>
                </button>
              </div>
            </div>

            {loading && !result ? (
              <div className="space-y-3 py-6">
                <div className="h-24 animate-pulse rounded-xl bg-surface-subtle" />
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="h-20 animate-pulse rounded-xl bg-surface-subtle" />
                  <div className="h-20 animate-pulse rounded-xl bg-surface-subtle" />
                  <div className="h-20 animate-pulse rounded-xl bg-surface-subtle" />
                  <div className="h-20 animate-pulse rounded-xl bg-surface-subtle" />
                </div>
              </div>
            ) : result && t ? (
              <>
                {/* Hero Result + 1-Click PO */}
                <div className="rounded-2xl border border-accent/30 bg-accent-soft/35 p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-1">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-accent">
                        Recommended Order ({t.horizonDays}-Day Cover · Confidence: {result.confidenceLabel})
                      </p>
                      <div className="flex flex-wrap items-baseline gap-3">
                        <span className="text-3xl font-extrabold text-primary tabular-nums">
                          {result.estimatedOrderQty.toLocaleString('en-IN')} {t.product.unit}
                        </span>
                        <span className="text-[13px] font-semibold text-on-surface tabular-nums">
                          Est. PO Cost: {formatINR(result.estimatedPoCostInr)}
                        </span>
                        <span className="text-[12px] font-semibold text-teal tabular-nums">
                          Projected Cover: {result.projectedCoverDays}d
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (speaking) {
                            stopActiveTts();
                            setSpeaking(false);
                          } else {
                            setSpeaking(true);
                            void playTtsAudio(result.speakText, lang, () => setSpeaking(false));
                          }
                        }}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-white px-3 text-[12px] font-semibold text-on-surface hover:border-accent"
                      >
                        {speaking ? <Square className="h-3.5 w-3.5 text-teal" /> : <Volume2 className="h-4 w-4 text-accent" />}
                        <span>{speaking ? 'Stop' : 'Speak'}</span>
                      </button>

                      <div className="flex items-center gap-1.5 rounded-lg border border-border bg-white px-2 py-1">
                        <span className="text-[11px] font-semibold text-text-secondary">Qty:</span>
                        <input
                          type="number"
                          aria-label="Order quantity to stage"
                          min={0}
                          value={poQtyDraft}
                          onChange={(e) => setPoQtyDraft(Math.max(0, Math.round(Number(e.target.value) || 0)))}
                          className="w-16 text-center text-[12px] font-bold text-primary focus:outline-none tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={handleStagePo}
                          disabled={poQtyDraft <= 0}
                          className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-accent disabled:opacity-50"
                        >
                          <ShoppingCart className="h-3.5 w-3.5" />
                          <span>Stage PO</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl bg-white/85 px-3.5 py-2.5 text-[12px] text-on-surface border border-border/70">
                    <FormattedAiText text={result.headlineRecommendation} compact />
                  </div>

                  {stagedPoId && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal/30 bg-teal-soft/60 px-3 py-2 text-[12px] font-semibold text-on-teal-soft">
                      <span className="inline-flex items-center gap-1.5">
                        <CheckCircle2 className="h-4 w-4" />
                        Purchase Order {stagedPoId} ({poQtyDraft} {t.product.unit} from {t.product.supplier_name}) added to Suppliers!
                      </span>
                      <Link to="/suppliers" className="underline hover:text-primary" onClick={onClose}>
                        Open Suppliers →
                      </Link>
                    </div>
                  )}
                </div>

                {/* 4 Evidence Cards */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-xl border border-border bg-surface p-3 space-y-1">
                    <p className="text-[11px] font-semibold text-text-secondary">Last 15D Selling Rate</p>
                    <p className="text-[17px] font-bold text-on-surface tabular-nums">
                      {t.last15dAvgDaily} {t.product.unit}/day
                    </p>
                    <p className="text-[11px] text-text-secondary tabular-nums">
                      {t.last15dTotalUnits} total ·{' '}
                      <span className={t.trendVsPrior15dPct >= 0 ? 'text-teal font-semibold' : 'text-warning font-semibold'}>
                        {t.trendVsPrior15dPct >= 0 ? '+' : ''}
                        {t.trendVsPrior15dPct}% vs prior 15D
                      </span>
                    </p>
                  </div>

                  <div className="rounded-xl border border-border bg-surface p-3 space-y-1">
                    <p className="text-[11px] font-semibold text-text-secondary">Previous Year Same Window</p>
                    <p className="text-[17px] font-bold text-on-surface tabular-nums">
                      {t.prevYearNextHorizonAvgDaily} {t.product.unit}/day
                    </p>
                    <p className="text-[11px] text-text-secondary tabular-nums">
                      Next {t.horizonDays}D (2025): {t.prevYearNextHorizonUnits} ·{' '}
                      <span className="font-semibold text-primary">
                        {t.yoyGrowthPct >= 0 ? '+' : ''}
                        {t.yoyGrowthPct}% YoY
                      </span>
                    </p>
                  </div>

                  <div className="rounded-xl border border-border bg-surface p-3 space-y-1">
                    <p className="text-[11px] font-semibold text-text-secondary flex items-center gap-1">
                      <CalendarHeart className="h-3.5 w-3.5 text-accent" />
                      Festival &amp; Live Weather
                    </p>
                    <p className="text-[17px] font-bold text-accent tabular-nums">+{t.seasonalLiftPct}% Surge Tilt</p>
                    <p className="text-[11px] text-text-secondary line-clamp-2">{t.festivalName}</p>
                  </div>

                  <div className="rounded-xl border border-border bg-surface p-3 space-y-1">
                    <p className="text-[11px] font-semibold text-text-secondary">On Hand, PO &amp; Lead Time</p>
                    <p className="text-[17px] font-bold text-on-surface tabular-nums">
                      {t.currentStock} + {t.inTransitPoQty} PO
                    </p>
                    <p className="text-[11px] text-text-secondary tabular-nums">
                      {t.supplierLeadTimeDays}d supplier lead · ROP {t.reorderPoint}
                    </p>
                  </div>
                </div>

                {/* Comparison Chart */}
                <div className="rounded-xl border border-border bg-white p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-[13px] font-bold text-on-surface flex items-center gap-1.5">
                        <TrendingUp className="h-4 w-4 text-accent" />
                        Daily Demand Trajectory: Last 15 Days vs Previous Year vs AI Projected ({t.horizonDays}D)
                      </h3>
                      <p className="text-[11px] text-text-secondary">Source: {t.telemetrySourceLabel}</p>
                    </div>
                  </div>
                  <BizLineChart
                    data={t.chartPoints}
                    xKey="name"
                    height={210}
                    series={[
                      { key: 'last_15d_units', label: 'Last 15D Selling Rate', color: '#4F46E5' },
                      { key: 'prev_year_units', label: 'Previous Year Same Window', color: '#94A3B8', dashed: true },
                      { key: 'projected_units', label: `AI Projected (${t.horizonDays}D)`, color: '#0F9D8A' },
                    ]}
                  />
                </div>

                {/* AI Multi-Factor Reasoning Breakdown */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-[12px]">
                  <div className="rounded-xl border border-border bg-surface p-3.5 space-y-1">
                    <p className="font-bold text-primary">1. Last 15 Days Selling Velocity</p>
                    <FormattedAiText text={result.sellingRate15dAnalysis} compact />
                  </div>
                  <div className="rounded-xl border border-border bg-surface p-3.5 space-y-1">
                    <p className="font-bold text-primary">2. Previous Year &amp; YoY History</p>
                    <FormattedAiText text={result.previousYearAnalysis} compact />
                  </div>
                  <div className="rounded-xl border border-border bg-surface p-3.5 space-y-1">
                    <p className="font-bold text-accent">3. Live Festival &amp; Weather Impact</p>
                    <FormattedAiText text={result.festivalWeatherImpact} compact />
                  </div>
                  <div className="rounded-xl border border-border bg-surface p-3.5 space-y-1">
                    <p className="font-bold text-teal flex items-center gap-1">
                      {t.shelfLifeRiskNote ? <AlertTriangle className="h-3.5 w-3.5 text-warning" /> : <PackageCheck className="h-3.5 w-3.5" />}
                      4. Stock, PO &amp; Expiry Safeguard
                    </p>
                    <FormattedAiText text={result.stockAndExpiryGuardrail} compact />
                  </div>
                </div>

                {/* Math Audit Strip */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/80 bg-surface-subtle/60 px-4 py-2.5 text-[11px] text-text-secondary">
                  <span>
                    <strong>AI Quantity Breakdown:</strong> Base {result.orderBreakdown.projected_base_units} + Festival/Weather{' '}
                    {result.orderBreakdown.festival_weather_buffer_units} + Lead-Time Safety{' '}
                    {result.orderBreakdown.lead_time_safety_units} − On-Hand &amp; Open PO ({result.orderBreakdown.less_stock_and_transit_units}) →{' '}
                    <strong className="text-primary">{result.estimatedOrderQty} {t.product.unit}</strong>
                  </span>
                  <span className="tabular-nums">
                    Expected {t.horizonDays}D Profit: <strong className="text-teal">{formatINR(result.expectedGrossProfitInr)}</strong>
                  </span>
                </div>
              </>
            ) : null}
          </ErrorBoundary>
        </div>
      </div>
    </div>
  );
}
