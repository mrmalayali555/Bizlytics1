import type { InventoryProductItem, LanguageCode, ProductBatchInfo } from '@contracts/types';
import annualData from '@mock-data/annual-analytics-365d.json';
import { fetchLiveInternetSignals, getCurrentIstDateContext, type LiveInternetSignals } from './internetSignals';
import { evaluateAllProductsForSeason, FESTIVAL_SEASONS, type FestivalSeasonId } from './seasonalIntelligence';
import { fetchForecastHistoryFromSqlite } from './sqliteApi';
import { readStoreLedger } from './storeLedger';
import { callGeminiStructured, coerceAiText, LANG_NAMES } from './geminiAgent';

export interface ProductOrderTelemetry {
  product: InventoryProductItem;
  horizonDays: number;
  seasonId: FestivalSeasonId;
  telemetrySource: 'sqlite_exact_sku_history' | 'store_1095d_velocity_allocation';
  telemetrySourceLabel: string;
  // Last 15 days selling metrics
  last15dAvgDaily: number;
  last15dTotalUnits: number;
  prior15dTotalUnits: number;
  trendVsPrior15dPct: number;
  // Previous year comparison (2025 & 2024 same window + forward planning horizon)
  prevYearSame15dUnits: number;
  prevYearSame15dAvgDaily: number;
  prevYearNextHorizonUnits: number;
  prevYearNextHorizonAvgDaily: number;
  twoYearsAgoNextHorizonUnits: number;
  yoyGrowthPct: number;
  // Inventory & in-transit & expiry
  currentStock: number;
  inTransitPoQty: number;
  openPoIds: string[];
  supplierLeadTimeDays: number;
  safetyStock: number;
  reorderPoint: number;
  expiringBatchesForSku: ProductBatchInfo[];
  shelfLifeRiskNote: string | null;
  // Festival + Live Weather
  seasonalLiftPct: number;
  seasonalTag: string;
  festivalName: string;
  internetSignals: LiveInternetSignals;
  // Daily comparison series for charting (up to min(30, max(15, horizonDays)) points)
  chartPoints: Array<{
    name: string;
    last_15d_units: number | null;
    prev_year_units: number | null;
    projected_units: number | null;
  }>;
  // Deterministic math baseline (used only as reference context or offline fallback)
  baselineOrderQty: number;
  baselineBreakdown: {
    projected_base_units: number;
    festival_weather_buffer_units: number;
    lead_time_safety_units: number;
    less_stock_and_transit_units: number;
  };
}

export interface AiProductOrderEstimateResult {
  engine: 'gemini' | 'openrouter' | 'analytics_fallback';
  modelUsed?: string;
  keyUsed?: number;
  usedLiveInternet: boolean;
  telemetry: ProductOrderTelemetry;
  estimatedOrderQty: number;
  estimatedPoCostInr: number;
  expectedRevenueInr: number;
  expectedGrossProfitInr: number;
  projectedCoverDays: number;
  confidenceLabel: 'High' | 'Medium' | 'Low';
  headlineRecommendation: string;
  sellingRate15dAnalysis: string;
  previousYearAnalysis: string;
  festivalWeatherImpact: string;
  stockAndExpiryGuardrail: string;
  speakText: string;
  orderBreakdown: {
    projected_base_units: number;
    festival_weather_buffer_units: number;
    lead_time_safety_units: number;
    less_stock_and_transit_units: number;
  };
}

interface LedgerDayLite {
  date: string;
  net_sales_inr: number;
}

/**
 * Computes real 15-day selling velocity, previous-year (2025 & 2024) same-period + forward-window
 * sales, live festival/weather signals, open POs, and expiry batches for ONE SKU.
 */
