import type { HighValueCustomer, InventoryProductItem, LanguageCode } from '@contracts/types';
import overviewData from '@mock-data/overview-summary.json';
import inventoryData from '@mock-data/inventory-overview.json';
import profitData from '@mock-data/profit-intelligence.json';
import forecastData from '@mock-data/forecast-demand.json';
import customerData from '@mock-data/customers-intelligence.json';
import annualData from '@mock-data/annual-analytics-365d.json';
import {
  buildCustomerWhatsAppMessage,
  getLiveCustomers,
} from './customerIntelligenceEngine';
import { getFestivalStockSummary } from './seasonalIntelligence';
import { applyInventoryLedgerOverlays, readStoreLedger } from './storeLedger';
import {
  fetchLiveInternetSignals,
  getCurrentIstDateContext,
} from './internetSignals';
import { translateWithSarvam } from './sarvam';

export interface AgentChartSpec {
  chart_type: 'bar' | 'line' | 'pie';
  title: string;
  subtitle: string;
  y_label: string;
  unit: 'INR' | 'pct' | 'units' | 'days';
  data: Array<{
    name: string;
    value: number;
    secondary?: number;
  }>;
}

export interface AgentTableRow {
  product: string;
  metric_primary: string;
  metric_secondary: string;
  action: string;
}

export const ANALYSED_WINDOW_LABEL = `${annualData.date_range.start} – ${annualData.date_range.end} (${annualData.days_count}D POS & Live Store Ledger)`;

export interface AgentAnalysisReply {
  id: string;
  question: string;
  language: LanguageCode;
  engine: 'gemini' | 'analytics_fallback';
  modelUsed?: string;
  keyUsed?: number;
  answer: string;
  direct_answer?: string;
  supporting_numbers?: string[];
  relevant_entities?: string[];
  explanation?: string;
  data_limitations?: string;
  analysed_date_range?: string;
  speak_text: string;
  recommended_action: string;
  route?: string;
  chart?: AgentChartSpec;
  rows?: AgentTableRow[];
}

export interface CustomerAiAnalysisResult {
  engine: 'gemini' | 'openrouter' | 'analytics_fallback';
  modelUsed?: string;
  keyUsed?: number;
  headline: string;
  why_stopped_or_cadence_reason: string;
  last_purchase_breakdown: string;
  saturday_whatsapp_plan: string;
  recommended_action: string;
  coupon_code: string;
  personalized_offer: string;
  whatsapp_message: string;
  speak_text: string;
}

export interface PageAiBriefResult {
  engine: 'gemini' | 'openrouter' | 'analytics_fallback';
  modelUsed?: string;
  keyUsed?: number;
  usedLiveInternet?: boolean;
  detectedSeason?: string;
  weatherNote?: string;
  summary: string;
  key_driver: string;
  recommended_action: string;
  speak_text: string;
}

export const LANG_NAMES: Record<LanguageCode, string> = {
  en: 'English',
  ml: 'Malayalam',
  hi: 'Hindi',
  ta: 'Tamil',
  te: 'Telugu',
  mr: 'Marathi',
  bn: 'Bengali',
};

export function getOpenRouterApiKeys(): string[] {
  let rtMulti = '';
  let rtSingle = '';
  let genericOr = '';
  try {
    rtMulti = localStorage.getItem('bizlytics_openrouter_keys') || '';
    rtSingle = localStorage.getItem('bizlytics_openrouter_key') || '';
    if ((localStorage.getItem('bizlytics_ai_provider') || '').trim().toLowerCase() === 'openrouter') {
      genericOr = localStorage.getItem('bizlytics_ai_api_key') || '';
    }
  } catch {
    // ignore storage errors
  }
  const envMulti = (import.meta.env.VITE_OPENROUTER_API_KEYS as string | undefined) || '';
  const envSingle = (import.meta.env.VITE_OPENROUTER_API_KEY as string | undefined) || '';
  return Array.from(
    new Set(
      [...genericOr.split(','), ...rtMulti.split(','), rtSingle, ...envMulti.split(','), envSingle]
        .map((k) => k.trim())
        .filter(Boolean)
    )
  );
}

export function getOpenRouterModelName(): string {
  try {
    const rtModel = localStorage.getItem('bizlytics_openrouter_model') || '';
    if (rtModel.trim()) return rtModel.trim();
    if ((localStorage.getItem('bizlytics_ai_provider') || '').trim().toLowerCase() === 'openrouter') {
      const m = localStorage.getItem('bizlytics_ai_model') || '';
      if (m.trim()) return m.trim();
    }
  } catch {
    // ignore
  }
  return ((import.meta.env.VITE_OPENROUTER_MODEL as string | undefined) || 'openai/gpt-4o-mini').trim();
}

export function getGeminiApiKeys(): string[] {
  let rtMulti = '';
  let rtSingle = '';
  try {
    rtMulti = localStorage.getItem('bizlytics_gemini_keys') || '';
    rtSingle = localStorage.getItem('bizlytics_gemini_key') || '';
  } catch {
    // ignore storage errors
  }
  const envMulti = (import.meta.env.VITE_GEMINI_API_KEYS as string | undefined) || '';
  const envSingle1 = (import.meta.env.VITE_GEMINI_API_KEY as string | undefined) || '';
  const envSingle2 = (import.meta.env.VITE_GEMINI_API_KEY_2 as string | undefined) || '';
  const merged = [
    ...rtMulti.split(','),
    rtSingle,
    ...envMulti.split(','),
    envSingle1,
    envSingle2,
  ]
    .map((k) => k.trim())
    .filter(Boolean);
  return Array.from(new Set(merged));
}

let serverGeminiProxyCount = 0;
let geminiProbePromise: Promise<boolean> | null = null;

/**
 * Checks once in production whether Vercel `/api/ai` has server-side AI keys
 * configured, without exposing secret keys to the client bundle.
 */
export async function probeGeminiServerProxy(): Promise<boolean> {
  if (getGeminiApiKeys().length > 0 || getOpenRouterApiKeys().length > 0) return true;
  if (!import.meta.env.PROD) return false;
  if (serverGeminiProxyCount > 0) return true;
  if (!geminiProbePromise) {
    geminiProbePromise = fetch('/api/ai', { method: 'GET' })
      .then(async (r) => {
        if (!r.ok) return false;
        const d = (await r.json()) as { configured?: boolean; keyCount?: number };
        serverGeminiProxyCount = d.configured ? Math.max(1, Number(d.keyCount || 1)) : 0;
        return serverGeminiProxyCount > 0;
      })
      .catch(() => false);
  }
  return geminiProbePromise;
}

if (typeof window !== 'undefined' && import.meta.env.PROD) {
  void probeGeminiServerProxy();
}

export function getGeminiKeyCount(): number {
  return getGeminiApiKeys().length || getOpenRouterApiKeys().length || serverGeminiProxyCount;
}

export function isGeminiConfigured(): boolean {
  return getGeminiApiKeys().length > 0 || getOpenRouterApiKeys().length > 0 || serverGeminiProxyCount > 0;
}

const GEMINI_GENERATE_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
  'gemini-1.5-flash',
];

export function coerceAiText(val: unknown, fallback = ''): string {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') return val.trim() || fallback;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (Array.isArray(val)) {
    const joined = val.map((item) => coerceAiText(item)).filter(Boolean).join('; ');
    return joined || fallback;
  }
  if (typeof val === 'object') {
    const joined = Object.entries(val as Record<string, unknown>)
      .map(([k, v]) => {
        const inner = coerceAiText(v);
        if (!inner) return '';
        const cleanKey = k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');
        return `${cleanKey}: ${inner}`;
      })
      .filter(Boolean)
      .join(' · ');
    return joined || fallback;
  }
  return String(val) || fallback;
}

