import { http, HttpResponse, delay } from 'msw';
import authLoginJson from '@mock-data/auth-login.json';
import meJson from '@mock-data/me.json';
import consentJson from '@mock-data/consent.json';
import dataDeleteJson from '@mock-data/data-delete.json';
import datasetsUploadJson from '@mock-data/datasets-upload.json';
import datasetsQualityJson from '@mock-data/datasets-quality-report.json';
import datasetsMappingJson from '@mock-data/datasets-column-mapping.json';
import overviewSummaryJson from '@mock-data/overview-summary.json';
import dailyLedgerJson from '@mock-data/daily-ledger-90d.json';
import annualAnalyticsJson from '@mock-data/annual-analytics-365d.json';
import inventoryOverviewJson from '@mock-data/inventory-overview.json';
import forecastDemandJson from '@mock-data/forecast-demand.json';
import customersIntelligenceJson from '@mock-data/customers-intelligence.json';
import profitIntelligenceJson from '@mock-data/profit-intelligence.json';
import advisorRecommendationsJson from '@mock-data/advisor-recommendations.json';
import { buildLiveCustomerIntelligenceResponse } from '@/services/customerIntelligenceEngine';
import type {
  ActionRespondRequest,
  ActionStatus,
  AdvisorAskRequest,
  AdvisorProvider,
  AdvisorRecommendationsResponse,
  MeResponse,
  StructuredRecommendation,
} from '@contracts/types';

const clone = <T,>(obj: T): T => JSON.parse(JSON.stringify(obj)) as T;

const mockState = {
  dataErased: false,
  consentAccepted: true,
  activeDataset: clone(meJson.active_dataset),
  advisor: clone(advisorRecommendationsJson) as AdvisorRecommendationsResponse,
  qualityReports: {} as Record<string, typeof datasetsQualityJson>,
};

const MOCK_PROVIDERS: AdvisorProvider[] = [
  { id: 'gemini', label: 'Google Gemini', default_model: 'gemini-2.0-flash', key_url: 'https://aistudio.google.com/apikey', notes: 'Free tier available. Get a key from Google AI Studio.', server_key_configured: false },
  { id: 'openai', label: 'OpenAI (ChatGPT)', default_model: 'gpt-4o-mini', key_url: 'https://platform.openai.com/api-keys', notes: 'Uses the OpenAI Chat Completions API.', server_key_configured: false },
  { id: 'openrouter', label: 'OpenRouter', default_model: 'openai/gpt-4o-mini', key_url: 'https://openrouter.ai/keys', notes: 'One key for hundreds of models (OpenAI, Claude, Gemini, Llama and more).', server_key_configured: false },
  { id: 'zai', label: 'Z.ai (GLM)', default_model: 'glm-4.5-flash', key_url: 'https://z.ai/manage-apikey/apikey-list', notes: 'Zhipu AI / Z.ai GLM models via OpenAI-compatible endpoint.', server_key_configured: false },
  { id: 'nvidia', label: 'NVIDIA NIM', default_model: 'meta/llama-3.1-8b-instruct', key_url: 'https://build.nvidia.com', notes: 'NVIDIA NIM hosted models (Llama, Nemotron, Mistral and more).', server_key_configured: false },
  { id: 'anthropic', label: 'Anthropic (Claude)', default_model: 'claude-3-5-haiku-latest', key_url: 'https://console.anthropic.com/settings/keys', notes: 'Uses the Anthropic Messages API.', server_key_configured: false },
  { id: 'groq', label: 'Groq', default_model: 'llama-3.1-8b-instant', key_url: 'https://console.groq.com/keys', notes: 'Very fast open-model inference.', server_key_configured: false },
  { id: 'deepseek', label: 'DeepSeek', default_model: 'deepseek-chat', key_url: 'https://platform.deepseek.com/api_keys', notes: 'DeepSeek chat models via OpenAI-compatible API.', server_key_configured: false },
  { id: 'mistral', label: 'Mistral AI', default_model: 'mistral-small-latest', key_url: 'https://console.mistral.ai/api-keys', notes: 'Mistral Small / Large models.', server_key_configured: false },
  { id: 'xai', label: 'xAI (Grok)', default_model: 'grok-3-mini', key_url: 'https://console.x.ai', notes: 'xAI Grok models via OpenAI-compatible API.', server_key_configured: false },
  { id: 'together', label: 'Together AI', default_model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo', key_url: 'https://api.together.ai/settings/api-keys', notes: 'Open-source models hosted by Together AI.', server_key_configured: false },
  { id: 'custom', label: 'Custom (OpenAI-compatible)', default_model: '', key_url: '', notes: 'Your own OpenAI-compatible endpoint (Ollama, LM Studio, LiteLLM, vLLM, a gateway or a proxy).', server_key_configured: false },
];

function nowIST(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, '+05:30');
}

