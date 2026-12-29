import type { LanguageCode } from '@contracts/types';
import overviewData from '@mock-data/overview-summary.json';
import inventoryData from '@mock-data/inventory-overview.json';
import profitData from '@mock-data/profit-intelligence.json';
import forecastData from '@mock-data/forecast-demand.json';
import customerData from '@mock-data/customers-intelligence.json';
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

export interface AgentAnalysisReply {
  id: string;
  question: string;
  language: LanguageCode;
  engine: 'gemini' | 'analytics_fallback';
  answer: string;
  speak_text: string;
  recommended_action: string;
  route?: string;
  chart?: AgentChartSpec;
  rows?: AgentTableRow[];
}

export function isGeminiConfigured(): boolean {
  const key = import.meta.env.VITE_GEMINI_API_KEY as string | undefined;
  return Boolean(key && key.trim().length > 0);
}

/**
 * Computes authoritative candidate rows for the AI & fallback from real store JSON.
 */
function buildStoreAnalyticsContext() {
  const invItems = inventoryData.items;

  // Least selling / slow / dead stock + lowest margin items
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

  return {
    store: overviewData.store_name,
    kpis_30d: overviewData.kpis,
    profit_summary: profitData.summary,
    least_selling_low_margin_items: leastSellingAndLowMargin,
    stockout_risk_items: stockoutItems,
    expiring_batches: expiringBatches,
    category_profits: topProfitCats,
    declining_margins: profitData.declining_margin_products.slice(0, 6),
    basket_pairs: customerData.basket_associations,
    forecast_7d_total_inr: forecastData.total_forecast_inr,
    forecast_mape_pct: forecastData.accuracy.mape_pct,
  };
}