function parseJsonSafe<T>(rawText: string): T | null {
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function callOpenRouterStructured<T>(
  promptText: string,
  responseSchema: Record<string, unknown>
): Promise<{
  data: T;
  modelUsed: string;
  keyUsed: number;
  usedSearchTool: boolean;
  providerUsed: 'openrouter';
} | null> {
  const keys = getOpenRouterApiKeys();
  if (keys.length === 0) return null;
  const model = getOpenRouterModelName();
  const propKeys = Object.keys(
    (responseSchema as { properties?: Record<string, unknown> }).properties || {}
  ).join(', ');
  const schemaPrompt = `${promptText}\n\nRespond with STRICT valid JSON containing these keys: ${propKeys}. CRITICAL: Every string field (${propKeys}) MUST be a plain string value — NEVER return a nested object or dictionary (e.g. never return {"stockUp": ...}). Do not wrap the JSON in markdown code fences.`;

  for (let keyIdx = 0; keyIdx < keys.length; keyIdx++) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 25_000);
      let res: Response;
      try {
        res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${keys[keyIdx]}`,
            'Content-Type': 'application/json',
            'X-Title': 'Bizlytics',
            ...(typeof window !== 'undefined' && window.location.origin
              ? { 'HTTP-Referer': window.location.origin }
              : {}),
          },
          body: JSON.stringify({
            model,
            temperature: 0.2,
            max_tokens: 900,
            messages: [
              {
                role: 'system',
                content: 'You are Bizlytics AI. Return valid JSON only matching the requested schema.',
              },
              { role: 'user', content: schemaPrompt },
            ],
          }),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
      if (!res.ok) continue;
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const raw = json.choices?.[0]?.message?.content;
      if (!raw) continue;
      const parsed = parseJsonSafe<T>(raw);
      if (parsed) {
        return {
          data: parsed,
          modelUsed: model,
          keyUsed: keyIdx + 1,
          usedSearchTool: false,
          providerUsed: 'openrouter',
        };
      }
    } catch {
      // try next OpenRouter key
    }
  }
  return null;
}

export async function callGeminiStructured<T>(
  promptText: string,
  responseSchema: Record<string, unknown>,
  _options?: { preferGoogleSearch?: boolean }
): Promise<{
  data: T;
  modelUsed: string;
  keyUsed: number;
  usedSearchTool: boolean;
  providerUsed?: 'gemini' | 'openrouter';
} | null> {
  const preferOpenRouter = (() => {
    try {
      return (localStorage.getItem('bizlytics_ai_provider') || '').trim().toLowerCase() === 'openrouter';
    } catch {
      return false;
    }
  })();

  if (preferOpenRouter) {
    const orFirst = await callOpenRouterStructured<T>(promptText, responseSchema);
    if (orFirst) return orFirst;
  }

  const keys = getGeminiApiKeys();
  if (keys.length > 0) {
    const generateBody = JSON.stringify({
      contents: [{ parts: [{ text: promptText }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema,
      },
    });

    // Fast strict-schema models across Key 1 -> Key 2 -> ...
    for (let keyIdx = 0; keyIdx < keys.length; keyIdx++) {
      const apiKey = keys[keyIdx];
      try {
        for (const model of GEMINI_GENERATE_MODELS) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 25_000);
          let res: Response;
          try {
            res = await fetch(
              `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
                apiKey
              )}`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: generateBody,
                signal: controller.signal,
              }
            );
          } finally {
            clearTimeout(timer);
          }
          if (!res.ok) continue;

          const payload = (await res.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const rawJson = payload.candidates?.[0]?.content?.parts?.[0]?.text;
          if (!rawJson) continue;

          const parsed = parseJsonSafe<T>(rawJson);
          if (parsed) {
            return {
              data: parsed,
              modelUsed: model,
              keyUsed: keyIdx + 1,
              usedSearchTool: false,
              providerUsed: 'gemini',
            };
          }
        }
      } catch {
        // try next key
      }
    }
  }

  if (!preferOpenRouter) {
    const orBackup = await callOpenRouterStructured<T>(promptText, responseSchema);
    if (orBackup) return orBackup;
  }

  // Server-side Vercel Edge Function proxy fallback when client keys fail or aren't set (production only)
  if (import.meta.env.PROD) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 25_000);
      let proxyRes: Response;
      try {
        proxyRes = await fetch('/api/ai', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt: promptText, schema: responseSchema }),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
      if (proxyRes.ok) {
        const pJson = (await proxyRes.json()) as {
          text?: string;
          provider?: string;
          modelUsed?: string;
          keyUsed?: number;
        };
        if (pJson.text) {
          const parsed = parseJsonSafe<T>(pJson.text);
          if (parsed) {
            return {
              data: parsed,
              modelUsed: pJson.modelUsed || 'server-proxy',
              keyUsed: pJson.keyUsed || 1,
              usedSearchTool: false,
              providerUsed: pJson.provider === 'openrouter' ? 'openrouter' : 'gemini',
            };
          }
        }
      }
    } catch {
      // Fall back honestly
    }
  }

  return null;
}

/**
 * Computes authoritative live store context (including active/random customers + purchase cadence).
 */
export function buildStoreAnalyticsContext() {
  const ledgerState = readStoreLedger();
  const invItems = applyInventoryLedgerOverlays(inventoryData.items as InventoryProductItem[], ledgerState);

  const ledger365 = annualData.daily_ledger_1095d || annualData.daily_ledger_730d || annualData.daily_ledger_365d;
  const cur7 = ledger365.slice(-7);
  const prev7 = ledger365.slice(-14, -7);
  const cur7Sales = cur7.reduce((s, d) => s + d.net_sales_inr, 0);
  const prev7Sales = prev7.reduce((s, d) => s + d.net_sales_inr, 0);
  const cur7Bills = cur7.reduce((s, d) => s + d.bills_count, 0);
  const prev7Bills = prev7.reduce((s, d) => s + d.bills_count, 0);
  const cur7Aov = Math.round(cur7Sales / Math.max(1, cur7Bills));
  const prev7Aov = Math.round(prev7Sales / Math.max(1, prev7Bills));
  const sortedMonths = [...annualData.monthly_series].sort((a, b) => a.net_sales_inr - b.net_sales_inr);
  const overstockedItems = invItems
    .filter((i) => i.days_of_cover >= 35 && i.days_since_last_sale < 45)
    .slice(0, 6)
    .map((i) => ({
      name: i.name,
      current_stock: i.current_stock,
      avg_daily_demand: i.avg_daily_demand,
      days_of_cover: i.days_of_cover,
      tied_up_inr: i.stock_valuation_inr,
    }));

  const leastSellingAndLowMargin = [...invItems]
    .map((item) => {
      const marginPct =
        item.selling_price_inr > 0
          ? Number((((item.selling_price_inr - item.purchase_cost_inr) / item.selling_price_inr) * 100).toFixed(1))
          : 0;
      const weeklyUnits = Number((item.avg_daily_demand * 7).toFixed(1));
      const score = weeklyUnits * 2 + marginPct * 0.5 - item.days_since_last_sale * 0.8;
      return {
        product_id: item.product_id,
        name: item.name,
        category: item.category,
        weekly_units: weeklyUnits,
        margin_pct: marginPct,
        days_since_last_sale: item.days_since_last_sale,
        tied_up_capital_inr: item.stock_valuation_inr,
        current_stock: item.current_stock,
        unit: item.unit,
        score,
      };
    })
    .sort((a, b) => a.score - b.score)
    .slice(0, 8);

  const stockoutItems = invItems
    .filter((i) => i.status === 'stockout_risk')
    .sort((a, b) => a.days_of_cover - b.days_of_cover)
    .slice(0, 8)
    .map((i) => ({
      name: i.name,
      current_stock: i.current_stock,
      days_of_cover: i.days_of_cover,
      suggested_purchase_qty: i.suggested_purchase_qty,
      unit: i.unit,
      po_cost_inr: i.suggested_purchase_qty * i.purchase_cost_inr,
    }));

  const expiringBatches = inventoryData.expiring_batches.slice(0, 8).map((b) => ({
    batch_no: b.batch_no,
    name: b.product_name,
    days_to_expiry: b.days_to_expiry,
    value_inr: b.stock_value_inr,
    status: b.status,
  }));

  const topProfitCats = profitData.category_profits.map((c) => ({
    category: c.category,
    net_sales_inr: c.net_sales_inr,
    gross_profit_inr: c.gross_profit_inr,
    margin_pct: c.margin_pct,
  }));

  const liveCustomers = getLiveCustomers().map((c) => ({
    customer_id: c.customer_id,
    name: c.name,
    phone_e164: c.phone_e164,
    segment: c.segment,
    visits_90d: c.visits_90d,
    total_spend_inr: c.total_spend_inr,
    avg_bill_inr: c.avg_bill_inr,
    days_since_last_visit: c.days_since_last_visit,
    preferred_visit_day: c.preferred_visit_day,
    avg_gap_days: c.avg_gap_days,
    cadence_status: c.cadence_status,
    coupon_code: c.coupon_code,
    coupon_offer_text: c.coupon_offer_text,
    top_items: c.top_items_purchased?.slice(0, 3).map((t) => `${t.name} (₹${t.total_spend_inr})`),
    last_bill: c.purchase_history?.[0],
  }));

  const diwaliPack = getFestivalStockSummary('diwali');

  return {
    store: overviewData.store_name,
    kpis_30d: overviewData.kpis,
    annual_365d_summary: annualData.annual_summary,
    two_year_yoy_comparison: annualData.two_year_summary,
    three_year_summary: annualData.three_year_summary,
    monthly_yoy_series: annualData.monthly_series,
    monthly_24m_trajectory: annualData.monthly_series_24m,
    monthly_36m_trajectory: annualData.monthly_series_36m,
    festival_traffic_comparisons: annualData.traffic_comparisons,
    diwali_sweets_and_festive_top_skus: diwaliPack.topHeroProducts.slice(0, 8).map((p) => ({
      name: p.product.name,
      category: p.product.category,
      lift_pct: p.projectedSeasonalLiftPct,
      extra_units_needed: p.recommendedExtraUnits,
      current_stock: p.product.current_stock,
    })),
    all_catalog_stock_lookup: invItems.map((i) => ({
      name: i.name,
      cat: i.category,
      stock: `${i.current_stock} ${i.unit}`,
      price: i.selling_price_inr,
      status: i.status,
    })),
    profit_summary: profitData.summary,
    least_selling_low_margin_items: leastSellingAndLowMargin,
    stockout_risk_items: stockoutItems,
    expiring_batches: expiringBatches,
    category_profits: topProfitCats,
    declining_margins: profitData.declining_margin_products.slice(0, 6),
    basket_pairs: customerData.basket_associations,
    forecast_7d_total_inr: forecastData.total_forecast_inr,
    forecast_mape_pct: forecastData.accuracy.mape_pct,
    seven_day_sales_variance: {
      current_7d_sales_inr: cur7Sales,
      previous_7d_sales_inr: prev7Sales,
      change_pct: Number((((cur7Sales - prev7Sales) / Math.max(1, prev7Sales)) * 100).toFixed(1)),
      bills_change_pct: Number((((cur7Bills - prev7Bills) / Math.max(1, prev7Bills)) * 100).toFixed(1)),
      aov_change_pct: Number((((cur7Aov - prev7Aov) / Math.max(1, prev7Aov)) * 100).toFixed(1)),
      today_sales_inr: ledger365[ledger365.length - 1]?.net_sales_inr || overviewData.kpis.todays_sales_inr,
      yesterday_sales_inr: ledger365[ledger365.length - 2]?.net_sales_inr || 0,
    },
    overstocked_items: overstockedItems,
    strongest_month: sortedMonths[sortedMonths.length - 1] || null,
    weakest_month: sortedMonths[0] || null,
    data_limitations: [
      'Uses synthetic Malabar Fresh Mart 365-day Kerala supermarket dataset unless replaced by uploaded POS/OCR data.',
      'Supplier credit payables, rent/electricity vouchers, and lost-sales log on stockouts are not present in POS exports.',
    ],
    customers: liveCustomers,
  };
}

const FILLER_TOKENS = new Set([
  'is', 'are', 'the', 'a', 'an', 'in', 'of', 'for', 'to', 'we', 'you', 'do', 'have', 'any',
  'stock', 'stocks', 'available', 'avaiable', 'availabe', 'availability', 'qty', 'quantity',
  'check', 'tell', 'me', 'how', 'much', 'many', 'price', 'cost', 'product', 'item', 'items',
  'what', 'which', 'store', 'please', 'there', 'now',
]);

export function getDynamicSuggestedQuestions(): Array<{ label: string; query: string }> {
  const ctx = buildStoreAnalyticsContext();
  const s7 = ctx.seven_day_sales_variance;
  return [
    {
      label: `Why did 7D sales shift ${s7.change_pct}% (${s7.current_7d_sales_inr.toLocaleString('en-IN')})?`,
      query: 'Why did my sales decrease this week?',
    },
    {
      label: `Reorder ${ctx.stockout_risk_items.length} critical stockout SKUs`,
      query: 'Which products should I reorder tomorrow?',
    },
    {
      label: `Free ₹${ctx.profit_summary.slow_moving_capital_inr.toLocaleString('en-IN')} slow & ${ctx.overstocked_items.length} overstocked SKUs`,
      query: 'Which products should I stop purchasing?',
    },
    {
      label: 'Compare category profit & margin graph',
      query: 'Compare profit by category',
    },
  ];
}

export function buildDeterministicFallback(question: string, lang: LanguageCode): AgentAnalysisReply {
  const ctx = buildStoreAnalyticsContext();
  const q = question.toLowerCase();
  const wantsChartExplicitly =
    q.includes('chart') || q.includes('graph') || q.includes('compare') || q.includes('plot') || q.includes('trend') || q.includes('ഗ്രാഫ്') || q.includes('ग्राफ');

  if (
    q.includes('decrease') ||
    q.includes('decline') ||
    q.includes('dropped') ||
    q.includes('why did my sales') ||
    q.includes('improve sales')
  ) {
    const s7 = ctx.seven_day_sales_variance;
    const stockNames = ctx.stockout_risk_items.slice(0, 3).map((i) => i.name);
    return {
      id: `ag_${Date.now()}`,
      question,
      language: lang,
      engine: 'analytics_fallback',
      analysed_date_range: ANALYSED_WINDOW_LABEL,
      direct_answer: `Last 7 days revenue changed by ${s7.change_pct}% (₹${s7.current_7d_sales_inr.toLocaleString('en-IN')} vs ₹${s7.previous_7d_sales_inr.toLocaleString('en-IN')} in the prior week).`,
      supporting_numbers: [
        `Current 7D: ₹${s7.current_7d_sales_inr.toLocaleString('en-IN')}`,
        `Previous 7D: ₹${s7.previous_7d_sales_inr.toLocaleString('en-IN')}`,
        `Bills Δ: ${s7.bills_change_pct}% | Avg Bill Δ: ${s7.aov_change_pct}%`,
        `Critical stockouts: ${ctx.stockout_risk_items.length} SKUs`,
      ],
      relevant_entities: stockNames.length > 0 ? stockNames : ['Rice, Flour & Staples', 'Milk & Dairy Products'],
      explanation: `Transaction count fell ${s7.bills_change_pct}% as post-Christmas footfall normalized while ${ctx.stockout_risk_items.length} critical SKUs sat below supplier lead time. Post-holiday easing + staple stockouts remain hypotheses since lost unfulfilled walk-aways are unlogged.`,
      data_limitations: 'POS logs completed bills only; lost walk-away sales on empty shelves and competitor local offers are not recorded.',
      answer: `Direct Answer: Last 7 days revenue shifted ${s7.change_pct}% (₹${s7.current_7d_sales_inr.toLocaleString('en-IN')} vs ₹${s7.previous_7d_sales_inr.toLocaleString('en-IN')}). Bill count changed ${s7.bills_change_pct}% and avg bill value changed ${s7.aov_change_pct}%. Check ${ctx.stockout_risk_items.length} critical staple stockouts (${stockNames.slice(0, 2).join(', ')}) — replenish immediately.`,
      speak_text: `Last 7 days sales shifted ${s7.change_pct}% due to post-Christmas bill normalization and ${ctx.stockout_risk_items.length} staple stockouts. Reorder critical Rice and Dairy items today.`,
      recommended_action: 'Open 7-Day Sales Investigation & Reorder Critical Stockouts',
      route: '/sales',
    };
  }

  if (q.includes('stop purchasing') || q.includes('overstock')) {
    const pauseCount = ctx.overstocked_items.length + ctx.least_selling_low_margin_items.slice(0, 4).length;
    const names = [...ctx.overstocked_items.slice(0, 2).map((i) => i.name), ...ctx.least_selling_low_margin_items.slice(0, 2).map((i) => i.name)];
    return {
      id: `ag_${Date.now()}`,
      question,
      language: lang,
      engine: 'analytics_fallback',
      analysed_date_range: ANALYSED_WINDOW_LABEL,
      direct_answer: `Pause repeat orders on ${pauseCount} overstocked and slow/dead SKUs holding ₹${ctx.profit_summary.slow_moving_capital_inr.toLocaleString('en-IN')} of slow/dead capital.`,
      supporting_numbers: [
        `Overstocked SKUs (≥35d cover): ${ctx.overstocked_items.length}`,
        `Slow/Dead capital tied up: ₹${ctx.profit_summary.slow_moving_capital_inr.toLocaleString('en-IN')}`,
      ],
      relevant_entities: names,
      explanation: 'Items with ≥35 days of stock cover or 45+ idle days freeze store working capital without lifting gross profit.',
      data_limitations: 'Slow capital freed upon clearance releases cash into working capital — it is not incremental profit earned.',
      answer: `Pause repeat orders on ${ctx.overstocked_items.length} active overstocked SKUs (≥35d cover) and slow specialty stock tying up ₹${ctx.profit_summary.slow_moving_capital_inr.toLocaleString('en-IN')}. Redirect PO cash to fast-moving staples.`,
      speak_text: `Pause repeat orders on ${pauseCount} overstocked and slow items holding ₹${ctx.profit_summary.slow_moving_capital_inr.toLocaleString('en-IN')} in capital.`,
      recommended_action: 'Review Overstocked & Dead Stock in Inventory',
      route: '/inventory?filter=overstocked',
    };
  }

  if (
    q.includes('diwali') ||
    q.includes('devali') ||
    q.includes('sweet') ||
    q.includes('festival') ||
    q.includes('onam') ||
    q.includes('christmas') ||
    q.includes('vishu') ||
    q.includes('season') ||
    q.includes('traffic') ||
    q.includes('footfall') ||
    q.includes('previous year') ||
    q.includes('365') ||
    q.includes('1 year') ||
    q.includes('ഉത്സവ') ||
    q.includes('ദീപാവലി')
  ) {
    if (q.includes('traffic') || q.includes('footfall') || q.includes('previous year') || q.includes('compare') || q.includes('365')) {
      return {
        id: `ag_${Date.now()}`,
        question,
        language: lang,
        engine: 'analytics_fallback',
        answer: `Over the full 1-year (${annualData.days_count}D) ledger, store footfall reached ${annualData.annual_summary.total_bills_count.toLocaleString('en-IN')} bills (+${annualData.annual_summary.yoy_traffic_growth_pct}% vs previous year) and ₹${(annualData.annual_summary.net_sales_inr / 10000000).toFixed(2)} Cr revenue (+${annualData.annual_summary.yoy_sales_growth_pct}% YoY). Traffic peaks sharply on Onam (${annualData.traffic_comparisons[3].avg_bills_count} bills/day, +${annualData.traffic_comparisons[3].traffic_vs_normal_pct}%) and Diwali Week (${annualData.traffic_comparisons[4].avg_bills_count} bills/day, +${annualData.traffic_comparisons[4].traffic_vs_normal_pct}%) vs ${annualData.traffic_comparisons[0].avg_bills_count} bills on normal weekdays.`,
        speak_text: `Over the full year, customer traffic grew ${annualData.annual_summary.yoy_traffic_growth_pct} percent to ${annualData.annual_summary.total_bills_count.toLocaleString('en-IN')} bills, peaking during Onam and Diwali week.`,
        recommended_action: 'Inspect 365D Sales & Traffic comparisons and staff extra billing counters before festival weekends.',
        route: '/sales',
        chart: {
          chart_type: 'bar',
          title: 'Customer Traffic: Festival Days vs Weekday (Bills/Day)',
          subtitle: `This year vs previous year (+${annualData.annual_summary.yoy_traffic_growth_pct}% YoY)`,
          y_label: 'Shoppers/Day',
          unit: 'units',
          data: annualData.traffic_comparisons.map((t) => ({
            name: t.label.split(' ')[0],
            value: t.avg_bills_count,
          })),
        },
        rows: annualData.traffic_comparisons.map((t) => ({
          product: t.label,
          metric_primary: `${t.avg_bills_count} bills/day (Prev Yr ${t.prev_year_avg_bills})`,
          metric_secondary: `+${t.traffic_vs_normal_pct}% vs weekday`,
          action: `₹${t.avg_sales_inr.toLocaleString('en-IN')}/day`,
        })),
      };
    }

    const diwaliHeroes = ctx.diwali_sweets_and_festive_top_skus.slice(0, 6);
    return {
      id: `ag_${Date.now()}`,
      question,
      language: lang,
      engine: 'analytics_fallback',
      answer: `For Diwali & Festive Sweets Season, daily shopper footfall is +${annualData.traffic_comparisons[4].traffic_vs_normal_pct}% vs normal weekdays. Top projected movers from the seasonal planner: ${diwaliHeroes.slice(0, 3).map((h) => `${h.name} (+${h.lift_pct}%)`).join(', ')}.`,
      speak_text: `For Diwali season, daily shopper footfall rises ${annualData.traffic_comparisons[4].traffic_vs_normal_pct} percent above normal weekdays. Check the Seasonal Product Planner for top movers.`,
      recommended_action: 'Open Seasonal Product Planner to pre-order festive Sweets & Snacks stock.',
      route: '/products',
      chart: {
        chart_type: 'bar',
        title: 'Diwali Sweets Season — Projected Demand Lift (%)',
        subtitle: 'Calculated from 365-day seasonal patterns',
        y_label: 'Demand Lift %',
        unit: 'pct',
        data: diwaliHeroes.map((h) => ({
          name: h.name.split('(')[0].trim().slice(0, 15),
          value: h.lift_pct,
        })),
      },
      rows: diwaliHeroes.map((h) => ({
        product: h.name,
        metric_primary: `+${h.lift_pct}% festive lift`,
        metric_secondary: `Stock: ${h.current_stock}`,
        action: `Add +${h.extra_units_needed}`,
      })),
    };
  }

  // Check if user asks about a specific live/random customer by name or customer retention/Sunday/Saturday/coupon
  const matchedCustomer = ctx.customers.find((c) => q.includes(c.name.toLowerCase()) || q.includes(c.customer_id.toLowerCase()));
  if (
    matchedCustomer ||
    q.includes('customer') ||
    q.includes('sunday') ||
    q.includes('saturday') ||
    q.includes('coupon') ||
    q.includes('whatsapp') ||
    q.includes('churn') ||
    q.includes('stopped') ||
    q.includes('2 month') ||
    q.includes('60 day') ||
    q.includes('ഉപഭോക്ത') ||
    q.includes('ग्राहक')
  ) {
    if (matchedCustomer) {
      const topList = (matchedCustomer.top_items || []).join(', ');
      const lastItems = matchedCustomer.last_bill?.items.map((i) => `${i.name} (₹${i.amount_inr})`).join(', ') || 'No recent bill';
      const isChurned = matchedCustomer.days_since_last_visit >= 55;
      const isMissed = matchedCustomer.cadence_status === 'missed_expected_next_saturday';
      return {
        id: `ag_${Date.now()}`,
        question,
        language: lang,
        engine: 'analytics_fallback',
        answer: `${matchedCustomer.name} visited ${matchedCustomer.visits_90d} times spending ₹${matchedCustomer.total_spend_inr.toLocaleString('en-IN')} (avg ₹${matchedCustomer.avg_bill_inr}/bill, every ~${matchedCustomer.avg_gap_days}d, mostly ${matchedCustomer.preferred_visit_day}). Top items: ${topList}. Last visit (${matchedCustomer.days_since_last_visit}d ago): ${lastItems}. ${
          isChurned
            ? 'Absent ~2 months after basket shrinkage & coupon drop — high churn risk; send 2-month win-back offer.'
            : isMissed
            ? 'Missed expected Sunday visit — escalate personalized Next Saturday follow-up coupon on WhatsApp.'
            : 'Expected this Sunday — queue personalized Saturday WhatsApp coupon.'
        }`,
        speak_text: `${matchedCustomer.name} spent ${matchedCustomer.total_spend_inr} rupees across ${matchedCustomer.visits_90d} visits. Send coupon ${matchedCustomer.coupon_code} on WhatsApp.`,
        recommended_action: `Send ${matchedCustomer.coupon_code} (${matchedCustomer.coupon_offer_text}) via WhatsApp.`,
        route: `/customers?customer=${encodeURIComponent(matchedCustomer.customer_id)}`,
        chart: {
          chart_type: 'bar',
          title: `${matchedCustomer.name} — Bill Spend Trend (₹)`,
          subtitle: `${matchedCustomer.preferred_visit_day} shopper · Last seen ${matchedCustomer.days_since_last_visit}d ago`,
          y_label: 'Bill ₹',
          unit: 'INR',
          data: (matchedCustomer.last_bill ? getLiveCustomers().find((x) => x.customer_id === matchedCustomer.customer_id)?.purchase_history || [] : [])
            .slice(0, 6)
            .reverse()
            .map((b) => ({ name: b.date.slice(5), value: b.total_inr })),
        },
        rows: [
          {
            product: `${matchedCustomer.name} (${matchedCustomer.coupon_code})`,
            metric_primary: `₹${matchedCustomer.total_spend_inr.toLocaleString('en-IN')} · ${matchedCustomer.visits_90d} visits`,
            metric_secondary: `${matchedCustomer.days_since_last_visit}d ago · ${matchedCustomer.preferred_visit_day}`,
            action: matchedCustomer.cadence_status === 'churned_60d' ? 'Win-Back WhatsApp' : 'Send Sat Coupon',
          },
        ],
      };
    }

    const sundayOrChurned = [...ctx.customers].sort((a, b) => b.days_since_last_visit - a.days_since_last_visit).slice(0, 6);
    const churnedCount = ctx.customers.filter((c) => c.cadence_status === 'churned_60d').length;
    const satCount = ctx.customers.filter((c) => c.cadence_status === 'due_sunday_saturday_offer').length;
    const missedCount = ctx.customers.filter((c) => c.cadence_status === 'missed_expected_next_saturday').length;

    return {
      id: `ag_${Date.now()}`,
      question,
      language: lang,
      engine: 'analytics_fallback',
      answer: `Customer AI tracked ${ctx.customers.length} active loyalty profiles: ${satCount} Sunday regulars are ready for Saturday WhatsApp offers, ${missedCount} missed their expected Sunday and need Next Saturday follow-up coupons, and ${churnedCount} shoppers stopped visiting ~2 months ago (60+ days inactive).`,
      speak_text: `${satCount} Sunday regulars are queued for Saturday WhatsApp coupons, ${missedCount} need Next Saturday follow-up, and ${churnedCount} inactive shoppers need win-back offers.`,
      recommended_action: 'Open Customer Intelligence to click any shopper for full purchase breakdown & WhatsApp coupons.',
      route: '/customers',
      chart: {
        chart_type: 'bar',
        title: 'Customers by Days Since Last Visit',
        subtitle: '60+ days indicates 2-month churn recovery priority',
        y_label: 'Days Absent',
        unit: 'days',
        data: sundayOrChurned.map((c) => ({
          name: c.name.split(' ')[0],
          value: c.days_since_last_visit,
        })),
      },
      rows: sundayOrChurned.slice(0, 5).map((c) => ({
        product: c.name,
        metric_primary: `${c.preferred_visit_day} · ${c.days_since_last_visit}d absent`,
        metric_secondary: `₹${c.total_spend_inr.toLocaleString('en-IN')} · ${c.coupon_code}`,
        action:
          c.cadence_status === 'churned_60d'
            ? 'Win-Back (2 Mo)'
            : c.cadence_status === 'missed_expected_next_saturday'
            ? 'Next Sat Offer'
            : 'Sat -> Sun Offer',
      })),
    };
  }

  if (
    q.includes('remove') ||
    q.includes('least') ||
    q.includes('low margin') ||
    q.includes('slow') ||
    q.includes('dead') ||
    q.includes('not selling') ||
    q.includes('നീക്കം') ||
    q.includes('हटा') ||
    q.includes('कम बिक')
  ) {
    const targets = ctx.least_selling_low_margin_items.slice(0, 6);
    const totalFreed = targets.reduce((a, b) => a + b.tied_up_capital_inr, 0);
    return {
      id: `ag_${Date.now()}`,
      question,
      language: lang,
      engine: 'analytics_fallback',
      answer: `I analyzed all 90 store products by weekly sales velocity, days unsold, and gross margin %. These ${targets.length} least-selling / low-margin items tie up ₹${totalFreed.toLocaleString('en-IN')} in capital while selling under 1.5 units/week. Removing or clearing them frees cash for fast-moving Kerala staples.`,
      speak_text: `I found ${targets.length} least-selling products locking ${totalFreed} rupees. Clearing Gluten-Free Almond Flour, Truffle Pretzels, and Copper Polish frees working capital right away.`,
      recommended_action: 'Halt reorders on these 6 SKUs and run a 25% checkout clearance shelf.',
      route: '/inventory?filter=dead_stock',
      chart: {
        chart_type: 'bar',
        title: 'Least-Selling & Low-Margin Items (Capital Locked ₹)',
        subtitle: 'Tied-up stock value vs Gross Margin %',
        y_label: 'Capital Locked (₹)',
        unit: 'INR',
        data: targets.map((t) => ({
          name: t.name.split('(')[0].trim().slice(0, 18),
          value: t.tied_up_capital_inr,
          secondary: t.margin_pct,
        })),
      },
      rows: targets.map((t) => ({
        product: t.name,
        metric_primary: `${t.days_since_last_sale}d idle · ${t.weekly_units}/wk`,
        metric_secondary: `${t.margin_pct}% margin · ₹${t.tied_up_capital_inr.toLocaleString('en-IN')}`,
        action: t.days_since_last_sale >= 90 ? 'Remove & 25% Clear' : 'Pause PO & Bundle',
      })),
    };
  }

  if (q.includes('expir') || q.includes('കാലാവധി') || q.includes('एक्सपायर')) {
    const batches = ctx.expiring_batches.slice(0, 6);
    const totalRisk = batches.reduce((a, b) => a + b.value_inr, 0);
    return {
      id: `ag_${Date.now()}`,
      question,
      language: lang,
      engine: 'analytics_fallback',
      answer: `Found ${batches.length} priority perishable batches expiring soon or expired, representing ₹${totalRisk.toLocaleString('en-IN')} at risk. Remove expired Milma Milk & Country Tomato batches first and apply a 20% markdown on 1–3 day items.`,
      speak_text: `${batches.length} fresh batches worth ${totalRisk} rupees need urgent attention. Quarantine expired milk and tomatoes today, and mark down 1 to 3 day bread and paneer by 20 percent.`,
      recommended_action: 'Open Batch Expiry Tracker and mark down 0–3 day dairy/bakery batches.',
      route: '/inventory?filter=expiring',
      chart: {
        chart_type: 'bar',
        title: 'Stock Value at Expiry Risk (₹)',
        subtitle: 'Batches sorted by urgency',
        y_label: 'Value (₹)',
        unit: 'INR',
        data: batches.map((b) => ({
          name: b.name.split('(')[0].trim().slice(0, 16),
          value: b.value_inr,
        })),
      },
      rows: batches.map((b) => ({
        product: `${b.name} (${b.batch_no})`,
        metric_primary: b.days_to_expiry <= 0 ? 'Expired' : `${b.days_to_expiry}d left`,
        metric_secondary: `₹${b.value_inr.toLocaleString('en-IN')}`,
        action: b.days_to_expiry <= 0 ? 'Quarantine' : '20% Markdown',
      })),
    };
  }

  if (q.includes('profit') || q.includes('margin') || q.includes('category') || q.includes('ലാഭ') || q.includes('मुनाफ़') || q.includes('लाभ')) {
    const cats = [...ctx.category_profits].sort((a, b) => b.gross_profit_inr - a.gross_profit_inr);
    return {
      id: `ag_${Date.now()}`,
      question,
      language: lang,
      engine: 'analytics_fallback',
      answer: `Your 30-day gross profit is ₹${ctx.profit_summary.gross_profit_inr.toLocaleString('en-IN')} (${ctx.profit_summary.gross_margin_pct}% gross margin). Rice & Staples delivers ₹${cats[0].gross_profit_inr.toLocaleString('en-IN')}, while Personal Care earns the highest margin percentage.`,
      speak_text: `Monthly gross profit is ${(ctx.profit_summary.gross_profit_inr / 100000).toFixed(2)} lakh rupees at ${ctx.profit_summary.gross_margin_pct} percent margin.`,
      recommended_action: 'Review unapproved discounting on Kokum, Coconut Oil, and Fresh Paneer.',
      route: '/profit',
      chart: {
        chart_type: 'bar',
        title: '30-Day Gross Profit by Category (₹)',
        subtitle: 'Calculated from Net Sales minus COGS',
        y_label: 'Gross Profit (₹)',
        unit: 'INR',
        data: cats.slice(0, 6).map((c) => ({
          name: c.category.split('&')[0].trim().slice(0, 15),
          value: c.gross_profit_inr,
        })),
      },
      rows: cats.slice(0, 5).map((c) => ({
        product: c.category,
        metric_primary: `Sales ₹${c.net_sales_inr.toLocaleString('en-IN')}`,
        metric_secondary: `${c.margin_pct}% margin`,
        action: `Profit ₹${c.gross_profit_inr.toLocaleString('en-IN')}`,
      })),
    };
  }

  if (q.includes('forecast') || q.includes('next 7') || q.includes('week') || q.includes('പ്രവചനം')) {
    const upcoming = forecastData.series.slice(-10);
    return {
      id: `ag_${Date.now()}`,
      question,
      language: lang,
      engine: 'analytics_fallback',
      answer: `Next 7 days forecasted revenue is ₹${ctx.forecast_7d_total_inr.toLocaleString('en-IN')} (model MAPE ${ctx.forecast_mape_pct}%). Saturday & Sunday show +24% higher basket traffic than Tuesday.`,
      speak_text: `Projected sales for the next 7 days are ${(ctx.forecast_7d_total_inr / 100000).toFixed(2)} lakh rupees with weekend peaks on Saturday and Sunday.`,
      recommended_action: 'Stock up Rice, Dairy, and Fresh Produce ahead of Saturday peak.',
      route: '/forecast',
      chart: {
        chart_type: 'line',
        title: 'Actual & 7-Day Predicted Sales (₹)',
        subtitle: `MAPE ${ctx.forecast_mape_pct}% · Seasonal + Weekday uplift`,
        y_label: 'Revenue (₹)',
        unit: 'INR',
        data: upcoming.map((p) => ({
          name: p.label,
          value: p.predicted_inr || p.actual_inr || 0,
        })),
      },
    };
  }

  // Reorder & stockout-risk analysis ONLY when explicitly asked about reorder/low stock
  if (
    q.includes('reorder') ||
    q.includes('stockout') ||
    q.includes('low stock') ||
    q.includes('run out') ||
    q.includes('running out') ||
    q.includes('റീഓർഡർ') ||
    q.includes('रीऑर्डर')
  ) {
    const stockouts = ctx.stockout_risk_items.slice(0, 6);
    return {
      id: `ag_${Date.now()}`,
      question,
      language: lang,
      engine: 'analytics_fallback',
      answer: `Tomorrow's priority reorders cover ${stockouts.length} critical stockout-risk items (led by Milma Rich Milk, Country Tomato, and Kera Coconut Oil). Suggested reorder quantities are calculated from daily demand and supplier lead time.`,
      speak_text: `You have ${stockouts.length} urgent items running out, led by Milma Rich Milk, Country Tomato, and Kera Coconut Oil. Place purchase orders today.`,
      recommended_action: 'Create Reorder PO in Inventory Intelligence.',
      route: '/inventory?filter=stockout_risk',
      chart: {
        chart_type: 'bar',
        title: 'Urgent Reorder Quantities Needed',
        subtitle: 'Calculated from Reorder Point & supplier lead time',
        y_label: 'Suggested Qty',
        unit: 'units',
        data: stockouts.map((s) => ({
          name: s.name.split('(')[0].trim().slice(0, 16),
          value: s.suggested_purchase_qty,
        })),
      },
      rows: stockouts.map((s) => ({
        product: s.name,
        metric_primary: `${s.current_stock} ${s.unit} (${s.days_of_cover}d cover)`,
        metric_secondary: `Order ${s.suggested_purchase_qty} ${s.unit}`,
        action: `PO ₹${s.po_cost_inr.toLocaleString('en-IN')}`,
      })),
    };
  }

  // Honest Product/Stock Search against all 90 SKUs (NEVER generate unrelated charts for "is X available?")
  const searchTokens = q
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 2 && !FILLER_TOKENS.has(tok));

  if (searchTokens.length > 0) {
    const matches = inventoryData.items.filter((item) => {
      const hay = `${item.name} ${item.category} ${item.sku} ${item.supplier_name}`.toLowerCase();
      return searchTokens.some((tok) => hay.includes(tok));
    });

    if (matches.length > 0) {
      const top = matches.slice(0, 5);
      const summary = top
        .map((m) => `${m.name}: ${m.current_stock} ${m.unit} in stock (₹${m.selling_price_inr}, ${m.days_of_cover}d cover)`)
        .join('; ');
      return {
        id: `ag_${Date.now()}`,
        question,
        language: lang,
        engine: 'analytics_fallback',
        answer: `Found ${matches.length} matching SKU(s) in store stock: ${summary}.`,
        speak_text: `${top[0].name} has ${top[0].current_stock} ${top[0].unit} in stock at ${top[0].selling_price_inr} rupees.`,
        recommended_action: `Inspect ${top[0].name} in Product Catalog.`,
        route: `/products?q=${encodeURIComponent(searchTokens[0])}`,
        ...(wantsChartExplicitly && top.length > 1
          ? {
              chart: {
                chart_type: 'bar' as const,
                title: `Stock Level for "${searchTokens[0]}"`,
                subtitle: 'Current available units',
                y_label: 'Stock',
                unit: 'units' as const,
                data: top.map((t) => ({ name: t.name.split('(')[0].trim().slice(0, 15), value: t.current_stock })),
              },
            }
          : {}),
        rows: top.map((m) => ({
          product: m.name,
          metric_primary: `${m.current_stock} ${m.unit} · ₹${m.selling_price_inr}`,
          metric_secondary: `${m.days_of_cover}d cover · ${m.category}`,
          action: m.status === 'stockout_risk' ? `Reorder +${m.suggested_purchase_qty}` : 'In Stock',
        })),
      };
    }

    return {
      id: `ag_${Date.now()}`,
      question,
      language: lang,
      engine: 'analytics_fallback',
      answer: `No item matching "${searchTokens.join(' ')}" exists in Malabar Fresh Mart's 90-SKU supermarket catalog. This store carries Rice & Staples, Fruits & Vegetables, Milk & Dairy, Snacks, Beverages, Personal Care, Household Essentials, and Frozen items.${
        !isGeminiConfigured()
          ? ' (Tip: Live Gemini AI is not configured on this deployment yet — add your Gemini key in Settings or Vercel Env Vars for open-ended AI answers.)'
          : ''
      }`,
      speak_text: `No item matching ${searchTokens.join(' ')} was found in our supermarket stock.`,
      recommended_action: 'Search our 90 supermarket items in Products Catalog.',
      route: '/products',
    };
  }

  return {
    id: `ag_${Date.now()}`,
    question,
    language: lang,
    engine: 'analytics_fallback',
    answer: `Ask me about any specific supermarket item stock, Saturday→Sunday WhatsApp coupons, 2-month inactive customers, Diwali/Onam seasonal demand, or 1-year sales & traffic trends.${
      !isGeminiConfigured() ? ' (Tip: Add your Gemini API Key in Settings to enable full AI chat on Vercel.)' : ''
    }`,
    speak_text: 'Ask about supermarket stock, customers, festival demand, or yearly sales.',
    recommended_action: 'Explore Overview or Product Catalog.',
    route: '/overview',
  };
}