export async function computeProductOrderTelemetry(input: {
  item: InventoryProductItem;
  expiringBatches: ProductBatchInfo[];
  horizonDays: number;
  seasonId: FestivalSeasonId;
  activeDatasetId?: string;
}): Promise<ProductOrderTelemetry> {
  const { item, expiringBatches, seasonId, activeDatasetId = 'db_malabar_fresh_mart' } = input;
  const horizonDays = Math.min(60, Math.max(3, Math.round(input.horizonDays) || 15));

  const ledgerState = readStoreLedger();
  const openPos = ledgerState.purchaseOrders.filter((p) => p.status === 'pending' || p.status === 'ordered');
  // `item.stock_in_transit` already incorporates `'ordered'` POs via `applyInventoryLedgerOverlays`; add `'pending'` POs without double-counting
  let inTransitPoQty = item.stock_in_transit || 0;
  const openPoIds: string[] = [];
  for (const po of openPos) {
    for (const line of po.items) {
      if (line.product_id === item.product_id) {
        if (po.status === 'pending') {
          inTransitPoQty += line.qty;
        }
        openPoIds.push(po.po_id);
      }
    }
  }

  const skuBatches = expiringBatches.filter((b) => b.product_id === item.product_id);
  const expiredQty = skuBatches.filter((b) => b.days_to_expiry <= 0 || b.status === 'expired').reduce((s, b) => s + b.quantity, 0);
  const soonExpiringQty = skuBatches.filter((b) => b.days_to_expiry >= 1 && b.days_to_expiry <= 7).reduce((s, b) => s + b.quantity, 0);
  let shelfLifeRiskNote: string | null = null;
  if (item.expiry_tracking || skuBatches.length > 0) {
    const earliest = [...skuBatches].sort((a, b) => a.days_to_expiry - b.days_to_expiry)[0];
    if (expiredQty > 0) {
      shelfLifeRiskNote = `Contains ${expiredQty} ${item.unit} expired on shelf; quarantine before receiving fresh stock.`;
    } else if (soonExpiringQty > 0 && earliest) {
      shelfLifeRiskNote = `Perishable SKU: ${soonExpiringQty} ${item.unit} expires in ${earliest.days_to_expiry}d (${earliest.expiry_date}). Avoid over-ordering beyond shelf life.`;
    } else if (item.expiry_tracking) {
      shelfLifeRiskNote = 'Expiry-tracked fresh/chilled item — prefer shorter replenishment cycles.';
    }
  }

  const [internetSignals, sqliteHistory] = await Promise.all([
    fetchLiveInternetSignals(`${item.name} ${item.category}`),
    fetchForecastHistoryFromSqlite({
      datasetId: activeDatasetId,
      product: item.name,
      metric: 'quantity',
    }),
  ]);

  const seasonalRec = evaluateAllProductsForSeason([item], seasonId)[0];
  const seasonCfg = FESTIVAL_SEASONS[seasonId];
  const seasonalMult = seasonalRec?.seasonalDemandMultiplier || 1.15;
  const seasonalLiftPct = seasonalRec?.projectedSeasonalLiftPct || 15;

  // Build 15D & Prior-Year windows from exact SQLite SKU rows when available, else from 1,095D store curve
  const ledger1095: LedgerDayLite[] =
    (annualData as { daily_ledger_1095d?: LedgerDayLite[]; daily_ledger_365d: LedgerDayLite[] }).daily_ledger_1095d ||
    annualData.daily_ledger_365d;

  let telemetrySource: ProductOrderTelemetry['telemetrySource'] = 'store_1095d_velocity_allocation';
  let telemetrySourceLabel = 'Store 1,095D Ledger (2024–2026) + SKU Daily Velocity';
  let last15DailySeries: number[] = [];
  let prior15DailySeries: number[] = [];
  let prevYearSame15Series: number[] = [];
  let prevYearNextHorizonSeries: number[] = [];
  let twoYearsAgoNextHorizonUnits = 0;

  if (sqliteHistory.ok && sqliteHistory.points.length >= 400) {
    telemetrySource = 'sqlite_exact_sku_history';
    telemetrySourceLabel = `SQLite Exact SKU Daily Sales (${sqliteHistory.points.length}d history)`;
    const pts = sqliteHistory.points;
    last15DailySeries = pts.slice(-15).map((p) => Number(p.value || 0));
    prior15DailySeries = pts.slice(-30, -15).map((p) => Number(p.value || 0));
    // Exact 365 days earlier slices for last-year same 15d & forward horizon
    const pyEndIdx = Math.max(0, pts.length - 365);
    const pyStart15Idx = Math.max(0, pyEndIdx - 15);
    prevYearSame15Series = pts.slice(pyStart15Idx, pyEndIdx).map((p) => Number(p.value || 0));
    prevYearNextHorizonSeries = pts.slice(pyEndIdx, pyEndIdx + horizonDays).map((p) => Number(p.value || 0));
    const y2EndIdx = Math.max(0, pts.length - 730);
    twoYearsAgoNextHorizonUnits = Math.round(
      pts.slice(y2EndIdx, y2EndIdx + horizonDays).reduce((s, p) => s + Number(p.value || 0), 0)
    );
  } else {
    // Reconciled allocation using the actual 1,095D store daily trajectory & SKU's baseline velocity
    const last30Store = ledger1095.slice(-30);
    const storeAvg30 =
      last30Store.reduce((s, d) => s + d.net_sales_inr, 0) / Math.max(1, last30Store.length);
    const baseSkuDaily = Math.max(0.1, item.avg_daily_demand);

    const allocate = (rows: LedgerDayLite[]) =>
      rows.map((r) => {
        const storeIdx = storeAvg30 > 0 ? r.net_sales_inr / storeAvg30 : 1;
        return Number((baseSkuDaily * storeIdx).toFixed(2));
      });

    last15DailySeries = allocate(ledger1095.slice(-15));
    prior15DailySeries = allocate(ledger1095.slice(-30, -15));
    // Year-ago indices inside 1,095D (last index = 1094 => 365d earlier = 729 -> prev 15 = 715..730; forward = 730..730+horizon)
    const pyAnchor = Math.max(30, ledger1095.length - 365);
    prevYearSame15Series = allocate(ledger1095.slice(pyAnchor - 15, pyAnchor));
    prevYearNextHorizonSeries = allocate(ledger1095.slice(pyAnchor, pyAnchor + horizonDays));
    const y2Anchor = Math.max(0, ledger1095.length - 730);
    twoYearsAgoNextHorizonUnits = Math.round(
      allocate(ledger1095.slice(y2Anchor, y2Anchor + horizonDays)).reduce((s, v) => s + v, 0)
    );
  }

  const last15dTotalUnits = Math.round(last15DailySeries.reduce((s, v) => s + v, 0));
  const last15dAvgDaily = Number((last15dTotalUnits / Math.max(1, last15DailySeries.length)).toFixed(1));
  const prior15dTotalUnits = Math.round(prior15DailySeries.reduce((s, v) => s + v, 0));
  const trendVsPrior15dPct =
    prior15dTotalUnits > 0
      ? Number((((last15dTotalUnits - prior15dTotalUnits) / prior15dTotalUnits) * 100).toFixed(1))
      : 0;

  const prevYearSame15dUnits = Math.round(prevYearSame15Series.reduce((s, v) => s + v, 0));
  const prevYearSame15dAvgDaily = Number(
    (prevYearSame15dUnits / Math.max(1, prevYearSame15Series.length)).toFixed(1)
  );
  const prevYearNextHorizonUnits = Math.round(prevYearNextHorizonSeries.reduce((s, v) => s + v, 0));
  const prevYearNextHorizonAvgDaily = Number(
    (prevYearNextHorizonUnits / Math.max(1, prevYearNextHorizonSeries.length)).toFixed(1)
  );
  const yoyGrowthPct =
    prevYearSame15dUnits > 0
      ? Number((((last15dTotalUnits - prevYearSame15dUnits) / prevYearSame15dUnits) * 100).toFixed(1))
      : 0;

  // Deterministic math baseline for comparison/offline fallback
  const leadTimeDays = Math.max(1, item.supplier_lead_time_days || 2);
  const safetyStock = Math.max(0, item.safety_stock || Math.ceil(last15dAvgDaily * 1.5));
  const blendedDaily = Math.max(
    0.2,
    last15dAvgDaily * 0.65 + (prevYearNextHorizonAvgDaily * (1 + Math.max(-0.2, Math.min(0.4, yoyGrowthPct / 100)))) * 0.35
  );
  const projectedBaseUnits = Math.round(blendedDaily * horizonDays);
  const effectiveMult = item.status === 'dead_stock' ? 0.5 : seasonalMult;
  const festivalBufferUnits = item.status === 'dead_stock'
    ? 0
    : Math.max(0, Math.round(projectedBaseUnits * (effectiveMult - 1) * 0.65));
  const leadTimeSafetyUnits = item.status === 'dead_stock'
    ? 0
    : Math.round(blendedDaily * leadTimeDays * 0.5 + safetyStock * 0.5);
  const deductedStockUnits = item.current_stock + inTransitPoQty;

  let baselineQty =
    item.status === 'dead_stock'
      ? 0
      : Math.max(0, projectedBaseUnits + festivalBufferUnits + leadTimeSafetyUnits - deductedStockUnits);
  if (soonExpiringQty > 0 && (item.expiry_tracking || item.category === 'Milk & Dairy Products')) {
    // Cap perishable orders near short shelf-life cycles
    baselineQty = Math.min(baselineQty, Math.max(0, Math.round(blendedDaily * Math.min(horizonDays, 7) * effectiveMult - deductedStockUnits)));
  }

  const pointCount = Math.min(20, Math.max(15, horizonDays));
  const projPerDayBase = (projectedBaseUnits + festivalBufferUnits) / Math.max(1, horizonDays);
  const chartPoints = Array.from({ length: pointCount }, (_, idx) => ({
    name: `D${idx + 1}`,
    last_15d_units: idx < last15DailySeries.length ? Math.round(last15DailySeries[idx]!) : null,
    prev_year_units:
      idx < prevYearNextHorizonSeries.length
        ? Math.round(prevYearNextHorizonSeries[idx]!)
        : idx < prevYearSame15Series.length
        ? Math.round(prevYearSame15Series[idx]!)
        : null,
    projected_units:
      idx < horizonDays
        ? Math.max(0, Math.round(projPerDayBase * (0.9 + ((idx % 7) >= 4 ? 0.24 : 0.0))))
        : null,
  }));

  const detectedHolidayTitle =
    seasonId === 'auto'
      ? internetSignals.upcomingInternetHolidays[0]?.title || seasonCfg.name
      : seasonCfg.name;

  return {
    product: item,
    horizonDays,
    seasonId,
    telemetrySource,
    telemetrySourceLabel,
    last15dAvgDaily,
    last15dTotalUnits,
    prior15dTotalUnits,
    trendVsPrior15dPct,
    prevYearSame15dUnits,
    prevYearSame15dAvgDaily,
    prevYearNextHorizonUnits,
    prevYearNextHorizonAvgDaily,
    twoYearsAgoNextHorizonUnits,
    yoyGrowthPct,
    currentStock: item.current_stock,
    inTransitPoQty,
    openPoIds,
    supplierLeadTimeDays: leadTimeDays,
    safetyStock,
    reorderPoint: item.reorder_point || Math.round(last15dAvgDaily * leadTimeDays + safetyStock),
    expiringBatchesForSku: skuBatches,
    shelfLifeRiskNote,
    seasonalLiftPct,
    seasonalTag: seasonalRec?.priorityTag || 'Hold Normal',
    festivalName: detectedHolidayTitle,
    internetSignals,
    chartPoints,
    baselineOrderQty: baselineQty,
    baselineBreakdown: {
      projected_base_units: projectedBaseUnits,
      festival_weather_buffer_units: festivalBufferUnits,
      lead_time_safety_units: leadTimeSafetyUnits,
      less_stock_and_transit_units: deductedStockUnits,
    },
  };
}