function parseCsvUpload(csvText: string, filename: string) {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;
  const headers = lines[0].split(',').map((h) => h.replace(/^"|"$/g, '').trim());
  const dataLines = lines.slice(1);
  const sampleRows = dataLines.slice(0, 3).map((line) => {
    const vals = line.split(',').map((v) => v.replace(/^"|"$/g, '').trim());
    const row: Record<string, string> = {};
    headers.forEach((h, i) => {
      row[h] = vals[i] ?? '';
    });
    return row;
  });
  const guess = (cands: string[], fb = '') =>
    headers.find((h) => cands.some((c) => h.toLowerCase().includes(c))) || fb;

  const knownTokens = ['bill', 'date', 'time', 'product', 'sku', 'barcode', 'name', 'cat', 'unit', 'qty', 'quantity', 'cost', 'price', 'disc', 'ret', 'stock', 'sup', 'lead', 'batch', 'exp', 'customer'];
  const unsupported = headers
    .filter((h) => !knownTokens.some((tok) => h.toLowerCase().includes(tok)))
    .map((col) => ({
      column_name: col,
      reason: 'Extra POS column preserved safely in raw import; not used in numerical formulas.',
    }));

  const datasetId = `ds_pos_${Date.now()}`;
  const billIdx = headers.indexOf(guess(['bill'], ''));
  const qtyIdx = headers.indexOf(guess(['qty', 'quantity'], ''));
  const priceIdx = headers.indexOf(guess(['selling', 'price'], ''));
  const costIdx = headers.indexOf(guess(['cost'], ''));

  let missingRows = 0;
  let invalidNums = 0;
  let dupRows = 0;
  const seenPairs = new Set<string>();
  dataLines.forEach((line) => {
    const vals = line.split(',').map((v) => v.replace(/^"|"$/g, '').trim());
    if ([billIdx, qtyIdx, priceIdx].some((i) => i >= 0 && !vals[i])) {
      missingRows += 1;
    }
    if ([qtyIdx, priceIdx, costIdx].some((i) => i >= 0 && vals[i] && (Number.isNaN(Number(vals[i])) || Number(vals[i]) < 0))) {
      invalidNums += 1;
    }
    if (billIdx >= 0 && vals[billIdx]) {
      const key = `${vals[billIdx]}::${vals[2] || ''}`;
      if (seenPairs.has(key)) dupRows += 1;
      seenPairs.add(key);
    }
  });

  const score = Math.max(35, 100 - Math.min(55, missingRows * 4 + invalidNums * 5 + dupRows * 2));
  const qStatus = score >= 80 ? ('good' as const) : score >= 60 ? ('warning' as const) : ('poor' as const);
  const rowCount = Math.max(1, dataLines.length);

  mockState.qualityReports[datasetId] = {
    ...clone(datasetsQualityJson),
    dataset_id: datasetId,
    is_synthetic_demo: false,
    overall_score: score,
    status: qStatus,
    summary_message: `Validated ${rowCount} uploaded rows (zero silent drops). Flagged ${missingRows} rows with missing required fields and ${invalidNums} rows with negative/invalid numbers.`,
    row_count: rowCount,
    preserved_records_count: rowCount,
    product_count: Math.max(1, Math.min(90, rowCount)),
    checks: [
      {
        check_id: 'chk_missing',
        label: 'Required Fields (Bill ID, Quantity, Price)',
        status: missingRows === 0 ? 'pass' : 'warn',
        affected_rows: missingRows,
        details: `${missingRows} rows with missing values (preserved safely for review).`,
      },
      {
        check_id: 'chk_numeric',
        label: 'Numeric Range Validation (Cost / Price / Qty)',
        status: invalidNums === 0 ? 'pass' : 'warn',
        affected_rows: invalidNums,
        details: `${invalidNums} rows with negative or non-numeric numbers.`,
      },
      {
        check_id: 'chk_dups',
        label: 'Duplicate Bill + SKU Detection',
        status: dupRows === 0 ? 'pass' : 'warn',
        affected_rows: dupRows,
        details: `${dupRows} duplicate bill/item pairs flagged.`,
      },
    ],
    unsupported_fields: unsupported,
    warnings: score < 80 ? ['Review missing or invalid values before relying on category margins.'] : [],
  };

  return {
    dataset_id: datasetId,
    filename,
    source_type: filename.toLowerCase().endsWith('.xlsx') ? ('xlsx' as const) : ('csv' as const),
    is_synthetic_demo: false,
    row_count: rowCount,
    product_count: Math.max(1, Math.min(90, rowCount)),
    categories_detected: ['Rice, Flour & Staples', 'Milk & Dairy Products', 'Fruits & Vegetables'],
    detected_columns: headers,
    suggested_mapping: {
      bill_id: guess(['bill'], headers[0] || ''),
      sale_datetime: guess(['date', 'time'], headers[1] || ''),
      product_id: guess(['product_id'], ''),
      sku: guess(['sku', 'barcode'], ''),
      product_name: guess(['product_name', 'name'], ''),
      category: guess(['cat'], ''),
      unit: guess(['unit'], ''),
      quantity: guess(['qty', 'quantity'], ''),
      purchase_cost_inr: guess(['cost'], ''),
      unit_selling_price_inr: guess(['selling', 'price'], ''),
      discount_inr: guess(['disc'], ''),
      return_quantity: guess(['ret'], ''),
      current_stock: guess(['stock'], ''),
      supplier: guess(['sup'], ''),
      lead_time_days: guess(['lead'], ''),
      batch_no: guess(['batch'], ''),
      expiry_date: guess(['exp'], ''),
      customer_id: guess(['customer'], ''),
    },
    unsupported_fields: unsupported,
    sample_rows: sampleRows,
    uploaded_at_ist: nowIST(),
  };
}