const VALID_AGENT_ROUTES = [
  '/overview',
  '/products',
  '/inventory',
  '/sales',
  '/suppliers',
  '/forecast',
  '/profit',
  '/customers',
  '/advisor',
  '/upload',
  '/settings',
] as const;

export function normalizeAgentRoute(raw?: string, fallbackRoute?: string): string | undefined {
  if (!raw || typeof raw !== 'string') return fallbackRoute;
  let cleaned = raw.trim();
  if (!cleaned) return fallbackRoute;
  cleaned = cleaned.replace(/^https?:\/\/[^/]+/i, '');
  const [pathRaw, queryRaw] = cleaned.split('?');
  let normPath = pathRaw.trim().toLowerCase().replace(/\/+$/, '');
  if (!normPath.startsWith('/')) normPath = `/${normPath}`;
  if (normPath === '/') normPath = '/overview';

  if ((VALID_AGENT_ROUTES as readonly string[]).includes(normPath)) {
    return queryRaw ? `${normPath}?${queryRaw}` : normPath;
  }

  let mapped: string | undefined;
  if (normPath.includes('sales') || normPath.includes('revenue') || normPath.includes('bill')) {
    mapped = '/sales';
  } else if (
    normPath.includes('inventory') ||
    normPath.includes('stock') ||
    normPath.includes('expir') ||
    normPath.includes('reorder')
  ) {
    mapped = '/inventory';
  } else if (
    normPath.includes('profit') ||
    normPath.includes('margin') ||
    normPath.includes('finance') ||
    normPath.includes('cash')
  ) {
    mapped = '/profit';
  } else if (normPath.includes('product') || normPath.includes('catalog') || normPath.includes('sku')) {
    mapped = '/products';
  } else if (
    normPath.includes('customer') ||
    normPath.includes('churn') ||
    normPath.includes('rfm') ||
    normPath.includes('basket')
  ) {
    mapped = '/customers';
  } else if (normPath.includes('forecast') || normPath.includes('demand')) {
    mapped = '/forecast';
  } else if (normPath.includes('supplier') || normPath.includes('vendor')) {
    mapped = '/suppliers';
  } else if (normPath.includes('upload') || normPath.includes('ocr') || normPath.includes('csv')) {
    mapped = '/upload';
  } else if (normPath.includes('setting')) {
    mapped = '/settings';
  } else if (normPath.includes('advisor') || normPath.includes('chat')) {
    mapped = '/advisor';
  } else if (normPath.includes('overview') || normPath.includes('home') || normPath.includes('dashboard')) {
    mapped = '/overview';
  }

  if (mapped) {
    return queryRaw ? `${mapped}?${queryRaw}` : mapped;
  }
  return fallbackRoute || '/overview';
}