function buildFallbackEstimate(telemetry: ProductOrderTelemetry): AiProductOrderEstimateResult {
  const { product: p, horizonDays, baselineOrderQty, baselineBreakdown } = telemetry;
  const costPerUnit = Math.max(1, p.purchase_cost_inr);
  const pricePerUnit = Math.max(costPerUnit, p.selling_price_inr);
  const poCost = Math.round(baselineOrderQty * costPerUnit);
  const expectedDemand = baselineBreakdown.projected_base_units + baselineBreakdown.festival_weather_buffer_units;
  const expectedRev = Math.round(expectedDemand * pricePerUnit);
  const expectedProfit = Math.round(expectedDemand * Math.max(0, pricePerUnit - costPerUnit));
  const dailyProj = Math.max(0.1, expectedDemand / Math.max(1, horizonDays));
  const projectedCoverDays = Number(
    ((telemetry.currentStock + telemetry.inTransitPoQty + baselineOrderQty) / dailyProj).toFixed(1)
  );

  const headline =
    baselineOrderQty > 0
      ? `Calculated baseline suggests ordering ${baselineOrderQty} ${p.unit} of ${p.name} for the next ${horizonDays} days (est. PO ₹${poCost.toLocaleString('en-IN')}).`
      : `${p.name} has sufficient stock (${telemetry.currentStock} on hand + ${telemetry.inTransitPoQty} in transit) — no immediate purchase order needed.`;

  return {
    engine: 'analytics_fallback',
    usedLiveInternet: true,
    telemetry,
    estimatedOrderQty: baselineOrderQty,
    estimatedPoCostInr: poCost,
    expectedRevenueInr: expectedRev,
    expectedGrossProfitInr: expectedProfit,
    projectedCoverDays,
    confidenceLabel: telemetry.telemetrySource === 'sqlite_exact_sku_history' ? 'High' : 'Medium',
    headlineRecommendation: headline,
    sellingRate15dAnalysis: `Last 15 days moved ${telemetry.last15dTotalUnits} ${p.unit} (${telemetry.last15dAvgDaily}/day, ${telemetry.trendVsPrior15dPct >= 0 ? '+' : ''}${telemetry.trendVsPrior15dPct}% vs prior 15D).`,
    previousYearAnalysis: `Same 15D last year sold ${telemetry.prevYearSame15dUnits} ${p.unit} (${telemetry.prevYearSame15dAvgDaily}/day); next ${horizonDays}D one year ago moved ${telemetry.prevYearNextHorizonUnits} ${p.unit} (${telemetry.yoyGrowthPct >= 0 ? '+' : ''}${telemetry.yoyGrowthPct}% YoY).`,
    festivalWeatherImpact: `${telemetry.festivalName} (+${telemetry.seasonalLiftPct}% category tilt). ${telemetry.internetSignals.kochiWeatherSummary}`,
    stockAndExpiryGuardrail: `${telemetry.currentStock} ${p.unit} on hand${telemetry.inTransitPoQty > 0 ? ` + ${telemetry.inTransitPoQty} in transit (${telemetry.openPoIds.join(', ')})` : ''}, lead time ${telemetry.supplierLeadTimeDays}d.${telemetry.shelfLifeRiskNote ? ` ${telemetry.shelfLifeRiskNote}` : ''}`,
    speakText: headline,
    orderBreakdown: baselineBreakdown,
  };
}