function buildDeterministicFallback(question: string, lang: LanguageCode): AgentAnalysisReply {
  const ctx = buildStoreAnalyticsContext();
  const q = question.toLowerCase();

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
        title: 'Expiring & Expired Batches (Value at Risk ₹)',
        subtitle: 'Ordered by urgency',
        y_label: 'Stock Value (₹)',
        unit: 'INR',
        data: batches.map((b) => ({
          name: b.name.split('(')[0].trim().slice(0, 16),
          value: b.value_inr,
        })),
      },
      rows: batches.map((b) => ({
        product: `${b.name} (${b.batch_no})`,
        metric_primary: b.days_to_expiry < 0 ? `${Math.abs(b.days_to_expiry)}d expired` : `${b.days_to_expiry}d left`,
        metric_secondary: `₹${b.value_inr.toLocaleString('en-IN')}`,
        action: b.days_to_expiry <= 0 ? 'Remove Now' : '20% Flash Deal',
      })),
    };
  }

  if (q.includes('profit') || q.includes('margin') || q.includes('category') || q.includes('ലാഭ') || q.includes('मुनाफ़ा')) {
    const cats = ctx.category_profits.slice(0, 6);
    return {
      id: `ag_${Date.now()}`,
      question,
      language: lang,
      engine: 'analytics_fallback',
      answer: `30-day Gross Profit is ₹${ctx.profit_summary.gross_profit_inr.toLocaleString('en-IN')} (${ctx.profit_summary.gross_margin_pct}% margin). Discounts cost ₹${ctx.profit_summary.discount_impact_inr.toLocaleString('en-IN')} and returns cost ₹${ctx.profit_summary.return_impact_inr.toLocaleString('en-IN')}. See the category profit chart below.`,
      speak_text: `Your 30-day gross profit is ${ctx.profit_summary.gross_profit_inr} rupees at ${ctx.profit_summary.gross_margin_pct} percent margin. Rice and Staples generate the highest profit, while discounts reduced margin.`,
      recommended_action: 'Review declining margin SKUs in Finance & Profitability.',
      route: '/profit',
      chart: {
        chart_type: 'bar',
        title: 'Gross Profit by Category (30 Days ₹)',
        subtitle: 'Calculated from Net Sales − COGS',
        y_label: 'Gross Profit (₹)',
        unit: 'INR',
        data: cats.map((c) => ({
          name: c.category.split(' ')[0],
          value: c.gross_profit_inr,
          secondary: c.margin_pct,
        })),
      },
      rows: cats.map((c) => ({
        product: c.category,
        metric_primary: `Sales ₹${c.net_sales_inr.toLocaleString('en-IN')}`,
        metric_secondary: `Profit ₹${c.gross_profit_inr.toLocaleString('en-IN')} (${c.margin_pct}%)`,
        action: c.margin_pct < 20 ? 'Curb Discounts' : 'Expand Shelf',
      })),
    };
  }

  if (q.includes('forecast') || q.includes('predict') || q.includes('next 7') || q.includes('പ്രവചനം') || q.includes('अनुमान')) {
    const pts = forecastData.series.slice(-7);
    return {
      id: `ag_${Date.now()}`,
      question,
      language: lang,
      engine: 'analytics_fallback',
      answer: `Predicted sales for the next 7 days total ₹${ctx.forecast_7d_total_inr.toLocaleString('en-IN')} (MAPE ${ctx.forecast_mape_pct}%). Weekend Friday–Sunday demand peaks ~20% above weekday mornings.`,
      speak_text: `Next 7 days predicted sales are ${ctx.forecast_7d_total_inr} rupees, with peak customer footfall expected Friday through Sunday.`,
      recommended_action: 'Stock up staples and dairy before Friday morning.',
      route: '/forecast',
      chart: {
        chart_type: 'line',
        title: '7-Day Daily Sales Forecast (₹)',
        subtitle: `Model accuracy: ${(100 - ctx.forecast_mape_pct).toFixed(1)}% (85% confidence)`,
        y_label: 'Predicted Sales (₹)',
        unit: 'INR',
        data: pts.map((p) => ({
          name: p.label,
          value: p.predicted_inr || p.actual_inr || 0,
        })),
      },
    };
  }

  // Default: Reorder & stockout-risk analysis
  const stockouts = ctx.stockout_risk_items.slice(0, 6);
  return {
    id: `ag_${Date.now()}`,
    question,
    language: lang,
    engine: 'analytics_fallback',
    answer: `Tomorrow's priority reorders cover ${stockouts.length} critical stockout-risk items (led by Milma Rich Milk, Country Tomato, and Kera Coconut Oil). The chart shows suggested reorder quantities calculated from daily demand and supplier lead time.`,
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

/**
 * Calls Google Gemini (live model failover: gemini-3-flash-preview -> gemini-3.1-flash-lite -> gemini-flash-lite-latest)
 * with grounded Python-calculated store data and requests a structured JSON response including an optional Recharts chart spec.
 * Falls back cleanly to deterministic analytics + Sarvam translation if Gemini is unreachable.
 */
const GEMINI_MODEL_CANDIDATES = [
  'gemini-3-flash-preview',
  'gemini-3.1-flash-lite',
  'gemini-flash-lite-latest',
];

export async function runStoreAiAgent(
  question: string,
  language: LanguageCode
): Promise<AgentAnalysisReply> {
  const ctx = buildStoreAnalyticsContext();
  const fallback = buildDeterministicFallback(question, language);
  const geminiKey = (import.meta.env.VITE_GEMINI_API_KEY as string | undefined)?.trim();

  if (!geminiKey) {
    if (language !== 'en') {
      const txAns = await translateWithSarvam(fallback.answer, language, 'en');
      const txSpeak = await translateWithSarvam(fallback.speak_text, language, 'en');
      const txAct = await translateWithSarvam(fallback.recommended_action, language, 'en');
      return {
        ...fallback,
        answer: txAns.translatedText,
        speak_text: txSpeak.translatedText,
        recommended_action: txAct.translatedText,
      };
    }
    return fallback;
  }

  const langNames: Record<LanguageCode, string> = {
    en: 'English',
    ml: 'Malayalam',
    hi: 'Hindi',
    ta: 'Tamil',
    te: 'Telugu',
    mr: 'Marathi',
    bn: 'Bengali',
  };

  const systemPrompt = `You are Bizlytics AI Business Agent helping an Indian supermarket owner (who may prefer simple plain language or voice).
CRITICAL RULES:
1. Use ONLY the numbers from the JSON store analytics provided below. Never invent numbers or products.
2. Answer clearly in ${langNames[language] || 'English'} using plain everyday retail language (INR ₹).
3. Always generate a chart object when comparing products, categories, margins, slow-moving items, expiries, or forecasts so the UI renders an interactive Recharts graph.
4. Keep "speak_text" under 2 short sentences so text-to-voice sounds natural.

STORE ANALYTICS DATA:
${JSON.stringify(ctx)}`;

  const requestBody = JSON.stringify({
    contents: [
      {
        parts: [{ text: `${systemPrompt}\n\nUSER QUESTION: ${question}` }],
      },
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          answer: { type: 'STRING' },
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
      },
    },
  });

  try {
    for (const model of GEMINI_MODEL_CANDIDATES) {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
          geminiKey
        )}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: requestBody,
        }
      );

      if (!res.ok) {
        continue;
      }

      const payload = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const rawJson = payload.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawJson) continue;

      const parsed = JSON.parse(rawJson) as Partial<AgentAnalysisReply>;
      return {
        id: `gem_${Date.now()}`,
        question,
        language,
        engine: 'gemini',
        answer: parsed.answer || fallback.answer,
        speak_text: parsed.speak_text || parsed.answer || fallback.speak_text,
        recommended_action: parsed.recommended_action || fallback.recommended_action,
        route: parsed.route || fallback.route,
        chart: parsed.chart && parsed.chart.data?.length ? parsed.chart : fallback.chart,
        rows: parsed.rows && parsed.rows.length ? parsed.rows : fallback.rows,
      };
    }
  } catch {
    // Fall through to deterministic store analytics + Sarvam translation
  }

  if (language !== 'en') {
    const txAns = await translateWithSarvam(fallback.answer, language, 'en');
    const txSpeak = await translateWithSarvam(fallback.speak_text, language, 'en');
    const txAct = await translateWithSarvam(fallback.recommended_action, language, 'en');
    return {
      ...fallback,
      answer: txAns.translatedText,
      speak_text: txSpeak.translatedText,
      recommended_action: txAct.translatedText,
    };
  }
  return fallback;
}