/**
 * Main Store AI Agent chat endpoint grounded in live/random store + customer data.
 */
export async function runStoreAiAgent(
  question: string,
  language: LanguageCode
): Promise<AgentAnalysisReply> {
  const ctx = buildStoreAnalyticsContext();
  const dateCtx = getCurrentIstDateContext();
  const fallback = buildDeterministicFallback(question, language);

  // Pull live internet signals (Kochi weather + Wikipedia festival calendar) when query relates to festivals, seasons, dates, or trends
  const qLower = question.toLowerCase();
  const needsLiveContext =
    qLower.includes('festival') ||
    qLower.includes('season') ||
    qLower.includes('diwali') ||
    qLower.includes('devali') ||
    qLower.includes('onam') ||
    qLower.includes('pongal') ||
    qLower.includes('vishu') ||
    qLower.includes('christmas') ||
    qLower.includes('new year') ||
    qLower.includes('upcoming') ||
    qLower.includes('today') ||
    qLower.includes('weather') ||
    qLower.includes('trend');

  const internetSignals = needsLiveContext ? await fetchLiveInternetSignals(question) : null;

  const systemPrompt = `You are Bizlytics AI Business Agent helping an Indian supermarket owner.
TODAY'S REAL DATE (IST): ${dateCtx.todayIso} (${dateCtx.dayOfWeek}, ${dateCtx.currentMonthName} ${dateCtx.year})
CRITICAL RULES:
1. Check all_catalog_stock_lookup carefully before answering stock availability questions. If the asked item (e.g. "mouse", electronics, non-grocery item) is NOT in all_catalog_stock_lookup, honestly say it is not stocked in this supermarket catalog.
2. Answer strictly in ${LANG_NAMES[language] || 'English'} using plain everyday retail language (INR ₹) grounded ONLY in STORE ANALYTICS DATA and LIVE INTERNET CONTEXT.
3. For festival/season questions, automatically evaluate today's real date + upcoming Indian/Kerala festivals (from LIVE INTERNET CONTEXT or your knowledge of ${dateCtx.currentMonthName}/${dateCtx.nextMonthName}) — never ask the user to manually look up or set festival dates!
4. Include specific customer insights (purchase frequency, favorite products, 60d churn root-cause, Sunday regular -> Saturday WhatsApp coupon -> missed -> Next Saturday follow-up) when asked about customers.
5. ONLY include a "chart" object when comparing multiple products/categories/customers/dates OR when the user asks for a graph/chart/trend. For yes/no stock questions ("is X available?"), single-item checks, or out-of-catalog questions, OMIT "chart" and "rows" completely!
6. Keep "speak_text" under 2 short sentences so text-to-voice sounds natural.
7. ALWAYS return structured analyst fields grounded strictly in STORE ANALYTICS DATA (never invent numbers): direct_answer (1 concise sentence), supporting_numbers (2–4 short numeric metric strings), relevant_entities (specific product/category names), explanation (why it matters / hypotheses clearly distinct from measured facts), recommended_action, and data_limitations (mention synthetic dataset or missing payment/unfulfilled-stockout ledgers).
8. For "route", pick ONLY an exact valid route: /overview, /products, /inventory, /inventory?filter=stockout_risk, /inventory?filter=expiring, /inventory?filter=dead_stock, /sales, /suppliers, /forecast, /profit, /customers, /advisor, /upload, or /settings. Never invent custom slugs like /sales_analysis.

${internetSignals ? `LIVE INTERNET SIGNALS (Weather & Festivals):\n${JSON.stringify(internetSignals)}\n` : ''}
STORE ANALYTICS DATA:
${JSON.stringify(ctx)}

USER QUESTION: ${question}`;

  const schema = {
    type: 'OBJECT',
    properties: {
      answer: { type: 'STRING' },
      direct_answer: { type: 'STRING' },
      supporting_numbers: { type: 'ARRAY', items: { type: 'STRING' } },
      relevant_entities: { type: 'ARRAY', items: { type: 'STRING' } },
      explanation: { type: 'STRING' },
      data_limitations: { type: 'STRING' },
      speak_text: { type: 'STRING' },
      recommended_action: { type: 'STRING' },
      route: { type: 'STRING' },
      chart: {
        type: 'OBJECT',
        properties: {
          chart_type: { type: 'STRING', enum: ['bar', 'line', 'pie'] },
          title: { type: 'STRING' },
          subtitle: { type: 'STRING' },
          y_label: { type: 'STRING' },
          unit: { type: 'STRING', enum: ['INR', 'pct', 'units', 'days'] },
          data: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                name: { type: 'STRING' },
                value: { type: 'NUMBER' },
              },
              required: ['name', 'value'],
            },
          },
        },
        required: ['chart_type', 'title', 'subtitle', 'y_label', 'unit', 'data'],
      },
      rows: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            product: { type: 'STRING' },
            metric_primary: { type: 'STRING' },
            metric_secondary: { type: 'STRING' },
            action: { type: 'STRING' },
          },
          required: ['product', 'metric_primary', 'metric_secondary', 'action'],
        },
      },
    },
    required: ['answer', 'speak_text', 'recommended_action'],
  };

  const result = await callGeminiStructured<Partial<AgentAnalysisReply>>(systemPrompt, schema, {
    preferGoogleSearch: needsLiveContext,
  });
  const parsed = result?.data as Record<string, unknown> | undefined;
  const parsedAnswer = coerceAiText(parsed?.answer);
  if (result && parsed && parsedAnswer.length > 0) {
    const directAns = coerceAiText(parsed.direct_answer, parsedAnswer);
    const supNums = Array.isArray(parsed.supporting_numbers)
      ? parsed.supporting_numbers.map((x) => coerceAiText(x)).filter(Boolean)
      : undefined;
    const relEnts = Array.isArray(parsed.relevant_entities)
      ? parsed.relevant_entities.map((x) => coerceAiText(x)).filter(Boolean)
      : undefined;
    return {
      id: `gem_${Date.now()}`,
      question,
      language,
      engine: 'gemini',
      modelUsed: result.modelUsed,
      keyUsed: result.keyUsed,
      analysed_date_range: ANALYSED_WINDOW_LABEL,
      answer: parsedAnswer,
      direct_answer: directAns,
      supporting_numbers: supNums?.length ? supNums : undefined,
      relevant_entities: relEnts?.length ? relEnts : undefined,
      explanation: coerceAiText(parsed.explanation) || undefined,
      data_limitations: coerceAiText(parsed.data_limitations, ctx.data_limitations[0]),
      speak_text: coerceAiText(parsed.speak_text, directAns),
      recommended_action: coerceAiText(parsed.recommended_action, fallback.recommended_action),
      route: normalizeAgentRoute(typeof parsed.route === 'string' ? parsed.route : undefined, fallback.route),
      chart: (parsed.chart as AgentChartSpec | undefined)?.data?.length ? (parsed.chart as AgentChartSpec) : undefined,
      rows: Array.isArray(parsed.rows) && parsed.rows.length ? (parsed.rows as AgentTableRow[]) : undefined,
    };
  }

  if (language !== 'en') {
    const txAns = await translateWithSarvam(fallback.answer, language, 'en');
    const txSpeak = await translateWithSarvam(fallback.speak_text, language, 'en');
    const txAct = await translateWithSarvam(fallback.recommended_action, language, 'en');
    return {
      ...fallback,
      analysed_date_range: ANALYSED_WINDOW_LABEL,
      answer: txAns.translatedText,
      speak_text: txSpeak.translatedText,
      recommended_action: txAct.translatedText,
    };
  }
  return { ...fallback, analysed_date_range: ANALYSED_WINDOW_LABEL };
}