function buildProductForecast(productId: string, horizon: string) {
  const prod = inventoryOverviewJson.items.find((p) => p.product_id === productId);
  if (!prod) return null;

  const forecastDays = horizon === '30d' ? 30 : 7;
  const baseDemand = Math.max(0.5, prod.avg_daily_demand);
  const series: Array<{
    date: string;
    label: string;
    actual_units: number | null;
    predicted_units: number | null;
    lower_bound_units: number | null;
    upper_bound_units: number | null;
  }> = [];

  for (let d = 14; d >= 1; d--) {
    const dt = new Date('2026-12-29T00:00:00Z');
    dt.setUTCDate(dt.getUTCDate() - d + 1);
    const dow = dt.getUTCDay();
    const mult = dow === 0 || dow === 5 || dow === 6 ? 1.18 : 0.92;
    series.push({
      date: dt.toISOString().slice(0, 10),
      label: dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
      actual_units: Number((baseDemand * mult).toFixed(1)),
      predicted_units: null,
      lower_bound_units: null,
      upper_bound_units: null,
    });
  }

  for (let d = 1; d <= forecastDays; d++) {
    const dt = new Date('2026-12-29T00:00:00Z');
    dt.setUTCDate(dt.getUTCDate() + d);
    const dow = dt.getUTCDay();
    const mult = dow === 0 || dow === 5 || dow === 6 ? 1.18 : 0.94;
    const pred = Number((baseDemand * mult).toFixed(1));
    const spread = 0.14 + d * 0.004;
    series.push({
      date: dt.toISOString().slice(0, 10),
      label: dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
      actual_units: null,
      predicted_units: pred,
      lower_bound_units: Number(Math.max(0, pred * (1 - spread)).toFixed(1)),
      upper_bound_units: Number((pred * (1 + spread)).toFixed(1)),
    });
  }

  return {
    generated_at_ist: nowIST(),
    product_id: prod.product_id,
    name: prod.name,
    category: prod.category,
    unit: prod.unit,
    current_stock: prod.current_stock,
    days_of_cover: prod.days_of_cover,
    reorder_point: prod.reorder_point,
    suggested_purchase_qty: prod.suggested_purchase_qty,
    accuracy: forecastDemandJson.accuracy,
    series,
    top_recommendation: {
      action_id: `rec_prod_${prod.product_id}`,
      title:
        prod.suggested_purchase_qty > 0
          ? `Order ${prod.suggested_purchase_qty} ${prod.unit} of ${prod.name}`
          : `${prod.name} stock cover is healthy (${prod.days_of_cover} days)`,
      category: 'Product Forecast',
      observed: `${prod.name} averages ${prod.avg_daily_demand} ${prod.unit}/day with ${prod.current_stock} ${prod.unit} in stock.`,
      supporting_data: [
        { label: 'Days of Cover', value: `${prod.days_of_cover} days`, source_module: 'Inventory' },
        { label: 'Reorder Point', value: `${prod.reorder_point} ${prod.unit}`, source_module: 'Inventory' },
        { label: 'Supplier Lead Time', value: `${prod.supplier_lead_time_days} days`, source_module: 'Suppliers' },
      ],
      why_it_matters: `Maintains uninterrupted shelf availability across ${prod.supplier_lead_time_days}-day ${prod.supplier_name} lead times.`,
      recommended_action:
        prod.suggested_purchase_qty > 0
          ? `Place PO for ${prod.suggested_purchase_qty} ${prod.unit} (₹${(
              prod.suggested_purchase_qty * prod.purchase_cost_inr
            ).toLocaleString('en-IN')}) with ${prod.supplier_name}.`
          : 'Hold new purchases until current stock approaches the Reorder Point.',
      expected_impact:
        prod.suggested_purchase_qty > 0
          ? `Covers 7-day demand + safety stock (${prod.safety_stock} ${prod.unit}).`
          : 'Prevents overstocking.',
      expected_impact_inr:
        prod.suggested_purchase_qty > 0
          ? Math.round(prod.avg_daily_demand * 7 * (prod.selling_price_inr - prod.purchase_cost_inr))
          : 0,
      route: '/inventory',
      status: 'open' as const,
    },
  };
}