/**
 * Calls Live AI (Gemini / OpenRouter multi-key + /api/ai Edge failover) with real 15-day selling velocity,
 * previous-year sales curves (2025 & 2024), live Kochi weather & festivals, stock & expiry batches
 * to determine the recommended purchase order quantity dynamically (zero static hardcoding).
 */
export async function runAiProductOrderEstimate(input: {
  item: InventoryProductItem;
  expiringBatches: ProductBatchInfo[];
  horizonDays: number;
  seasonId: FestivalSeasonId;
  language: LanguageCode;
  customNote?: string;
  activeDatasetId?: string;
}): Promise<AiProductOrderEstimateResult> {
  const telemetry = await computeProductOrderTelemetry({
    item: input.item,
    expiringBatches: input.expiringBatches,
    horizonDays: input.horizonDays,
    seasonId: input.seasonId,
    activeDatasetId: input.activeDatasetId,
  });

  const fallback = buildFallbackEstimate(telemetry);
  const dateCtx = getCurrentIstDateContext();
  const langName = LANG_NAMES[input.language] || 'English';

  const prompt = `You are Bizlytics Senior Retail Procurement & Inventory AI for "Malabar Fresh Mart" (Kochi, Kerala).
Determine the optimal purchase order quantity ("estimated_order_qty") for ONE supermarket SKU over the next ${telemetry.horizonDays} days.
Write ALL text fields strictly in ${langName}${input.language !== 'en' ? ' (native script required, keeping product names and numbers clear)' : ''}.

TODAY (IST): ${dateCtx.todayIso} (${dateCtx.dayOfWeek})

CRITICAL GROUNDING RULES:
1. Weigh ALL FOUR real signals provided in PRODUCT_TELEMETRY_JSON:
   - Recent selling rate over the LAST 15 DAYS (${telemetry.last15dAvgDaily} ${telemetry.product.unit}/day; ${telemetry.last15dTotalUnits} total; trend ${telemetry.trendVsPrior15dPct}% vs prior 15D).
   - PREVIOUS YEAR selling during the same fortnight (${telemetry.prevYearSame15dUnits} units) and what sold over the NEXT ${telemetry.horizonDays} DAYS last year (${telemetry.prevYearNextHorizonUnits} units, YoY ${telemetry.yoyGrowthPct}%, 2 years ago: ${telemetry.twoYearsAgoNextHorizonUnits} units).
   - LIVE UPCOMING FESTIVAL & KOCHI WEATHER SIGNALS (${telemetry.festivalName}, seasonal category lift +${telemetry.seasonalLiftPct}%, ${telemetry.internetSignals.kochiWeatherSummary}).
   - CURRENT STOCK (${telemetry.currentStock}), IN-TRANSIT PURCHASE ORDERS (${telemetry.inTransitPoQty} via ${telemetry.openPoIds.join(', ') || 'none'}), SUPPLIER LEAD TIME (${telemetry.supplierLeadTimeDays}d), and EXPIRY/SHELF-LIFE GUARDRAILS (${telemetry.shelfLifeRiskNote || 'Non-perishable / normal shelf life'}).
2. NEVER over-order dead stock (0 qty) or perishables that would spoil before selling. ALWAYS subtract currentStock + inTransitPoQty from total needed demand!
3. Set "estimated_order_qty" as an integer (0 or positive whole units). Keep every numeric component in order_breakdown integer-consistent.
4. Every string field MUST be a plain text string (never nested JSON objects).
${input.customNote?.trim() ? `\nSHOPKEEPER EXTRA CONTEXT / EVENT NOTE: "${input.customNote.trim()}"\n` : ''}

PRODUCT_TELEMETRY_JSON:
${JSON.stringify({
  product_name: telemetry.product.name,
  category: telemetry.product.category,
  unit: telemetry.product.unit,
  status: telemetry.product.status,
  purchase_cost_inr: telemetry.product.purchase_cost_inr,
  selling_price_inr: telemetry.product.selling_price_inr,
  planning_horizon_days: telemetry.horizonDays,
  data_source: telemetry.telemetrySourceLabel,
  last_15_days: {
    avg_daily_units: telemetry.last15dAvgDaily,
    total_units_15d: telemetry.last15dTotalUnits,
    prior_15d_units: telemetry.prior15dTotalUnits,
    trend_vs_prior_15d_pct: telemetry.trendVsPrior15dPct,
  },
  previous_year_reference: {
    last_year_same_15d_units: telemetry.prevYearSame15dUnits,
    last_year_same_15d_avg_daily: telemetry.prevYearSame15dAvgDaily,
    last_year_next_horizon_units: telemetry.prevYearNextHorizonUnits,
    last_year_next_horizon_avg_daily: telemetry.prevYearNextHorizonAvgDaily,
    two_years_ago_next_horizon_units: telemetry.twoYearsAgoNextHorizonUnits,
    yoy_growth_pct: telemetry.yoyGrowthPct,
  },
  festival_and_weather: {
    selected_season_mode: telemetry.seasonId,
    detected_festival: telemetry.festivalName,
    seasonal_lift_pct: telemetry.seasonalLiftPct,
    seasonal_priority: telemetry.seasonalTag,
    kochi_weather: telemetry.internetSignals.kochiWeatherSummary,
    upcoming_holidays: telemetry.internetSignals.upcomingInternetHolidays.slice(0, 3),
  },
  stock_and_supply: {
    current_stock: telemetry.currentStock,
    in_transit_po_qty: telemetry.inTransitPoQty,
    open_po_ids: telemetry.openPoIds,
    supplier_name: telemetry.product.supplier_name,
    supplier_lead_time_days: telemetry.supplierLeadTimeDays,
    safety_stock: telemetry.safetyStock,
    reorder_point: telemetry.reorderPoint,
    expiring_batches_count: telemetry.expiringBatchesForSku.length,
    shelf_life_note: telemetry.shelfLifeRiskNote,
  },
  reference_math_baseline: {
    suggested_qty: telemetry.baselineOrderQty,
    breakdown: telemetry.baselineBreakdown,
  },
})}`;

  const schema = {
    type: 'OBJECT',
    properties: {
      estimated_order_qty: { type: 'INTEGER' },
      confidence_label: { type: 'STRING' },
      headline_recommendation: { type: 'STRING' },
      selling_rate_15d_analysis: { type: 'STRING' },
      previous_year_analysis: { type: 'STRING' },
      festival_weather_impact: { type: 'STRING' },
      stock_and_expiry_guardrail: { type: 'STRING' },
      speak_text: { type: 'STRING' },
      projected_base_units: { type: 'INTEGER' },
      festival_weather_buffer_units: { type: 'INTEGER' },
      lead_time_safety_units: { type: 'INTEGER' },
    },
    required: [
      'estimated_order_qty',
      'confidence_label',
      'headline_recommendation',
      'selling_rate_15d_analysis',
      'previous_year_analysis',
      'festival_weather_impact',
      'stock_and_expiry_guardrail',
      'speak_text',
    ],
  };

  const result = await callGeminiStructured<Record<string, unknown>>(prompt, schema, {
    preferGoogleSearch: true,
  });

  if (result?.data) {
    const d = result.data;
    const rawQty = Number(d.estimated_order_qty);
    const estQty = Number.isFinite(rawQty)
      ? Math.max(0, Math.min(Math.max(100, telemetry.baselineOrderQty * 4 + 250), Math.round(rawQty)))
      : fallback.estimatedOrderQty;

    const baseU = Number.isFinite(Number(d.projected_base_units))
      ? Math.max(0, Math.round(Number(d.projected_base_units)))
      : telemetry.baselineBreakdown.projected_base_units;
    const festU = Number.isFinite(Number(d.festival_weather_buffer_units))
      ? Math.max(0, Math.round(Number(d.festival_weather_buffer_units)))
      : telemetry.baselineBreakdown.festival_weather_buffer_units;
    const safeU = Number.isFinite(Number(d.lead_time_safety_units))
      ? Math.max(0, Math.round(Number(d.lead_time_safety_units)))
      : telemetry.baselineBreakdown.lead_time_safety_units;

    const costPerUnit = Math.max(1, telemetry.product.purchase_cost_inr);
    const pricePerUnit = Math.max(costPerUnit, telemetry.product.selling_price_inr);
    const expectedDemandUnits = Math.max(estQty + telemetry.currentStock + telemetry.inTransitPoQty - safeU, baseU + festU);
    const dailyProj = Math.max(0.1, expectedDemandUnits / Math.max(1, telemetry.horizonDays));
    const projectedCoverDays = Number(
      ((telemetry.currentStock + telemetry.inTransitPoQty + estQty) / dailyProj).toFixed(1)
    );

    const confRaw = coerceAiText(d.confidence_label, fallback.confidenceLabel).toLowerCase();
    const confidenceLabel: 'High' | 'Medium' | 'Low' =
      confRaw.includes('high') ? 'High' : confRaw.includes('low') ? 'Low' : 'Medium';

    // Update projected curve in telemetry so chart visually reflects AI's estimate
    const aiDailyAvg = expectedDemandUnits / Math.max(1, telemetry.horizonDays);
    const updatedChartPoints = telemetry.chartPoints.map((pt, idx) => ({
      ...pt,
      projected_units:
        idx < telemetry.horizonDays
          ? Math.max(0, Math.round(aiDailyAvg * (0.92 + ((idx % 7) >= 4 ? 0.22 : 0.0))))
          : null,
    }));

    return {
      engine: result.providerUsed || 'gemini',
      modelUsed: result.modelUsed,
      keyUsed: result.keyUsed,
      usedLiveInternet: true,
      telemetry: { ...telemetry, chartPoints: updatedChartPoints },
      estimatedOrderQty: estQty,
      estimatedPoCostInr: Math.round(estQty * costPerUnit),
      expectedRevenueInr: Math.round(expectedDemandUnits * pricePerUnit),
      expectedGrossProfitInr: Math.round(expectedDemandUnits * Math.max(0, pricePerUnit - costPerUnit)),
      projectedCoverDays,
      confidenceLabel,
      headlineRecommendation: coerceAiText(d.headline_recommendation, fallback.headlineRecommendation),
      sellingRate15dAnalysis: coerceAiText(d.selling_rate_15d_analysis, fallback.sellingRate15dAnalysis),
      previousYearAnalysis: coerceAiText(d.previous_year_analysis, fallback.previousYearAnalysis),
      festivalWeatherImpact: coerceAiText(d.festival_weather_impact, fallback.festivalWeatherImpact),
      stockAndExpiryGuardrail: coerceAiText(d.stock_and_expiry_guardrail, fallback.stockAndExpiryGuardrail),
      speakText: coerceAiText(d.speak_text, coerceAiText(d.headline_recommendation, fallback.speakText)),
      orderBreakdown: {
        projected_base_units: baseU,
        festival_weather_buffer_units: festU,
        lead_time_safety_units: safeU,
        less_stock_and_transit_units: telemetry.currentStock + telemetry.inTransitPoQty,
      },
    };
  }

  return fallback;
}