/**
 * Performs deep Gemini 3 AI analysis on ONE clicked customer's complete purchase timeline,
 * frequency, top items, last purchased bill, 60d churn root-cause, and Sunday->Saturday WhatsApp offer plan.
 */
export async function analyzeCustomerWithAi(
  customer: HighValueCustomer,
  language: LanguageCode
): Promise<CustomerAiAnalysisResult> {
  const history = customer.purchase_history || [];
  const lastBill = history[0];
  const earlierBills = history.slice(1);
  const avgEarlierBill = earlierBills.length
    ? Math.round(earlierBills.reduce((s, b) => s + b.total_inr, 0) / earlierBills.length)
    : customer.avg_bill_inr;
  const avgEarlierDiscount = earlierBills.length
    ? Math.round(earlierBills.reduce((s, b) => s + b.discount_inr, 0) / earlierBills.length)
    : 0;

  const isChurned = customer.days_since_last_visit >= 55;
  const isMissed = customer.cadence_status === 'missed_expected_next_saturday';
  const topNames = (customer.top_items_purchased || []).slice(0, 3).map((t) => `${t.name} (₹${t.total_spend_inr})`).join(', ');
  const lastBasketText = lastBill
    ? `${lastBill.date} (${lastBill.weekday}) — ₹${lastBill.total_inr}: ${lastBill.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}`
    : `${customer.days_since_last_visit} days ago`;

  const deterministicFallback: CustomerAiAnalysisResult = {
    engine: 'analytics_fallback',
    headline: isChurned
      ? `2-Month Absence Alert (${customer.days_since_last_visit}d since last visit)`
      : isMissed
      ? `Missed Expected ${customer.preferred_visit_day || 'Sunday'} — Next Saturday Follow-Up`
      : `${customer.preferred_visit_day || 'Weekly'} Regular (${customer.preferred_day_share_pct || 75}% pattern)`,
    why_stopped_or_cadence_reason: isChurned
      ? `${customer.name} used to average ₹${avgEarlierBill}/bill on staples & household items (avg ₹${avgEarlierDiscount} discount). On their final visit ${customer.days_since_last_visit} days ago (${lastBill?.date || ''}), basket dropped to ₹${lastBill?.total_inr || customer.avg_bill_inr} with ₹0 discount and no core staples — strong indicator of competitor switch after discount removal or price hike.`
      : isMissed
      ? `Normally shops every ~${customer.avg_gap_days || 7} days (${customer.preferred_visit_day || 'Sunday'}), but skipped their expected visit window (${customer.days_since_last_visit}d ago). Triggering escalated Next Saturday win-back incentive keeps the household habit intact.`
      : `Shops reliably every ~${customer.avg_gap_days || 7} days on ${customer.preferred_visit_day || 'Sunday'} (${customer.preferred_day_share_pct || 80}% consistency). Send a tailored Saturday WhatsApp coupon tomorrow to lock in Sunday's full basket.`,
    last_purchase_breakdown: lastBasketText,
    saturday_whatsapp_plan: isChurned
      ? `Send urgent Win-Back Coupon (${customer.coupon_code}) immediately on WhatsApp, then remind again on Saturday morning.`
      : isMissed
      ? `Customer missed expected ${customer.preferred_visit_day || 'Sunday'}. Schedule escalated Next Saturday WhatsApp reminder with code ${customer.coupon_code}.`
      : `Send personalized Saturday morning WhatsApp message ahead of expected ${customer.preferred_visit_day || 'Sunday'} visit with code ${customer.coupon_code}.`,
    recommended_action: customer.coupon_offer_text || `Send coupon ${customer.coupon_code} on WhatsApp`,
    coupon_code: customer.coupon_code || 'BIZ10',
    personalized_offer: customer.coupon_offer_text || '10% OFF favorite items',
    whatsapp_message: buildCustomerWhatsAppMessage(customer),
    speak_text: `${customer.name} spent ${customer.total_spend_inr} rupees across ${customer.visits_90d} visits. Send coupon ${customer.coupon_code} on WhatsApp.`,
  };

  const prompt = `You are Bizlytics Customer Retention AI analyzing ONE supermarket shopper in ${LANG_NAMES[language] || 'English'}.
Use ONLY the exact bill data below. Be concrete and practical for a shop owner:
- If days_since_last_visit >= 55 (~2 months ago), diagnose WHY they stopped buying by comparing earlier bills (avg ₹${avgEarlierBill}, discount ₹${avgEarlierDiscount}) vs their last bill, missing staple items, or cadence break.
- If they regularly come on ${customer.preferred_visit_day || 'Sunday'} and are due soon -> craft a Saturday WhatsApp coupon plan.
- If they missed their expected Sunday -> craft a Next Saturday follow-up coupon plan & WhatsApp message.
- Keep "coupon_code" exact: "${customer.coupon_code}".
- Write a warm ready-to-send "whatsapp_message" mentioning their favorite items (${topNames}) and coupon "${customer.coupon_code}".

CUSTOMER PROFILE & BILL HISTORY:
${JSON.stringify({
    name: customer.name,
    visits_90d: customer.visits_90d,
    total_spend_inr: customer.total_spend_inr,
    avg_bill_inr: customer.avg_bill_inr,
    avg_gap_days: customer.avg_gap_days,
    days_since_last_visit: customer.days_since_last_visit,
    preferred_visit_day: customer.preferred_visit_day,
    preferred_day_share_pct: customer.preferred_day_share_pct,
    cadence_status: customer.cadence_status,
    coupon_code: customer.coupon_code,
    top_items_purchased: customer.top_items_purchased?.slice(0, 5),
    recent_bills_newest_first: history.slice(0, 8),
  })}`;

  const schema = {
    type: 'OBJECT',
    properties: {
      headline: { type: 'STRING' },
      why_stopped_or_cadence_reason: { type: 'STRING' },
      last_purchase_breakdown: { type: 'STRING' },
      saturday_whatsapp_plan: { type: 'STRING' },
      recommended_action: { type: 'STRING' },
      coupon_code: { type: 'STRING' },
      personalized_offer: { type: 'STRING' },
      whatsapp_message: { type: 'STRING' },
      speak_text: { type: 'STRING' },
    },
    required: [
      'headline',
      'why_stopped_or_cadence_reason',
      'last_purchase_breakdown',
      'saturday_whatsapp_plan',
      'recommended_action',
      'coupon_code',
      'personalized_offer',
      'whatsapp_message',
      'speak_text',
    ],
  };

  const result = await callGeminiStructured<Record<string, unknown>>(prompt, schema);
  if (result?.data && coerceAiText(result.data.why_stopped_or_cadence_reason)) {
    const d = result.data;
    return {
      engine: result.providerUsed || 'gemini',
      modelUsed: result.modelUsed,
      keyUsed: result.keyUsed,
      headline: coerceAiText(d.headline, deterministicFallback.headline),
      why_stopped_or_cadence_reason: coerceAiText(d.why_stopped_or_cadence_reason, deterministicFallback.why_stopped_or_cadence_reason),
      last_purchase_breakdown: coerceAiText(d.last_purchase_breakdown, deterministicFallback.last_purchase_breakdown),
      saturday_whatsapp_plan: coerceAiText(d.saturday_whatsapp_plan, deterministicFallback.saturday_whatsapp_plan),
      recommended_action: coerceAiText(d.recommended_action, deterministicFallback.recommended_action),
      coupon_code: coerceAiText(d.coupon_code, deterministicFallback.coupon_code),
      personalized_offer: coerceAiText(d.personalized_offer, deterministicFallback.personalized_offer),
      whatsapp_message: coerceAiText(d.whatsapp_message, deterministicFallback.whatsapp_message),
      speak_text: coerceAiText(d.speak_text, deterministicFallback.speak_text),
    };
  }
  return deterministicFallback;
}