function answerAdvisorQuestion(req: AdvisorAskRequest) {
  const q = req.question.toLowerCase();
  const recs = mockState.advisor.recommendations;
  let picked: StructuredRecommendation = recs[0];
  let answer = '';

  if (q.includes('expir') || q.includes('കാലാവധി') || q.includes('एक्सपायर')) {
    picked = recs[1];
    answer = `14 batches are expiring within 14 days (total value ₹${inventoryOverviewJson.expiry_buckets
      .slice(1)
      .reduce((a, b) => a + b.value_inr, 0)
      .toLocaleString('en-IN')}) and ${inventoryOverviewJson.summary.expired_count} batches have already expired (Milma Rich Milk BAT-MIL-901 and Country Tomato BAT-TOM-402). Quarantine the 2 expired batches immediately and mark down 0–3 day dairy & bakery batches by 20%.`;
  } else if (q.includes('not selling') || q.includes('dead') || q.includes('slow') || q.includes('reduce inventory') || q.includes('cost')) {
    picked = recs[3];
    answer = `${profitIntelligenceJson.slow_moving_capital.length} slow & dead-stock products tie up ₹${profitIntelligenceJson.summary.slow_moving_capital_inr.toLocaleString('en-IN')} in purchase capital, led by Gluten-Free Almond Flour (95 days unsold), Imported Truffle Pretzel Box (104 days), and Copper & Brass Polish Tin (112 days). Pausing reorders and running a 25% checkout clearance shelf frees working capital immediately.`;
  } else if (q.includes('profit') || q.includes('margin') || q.includes('decrease') || q.includes('highest profit') || q.includes('ലാഭം') || q.includes('मुनाफ़ा')) {
    picked = recs[2];
    answer = `30-day Gross Profit is ₹${profitIntelligenceJson.summary.gross_profit_inr.toLocaleString('en-IN')} (${profitIntelligenceJson.summary.gross_margin_pct}% margin on ₹${profitIntelligenceJson.summary.net_sales_inr.toLocaleString('en-IN')} Net Sales). Discounts reduced gross profit by ₹${profitIntelligenceJson.summary.discount_impact_inr.toLocaleString('en-IN')} and returns/spoilage cost ₹${profitIntelligenceJson.summary.return_impact_inr.toLocaleString('en-IN')}. Highest-margin products are Idukki Black Pepper, Fresh Grated Coconut, and Kerala Banana Chips; declining margins show on Imported Red Avocado (-4.2%) and Country Tomato (-3.1%).`;
  } else if (q.includes('basket') || q.includes('together') || q.includes('customer') || q.includes('purchase more')) {
    picked = recs[4];
    answer = `Bread + Milma Rich Milk are bought together in 68% of bread bills (2.4x lift), and Palakkad Matta Rice + Kera Coconut Oil co-occur in 54% of rice bills. Co-locating bread near the dairy chiller and expanding Rice + Coconut Oil weekend displays lifts average bill value above ₹${overviewSummaryJson.kpis.avg_bill_value_inr}.`;
  } else {
    picked = recs[0];
    answer = `Tomorrow's urgent reorders cover ${inventoryOverviewJson.summary.stockout_risk_count} stockout-risk items (led by Milma Rich Milk 500 ml with 0.4 days cover, Country Tomato, and Kera Coconut Oil 1L) plus ${inventoryOverviewJson.summary.low_stock_count} low-stock staples. Total calculated PO budget across low & stockout items is ₹${inventoryOverviewJson.summary.recommended_po_total_inr.toLocaleString('en-IN')}.`;
  }

  const provider = req.provider ? MOCK_PROVIDERS.find((p) => p.id === req.provider) : undefined;
  const isCustom = req.provider === 'custom' && Boolean(req.base_url);

  return {
    query_id: `adv_${Date.now()}`,
    question: req.question,
    language: req.language,
    ai_engine: 'analytics_fallback' as const,
    is_fallback: true,
    ai_provider: isCustom ? 'custom' : provider?.id ?? null,
    ai_model: isCustom ? req.model || null : provider ? req.model || provider.default_model : null,
    fallback_reason: provider || isCustom
      ? 'Mock mode: no external LLM call is made. Start the FastAPI backend with a provider key to get live AI answers.'
      : null,
    answer,
    recommendation: picked,
    suggested_questions: [
      'What should I reorder tomorrow?',
      'Which products are approaching expiry?',
      'Why did my profit decrease?',
      'Which products are not selling?',
      'Which products have the highest profit margins?',
      'How can I reduce inventory costs?',
    ],
    answered_at_ist: nowIST(),
  };
}