/**
 * Generates an inline Gemini 3 live AI insight strip for any module page (Inventory, Sales, Profit, Forecast, Products, Suppliers, Overview).
 */
function buildLivePageFallback(moduleName: string, _liveMetrics: unknown): PageAiBriefResult {
  return {
    engine: 'analytics_fallback',
    summary: `AI service unavailable: No live AI provider responded for ${moduleName}. No AI narrative was fabricated — review the verified database metrics and charts shown directly on this page.`,
    key_driver: 'Live AI connection unavailable (configure an API key in Settings).',
    recommended_action: 'Configure an AI provider key in Settings to enable live AI briefings, or click "Chart & Chat →" for deterministic calculations.',
    speak_text: `AI service unavailable for ${moduleName}.`,
  };
}

export async function runPageAiBrief(
  moduleName: string,
  liveMetrics: unknown,
  language: LanguageCode
): Promise<PageAiBriefResult> {
  const fallback = buildLivePageFallback(moduleName, liveMetrics);
  const dateCtx = getCurrentIstDateContext();
  const isCatalogOrForecast =
    moduleName.toLowerCase().includes('catalog') ||
    moduleName.toLowerCase().includes('forecast') ||
    moduleName.toLowerCase().includes('sales');

  const internetSignals = isCatalogOrForecast ? await fetchLiveInternetSignals(moduleName) : null;

  const prompt = `You are Bizlytics AI Business Analyst reviewing the live "${moduleName}" screen for Malabar Fresh Mart (Kochi, Kerala) in ${LANG_NAMES[language] || 'English'}.
TODAY'S REAL DATE (IST): ${dateCtx.todayIso} (${dateCtx.dayOfWeek}, ${dateCtx.currentMonthName} ${dateCtx.year})
CRITICAL INSTRUCTIONS:
- Analyze ONLY the real numbers in LIVE MODULE METRICS + LIVE INTERNET SIGNALS below.
- Automatically identify which upcoming Kerala/Indian festivals, New Year/seasonal buying surges, or local weather conditions apply RIGHT NOW around ${dateCtx.todayIso} without asking the user to pick a festival!
- Name specific products from the catalog and concrete actions (₹ or unit counts).

${internetSignals ? `LIVE INTERNET SIGNALS (Weather & Festivals):\n${JSON.stringify(internetSignals)}\n` : ''}
LIVE MODULE METRICS:
${JSON.stringify(liveMetrics).slice(0, 7500)}`;

  const schema = {
    type: 'OBJECT',
    properties: {
      detectedSeason: { type: 'STRING' },
      weatherNote: { type: 'STRING' },
      summary: { type: 'STRING' },
      key_driver: { type: 'STRING' },
      recommended_action: { type: 'STRING' },
      speak_text: { type: 'STRING' },
    },
    required: ['summary', 'key_driver', 'recommended_action', 'speak_text'],
  };

  const result = await callGeminiStructured<Record<string, unknown>>(prompt, schema, {
    preferGoogleSearch: isCatalogOrForecast,
  });
  const normalizedSummary = coerceAiText(result?.data?.summary);
  if (result?.data && normalizedSummary) {
    const d = result.data;
    const normalizedSpeak = coerceAiText(d.speak_text, normalizedSummary);
    return {
      engine: result.providerUsed || 'gemini',
      modelUsed: result.modelUsed,
      keyUsed: result.keyUsed,
      usedLiveInternet: Boolean(internetSignals || result.usedSearchTool),
      detectedSeason: coerceAiText(d.detectedSeason, internetSignals?.upcomingInternetHolidays[0]?.title || ''),
      weatherNote: coerceAiText(d.weatherNote, internetSignals?.kochiWeatherSummary || ''),
      summary: normalizedSummary,
      key_driver: coerceAiText(d.key_driver, fallback.key_driver),
      recommended_action: coerceAiText(d.recommended_action, fallback.recommended_action),
      speak_text: normalizedSpeak,
    };
  }
  if (language !== 'en') {
    const [sTx, dTx, aTx] = await Promise.all([
      translateWithSarvam(fallback.summary, language, 'en'),
      translateWithSarvam(fallback.key_driver, language, 'en'),
      translateWithSarvam(fallback.recommended_action, language, 'en'),
    ]);
    return {
      ...fallback,
      summary: sTx.translatedText || fallback.summary,
      key_driver: dTx.translatedText || fallback.key_driver,
      recommended_action: aTx.translatedText || fallback.recommended_action,
      speak_text: sTx.translatedText || fallback.speak_text,
    };
  }
  return fallback;
}