const PREFIXES = ['/api/v1', '/v1'];

function makeHandlers(prefix: string) {
  return [
    http.post(`${prefix}/auth/login`, async () => {
      await delay(140);
      return HttpResponse.json(clone(authLoginJson), { status: 200 });
    }),

    http.get(`${prefix}/me`, async () => {
      await delay(100);
      const data = clone(meJson) as MeResponse;
      data.consent = mockState.consentAccepted ? clone(consentJson) : null;
      data.active_dataset = mockState.dataErased ? null : (mockState.activeDataset as MeResponse['active_dataset']);
      return HttpResponse.json(data, { status: 200 });
    }),

    http.post(`${prefix}/consent`, async () => {
      await delay(120);
      mockState.consentAccepted = true;
      return HttpResponse.json({ ...clone(consentJson), recorded_at_ist: nowIST() }, { status: 200 });
    }),

    http.delete(`${prefix}/data`, async () => {
      await delay(180);
      mockState.dataErased = true;
      mockState.activeDataset = null as unknown as typeof mockState.activeDataset;
      return HttpResponse.json({ ...clone(dataDeleteJson), deleted_at_ist: nowIST() }, { status: 200 });
    }),

    http.post(`${prefix}/datasets/upload`, async ({ request }) => {
      await delay(220);
      mockState.dataErased = false;
      const ct = request.headers.get('content-type') || '';
      if (ct.includes('multipart/form-data')) {
        const form = await request.formData();
        const file = form.get('file');
        if (file instanceof File) {
          if (file.name.toLowerCase().endsWith('.csv')) {
            const parsed = parseCsvUpload(await file.text(), file.name);
            if (parsed) {
              mockState.activeDataset = {
                ...clone(meJson.active_dataset),
                dataset_id: parsed.dataset_id,
                filename: parsed.filename,
                source_type: parsed.source_type,
                is_synthetic_demo: false,
                row_count: parsed.row_count,
                product_count: parsed.product_count,
              };
              return HttpResponse.json(parsed, { status: 201 });
            }
          }
          const custom = clone(datasetsUploadJson);
          custom.dataset_id = `ds_xlsx_${Date.now()}`;
          custom.filename = file.name;
          custom.source_type = 'xlsx';
          custom.is_synthetic_demo = false;
          return HttpResponse.json(custom, { status: 201 });
        }
      }
      mockState.activeDataset = clone(meJson.active_dataset);
      return HttpResponse.json(clone(datasetsUploadJson), { status: 201 });
    }),

    http.get(`${prefix}/datasets/:id/quality-report`, async ({ params }) => {
      await delay(120);
      const id = String(params.id);
      if (mockState.qualityReports[id]) {
        return HttpResponse.json(mockState.qualityReports[id], { status: 200 });
      }
      return HttpResponse.json({ ...clone(datasetsQualityJson), dataset_id: id }, { status: 200 });
    }),

    http.post(`${prefix}/datasets/:id/column-mapping`, async ({ params, request }) => {
      await delay(140);
      mockState.dataErased = false;
      const body = (await request.json()) as { mappings?: Record<string, string> };
      return HttpResponse.json(
        {
          ...clone(datasetsMappingJson),
          dataset_id: String(params.id),
          mapped_fields_count: Object.values(body.mappings || {}).filter(Boolean).length || 18,
          updated_at_ist: nowIST(),
        },
        { status: 200 }
      );
    }),

    http.get(`${prefix}/overview/summary`, async ({ request }) => {
      await delay(140);
      if (mockState.dataErased) {
        const empty = clone(overviewSummaryJson);
        empty.daily_revenue_series = [];
        empty.weekly_revenue_series = [];
        empty.top_categories = [];
        empty.best_performing_products = [];
        return HttpResponse.json(empty, { status: 200 });
      }
      const period = (new URL(request.url).searchParams.get('period') || '30d') as '7d' | '30d' | '90d' | '365d';
      const data = clone(overviewSummaryJson);
      data.period = period;

      if (period === '365d') {
        const ann = annualAnalyticsJson.annual_summary;
        data.kpis.period_sales_inr = ann.net_sales_inr;
        data.kpis.gross_profit_inr = ann.gross_profit_inr;
        data.kpis.gross_margin_pct = ann.gross_margin_pct;
        data.kpis.bills_count = ann.total_bills_count;
        data.kpis.avg_bill_value_inr = Math.round(ann.net_sales_inr / Math.max(1, ann.total_bills_count));
        data.kpis.sales_vs_previous_period_pct = ann.yoy_sales_growth_pct;
        data.kpis.profit_vs_previous_period_pct = Number((ann.yoy_sales_growth_pct - 0.3).toFixed(1));
        data.daily_revenue_series = annualAnalyticsJson.monthly_series.map((m) => ({
          date_or_week: m.month_key,
          label: m.month_label,
          net_sales_inr: m.net_sales_inr,
          gross_profit_inr: m.gross_profit_inr,
          bills_count: m.bills_count,
        }));
        return HttpResponse.json(data, { status: 200 });
      }

      const sliceDays = period === '7d' ? 7 : period === '90d' ? 90 : 30;
      const windowRows = dailyLedgerJson.slice(-sliceDays);
      const prevRows = dailyLedgerJson.slice(-(sliceDays * 2), -sliceDays);
      const sum = (arr: typeof dailyLedgerJson, key: 'net_sales_inr' | 'gross_profit_inr' | 'bills_count') =>
        arr.reduce((a, b) => a + b[key], 0);

      const sales = sum(windowRows, 'net_sales_inr');
      const profit = sum(windowRows, 'gross_profit_inr');
      const bills = sum(windowRows, 'bills_count');
      data.kpis.period_sales_inr = sales;
      data.kpis.gross_profit_inr = profit;
      data.kpis.gross_margin_pct = Number(((profit / Math.max(1, sales)) * 100).toFixed(1));
      data.kpis.bills_count = bills;
      data.kpis.avg_bill_value_inr = Math.round(sales / Math.max(1, bills));
      if (prevRows.length > 0) {
        const prevSales = sum(prevRows, 'net_sales_inr');
        const prevProfit = sum(prevRows, 'gross_profit_inr');
        data.kpis.sales_vs_previous_period_pct = Number((((sales - prevSales) / Math.max(1, prevSales)) * 100).toFixed(1));
        data.kpis.profit_vs_previous_period_pct = Number((((profit - prevProfit) / Math.max(1, prevProfit)) * 100).toFixed(1));
      }
      data.daily_revenue_series = windowRows.map((d) => ({
        date_or_week: d.date,
        label: d.label,
        net_sales_inr: d.net_sales_inr,
        gross_profit_inr: d.gross_profit_inr,
        bills_count: d.bills_count,
      }));
      return HttpResponse.json(data, { status: 200 });
    }),

    http.get(`${prefix}/inventory/overview`, async ({ request }) => {
      await delay(140);
      if (mockState.dataErased) {
        const empty = clone(inventoryOverviewJson);
        empty.items = [];
        empty.expiring_batches = [];
        return HttpResponse.json(empty, { status: 200 });
      }
      const url = new URL(request.url);
      const filter = url.searchParams.get('filter') || 'all';
      const category = url.searchParams.get('category') || 'all';
      const search = (url.searchParams.get('search') || '').trim().toLowerCase();

      const data = clone(inventoryOverviewJson);
      const expiringIds = new Set(data.expiring_batches.filter((b) => b.status === 'expiring_soon').map((b) => b.product_id));
      const expiredIds = new Set(data.expiring_batches.filter((b) => b.status === 'expired').map((b) => b.product_id));

      data.items = data.items.filter((item) => {
        const catOk = category === 'all' || item.category === category;
        const searchOk =
          !search ||
          item.name.toLowerCase().includes(search) ||
          item.sku.toLowerCase().includes(search) ||
          item.supplier_name.toLowerCase().includes(search);
        let filterOk = true;
        if (filter === 'low_stock') filterOk = item.status === 'low_stock' || item.status === 'stockout_risk';
        else if (filter === 'stockout_risk') filterOk = item.status === 'stockout_risk';
        else if (filter === 'expiring') filterOk = expiringIds.has(item.product_id);
        else if (filter === 'expired') filterOk = expiredIds.has(item.product_id);
        else if (filter === 'slow_moving') filterOk = item.status === 'slow_moving' || item.status === 'dead_stock';
        else if (filter === 'dead_stock') filterOk = item.status === 'dead_stock';
        return catOk && searchOk && filterOk;
      });
      return HttpResponse.json(data, { status: 200 });
    }),

    http.get(`${prefix}/forecast/demand`, async ({ request }) => {
      await delay(140);
      if (mockState.dataErased) {
        const empty = clone(forecastDemandJson);
        empty.series = [];
        empty.category_forecasts = [];
        return HttpResponse.json(empty, { status: 200 });
      }
      const url = new URL(request.url);
      const horizon = (url.searchParams.get('horizon') || '7d') as '7d' | '30d';
      const category = url.searchParams.get('category') || 'all';
      const raw = clone(forecastDemandJson);
      const selectedSeries = horizon === '30d' ? raw.series_30d : raw.series;
      const catFactor =
        category === 'all'
          ? 1
          : (raw.category_forecasts.find((c) => c.category === category)?.historical_avg_daily_inr || 15000) / 150000;

      const scaledSeries = selectedSeries.map((pt) => ({
        ...pt,
        actual_inr: pt.actual_inr !== null ? Math.round(pt.actual_inr * catFactor) : null,
        predicted_inr: pt.predicted_inr !== null ? Math.round(pt.predicted_inr * catFactor) : null,
        lower_bound_inr: pt.lower_bound_inr !== null ? Math.round(pt.lower_bound_inr * catFactor) : null,
        upper_bound_inr: pt.upper_bound_inr !== null ? Math.round(pt.upper_bound_inr * catFactor) : null,
      }));
      const totalPred = scaledSeries
        .filter((s) => s.predicted_inr !== null)
        .reduce((a, b) => a + (b.predicted_inr || 0), 0);

      return HttpResponse.json(
        {
          generated_at_ist: raw.generated_at_ist,
          horizon,
          category,
          currency: raw.currency,
          data_quality: raw.data_quality,
          total_forecast_inr: totalPred,
          accuracy: raw.accuracy,
          series: scaledSeries,
          category_forecasts: raw.category_forecasts,
          weekday_pattern: raw.weekday_pattern,
          product_options: raw.product_options,
          top_recommendation: raw.top_recommendation,
        },
        { status: 200 }
      );
    }),

    http.get(`${prefix}/forecast/product/:productId`, async ({ params, request }) => {
      await delay(120);
      const horizon = new URL(request.url).searchParams.get('horizon') || '7d';
      const res = buildProductForecast(String(params.productId), horizon);
      if (!res) {
        return HttpResponse.json(
          { error: { code: 'NOT_FOUND', message: 'Product not found', request_id: 'req_404', timestamp_ist: nowIST() } },
          { status: 404 }
        );
      }
      return HttpResponse.json(res, { status: 200 });
    }),

    http.get(`${prefix}/customers/intelligence`, async () => {
      await delay(140);
      if (mockState.dataErased) {
        const empty = clone(customersIntelligenceJson);
        empty.segments = [];
        empty.high_value_customers = [];
        empty.basket_associations = [];
        return HttpResponse.json(empty, { status: 200 });
      }
      return HttpResponse.json(buildLiveCustomerIntelligenceResponse(), { status: 200 });
    }),

    http.get(`${prefix}/profit/intelligence`, async ({ request }) => {
      await delay(140);
      if (mockState.dataErased) {
        const empty = clone(profitIntelligenceJson);
        empty.category_profits = [];
        empty.top_profit_products = [];
        return HttpResponse.json(empty, { status: 200 });
      }
      const period = (new URL(request.url).searchParams.get('period') || '30d') as '7d' | '30d' | '90d' | '365d';
      const mult = period === '7d' ? 0.24 : period === '90d' ? 2.95 : period === '365d' ? 12.03 : 1;
      const data = clone(profitIntelligenceJson);
      data.period = period;
      data.summary.net_sales_inr = Math.round(data.summary.net_sales_inr * mult);
      data.summary.cogs_inr = Math.round(data.summary.cogs_inr * mult);
      data.summary.gross_profit_inr = data.summary.net_sales_inr - data.summary.cogs_inr;
      data.summary.discount_impact_inr = Math.round(data.summary.discount_impact_inr * mult);
      data.summary.return_impact_inr = Math.round(data.summary.return_impact_inr * mult);
      return HttpResponse.json(data, { status: 200 });
    }),

    http.get(`${prefix}/advisor/providers`, async () => {
      await delay(80);
      return HttpResponse.json({ providers: clone(MOCK_PROVIDERS) }, { status: 200 });
    }),

    http.get(`${prefix}/advisor/recommendations`, async () => {
      await delay(130);
      if (mockState.dataErased) {
        const empty = clone(mockState.advisor);
        empty.recommendations = [];
        return HttpResponse.json(empty, { status: 200 });
      }
      return HttpResponse.json(clone(mockState.advisor), { status: 200 });
    }),

    http.post(`${prefix}/advisor/ask`, async ({ request }) => {
      await delay(220);
      const body = (await request.json()) as AdvisorAskRequest;
      return HttpResponse.json(answerAdvisorQuestion(body), { status: 200 });
    }),

    http.post(`${prefix}/advisor/actions/:id/respond`, async ({ params, request }) => {
      await delay(150);
      const actionId = String(params.id);
      const body = (await request.json()) as ActionRespondRequest;
      const statusMap: Record<ActionRespondRequest['decision'], ActionStatus> = {
        accept: 'accepted',
        modify: 'modified',
        dismiss: 'dismissed',
      };
      const nextStatus = statusMap[body.decision];
      let title = 'Supermarket Recommendation';
      let expectedImpact: number | null = null;

      mockState.advisor.recommendations = mockState.advisor.recommendations.map((rec) => {
        if (rec.action_id === actionId) {
          title = rec.title;
          expectedImpact = rec.expected_impact_inr;
          return { ...rec, status: nextStatus };
        }
        return rec;
      });

      const decisionRecord = {
        decision_id: `dec_${Date.now()}`,
        action_id: actionId,
        title,
        decision: body.decision,
        status: nextStatus,
        note: body.note || null,
        recorded_at_ist: nowIST(),
        expected_impact_inr: expectedImpact,
      };
      mockState.advisor.decision_log.unshift(decisionRecord);
      return HttpResponse.json(decisionRecord, { status: 200 });
    }),
  ];
}

export const handlers = PREFIXES.flatMap((p) => makeHandlers(p));
