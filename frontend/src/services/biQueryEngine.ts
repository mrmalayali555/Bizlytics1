import type {
  AnalyticalQueryPlan,
  BiQueryResult,
  ChartUnit,
  ConversationContextState,
  DataBackedRecommendation,
  DateRangeFilter,
  DynamicChartSpec,
  DynamicChartType,
  MetricField,
  StoredDataset,
  VerifiedMetricFact,
} from '@/types/bi';
import {
  buildHistogramBins,
  CHART_PALETTE,
  detectRequestedChartType,
  formatChartValue,
  userAskedForChart,
} from './chartEngine';
import { getWeekdayFromIso } from './datasetIntelligence';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function fmtInr(v: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Math.round(v));
}

function fmtPct(v: number): string {
  return `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`;
}

function addDaysIso(iso: string, delta: number): string {
  const dt = new Date(`${iso}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

function toValidIsoDate(year: number, month: number, day: number): string | null {
  if (year < 2000 || year > 2099 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) return null;
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

const MONTH_TOKEN_MAP: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

function resolveYearlessIso(month: number, day: number, bounds: { min: string; max: string } | null, preferredYear?: number): string | null {
  if (preferredYear) {
    return toValidIsoDate(preferredYear, month, day);
  }
  const maxYear = bounds ? Number(bounds.max.slice(0, 4)) : 2026;
  const minYear = bounds ? Number(bounds.min.slice(0, 4)) : 2024;
  for (let yr = maxYear; yr >= minYear; yr--) {
    const iso = toValidIsoDate(yr, month, day);
    if (iso && (!bounds || (iso >= bounds.min && iso <= bounds.max))) {
      return iso;
    }
  }
  return toValidIsoDate(maxYear, month, day);
}

function extractFlexibleDates(
  question: string,
  bounds: { min: string; max: string } | null = null
): string[] {
  const found: Array<{ index: number; iso: string }> = [];
  const yrHintMatch = question.match(/\b(202[0-9])\b/);
  const hintYear = yrHintMatch ? Number(yrHintMatch[1]) : undefined;

  // 1) Numeric dates: 4-digit year first (D-M-YYYY then YYYY-M-D), then 2-digit year (D-M-YY)
  const numericRe =
    /\b(\d{1,2})[-\/.](\d{1,2})[-\/.]((?:19|20)\d{2})\b|\b((?:19|20)\d{2})[-\/.](\d{1,2})[-\/.](\d{1,2})(?![-\/.]\d{1,2}[-\/.](?:19|20)\d{2})\b|\b(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2})\b/g;
  for (const m of question.matchAll(numericRe)) {
    const idx = m.index ?? 0;
    let iso: string | null = null;
    if (m[1] && m[2] && m[3]) {
      const a = Number(m[1]);
      const b = Number(m[2]);
      const y = Number(m[3]);
      iso = b > 12 && a <= 12 ? toValidIsoDate(y, a, b) : toValidIsoDate(y, b, a);
    } else if (m[4] && m[5] && m[6]) {
      iso = toValidIsoDate(Number(m[4]), Number(m[5]), Number(m[6]));
    } else if (m[7] && m[8] && m[9]) {
      const a = Number(m[7]);
      const b = Number(m[8]);
      const yy = Number(m[9]);
      const y = yy <= 49 ? 2000 + yy : 1900 + yy;
      iso = b > 12 && a <= 12 ? toValidIsoDate(y, a, b) : toValidIsoDate(y, b, a);
    }
    if (iso) found.push({ index: idx, iso });
  }

  // 2) Text dates WITH year: "22 Jan 2026" or "Jan 22, 2026"
  const textDayFirstRe =
    /\b(\d{1,2})(?:st|nd|rd|th)?[\s,/-]+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:[\s,/-]+((?:19|20)\d{2}|'?\d{2}))?\b/gi;
  for (const m of question.matchAll(textDayFirstRe)) {
    const mm = MONTH_TOKEN_MAP[m[2]!.toLowerCase()];
    const rawY = m[3]?.replace(/^'/, '');
    const yyyy = rawY ? (rawY.length === 2 ? 2000 + Number(rawY) : Number(rawY)) : undefined;
    const iso = mm ? resolveYearlessIso(mm, Number(m[1]), bounds, yyyy ?? hintYear) : null;
    if (iso) found.push({ index: m.index ?? 0, iso });
  }
  const textMonthFirstRe =
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)[\s./-]+(\d{1,2})(?:st|nd|rd|th)?(?:[\s,/-]+((?:19|20)\d{2}|'?\d{2}))?\b/gi;
  for (const m of question.matchAll(textMonthFirstRe)) {
    const mm = MONTH_TOKEN_MAP[m[1]!.toLowerCase()];
    const rawY = m[3]?.replace(/^'/, '');
    const yyyy = rawY ? (rawY.length === 2 ? 2000 + Number(rawY) : Number(rawY)) : undefined;
    const iso = mm ? resolveYearlessIso(mm, Number(m[2]), bounds, yyyy ?? hintYear) : null;
    if (iso) found.push({ index: m.index ?? 0, iso });
  }

  // 3) Yearless numeric day/month ("from 22-01 to 26-02", "1/1 to 3/2") when no full date matched and context is temporal
  if (found.length === 0 && /\b(from|to|between|on|since|until|till|graph|chart|plot|sales|revenue|date)\b/i.test(question)) {
    const shortNumRe = /\b(\d{1,2})[\/-](\d{1,2})\b(?!\s*(?:%|kg|g|ml|l|pcs|units?|days?|months?|years?)\b)/gi;
    for (const m of question.matchAll(shortNumRe)) {
      const a = Number(m[1]);
      const b = Number(m[2]);
      const iso =
        b > 12 && a <= 12
          ? resolveYearlessIso(a, b, bounds, hintYear)
          : b <= 12 && a <= 31
          ? resolveYearlessIso(b, a, bounds, hintYear)
          : null;
      if (iso) found.push({ index: m.index ?? 0, iso });
    }
  }

  found.sort((a, b) => a.index - b.index);
  const deduped: string[] = [];
  for (const item of found) {
    if (!deduped.includes(item.iso)) deduped.push(item.iso);
  }
  return deduped;
}

function extractMonthYearTokens(question: string): Array<{ start: string; end: string; label: string }> {
  const re =
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)[\s,/-]+((?:19|20)\d{2})\b/gi;
  const out: Array<{ start: string; end: string; label: string }> = [];
  for (const m of question.matchAll(re)) {
    const mm = MONTH_TOKEN_MAP[m[1]!.toLowerCase()];
    const yyyy = Number(m[2]);
    if (!mm || !yyyy) continue;
    const lastDay = new Date(Date.UTC(yyyy, mm, 0)).getUTCDate();
    out.push({
      start: `${yyyy}-${pad2(mm)}-01`,
      end: `${yyyy}-${pad2(mm)}-${pad2(lastDay)}`,
      label: `${MONTH_NAMES[mm - 1]} ${yyyy}`,
    });
  }
  return out;
}

const WEEKDAY_MATCHERS: Array<{ day: string; re: RegExp }> = [
  { day: 'Sunday', re: /\b(?:sundays?|sun)\b/i },
  { day: 'Monday', re: /\b(?:mondays?|mon)\b/i },
  { day: 'Tuesday', re: /\b(?:tuesdays?|tues|tue)\b/i },
  { day: 'Wednesday', re: /\b(?:wednesdays?|wed)\b/i },
  { day: 'Thursday', re: /\b(?:thursdays?|thurs|thur|thu)\b/i },
  { day: 'Friday', re: /\b(?:fridays?|fri)\b/i },
  { day: 'Saturday', re: /\b(?:saturdays?|sat)\b/i },
];

function extractMentionedWeekdays(question: string): string[] {
  const hits: Array<{ idx: number; day: string }> = [];
  for (const { day, re } of WEEKDAY_MATCHERS) {
    const match = question.match(re);
    if (match && match.index !== undefined) {
      hits.push({ idx: match.index, day });
    }
  }
  hits.sort((a, b) => a.idx - b.idx);
  return hits.map((h) => h.day);
}

function metricUnit(metric: MetricField): ChartUnit {
  if (metric === 'revenue' || metric === 'profit' || metric === 'avg_order_value') return 'INR';
  if (metric === 'margin_pct') return 'pct';
  if (metric === 'orders') return 'orders';
  return 'units';
}

function metricLabel(metric: MetricField): string {
  const map: Record<MetricField, string> = {
    revenue: 'Revenue',
    profit: 'Gross Profit',
    orders: 'Orders / Bills',
    quantity: 'Quantity Sold',
    margin_pct: 'Profit Margin %',
    avg_order_value: 'Avg Order Value',
  };
  return map[metric];
}

// ---------------------------------------------------------------------------
// Uniform Daily & Product Extractors (works identically for DB & Uploads)
// ---------------------------------------------------------------------------

interface DailyBucket {
  date: string;
  weekday: string;
  revenue: number;
  cost: number;
  profit: number;
  discount: number;
  returns: number;
  orders: number;
  quantity: number;
  hasProfit: boolean;
  hasQuantity: boolean;
}

interface ProductBucket {
  name: string;
  product_id: string;
  category: string;
  revenue: number;
  cost: number;
  profit: number;
  quantity: number;
  orders: number;
  discount: number;
  returns: number;
  margin_pct: number;
  margin_change_pct: number;
  stock: number | null;
  days_of_cover: number | null;
  days_since_last_sale: number | null;
  hasProfit: boolean;
}

function getDailyBuckets(ds: StoredDataset, categories?: string[], products?: string[]): DailyBucket[] {
  const catSet = categories?.length ? new Set(categories.map((c) => c.toLowerCase())) : null;
  const prodSet = products?.length ? new Set(products.map((p) => p.toLowerCase())) : null;

  // Use aggregated dailySeries on Application DB when no transaction-level product/category rows exist
  const hasRowLevelSkuDates = ds.rows.some((r) => Boolean(r.date && (r.product || r.category)));
  if (ds.dailySeries && ds.dailySeries.length > 0 && ((!catSet && !prodSet) || !hasRowLevelSkuDates)) {
    return ds.dailySeries.map((d) => ({
      date: d.date,
      weekday: d.weekday || getWeekdayFromIso(d.date) || '',
      revenue: d.revenue,
      cost: d.cost,
      profit: d.profit,
      discount: d.discount,
      returns: d.returns,
      orders: d.orders,
      quantity: 0,
      hasProfit: true,
      hasQuantity: false,
    }));
  }

  const byDate = new Map<string, DailyBucket>();
  const orderSets = new Map<string, Set<string>>();

  for (const r of ds.rows) {
    if (!r.date) continue;
    if (catSet && (!r.category || !Array.from(catSet).some((c) => r.category!.toLowerCase().includes(c)))) {
      continue;
    }
    if (prodSet && (!r.product || !Array.from(prodSet).some((p) => r.product!.toLowerCase().includes(p)))) {
      continue;
    }
    const cur = byDate.get(r.date) || {
      date: r.date,
      weekday: r.weekday || getWeekdayFromIso(r.date) || '',
      revenue: 0,
      cost: 0,
      profit: 0,
      discount: 0,
      returns: 0,
      orders: 0,
      quantity: 0,
      hasProfit: false,
      hasQuantity: false,
    };
    if (r.revenue !== null) cur.revenue += r.revenue;
    if (r.cost !== null) cur.cost += r.cost;
    if (r.profit !== null) {
      cur.profit += r.profit;
      cur.hasProfit = true;
    }
    if (r.discount !== null) cur.discount += r.discount;
    if (r.returns !== null) cur.returns += r.returns;
    if (r.quantity !== null) {
      cur.quantity += r.quantity;
      cur.hasQuantity = true;
    }
    if (r.order_id) {
      const s = orderSets.get(r.date) || new Set<string>();
      s.add(r.order_id);
      orderSets.set(r.date, s);
      cur.orders = s.size;
    } else {
      cur.orders += 1;
    }
    byDate.set(r.date, cur);
  }

  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

function getProductBuckets(
  ds: StoredDataset,
  range?: DateRangeFilter,
  categories?: string[]
): ProductBucket[] {
  const catSet = categories?.length ? new Set(categories.map((c) => c.toLowerCase())) : null;

  // Application Database has authoritative 90-SKU product catalog (use catalog whenever rows lack per-day SKU history)
  const hasRowLevelSkuDates = ds.rows.some((r) => Boolean(r.date && r.product));
  if (ds.sourceKind === 'database' && ds.productCatalog && ds.productCatalog.length > 0 && (!range || !hasRowLevelSkuDates)) {
    return ds.productCatalog
      .filter((p) => !catSet || Array.from(catSet).some((c) => p.category.toLowerCase().includes(c)))
      .map((p) => {
        const rev = p.net_sales_30d || 0;
        const prof = p.gross_profit_30d || 0;
        const margin = p.margin_pct !== undefined ? p.margin_pct : rev > 0 ? Number(((prof / rev) * 100).toFixed(1)) : 0;
        return {
          name: p.name,
          product_id: p.product_id,
          category: p.category,
          revenue: rev,
          cost: rev - prof,
          profit: prof,
          quantity: p.units_sold_30d || 0,
          orders: Math.max(1, Math.round((p.units_sold_30d || 0) / 1.4)),
          discount: p.discount_given_30d || 0,
          returns: p.return_loss_30d || 0,
          margin_pct: margin,
          margin_change_pct: p.margin_change_pct || 0,
          stock: p.current_stock,
          days_of_cover: p.days_of_cover,
          days_since_last_sale: p.days_since_last_sale,
          hasProfit: true,
        };
      });
  }

  // Transaction-level aggregation (uploaded datasets OR filtered DB)
  const map = new Map<string, ProductBucket>();
  const ordersByProd = new Map<string, Set<string>>();

  for (const r of ds.rows) {
    const key = r.product || r.product_id;
    if (!key) continue;
    if (range && r.date && (r.date < range.start || r.date > range.end)) continue;
    if (catSet && (!r.category || !Array.from(catSet).some((c) => r.category!.toLowerCase().includes(c)))) {
      continue;
    }

    const cur = map.get(key) || {
      name: r.product || key,
      product_id: r.product_id || key,
      category: r.category || 'Uncategorized',
      revenue: 0,
      cost: 0,
      profit: 0,
      quantity: 0,
      orders: 0,
      discount: 0,
      returns: 0,
      margin_pct: 0,
      margin_change_pct: 0,
      stock: r.stock,
      days_of_cover: null,
      days_since_last_sale: null,
      hasProfit: false,
    };

    if (r.revenue !== null) cur.revenue += r.revenue;
    if (r.cost !== null) cur.cost += r.cost;
    if (r.profit !== null) {
      cur.profit += r.profit;
      cur.hasProfit = true;
    }
    if (r.quantity !== null) cur.quantity += r.quantity;
    if (r.discount !== null) cur.discount += r.discount;
    if (r.returns !== null) cur.returns += r.returns;
    if (r.stock !== null) cur.stock = r.stock;
    if (r.order_id) {
      const s = ordersByProd.get(key) || new Set<string>();
      s.add(r.order_id);
      ordersByProd.set(key, s);
      cur.orders = s.size;
    } else {
      cur.orders += 1;
    }
    map.set(key, cur);
  }

  return Array.from(map.values()).map((p) => {
    const margin = p.hasProfit && p.revenue > 0 ? Number(((p.profit / p.revenue) * 100).toFixed(1)) : 0;
    return { ...p, margin_pct: margin };
  });
}

function getDatasetDateBounds(ds: StoredDataset): { min: string; max: string } | null {
  const daily = getDailyBuckets(ds);
  if (daily.length === 0) return null;
  return { min: daily[0].date, max: daily[daily.length - 1].date };
}

function sumBucketField(buckets: DailyBucket[], metric: MetricField): number {
  if (buckets.length === 0) return 0;
  if (metric === 'revenue') return buckets.reduce((s, b) => s + b.revenue, 0);
  if (metric === 'profit') return buckets.reduce((s, b) => s + b.profit, 0);
  if (metric === 'orders') return buckets.reduce((s, b) => s + b.orders, 0);
  if (metric === 'quantity') return buckets.reduce((s, b) => s + b.quantity, 0);
  if (metric === 'margin_pct') {
    const rev = buckets.reduce((s, b) => s + b.revenue, 0);
    const prof = buckets.reduce((s, b) => s + b.profit, 0);
    return rev > 0 ? Number(((prof / rev) * 100).toFixed(1)) : 0;
  }
  if (metric === 'avg_order_value') {
    const rev = buckets.reduce((s, b) => s + b.revenue, 0);
    const ord = buckets.reduce((s, b) => s + b.orders, 0);
    return ord > 0 ? Math.round(rev / ord) : 0;
  }
  return 0;
}

function getProductMetricValue(p: ProductBucket, metric: MetricField): number {
  if (metric === 'revenue') return p.revenue;
  if (metric === 'profit') return p.profit;
  if (metric === 'quantity') return p.quantity;
  if (metric === 'orders') return p.orders;
  if (metric === 'margin_pct') return p.margin_pct;
  return p.orders > 0 ? p.revenue / p.orders : 0;
}

function matchProducts(allProducts: ProductBucket[], queryNames: string[]): ProductBucket[] {
  const matched: ProductBucket[] = [];
  const used = new Set<string>();
  for (const qn of queryNames) {
    const lower = qn.toLowerCase().trim();
    if (!lower) continue;
    // Exact match first, then substring
    const exact = allProducts.find((p) => p.name.toLowerCase() === lower || p.product_id.toLowerCase() === lower);
    if (exact && !used.has(exact.product_id)) {
      matched.push(exact);
      used.add(exact.product_id);
      continue;
    }
    const tokens = lower.split(/\s+/).filter((t) => t.length >= 2);
    let best: { p: ProductBucket; score: number } | null = null;
    for (const p of allProducts) {
      if (used.has(p.product_id)) continue;
      const hay = `${p.name} ${p.product_id}`.toLowerCase();
      if (hay.includes(lower)) {
        best = { p, score: 100 };
        break;
      }
      const hits = tokens.filter((t) => hay.includes(t)).length;
      if (hits > 0 && (!best || hits > best.score)) {
        best = { p, score: hits };
      }
    }
    if (best) {
      matched.push(best.p);
      used.add(best.p.product_id);
    }
  }
  return matched;
}

// ---------------------------------------------------------------------------
// Natural-Language Intent & Follow-Up Context Parser
// ---------------------------------------------------------------------------

export function parseNaturalLanguageQuery(
  question: string,
  ds: StoredDataset,
  context?: ConversationContextState
): AnalyticalQueryPlan {
  // Normalize common shorthand ("b/w", "bw", "betw") so year/date comparisons parse reliably
  const normalizedQ = question
    .replace(/\bb\s*\/\s*w\b/gi, 'between')
    .replace(/\bb\.w\.?\b/gi, 'between')
    .replace(/\b(bw|betw)\b/gi, 'between')
    .trim();
  const q = normalizedQ.toLowerCase();
  const explicitChart = detectRequestedChartType(normalizedQ);
  const wantsChart = userAskedForChart(normalizedQ);

  // Metric detection
  let metric: MetricField = 'revenue';
  let secondaryMetric: MetricField | undefined;
  if (/\b(revenue and profit|profit and revenue|sales and profit|profit vs revenue|revenue vs profit)\b/.test(q)) {
    metric = 'revenue';
    secondaryMetric = 'profit';
  } else if (/\b(margin|profitability)\b/.test(q) && !q.includes('low sales') && !q.includes('high profit')) {
    metric = 'margin_pct';
  } else if (/\b(profit|earning)\b/.test(q)) {
    metric = 'profit';
  } else if (/\b(order|orders|bill|bills|transaction|footfall)\b/.test(q) && !q.includes('revenue')) {
    metric = 'orders';
  } else if (/\b(quantity|units sold|volume|qty|best-selling|best selling|most sold)\b/.test(q)) {
    metric = 'quantity';
  } else if (/\b(average bill|avg bill|aov|average order)\b/.test(q)) {
    metric = 'avg_order_value';
  }

  // Follow-up detection ("what about previous week?", "same for last month?", "and profit?", "show as line chart", "make a graph")
  const isFollowUpPrevWeek = /\b(previous week|week before|last week|prior week)\b/.test(q) &&
    /\b(what about|how about|same|compare|and |then |earlier)\b/.test(q);
  const isChartOnlyFollowUp =
    wantsChart &&
    q.split(/\s+/).length <= 8 &&
    (Boolean(explicitChart) || /\b(graph|chart|plot|visual|visualize|visualise)\b/.test(q)) &&
    !/\b(20\d{2}|yesterday|today|month|week|product|category|customer|stock|inventory|weekday|weekend|anomaly|profit|margin|top\s+\d+|highest|busiest|average)\b/.test(q);
  const isSecondHighestFollowUp = /\b(second[- ]highest|2nd highest|runner[- ]up|next highest)\b/.test(q);
  const isMetricOnlyFollowUp = /^(and |what about |now show |show )(profit|revenue|margin|orders|quantity)\??$/.test(q);

  if (context?.lastPlan && isChartOnlyFollowUp) {
    return {
      ...context.lastPlan,
      requestedChartType: explicitChart ?? context.lastChartType ?? undefined,
      wantsChart: true,
    };
  }

  if (context?.lastPlan && isMetricOnlyFollowUp) {
    return { ...context.lastPlan, metric, wantsChart: context.lastPlan.wantsChart };
  }

  if (context?.lastPlan && isFollowUpPrevWeek && (context.lastWeekdays?.length || context.lastDateRange)) {
    return {
      ...context.lastPlan,
      shiftPreviousWeek: true,
      primaryRange: context.lastDateRange
        ? {
            start: addDaysIso(context.lastDateRange.start, -7),
            end: addDaysIso(context.lastDateRange.end, -7),
            label: 'Previous Week',
          }
        : undefined,
      comparisonRange: context.lastComparisonRange
        ? {
            start: addDaysIso(context.lastComparisonRange.start, -7),
            end: addDaysIso(context.lastComparisonRange.end, -7),
            label: 'Previous Week Comparison',
          }
        : undefined,
      weekdays: context.lastWeekdays,
      requestedChartType: explicitChart ?? context.lastChartType ?? undefined,
      wantsChart: wantsChart || Boolean(context.lastPlan.wantsChart),
    };
  }

  if (context?.lastPlan && isSecondHighestFollowUp) {
    const prods = getProductBuckets(ds).sort(
      (a, b) => getProductMetricValue(b, context.lastMetric || 'revenue') - getProductMetricValue(a, context.lastMetric || 'revenue')
    );
    if (prods.length >= 2) {
      const firstName = context.lastProducts?.[0] || prods[0].name;
      return {
        operation: 'product_compare',
        metric: context.lastMetric || metric,
        products: [firstName, prods[1].name],
        requestedChartType: explicitChart || 'grouped_bar',
        wantsChart: true,
      };
    }
  }

  // Extract explicit dates in ISO, Indian DD-MM-YYYY/YY, dot/slash, or text (with or without year)
  const dsBounds = getDatasetDateBounds(ds);
  const maxIso = dsBounds?.max || '2026-12-29';
  const explicitDates = extractFlexibleDates(normalizedQ, dsBounds);
  const mentionedWeekdays = extractMentionedWeekdays(q);
  // Check safe 3-letter weekday abbreviations only when no full weekday matched
  if (mentionedWeekdays.length === 0) {
    const abbrevWeekdays: Array<[RegExp, string]> = [
      [/\b(on|for|every|each)\s+mon\b/i, 'Monday'],
      [/\b(on|for|every|each)\s+tue(?:s)?\b/i, 'Tuesday'],
      [/\b(on|for|every|each)\s+wed\b/i, 'Wednesday'],
      [/\b(on|for|every|each)\s+thu(?:rs)?\b/i, 'Thursday'],
      [/\b(on|for|every|each)\s+fri\b/i, 'Friday'],
      [/\b(on|for|every|each)\s+sat\b/i, 'Saturday'],
      [/\b(on|for|every|each)\s+sun\b/i, 'Sunday'],
    ];
    for (const [re, name] of abbrevWeekdays) {
      if (re.test(q) && !mentionedWeekdays.includes(name)) mentionedWeekdays.push(name);
    }
  }
  const isComparePrompt = /\b(vs|versus|compare|difference between|compared to|between)\b/.test(q);
  const isRangePrompt = /\b(from|to|between|range|graph|chart|plot|trend|series|over)\b/.test(q);

  if (explicitDates.length >= 4 && isComparePrompt) {
    const r1 = [explicitDates[0]!, explicitDates[1]!].sort();
    const r2 = [explicitDates[2]!, explicitDates[3]!].sort();
    return {
      operation: 'sales_comparison',
      metric,
      secondaryMetric,
      primaryRange: { start: r1[0]!, end: r1[1]!, label: `${r1[0]} to ${r1[1]}` },
      comparisonRange: { start: r2[0]!, end: r2[1]!, label: `${r2[0]} to ${r2[1]}` },
      requestedChartType: explicitChart,
      wantsChart: true,
      includeComparison: true,
    };
  }

  if (explicitDates.length >= 2 && mentionedWeekdays.length === 0) {
    const isDayVsDayCompare =
      isComparePrompt && !/\b(from|range|graph from|chart from|sales from|trend)\b/.test(q);
    if (isDayVsDayCompare) {
      return {
        operation: 'sales_comparison',
        metric,
        secondaryMetric,
        primaryRange: { start: explicitDates[0]!, end: explicitDates[0]!, label: explicitDates[0]! },
        comparisonRange: { start: explicitDates[1]!, end: explicitDates[1]!, label: explicitDates[1]! },
        requestedChartType: explicitChart,
        wantsChart: true,
        includeComparison: true,
      };
    }
    const sorted = [...explicitDates].sort();
    const start = sorted[0]!;
    const end = sorted[sorted.length - 1]!;
    const spanDays = Math.max(
      1,
      Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1
    );
    const gran = q.includes('monthly') || (spanDays > 120 && !q.includes('daily')) ? 'monthly' : 'daily';
    return {
      operation: 'time_series',
      metric,
      secondaryMetric,
      primaryRange: { start, end, label: `${start} to ${end}` },
      granularity: gran,
      requestedChartType: explicitChart || (secondaryMetric ? 'multi_series' : gran === 'monthly' ? 'bar' : 'line'),
      wantsChart: true,
    };
  }

  if (explicitDates.length === 1 && mentionedWeekdays.length === 0 && !/\b(yesterday|today)\b/.test(q)) {
    const d = explicitDates[0]!;
    return {
      operation: 'time_series',
      metric,
      secondaryMetric,
      primaryRange: { start: d, end: d, label: d },
      granularity: 'daily',
      requestedChartType: explicitChart || 'bar',
      wantsChart: true,
    };
  }

  // Extract two weekdays (e.g. "Compare sales between Monday and Tuesday", "graph monday and tuesday sales")
  if (mentionedWeekdays.length >= 2) {
    return {
      operation: 'sales_comparison',
      metric,
      secondaryMetric,
      weekdays: mentionedWeekdays.slice(0, 2),
      requestedChartType: explicitChart,
      wantsChart: true,
      includeComparison: true,
    };
  }

  // Single weekday queries (e.g. "graph on sales on monday", "sales on last 5 monday", "last 8 sundays profit")
  const explicitYearNums = Array.from(
    new Set((normalizedQ.match(/\b(20\d{2})\b/g) || []).map((y) => Number(y)))
  ).sort((a, b) => a - b);

  if (
    mentionedWeekdays.length === 1 &&
    !/\b(weekday.*weekend|weekend.*weekday|busiest)\b/.test(q)
  ) {
    const countMatch =
      q.match(/\b(?:last|past|recent|previous|latest|top)\s+(\d+)\b/) ||
      q.match(/\b(\d+)\s+(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)s?\b/);
    const count = countMatch ? Math.min(52, Math.max(1, Number(countMatch[1]))) : null;
    const rangeOpt =
      explicitDates.length >= 2
        ? (() => {
            const s = [...explicitDates].sort();
            return { start: s[0]!, end: s[s.length - 1]!, label: `${s[0]} to ${s[s.length - 1]}` };
          })()
        : explicitYearNums.length === 1
        ? { start: `${explicitYearNums[0]}-01-01`, end: `${explicitYearNums[0]}-12-31`, label: String(explicitYearNums[0]) }
        : undefined;
    if (count !== null) {
      return {
        operation: 'weekday_series',
        metric,
        secondaryMetric,
        weekdays: [mentionedWeekdays[0]!],
        limit: count,
        primaryRange: rangeOpt,
        requestedChartType: explicitChart || 'bar',
        wantsChart: true,
      };
    }
    return {
      operation: 'time_series',
      metric,
      secondaryMetric,
      weekdays: [mentionedWeekdays[0]!],
      primaryRange: rangeOpt,
      granularity: 'daily',
      requestedChartType: explicitChart,
      wantsChart: true,
    };
  }

  // Month+Year ranges without day numbers (e.g., "Jan 2026 to Feb 2026" or "Aug 2025 vs Aug 2026")
  const monthYears = explicitDates.length === 0 ? extractMonthYearTokens(normalizedQ) : [];
  if (monthYears.length >= 2) {
    if (isComparePrompt && !/\b(from|trend|series)\b/.test(q)) {
      return {
        operation: 'sales_comparison',
        metric,
        secondaryMetric,
        primaryRange: monthYears[0]!,
        comparisonRange: monthYears[monthYears.length - 1]!,
        requestedChartType: explicitChart,
        wantsChart: true,
        includeComparison: true,
      };
    }
    const sortedM = [...monthYears].sort((a, b) => a.start.localeCompare(b.start));
    const start = sortedM[0]!.start;
    const end = sortedM[sortedM.length - 1]!.end;
    return {
      operation: 'time_series',
      metric,
      secondaryMetric,
      primaryRange: { start, end, label: `${sortedM[0]!.label} to ${sortedM[sortedM.length - 1]!.label}` },
      granularity: sortedM.length > 4 && !q.includes('daily') ? 'monthly' : 'daily',
      requestedChartType: explicitChart || (sortedM.length > 4 ? 'bar' : 'line'),
      wantsChart: true,
    };
  }

  // Single Month+Year ("January 2026", "Feb 2026 sales graph")
  if (monthYears.length === 1) {
    return {
      operation: 'time_series',
      metric,
      secondaryMetric,
      primaryRange: monthYears[0]!,
      granularity: 'daily',
      requestedChartType: explicitChart || (secondaryMetric ? 'multi_series' : 'line'),
      wantsChart: true,
    };
  }

  // Standalone month name ("August sales", "February revenue graph", without matching product words)
  if (
    explicitDates.length === 0 &&
    monthYears.length === 0 &&
    !/\b(product|sku|item|stock|inventory|customer)\b/.test(q)
  ) {
    const singleMonthMatch = q.match(
      /\b(january|jan|february|feb|march|mar|april|apr|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)\b/i
    );
    if (singleMonthMatch) {
      const mm = MONTH_TOKEN_MAP[singleMonthMatch[1]!.toLowerCase()];
      if (mm) {
        const yrHint = question.match(/\b(202[3-6])\b/)?.[1];
        const targetYear = yrHint ? Number(yrHint) : Number(maxIso.slice(0, 4));
        const lastDay = new Date(Date.UTC(targetYear, mm, 0)).getUTCDate();
        const start = `${targetYear}-${pad2(mm)}-01`;
        const end = `${targetYear}-${pad2(mm)}-${pad2(lastDay)}`;
        return {
          operation: 'time_series',
          metric,
          secondaryMetric,
          primaryRange: { start, end, label: `${MONTH_NAMES[mm - 1]} ${targetYear}` },
          granularity: 'daily',
          requestedChartType: explicitChart || (secondaryMetric ? 'multi_series' : 'line'),
          wantsChart: true,
        };
      }
    }
  }

  // Explicit festival windows (Onam shifted lunar dates, Diwali, Vishu, Christmas)
  const festMatch = q.match(/\b(onam|diwali|deepavali|vishu|christmas|xmas)\b/);
  const explicitYears = explicitYearNums.map(String);
  if (festMatch && !/\b(product|sku|item|inventory|stock|customer)\b/.test(q)) {
    const f = festMatch[1]!.toLowerCase();
    const festivalWindows: Record<string, Record<string, { start: string; end: string; label: string }>> = {
      onam: {
        '2024': { start: '2024-09-06', end: '2024-09-16', label: 'Onam 2024 (Sep 6–16)' },
        '2025': { start: '2025-08-27', end: '2025-09-06', label: 'Onam 2025 (Aug 27–Sep 6)' },
        '2026': { start: '2026-08-17', end: '2026-08-27', label: 'Onam 2026 (Aug 17–27)' },
      },
      vishu: {
        '2024': { start: '2024-04-11', end: '2024-04-15', label: 'Vishu 2024 (Apr 11–15)' },
        '2025': { start: '2025-04-11', end: '2025-04-15', label: 'Vishu 2025 (Apr 11–15)' },
        '2026': { start: '2026-04-11', end: '2026-04-15', label: 'Vishu 2026 (Apr 11–15)' },
      },
      diwali: {
        '2024': { start: '2024-10-28', end: '2024-11-02', label: 'Diwali 2024 (Oct 28–Nov 2)' },
        '2025': { start: '2025-10-18', end: '2025-10-23', label: 'Diwali 2025 (Oct 18–23)' },
        '2026': { start: '2026-11-05', end: '2026-11-10', label: 'Diwali 2026 (Nov 5–10)' },
      },
      christmas: {
        '2024': { start: '2024-12-21', end: '2024-12-26', label: 'Christmas 2024 (Dec 21–26)' },
        '2025': { start: '2025-12-21', end: '2025-12-26', label: 'Christmas 2025 (Dec 21–26)' },
        '2026': { start: '2026-12-21', end: '2026-12-26', label: 'Christmas 2026 (Dec 21–26)' },
      },
    };
    const key = f === 'deepavali' ? 'diwali' : f === 'xmas' ? 'christmas' : f;
    const wins = festivalWindows[key];
    if (wins) {
      const yA = explicitYears[0] && wins[explicitYears[0]] ? explicitYears[0]! : '2025';
      const yB = explicitYears[1] && wins[explicitYears[1]] ? explicitYears[1]! : explicitYears[0] === '2024' ? '2025' : '2026';
      if (explicitYears.length === 1 && !isComparePrompt && wins[explicitYears[0]!]) {
        return {
          operation: 'time_series',
          metric,
          secondaryMetric,
          primaryRange: wins[explicitYears[0]!]!,
          granularity: 'daily',
          requestedChartType: explicitChart || 'bar',
          wantsChart: true,
        };
      }
      return {
        operation: 'sales_comparison',
        metric,
        secondaryMetric,
        primaryRange: wins[yA]!,
        comparisonRange: wins[yB]!,
        requestedChartType: explicitChart,
        wantsChart: true,
        includeComparison: true,
      };
    }
  }

  // Year-vs-Year explicit year comparisons ("Compare 2024 and 2026", "check stock b/w 2025 and 2026", "2024 vs 2025")
  if (explicitDates.length === 0 && monthYears.length === 0 && explicitYearNums.length >= 2) {
    const mentionsStock = /\b(stock|inventory|shelf|warehouse|opening stock|closing stock)\b/.test(q);
    return {
      operation: 'sales_comparison',
      metric,
      secondaryMetric,
      years: [explicitYearNums[0]!, explicitYearNums[explicitYearNums.length - 1]!],
      yearStockQuery: mentionsStock,
      requestedChartType: explicitChart,
      wantsChart: true,
      includeComparison: true,
    };
  }
  if (
    explicitDates.length === 0 &&
    monthYears.length === 0 &&
    explicitYears.length === 1 &&
    !/\b(top\s+\d+|best[- ]selling|category|categories|department|product|sku|stock|inventory|customer)\b/.test(q) &&
    (isRangePrompt || /\b(sales|revenue|profit|orders)\b/.test(q))
  ) {
    const yr = explicitYears[0]!;
    return {
      operation: 'time_series',
      metric,
      secondaryMetric,
      primaryRange: { start: `${yr}-01-01`, end: `${yr}-12-31`, label: `Year ${yr}` },
      granularity: q.includes('daily') ? 'daily' : 'monthly',
      requestedChartType: explicitChart || (secondaryMetric ? 'multi_series' : 'bar'),
      wantsChart: true,
    };
  }

  // Explicit sales comparisons & standalone today / yesterday / this week / last week / this month / last month
  if (/\b(yesterday.*today|today.*yesterday)\b/.test(q)) {
    return {
      operation: 'sales_comparison',
      metric,
      secondaryMetric,
      periodPreset: 'today_vs_yesterday',
      requestedChartType: explicitChart,
      wantsChart,
      includeComparison: true,
    };
  }
  if (/\byesterday\b/.test(q)) {
    const yestIso = addDaysIso(maxIso, -1);
    return {
      operation: 'time_series',
      metric,
      secondaryMetric,
      primaryRange: { start: yestIso, end: yestIso, label: `Yesterday (${yestIso})` },
      granularity: 'daily',
      requestedChartType: explicitChart || 'bar',
      wantsChart: true,
    };
  }
  if (/\btoday\b/.test(q) && !/\b(action|plan|task|reorder|expir|stock)\b/.test(q)) {
    return {
      operation: 'time_series',
      metric,
      secondaryMetric,
      primaryRange: { start: maxIso, end: maxIso, label: `Today (${maxIso})` },
      granularity: 'daily',
      requestedChartType: explicitChart || 'bar',
      wantsChart: true,
    };
  }
  if (/\b(last 7 days.*previous 7|last 7 days.*prior 7|this week.*last week|7d.*prev|week over week|wow)\b/.test(q)) {
    return {
      operation: 'sales_comparison',
      metric,
      secondaryMetric,
      periodPreset: 'last_7d_vs_prev_7d',
      requestedChartType: explicitChart,
      wantsChart: wantsChart || true,
      includeComparison: true,
    };
  }
  if (/\b(this week|current week)\b/.test(q) && !isComparePrompt) {
    return {
      operation: 'time_series',
      metric,
      secondaryMetric,
      limit: 7,
      granularity: 'daily',
      requestedChartType: explicitChart || 'line',
      wantsChart: true,
    };
  }
  if (/\b(last week|previous week|past week)\b/.test(q) && !isComparePrompt) {
    return {
      operation: 'time_series',
      metric,
      secondaryMetric,
      primaryRange: { start: addDaysIso(maxIso, -13), end: addDaysIso(maxIso, -7), label: 'Previous 7 Days' },
      granularity: 'daily',
      requestedChartType: explicitChart || 'line',
      wantsChart: true,
    };
  }
  if (/\b(this year.*last year|last year.*this year|this year.*previous year|previous year.*this year|year over year|yoy|2025.*2026|2026.*2025|2 year|two year|730)\b/.test(q)) {
    return {
      operation: 'sales_comparison',
      metric,
      secondaryMetric,
      periodPreset: 'this_year_vs_last_year',
      requestedChartType: explicitChart,
      wantsChart: wantsChart || true,
      includeComparison: true,
    };
  }
  if (/\b(this month.*last month|month over month|mom|last month.*this month)\b/.test(q)) {
    return {
      operation: 'sales_comparison',
      metric,
      secondaryMetric,
      periodPreset: 'this_month_vs_last_month',
      requestedChartType: explicitChart,
      wantsChart: wantsChart || true,
      includeComparison: true,
    };
  }
  if (/\b(last month|previous month)\b/.test(q) && !isComparePrompt) {
    const curYm = maxIso.slice(0, 7);
    const dtPrev = new Date(`${curYm}-01T00:00:00Z`);
    dtPrev.setUTCMonth(dtPrev.getUTCMonth() - 1);
    const ymPrev = dtPrev.toISOString().slice(0, 7);
    const lastDayPrev = new Date(Date.UTC(Number(ymPrev.slice(0, 4)), Number(ymPrev.slice(5, 7)), 0)).getUTCDate();
    return {
      operation: 'time_series',
      metric,
      secondaryMetric,
      primaryRange: { start: `${ymPrev}-01`, end: `${ymPrev}-${pad2(lastDayPrev)}`, label: `Last Month (${ymPrev})` },
      granularity: 'daily',
      requestedChartType: explicitChart || 'line',
      wantsChart: true,
    };
  }
  if (/\b(this month|current month)\b/.test(q) && !isComparePrompt && !/\bprofit\b/.test(q)) {
    const curYm = maxIso.slice(0, 7);
    return {
      operation: 'time_series',
      metric,
      secondaryMetric,
      primaryRange: { start: `${curYm}-01`, end: maxIso, label: `This Month (${curYm})` },
      granularity: 'daily',
      requestedChartType: explicitChart || 'line',
      wantsChart: true,
    };
  }

  // Weekday vs weekend
  if (/\b(weekday.*weekend|weekend.*weekday|weekends vs weekdays|weekdays vs weekends)\b/.test(q)) {
    return {
      operation: 'weekday_vs_weekend',
      metric,
      secondaryMetric,
      requestedChartType: explicitChart || 'comparison',
      wantsChart: true,
    };
  }

  // Heatmap / Scatter / Histogram explicit asks
  if (explicitChart === 'heatmap') {
    return { operation: 'heatmap_analysis', metric, requestedChartType: 'heatmap', wantsChart: true };
  }
  if (explicitChart === 'scatter' || /\bcorrelation\b/.test(q)) {
    return { operation: 'scatter_analysis', metric, requestedChartType: 'scatter', wantsChart: true };
  }
  if (explicitChart === 'histogram' || /\bdistribution\b/.test(q)) {
    return { operation: 'distribution', metric, requestedChartType: 'histogram', wantsChart: true };
  }

  // Highest revenue day
  if (/\b(highest revenue day|best day|peak day|which day had the highest|top day|highest sales day)\b/.test(q)) {
    return { operation: 'highest_revenue_day', metric: 'revenue', requestedChartType: explicitChart, wantsChart };
  }

  // Average daily revenue
  if (/\b(average daily|avg daily|daily average|per day average)\b/.test(q)) {
    return { operation: 'average_daily_revenue', metric: 'revenue', requestedChartType: explicitChart, wantsChart };
  }

  // Total profit this month
  if (/\b(total profit|profit this month|monthly profit|how much profit)\b/.test(q)) {
    return {
      operation: 'total_profit',
      metric: 'profit',
      periodPreset: q.includes('month') ? 'this_month_vs_last_month' : 'all_time',
      requestedChartType: explicitChart,
      wantsChart,
    };
  }

  // Busiest sales periods
  if (/\b(busiest|peak period|peak day|peak weekday|which days are busiest|busiest sales)\b/.test(q)) {
    return {
      operation: 'busiest_periods',
      metric: q.includes('revenue') ? 'revenue' : 'orders',
      granularity: 'weekday',
      requestedChartType: explicitChart || 'bar',
      wantsChart: true,
    };
  }

  // Anomalies / unusual changes
  if (/\b(unusual|anomal|spike|sudden drop|outlier|strange)\b/.test(q)) {
    return {
      operation: 'anomaly_detection',
      metric: 'revenue',
      requestedChartType: explicitChart || 'line',
      wantsChart: true,
    };
  }

  // High margin, low sales
  if (/\b(low sales.*high profit|low sales.*high margin|high margin.*low sales|hidden gem)\b/.test(q)) {
    return {
      operation: 'high_margin_low_sales',
      metric: 'margin_pct',
      requestedChartType: explicitChart || 'scatter',
      wantsChart: true,
      limit: 10,
    };
  }

  // Declining products
  if (/\b(declining|dropping|losing popularity|falling sales|slow[- ]moving|dead stock|not selling)\b/.test(q)) {
    return {
      operation: 'declining_products',
      metric,
      requestedChartType: explicitChart || 'bar',
      wantsChart: true,
      limit: 10,
    };
  }

  // Product A vs Product B comparison
  const vsMatch = normalizedQ.match(/compare\s+(?:the\s+)?(?:sales\s+of\s+)?(.+?)\s+(?:and|vs\.?|versus|with)\s+(.+?)(?:\?|$)/i);
  if (vsMatch) {
    const allProds = getProductBuckets(ds);
    const matched = matchProducts(allProds, [vsMatch[1], vsMatch[2]]);
    if (matched.length >= 2) {
      return {
        operation: 'product_compare',
        metric,
        secondaryMetric,
        products: matched.map((m) => m.name),
        requestedChartType: explicitChart || 'grouped_bar',
        wantsChart: true,
      };
    }
  }

  // Top N / Best selling / Highest revenue product / Product contribution
  if (/\b(top\s+\d+|best[- ]selling|highest revenue product|which product|most revenue|contribute most|percentage contribution)\b/.test(q)) {
    const numMatch = q.match(/top\s+(\d+)/);
    const limit = numMatch ? Math.min(25, Math.max(1, Number(numMatch[1]))) : /\bwhich product\b/.test(q) ? 5 : 10;
    const isContribution = /\b(contribution|share|percentage|pie|donut)\b/.test(q);
    return {
      operation: 'product_ranking',
      metric,
      limit,
      sortOrder: 'desc',
      requestedChartType: explicitChart || (isContribution ? 'donut' : 'bar'),
      wantsChart: wantsChart || true,
    };
  }

  // Category breakdown
  if (/\b(category|categories|department|departments)\b/.test(q)) {
    const isContribution = /\b(share|contribution|pie|donut|percentage)\b/.test(q);
    return {
      operation: 'category_breakdown',
      metric,
      secondaryMetric,
      requestedChartType: explicitChart || (isContribution ? 'donut' : 'bar'),
      wantsChart: wantsChart || true,
    };
  }

  // Monthly / annual / daily time series & dynamic "last N days"
  if (/\b(3 year|three year|1095|36 month|all 3 years|all history)\b/.test(q)) {
    return {
      operation: 'time_series',
      metric,
      secondaryMetric,
      periodPreset: 'last_1095d',
      granularity: 'monthly',
      requestedChartType: explicitChart || (secondaryMetric ? 'multi_series' : 'bar'),
      wantsChart: true,
    };
  }
  if (/\b(2 year|two year|730|24 month)\b/.test(q)) {
    return {
      operation: 'time_series',
      metric,
      secondaryMetric,
      periodPreset: 'last_730d',
      granularity: 'monthly',
      requestedChartType: explicitChart || (secondaryMetric ? 'multi_series' : 'bar'),
      wantsChart: true,
    };
  }
  if (/\b(monthly revenue|entire year|whole year|12 month|by month|annual)\b/.test(q)) {
    return {
      operation: 'time_series',
      metric,
      secondaryMetric,
      periodPreset: 'last_365d',
      granularity: 'monthly',
      requestedChartType: explicitChart || (secondaryMetric ? 'multi_series' : 'bar'),
      wantsChart: true,
    };
  }
  const dynamicMonthsMatch = q.match(/\b(?:last|past)\s+(\d+)\s+months?\b/);
  if (dynamicMonthsMatch) {
    const nMonths = Math.min(36, Math.max(1, Number(dynamicMonthsMatch[1])));
    const nDays = Math.min(1095, nMonths * 30);
    const gran = nMonths >= 4 && !q.includes('daily') ? 'monthly' : 'daily';
    return {
      operation: 'time_series',
      metric,
      secondaryMetric,
      limit: nDays,
      granularity: gran,
      requestedChartType: explicitChart || (secondaryMetric ? 'multi_series' : gran === 'monthly' ? 'bar' : 'line'),
      wantsChart: true,
    };
  }
  const dynamicDaysMatch = q.match(/\b(?:last|past)\s+(\d+)\s+days?\b/);
  if (dynamicDaysMatch) {
    const nDays = Math.min(1095, Math.max(1, Number(dynamicDaysMatch[1])));
    const gran = q.includes('monthly') || (nDays > 120 && !q.includes('daily')) ? 'monthly' : 'daily';
    return {
      operation: 'time_series',
      metric,
      secondaryMetric,
      limit: nDays,
      granularity: gran,
      requestedChartType: explicitChart || (secondaryMetric ? 'multi_series' : gran === 'monthly' ? 'bar' : 'line'),
      wantsChart: true,
    };
  }
  if (/\b(last 30 days|past 30 days|daily sales|over time|trend)\b/.test(q) || (metric === 'revenue' && secondaryMetric === 'profit')) {
    const nPreset = q.includes('1095') ? 'last_1095d' : q.includes('730') ? 'last_730d' : q.includes('90') ? 'last_90d' : q.includes('year') ? 'last_365d' : 'last_30d';
    return {
      operation: 'time_series',
      metric,
      secondaryMetric,
      periodPreset: nPreset,
      granularity: nPreset === 'last_1095d' || nPreset === 'last_730d' ? 'monthly' : 'daily',
      requestedChartType: explicitChart || (secondaryMetric ? 'multi_series' : 'line'),
      wantsChart: true,
    };
  }

  // Customer patterns
  if (/\b(customer|buyer|loyalty|repeat|purchasing pattern|basket|segment)\b/.test(q)) {
    return {
      operation: 'customer_patterns',
      metric: 'revenue',
      requestedChartType: explicitChart || 'bar',
      wantsChart: true,
    };
  }

  // Inventory / stock / expiry
  if (/\b(inventory|stock|reorder|low stock|expir|dead stock|overstock)\b/.test(q)) {
    return {
      operation: 'inventory_health',
      metric: 'quantity',
      requestedChartType: explicitChart || 'bar',
      wantsChart: wantsChart || true,
    };
  }

  // Advisor / recommendations
  if (/\b(recommend|advice|advisor|bundle|promot|improve|what should i|strategy)\b/.test(q)) {
    return {
      operation: 'advisor_audit',
      metric,
      requestedChartType: explicitChart,
      wantsChart: true,
    };
  }

  // Specific product lookup by name match
  const allProds = getProductBuckets(ds);
  const stopWords = new Set([
    'what', 'which', 'show', 'tell', 'give', 'the', 'for', 'and', 'with', 'about', 'sales',
    'performance', 'product', 'item', 'data', 'revenue', 'profit', 'how', 'much', 'many',
    'from', 'this', 'that', 'last', 'week', 'month', 'year', 'today', 'yesterday', 'compare',
    'graph', 'chart', 'plot', 'please', 'our', 'store', 'my', 'is', 'are', 'of', 'in', 'to', 'a', 'an',
  ]);
  const tokens = q.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((t) => t.length >= 3 && !stopWords.has(t));
  if (tokens.length > 0) {
    const matched = allProds.filter((p) => {
      const hay = `${p.name} ${p.product_id} ${p.category}`.toLowerCase();
      return tokens.some((t) => hay.includes(t));
    });
    if (matched.length > 0 && matched.length <= 3) {
      return {
        operation: 'product_detail',
        metric,
        products: [matched[0].name],
        requestedChartType: explicitChart,
        wantsChart,
      };
    }
  }

  // Explicit chart-shape routing when user requests a specific visualization without a narrower question
  if (explicitChart === 'waterfall' && !/\b(product|category|customer|stock)\b/.test(q) && ds.hasMetric.date && ds.hasMetric.revenue) {
    return {
      operation: 'time_series',
      metric,
      periodPreset: 'last_365d',
      granularity: 'monthly',
      requestedChartType: 'waterfall',
      wantsChart: true,
    };
  }
  if (
    (explicitChart === 'radar' || explicitChart === 'radial_bar' || explicitChart === 'treemap' || explicitChart === 'funnel') &&
    !/\b(product|item|sku|daily|monthly|year|week|customer)\b/.test(q) &&
    ds.hasMetric.category &&
    ds.hasMetric.revenue
  ) {
    return {
      operation: 'category_breakdown',
      metric,
      requestedChartType: explicitChart,
      wantsChart: true,
    };
  }
  if (
    (explicitChart === 'horizontal_bar' || explicitChart === 'funnel' || explicitChart === 'radial_bar' || explicitChart === 'treemap') &&
    !/\b(category|daily|monthly|year|week|customer)\b/.test(q) &&
    ds.hasMetric.product &&
    ds.hasMetric.revenue
  ) {
    return {
      operation: 'product_ranking',
      metric,
      limit: 10,
      sortOrder: 'desc',
      requestedChartType: explicitChart,
      wantsChart: true,
    };
  }

  // Generic explicit chart request (e.g., "make a graph", "create a chart", "draw a line graph")
  if (wantsChart) {
    if (ds.hasMetric.date && ds.hasMetric.revenue) {
      return {
        operation: 'time_series',
        metric,
        secondaryMetric: secondaryMetric ?? (ds.hasMetric.profit && metric === 'revenue' ? 'profit' : undefined),
        periodPreset: q.includes('year') || q.includes('annual') || q.includes('month') ? 'last_365d' : q.includes('90') ? 'last_90d' : 'last_30d',
        granularity: q.includes('year') || q.includes('annual') || q.includes('month') ? 'monthly' : 'daily',
        requestedChartType: explicitChart || (ds.hasMetric.profit && metric === 'revenue' ? 'multi_series' : 'line'),
        wantsChart: true,
      };
    }
    if (ds.hasMetric.product && ds.hasMetric.revenue) {
      return {
        operation: 'product_ranking',
        metric,
        limit: 10,
        sortOrder: 'desc',
        requestedChartType: explicitChart || 'bar',
        wantsChart: true,
      };
    }
    if (ds.hasMetric.category && ds.hasMetric.revenue) {
      return {
        operation: 'category_breakdown',
        metric,
        requestedChartType: explicitChart || 'bar',
        wantsChart: true,
      };
    }
  }

  // Default: dataset overview summary
  return {
    operation: 'dataset_overview',
    metric,
    secondaryMetric,
    requestedChartType: explicitChart,
    wantsChart: wantsChart || false,
  };
}

// ---------------------------------------------------------------------------
// Deterministic Query Executor (ZERO fabricated numbers!)
// ---------------------------------------------------------------------------

export function executeAnalyticalQuery(
  plan: AnalyticalQueryPlan,
  ds: StoredDataset,
  compareDataset?: StoredDataset | null
): BiQueryResult {
  const sourceLabel = ds.sourceKind === 'database'
    ? `${ds.name}${ds.isSyntheticDemo ? ' (Synthetic Demo DB)' : ''}`
    : `Uploaded File: ${ds.filename} (${ds.format.toUpperCase()})`;

  const bounds = getDatasetDateBounds(ds);
  const fullPeriodLabel = bounds ? `${bounds.min} to ${bounds.max}` : `${ds.rowCount} records (no date column)`;

  const unavailable: string[] = [];
  const available: string[] = [];
  if (ds.hasMetric.revenue) available.push('Revenue'); else unavailable.push('Revenue');
  if (ds.hasMetric.profit) available.push('Profit'); else unavailable.push('Profit / Margin (cost or profit column missing)');
  if (ds.hasMetric.quantity) available.push('Quantity'); else unavailable.push('Quantity');
  if (ds.hasMetric.orders) available.push('Orders');
  if (ds.hasMetric.product) available.push('Products'); else unavailable.push('Products');
  if (ds.hasMetric.customer) available.push('Customers'); else unavailable.push('Customers (no customer_id column)');
  if (ds.hasMetric.stock) available.push('Inventory / Stock'); else unavailable.push('Inventory / Stock');

  const limitations: string[] = [];
  if (ds.isSyntheticDemo) {
    limitations.push('Application database uses reconciled synthetic demonstration records (Malabar Fresh Mart, Kochi).');
  }
  if (ds.excludedRowCount > 0) {
    limitations.push(`${ds.excludedRowCount} duplicate/invalid row(s) were excluded during import cleaning.`);
  }
  if (ds.intelligence.missingValuesTotal > 0) {
    limitations.push(`Dataset contains ${ds.intelligence.missingValuesTotal} missing cell value(s).`);
  }

  const daily = getDailyBuckets(ds, plan.categories, plan.products);
  const products = getProductBuckets(ds, plan.primaryRange, plan.categories);

  const attachMeta = (spec: DynamicChartSpec, periodLabel: string): DynamicChartSpec => ({
    ...spec,
    dataSourceLabel: sourceLabel,
    dataPeriodLabel: periodLabel,
  });

  // 1) Dataset Comparison (cross-dataset!)
  if (plan.operation === 'dataset_compare' && compareDataset) {
    return execDatasetCompare(ds, compareDataset, sourceLabel, fullPeriodLabel, available, unavailable, limitations);
  }

  // 2) Sales Comparison (arbitrary dates, today vs yesterday, 7d vs prev 7d, mom, weekday pair)
  if (plan.operation === 'sales_comparison') {
    return execSalesComparison(plan, ds, daily, sourceLabel, fullPeriodLabel, available, unavailable, limitations, attachMeta);
  }

  // 3) Product Compare (Product A vs B)
  if (plan.operation === 'product_compare' && plan.products && plan.products.length >= 2) {
    return execProductCompare(plan, ds, products, sourceLabel, fullPeriodLabel, available, unavailable, limitations, attachMeta);
  }

  // 4) Product Detail
  if (plan.operation === 'product_detail' && plan.products && plan.products.length >= 1) {
    return execProductDetail(plan, ds, products, sourceLabel, fullPeriodLabel, available, unavailable, limitations, attachMeta);
  }

  // 5) High Margin & Low Sales
  if (plan.operation === 'high_margin_low_sales') {
    return execHighMarginLowSales(plan, ds, products, sourceLabel, fullPeriodLabel, available, unavailable, limitations, attachMeta);
  }

  // 6) Declining Products
  if (plan.operation === 'declining_products') {
    return execDecliningProducts(plan, ds, products, sourceLabel, fullPeriodLabel, available, unavailable, limitations, attachMeta);
  }

  // 7) Product Ranking (top N / contribution)
  if (plan.operation === 'product_ranking') {
    return execProductRanking(plan, products, sourceLabel, fullPeriodLabel, available, unavailable, limitations, attachMeta);
  }

  // 8) Weekday vs Weekend
  if (plan.operation === 'weekday_vs_weekend') {
    return execWeekdayVsWeekend(plan, daily, sourceLabel, fullPeriodLabel, available, unavailable, limitations, attachMeta);
  }

  // 8b) Single Weekday Series (e.g. "sales on last 5 monday")
  if (plan.operation === 'weekday_series') {
    return execWeekdaySeries(plan, daily, sourceLabel, fullPeriodLabel, available, unavailable, limitations, attachMeta);
  }

  // 9) Busiest Periods
  if (plan.operation === 'busiest_periods') {
    return execBusiestPeriods(plan, daily, sourceLabel, fullPeriodLabel, available, unavailable, limitations, attachMeta);
  }

  // 10) Highest Revenue Day
  if (plan.operation === 'highest_revenue_day') {
    if (daily.length === 0) {
      return noDataResult(plan, sourceLabel, fullPeriodLabel, 'No date + revenue records available to determine highest revenue day.', available, unavailable, limitations);
    }
    const sorted = [...daily].sort((a, b) => b.revenue - a.revenue);
    const best = sorted[0];
    const avg = daily.reduce((s, d) => s + d.revenue, 0) / daily.length;
    const aboveAvgPct = avg > 0 ? ((best.revenue - avg) / avg) * 100 : 0;
    const chart = attachMeta(
      {
        id: `cht_peak_${Date.now()}`,
        chart_type: plan.requestedChartType || 'bar',
        title: 'Top 10 Highest Revenue Days',
        subtitle: `Peak: ${best.date} (${best.weekday}) at ${fmtInr(best.revenue)}`,
        y_label: 'Revenue (INR)',
        unit: 'INR',
        data: sorted.slice(0, 10).map((d) => ({
          name: `${d.date.slice(5)} (${d.weekday.slice(0, 3)})`,
          revenue: Math.round(d.revenue),
          profit: Math.round(d.profit),
        })),
        series: [{ key: 'revenue', label: 'Revenue', color: CHART_PALETTE[0], unit: 'INR' }],
      },
      fullPeriodLabel
    );
    return {
      operation: plan.operation,
      success: true,
      dataSource: sourceLabel,
      dataPeriod: fullPeriodLabel,
      availableMetrics: available,
      unavailableMetrics: unavailable,
      limitations,
      summaryText: `Highest revenue day was ${best.date} (${best.weekday}) with ${fmtInr(best.revenue)} (${fmtPct(aboveAvgPct)} vs daily average of ${fmtInr(avg)}), across ${best.orders} orders${best.hasProfit ? ` and ${fmtInr(best.profit)} gross profit` : ''}.`,
      facts: [
        { label: 'Peak Day', value: `${best.date} (${best.weekday})` },
        { label: 'Peak Revenue', value: fmtInr(best.revenue), rawValue: best.revenue, unit: 'INR' },
        { label: 'Orders on Peak Day', value: best.orders.toLocaleString('en-IN'), rawValue: best.orders, unit: 'orders' },
        { label: 'vs Daily Avg', value: fmtPct(aboveAvgPct) },
      ],
      table: {
        columns: ['Date', 'Weekday', 'Revenue', 'Orders', ...(best.hasProfit ? ['Profit'] : [])],
        rows: sorted.slice(0, 10).map((d) => [
          d.date, d.weekday, fmtInr(d.revenue), d.orders, ...(best.hasProfit ? [fmtInr(d.profit)] : []),
        ]),
      },
      chart,
      resolvedPlan: plan,
    };
  }

  // 11) Average Daily Revenue
  if (plan.operation === 'average_daily_revenue') {
    if (daily.length === 0) {
      return noDataResult(plan, sourceLabel, fullPeriodLabel, 'No dated sales records available to calculate average daily revenue.', available, unavailable, limitations);
    }
    const totalRev = daily.reduce((s, d) => s + d.revenue, 0);
    const avgRev = totalRev / daily.length;
    const totalOrders = daily.reduce((s, d) => s + d.orders, 0);
    const avgOrders = totalOrders / daily.length;
    const recent30 = daily.slice(-30);
    const avg30 = recent30.reduce((s, d) => s + d.revenue, 0) / recent30.length;
    const chart = attachMeta(
      {
        id: `cht_avg_${Date.now()}`,
        chart_type: plan.requestedChartType || 'area',
        title: `Daily Revenue vs Average (${fmtInr(avgRev)}/day)`,
        subtitle: `Last ${Math.min(30, daily.length)} days`,
        y_label: 'Revenue (INR)',
        unit: 'INR',
        data: recent30.map((d) => ({
          name: d.date.slice(5),
          revenue: Math.round(d.revenue),
          average: Math.round(avgRev),
        })),
        series: [
          { key: 'revenue', label: 'Daily Revenue', color: CHART_PALETTE[0], unit: 'INR', renderAs: 'area' },
          { key: 'average', label: 'Overall Daily Avg', color: CHART_PALETTE[1], unit: 'INR', renderAs: 'line' },
        ],
      },
      fullPeriodLabel
    );
    return {
      operation: plan.operation,
      success: true,
      dataSource: sourceLabel,
      dataPeriod: fullPeriodLabel,
      availableMetrics: available,
      unavailableMetrics: unavailable,
      limitations,
      summaryText: `Average daily revenue across ${daily.length} recorded days is ${fmtInr(avgRev)} (${totalOrders.toLocaleString('en-IN')} total orders, avg ${avgOrders.toFixed(1)} orders/day). Over the latest ${recent30.length} days, average daily revenue is ${fmtInr(avg30)}.`,
      facts: [
        { label: 'Average Daily Revenue', value: fmtInr(avgRev), rawValue: avgRev, unit: 'INR' },
        { label: `Latest ${recent30.length}D Avg`, value: fmtInr(avg30), rawValue: avg30, unit: 'INR' },
        { label: 'Total Revenue', value: fmtInr(totalRev), rawValue: totalRev, unit: 'INR' },
        { label: 'Avg Daily Orders', value: avgOrders.toFixed(1), rawValue: avgOrders, unit: 'orders' },
      ],
      chart,
      resolvedPlan: plan,
    };
  }

  // 12) Total Profit
  if (plan.operation === 'total_profit') {
    if (!ds.hasMetric.profit) {
      return noDataResult(plan, sourceLabel, fullPeriodLabel, 'Profit cannot be calculated because this dataset does not contain a profit column or both revenue and cost columns.', available, unavailable, limitations);
    }
    const latestDate = daily[daily.length - 1]?.date;
    const window =
      plan.periodPreset === 'this_month_vs_last_month' && latestDate
        ? daily.filter((d) => d.date.slice(0, 7) === latestDate.slice(0, 7))
        : daily;
    const rev = window.reduce((s, d) => s + d.revenue, 0);
    const prof = window.reduce((s, d) => s + d.profit, 0);
    const cost = window.reduce((s, d) => s + d.cost, 0);
    const margin = rev > 0 ? (prof / rev) * 100 : 0;
    const label = window.length ? `${window[0].date} to ${window[window.length - 1].date}` : fullPeriodLabel;
    const chart = attachMeta(
      {
        id: `cht_prof_${Date.now()}`,
        chart_type: plan.requestedChartType || 'multi_series',
        title: `Revenue, Cost & Profit (${label})`,
        subtitle: `Gross Margin: ${margin.toFixed(1)}%`,
        y_label: 'INR',
        unit: 'INR',
        data: window.slice(-31).map((d) => ({
          name: d.date.slice(5),
          revenue: Math.round(d.revenue),
          profit: Math.round(d.profit),
        })),
        series: [
          { key: 'revenue', label: 'Revenue', color: CHART_PALETTE[2], unit: 'INR', renderAs: 'bar' },
          { key: 'profit', label: 'Gross Profit', color: CHART_PALETTE[1], unit: 'INR', renderAs: 'line' },
        ],
      },
      label
    );
    return {
      operation: plan.operation,
      success: true,
      dataSource: sourceLabel,
      dataPeriod: label,
      availableMetrics: available,
      unavailableMetrics: unavailable,
      limitations,
      summaryText: `Total gross profit for ${label} (${window.length} days) is ${fmtInr(prof)} on ${fmtInr(rev)} revenue (${margin.toFixed(1)}% gross margin; COGS: ${fmtInr(cost)}).`,
      facts: [
        { label: 'Total Profit', value: fmtInr(prof), rawValue: prof, unit: 'INR' },
        { label: 'Total Revenue', value: fmtInr(rev), rawValue: rev, unit: 'INR' },
        { label: 'Gross Margin', value: `${margin.toFixed(1)}%`, rawValue: margin, unit: 'pct' },
        { label: 'Total Cost (COGS)', value: fmtInr(cost), rawValue: cost, unit: 'INR' },
      ],
      chart,
      resolvedPlan: plan,
    };
  }

  // 13) Category Breakdown
  if (plan.operation === 'category_breakdown') {
    return execCategoryBreakdown(plan, products, sourceLabel, fullPeriodLabel, available, unavailable, limitations, attachMeta);
  }

  // 14) Time Series (or Single-Weekday filtered breakdown & graph!)
  if (plan.operation === 'time_series') {
    if (plan.weekdays && plan.weekdays.length === 1) {
      return execSingleWeekday(plan, daily, sourceLabel, fullPeriodLabel, available, unavailable, limitations, attachMeta);
    }
    return execTimeSeries(plan, daily, sourceLabel, fullPeriodLabel, available, unavailable, limitations, attachMeta);
  }

  // 15) Anomaly Detection
  if (plan.operation === 'anomaly_detection') {
    return execAnomalyDetection(plan, daily, ds, sourceLabel, fullPeriodLabel, available, unavailable, limitations, attachMeta);
  }

  // 16) Distribution / Histogram
  if (plan.operation === 'distribution') {
    return execDistribution(plan, daily, ds, sourceLabel, fullPeriodLabel, available, unavailable, limitations, attachMeta);
  }

  // 17) Scatter Analysis
  if (plan.operation === 'scatter_analysis') {
    return execScatter(plan, products, daily, sourceLabel, fullPeriodLabel, available, unavailable, limitations, attachMeta);
  }

  // 18) Heatmap Analysis
  if (plan.operation === 'heatmap_analysis') {
    return execHeatmap(plan, daily, sourceLabel, fullPeriodLabel, available, unavailable, limitations, attachMeta);
  }

  // 19) Customer Patterns
  if (plan.operation === 'customer_patterns') {
    return execCustomerPatterns(plan, ds, sourceLabel, fullPeriodLabel, available, unavailable, limitations, attachMeta);
  }

  // 20) Inventory Health
  if (plan.operation === 'inventory_health') {
    return execInventoryHealth(plan, ds, products, sourceLabel, fullPeriodLabel, available, unavailable, limitations, attachMeta);
  }

  // 21) Advisor Audit
  if (plan.operation === 'advisor_audit') {
    const recs = runAdvisorAudit(ds);
    const revTotal = daily.reduce((s, d) => s + d.revenue, 0);
    const profTotal = daily.reduce((s, d) => s + d.profit, 0);
    const chart = plan.wantsChart
      ? buildFallbackChart(ds, plan, daily, products, attachMeta, fullPeriodLabel)
      : undefined;
    return {
      operation: 'advisor_audit',
      success: true,
      dataSource: sourceLabel,
      dataPeriod: fullPeriodLabel,
      availableMetrics: available,
      unavailableMetrics: unavailable,
      limitations,
      summaryText: `Completed data-backed business audit across ${ds.rowCount.toLocaleString('en-IN')} records (${fullPeriodLabel}): generated ${recs.length} actionable recommendations grounded strictly in observed metrics.`,
      facts: [
        { label: 'Recommendations', value: `${recs.length}` },
        { label: 'Total Revenue', value: fmtInr(revTotal), rawValue: revTotal, unit: 'INR' },
        ...(ds.hasMetric.profit ? [{ label: 'Total Profit', value: fmtInr(profTotal), rawValue: profTotal, unit: 'INR' as ChartUnit }] : []),
        { label: 'Quality Score', value: `${ds.intelligence.qualityScore}/100` },
      ],
      table: {
        columns: ['Area', 'Priority', 'Recommendation', 'Evidence'],
        rows: recs.map((r) => [r.area, r.priority.toUpperCase(), r.title, r.observedEvidence]),
      },
      chart,
      resolvedPlan: plan,
    };
  }

  // 22) Default Dataset Overview
  const totalRev = daily.reduce((s, d) => s + d.revenue, 0);
  const totalProf = daily.reduce((s, d) => s + d.profit, 0);
  const totalOrd = daily.reduce((s, d) => s + d.orders, 0);
  const margin = totalRev > 0 && ds.hasMetric.profit ? (totalProf / totalRev) * 100 : null;
  const facts: VerifiedMetricFact[] = [
    { label: 'Records', value: ds.rowCount.toLocaleString('en-IN'), rawValue: ds.rowCount, unit: 'number' },
    ...(ds.hasMetric.revenue ? [{ label: 'Total Revenue', value: fmtInr(totalRev), rawValue: totalRev, unit: 'INR' as ChartUnit }] : []),
    ...(margin !== null ? [{ label: 'Gross Profit', value: `${fmtInr(totalProf)} (${margin.toFixed(1)}%)`, rawValue: totalProf, unit: 'INR' as ChartUnit }] : []),
    { label: 'Total Orders', value: totalOrd.toLocaleString('en-IN'), rawValue: totalOrd, unit: 'orders' },
    { label: 'Quality Score', value: `${ds.intelligence.qualityScore}/100` },
  ];

  const overviewChart = plan.wantsChart
    ? buildFallbackChart(ds, plan, daily, products, attachMeta, fullPeriodLabel)
    : undefined;

  return {
    operation: 'dataset_overview',
    success: true,
    dataSource: sourceLabel,
    dataPeriod: fullPeriodLabel,
    availableMetrics: available,
    unavailableMetrics: unavailable,
    limitations,
    summaryText: ds.intelligence.summary,
    facts,
    chart: overviewChart,
    resolvedPlan: plan,
  };
}

function buildFallbackChart(
  ds: StoredDataset,
  plan: AnalyticalQueryPlan,
  daily: DailyBucket[],
  products: ProductBucket[],
  attachMeta: (s: DynamicChartSpec, p: string) => DynamicChartSpec,
  fullPeriodLabel: string
): DynamicChartSpec | undefined {
  const hasProfit = daily.some((d) => d.hasProfit);
  if (daily.length >= 2) {
    const useMonthly = daily.length > 45;
    const chartType: DynamicChartType =
      plan.requestedChartType || (hasProfit ? 'multi_series' : useMonthly ? 'bar' : 'line');

    if (useMonthly) {
      const byMonth = new Map<string, { revenue: number; profit: number; orders: number }>();
      for (const d of daily) {
        const m = d.date.slice(0, 7);
        const cur = byMonth.get(m) || { revenue: 0, profit: 0, orders: 0 };
        cur.revenue += d.revenue;
        cur.profit += d.profit;
        cur.orders += d.orders;
        byMonth.set(m, cur);
      }
      const data = Array.from(byMonth.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([m, v]) => {
          const [, mm] = m.split('-');
          return {
            name: `${MONTH_NAMES[Number(mm) - 1] || mm} ${m.slice(2, 4)}`,
            revenue: Math.round(v.revenue),
            ...(hasProfit ? { profit: Math.round(v.profit) } : {}),
            orders: v.orders,
          };
        });
      return attachMeta(
        {
          id: `cht_overview_${Date.now()}`,
          chart_type: chartType,
          title: `Monthly Revenue${hasProfit ? ' & Profit' : ''} Overview`,
          subtitle: `${data.length} months from ${ds.name}`,
          y_label: 'INR',
          unit: 'INR',
          data,
          series: [
            { key: 'revenue', label: 'Revenue', color: CHART_PALETTE[0], unit: 'INR', renderAs: chartType === 'multi_series' ? 'bar' : undefined },
            ...(hasProfit && chartType !== 'pie' && chartType !== 'donut'
              ? [{ key: 'profit', label: 'Gross Profit', color: CHART_PALETTE[1], unit: 'INR' as ChartUnit, renderAs: 'line' as const }]
              : []),
          ],
        },
        fullPeriodLabel
      );
    }

    return attachMeta(
      {
        id: `cht_overview_${Date.now()}`,
        chart_type: chartType,
        title: `Daily Revenue${hasProfit ? ' & Profit' : ''} Overview`,
        subtitle: `${daily.length} days from ${ds.name}`,
        y_label: 'INR',
        unit: 'INR',
        data: daily.map((d) => ({
          name: d.date.slice(5),
          revenue: Math.round(d.revenue),
          ...(hasProfit ? { profit: Math.round(d.profit) } : {}),
        })),
        series: [
          { key: 'revenue', label: 'Revenue', color: CHART_PALETTE[0], unit: 'INR', renderAs: chartType === 'multi_series' ? 'bar' : undefined },
          ...(hasProfit && chartType !== 'pie' && chartType !== 'donut'
            ? [{ key: 'profit', label: 'Gross Profit', color: CHART_PALETTE[1], unit: 'INR' as ChartUnit, renderAs: 'line' as const }]
            : []),
        ],
      },
      fullPeriodLabel
    );
  }

  if (products.length >= 1) {
    const top = [...products].sort((a, b) => b.revenue - a.revenue).slice(0, 10);
    return attachMeta(
      {
        id: `cht_overview_prod_${Date.now()}`,
        chart_type: plan.requestedChartType || 'bar',
        title: `Top ${top.length} Products by Revenue`,
        subtitle: `From ${ds.name}`,
        y_label: 'Revenue (INR)',
        unit: 'INR',
        data: top.map((p) => ({
          name: p.name.length > 20 ? `${p.name.slice(0, 18)}…` : p.name,
          revenue: Math.round(p.revenue),
        })),
        series: [{ key: 'revenue', label: 'Revenue', color: CHART_PALETTE[0], unit: 'INR' }],
      },
      fullPeriodLabel
    );
  }

  // Last-resort numeric column bar chart straight from uploaded rows
  const firstNumeric = ds.intelligence.columns.find((c) => c.inferredType === 'number' || c.inferredType === 'currency');
  if (firstNumeric && ds.rows.length > 0) {
    const labelCol = ds.intelligence.columns.find((c) => c.inferredType === 'categorical' || c.inferredType === 'date' || c.inferredType === 'text');
    const slice = ds.rows.slice(0, 15).map((r, i) => ({
      name: labelCol ? String(r.raw[labelCol.name] ?? `Row ${i + 1}`).slice(0, 16) : `Row ${i + 1}`,
      value: Number(r.raw[firstNumeric.name] ?? 0) || 0,
    }));
    return attachMeta(
      {
        id: `cht_overview_raw_${Date.now()}`,
        chart_type: plan.requestedChartType || 'bar',
        title: `${firstNumeric.name} Overview`,
        subtitle: `First ${slice.length} rows from ${ds.name}`,
        y_label: firstNumeric.name,
        unit: firstNumeric.inferredType === 'currency' ? 'INR' : 'number',
        data: slice,
        series: [{ key: 'value', label: firstNumeric.name, color: CHART_PALETTE[0] }],
      },
      fullPeriodLabel
    );
  }

  return undefined;
}

// ---------------------------------------------------------------------------
// Operation Handlers
// ---------------------------------------------------------------------------

function noDataResult(
  plan: AnalyticalQueryPlan,
  dataSource: string,
  dataPeriod: string,
  summaryText: string,
  availableMetrics: string[],
  unavailableMetrics: string[],
  limitations: string[]
): BiQueryResult {
  return {
    operation: plan.operation,
    success: false,
    dataSource,
    dataPeriod,
    availableMetrics,
    unavailableMetrics,
    limitations,
    summaryText,
    facts: [],
    resolvedPlan: plan,
  };
}

function execYearComparison(
  plan: AnalyticalQueryPlan,
  ds: StoredDataset,
  daily: DailyBucket[],
  sourceLabel: string,
  fullPeriodLabel: string,
  available: string[],
  unavailable: string[],
  limitations: string[],
  attachMeta: (s: DynamicChartSpec, p: string) => DynamicChartSpec
): BiQueryResult {
  const [yearA, yearB] = [...(plan.years || [2025, 2026])].sort((a, b) => a - b);
  const strA = String(yearA);
  const strB = String(yearB);
  const wantsStock = Boolean(plan.yearStockQuery);

  // Check if transaction rows contain real stock snapshots across BOTH years
  const stockRowsA = ds.rows.filter((r) => r.date?.startsWith(strA) && r.stock !== null);
  const stockRowsB = ds.rows.filter((r) => r.date?.startsWith(strB) && r.stock !== null);
  const hasBothYearsStock = stockRowsA.length > 0 && stockRowsB.length > 0;

  // Check if daily transaction/ledger rows contain meaningful records in both years
  const dailyA = daily.filter((d) => d.date.startsWith(strA));
  const dailyB = daily.filter((d) => d.date.startsWith(strB));

  // Case 1: Uploaded dataset (or custom DB) with real stock records in both years
  if (wantsStock && hasBothYearsStock) {
    const avgStockA = stockRowsA.reduce((s, r) => s + (r.stock || 0), 0) / stockRowsA.length;
    const avgStockB = stockRowsB.reduce((s, r) => s + (r.stock || 0), 0) / stockRowsB.length;
    const lastStockA = stockRowsA[stockRowsA.length - 1].stock || 0;
    const lastStockB = stockRowsB[stockRowsB.length - 1].stock || 0;
    const pct = avgStockA > 0 ? ((avgStockB - avgStockA) / avgStockA) * 100 : 0;

    const chart = attachMeta(
      {
        id: `cht_yoy_stock_${Date.now()}`,
        chart_type: plan.requestedChartType || 'grouped_bar',
        title: `Stock Comparison: ${yearA} vs ${yearB}`,
        subtitle: `Average recorded stock changed ${fmtPct(pct)}`,
        y_label: 'Stock Units',
        unit: 'units',
        data: [
          { name: 'Avg Recorded Stock', [strA]: Math.round(avgStockA), [strB]: Math.round(avgStockB) },
          { name: 'Latest Recorded Stock', [strA]: Math.round(lastStockA), [strB]: Math.round(lastStockB) },
        ],
        series: [
          { key: strA, label: `${yearA} Stock`, color: '#94A3B8', unit: 'units' },
          { key: strB, label: `${yearB} Stock`, color: CHART_PALETTE[0], unit: 'units' },
        ],
      },
      `${yearA} vs ${yearB}`
    );

    return {
      operation: 'sales_comparison',
      success: true,
      dataSource: sourceLabel,
      dataPeriod: `${yearA} vs ${yearB}`,
      availableMetrics: available,
      unavailableMetrics: unavailable,
      limitations,
      summaryText: `Stock levels changed ${fmtPct(pct)} from ${yearA} (avg ${avgStockA.toFixed(1)} units across ${stockRowsA.length} records) to ${yearB} (avg ${avgStockB.toFixed(1)} units across ${stockRowsB.length} records).`,
      facts: [
        { label: `${yearA} Avg Stock`, value: `${avgStockA.toFixed(1)} units`, rawValue: avgStockA, unit: 'units' },
        { label: `${yearB} Avg Stock`, value: `${avgStockB.toFixed(1)} units`, rawValue: avgStockB, unit: 'units', delta: fmtPct(pct) },
        { label: `${yearA} Closing`, value: `${lastStockA.toFixed(1)} units`, rawValue: lastStockA, unit: 'units' },
        { label: `${yearB} Closing`, value: `${lastStockB.toFixed(1)} units`, rawValue: lastStockB, unit: 'units' },
      ],
      chart,
      resolvedPlan: plan,
    };
  }

  // Case 2: Dataset has authoritative Year-over-Year summary/monthly series (e.g. App Database 2025 vs 2026)
  if (
    ds.yoySummary &&
    ds.yoyMonthlySeries &&
    ds.yoyMonthlySeries.length > 0 &&
    ((ds.yoySummary.previousYear === yearA && ds.yoySummary.currentYear === yearB) ||
      (ds.yoySummary.previousYear === yearB && ds.yoySummary.currentYear === yearA))
  ) {
    const yoy = ds.yoySummary;
    const months = ds.yoyMonthlySeries;
    const deltaSales = yoy.currentSalesInr - yoy.previousSalesInr;
    const deltaOrders = yoy.currentOrders - yoy.previousOrders;
    const chartType: DynamicChartType = plan.requestedChartType || 'grouped_bar';

    const salesChart = attachMeta(
      {
        id: `cht_yoy_${yearA}_${yearB}_${Date.now()}`,
        chart_type: chartType,
        title: `Monthly Sales Comparison: ${yoy.previousYear} vs ${yoy.currentYear}`,
        subtitle: `Annual Sales: ${fmtInr(yoy.previousSalesInr)} → ${fmtInr(yoy.currentSalesInr)} (${fmtPct(yoy.salesGrowthPct)})`,
        y_label: 'Sales (INR)',
        unit: 'INR',
        data: months.map((m) => ({
          name: m.month_label,
          [String(yoy.previousYear)]: Math.round(m.prev_year_sales_inr),
          [String(yoy.currentYear)]: Math.round(m.current_sales_inr),
          growth_pct: m.yoy_sales_pct,
        })),
        series: [
          { key: String(yoy.previousYear), label: `${yoy.previousYear} Sales`, color: '#94A3B8', unit: 'INR', renderAs: chartType === 'comparison' ? 'line' : 'bar' },
          { key: String(yoy.currentYear), label: `${yoy.currentYear} Sales`, color: CHART_PALETTE[0], unit: 'INR', renderAs: 'bar' },
        ],
        insight: `Every month in ${yoy.currentYear} outperformed ${yoy.previousYear}. Highest month was ${
          [...months].sort((a, b) => b.current_sales_inr - a.current_sales_inr)[0].month_label
        } (${fmtInr([...months].sort((a, b) => b.current_sales_inr - a.current_sales_inr)[0].current_sales_inr)}).`,
      },
      `Full Year ${yoy.previousYear} vs ${yoy.currentYear}`
    );

    const secondaryCharts: DynamicChartSpec[] = [];
    const extraUnavailable = [...unavailable];
    const extraLimitations = [...limitations];

    if (wantsStock && ds.productCatalog && ds.productCatalog.length > 0) {
      extraUnavailable.push(`Historical ${yoy.previousYear} vs ${yoy.currentYear} year-end stock snapshots`);
      extraLimitations.push(
        `Historical daily stock snapshots for ${yoy.previousYear} vs ${yoy.currentYear} are not stored in the database; showing live current stock status alongside the verified ${yoy.previousYear} vs ${yoy.currentYear} sales comparison.`
      );
      const lowStock = [...ds.productCatalog]
        .sort((a, b) => a.days_of_cover - b.days_of_cover)
        .slice(0, 10);
      secondaryCharts.push(
        attachMeta(
          {
            id: `cht_cur_stock_${Date.now()}`,
            chart_type: 'bar',
            title: 'Current Lowest Stock Cover (Top 10 Urgent SKUs)',
            subtitle: `Live stock across ${ds.productCatalog.length} SKUs (historical ${yoy.previousYear} stock not recorded)`,
            y_label: 'Days of Cover',
            unit: 'days',
            data: lowStock.map((p) => ({
              name: p.name.length > 18 ? `${p.name.slice(0, 16)}…` : p.name,
              days_cover: p.days_of_cover,
            })),
            series: [{ key: 'days_cover', label: 'Days of Cover', color: '#D97706', unit: 'days' }],
          },
          'Current Live Snapshot'
        )
      );
    }

    const totalStockVal = ds.productCatalog?.reduce((s, p) => s + p.stock_valuation_inr, 0) || 0;
    const summaryText = wantsStock
      ? `Your active database DOES have full ${yoy.previousYear} vs ${yoy.currentYear} sales & order comparisons (${fmtInr(yoy.previousSalesInr)} vs ${fmtInr(yoy.currentSalesInr)}, ${fmtPct(yoy.salesGrowthPct)} YoY; orders ${yoy.previousOrders.toLocaleString('en-IN')} → ${yoy.currentOrders.toLocaleString('en-IN')}, ${fmtPct(yoy.trafficGrowthPct)}). Note: historical ${yoy.previousYear} stock snapshots are not recorded — current live stock valuation across ${ds.productCatalog?.length || 0} SKUs is ${fmtInr(totalStockVal)}.`
      : `Comparing ${yoy.previousYear} vs ${yoy.currentYear}: sales increased ${fmtPct(yoy.salesGrowthPct)} from ${fmtInr(yoy.previousSalesInr)} to ${fmtInr(yoy.currentSalesInr)} (${deltaSales >= 0 ? '+' : ''}${fmtInr(deltaSales)}). Orders/bills rose ${fmtPct(yoy.trafficGrowthPct)} from ${yoy.previousOrders.toLocaleString('en-IN')} to ${yoy.currentOrders.toLocaleString('en-IN')} (${deltaOrders >= 0 ? '+' : ''}${deltaOrders.toLocaleString('en-IN')}).`;

    return {
      operation: 'sales_comparison',
      success: true,
      dataSource: sourceLabel,
      dataPeriod: `Full Year ${yoy.previousYear} vs ${yoy.currentYear}`,
      availableMetrics: available,
      unavailableMetrics: extraUnavailable,
      limitations: extraLimitations,
      summaryText,
      facts: [
        { label: `${yoy.previousYear} Sales`, value: fmtInr(yoy.previousSalesInr), rawValue: yoy.previousSalesInr, unit: 'INR' },
        { label: `${yoy.currentYear} Sales`, value: fmtInr(yoy.currentSalesInr), rawValue: yoy.currentSalesInr, unit: 'INR', delta: fmtPct(yoy.salesGrowthPct) },
        { label: `${yoy.previousYear} Orders`, value: yoy.previousOrders.toLocaleString('en-IN'), rawValue: yoy.previousOrders, unit: 'orders' },
        { label: `${yoy.currentYear} Orders`, value: yoy.currentOrders.toLocaleString('en-IN'), rawValue: yoy.currentOrders, unit: 'orders', delta: fmtPct(yoy.trafficGrowthPct) },
        ...(wantsStock && totalStockVal > 0
          ? [{ label: 'Current Stock Value', value: fmtInr(totalStockVal), rawValue: totalStockVal, unit: 'INR' as ChartUnit }]
          : []),
      ],
      table: {
        columns: ['Month', `${yoy.previousYear} Sales`, `${yoy.currentYear} Sales`, 'YoY %', `${yoy.previousYear} Orders`, `${yoy.currentYear} Orders`],
        rows: months.map((m) => [
          m.festival_highlight ? `${m.month_label} (${m.festival_highlight})` : m.month_label,
          fmtInr(m.prev_year_sales_inr),
          fmtInr(m.current_sales_inr),
          fmtPct(m.yoy_sales_pct),
          m.prev_year_orders.toLocaleString('en-IN'),
          m.current_orders.toLocaleString('en-IN'),
        ]),
      },
      chart: salesChart,
      secondaryCharts: secondaryCharts.length ? secondaryCharts : undefined,
      resolvedPlan: plan,
    };
  }

  // Case 3: Uploaded or custom dataset with daily rows in both years
  if (dailyA.length > 0 && dailyB.length > 0) {
    const revA = dailyA.reduce((s, d) => s + d.revenue, 0);
    const revB = dailyB.reduce((s, d) => s + d.revenue, 0);
    const ordA = dailyA.reduce((s, d) => s + d.orders, 0);
    const ordB = dailyB.reduce((s, d) => s + d.orders, 0);
    const profA = dailyA.reduce((s, d) => s + d.profit, 0);
    const profB = dailyB.reduce((s, d) => s + d.profit, 0);
    const pct = revA > 0 ? ((revB - revA) / revA) * 100 : 0;

    const byMonth = new Map<string, { a: number; b: number }>();
    dailyA.forEach((d) => {
      const mm = d.date.slice(5, 7);
      const cur = byMonth.get(mm) || { a: 0, b: 0 };
      cur.a += d.revenue;
      byMonth.set(mm, cur);
    });
    dailyB.forEach((d) => {
      const mm = d.date.slice(5, 7);
      const cur = byMonth.get(mm) || { a: 0, b: 0 };
      cur.b += d.revenue;
      byMonth.set(mm, cur);
    });

    const chart = attachMeta(
      {
        id: `cht_yoy_up_${Date.now()}`,
        chart_type: plan.requestedChartType || 'grouped_bar',
        title: `Revenue Comparison: ${yearA} vs ${yearB}`,
        subtitle: `${dailyA.length} days in ${yearA} vs ${dailyB.length} days in ${yearB} (${fmtPct(pct)})`,
        y_label: 'Revenue (INR)',
        unit: 'INR',
        data: Array.from(byMonth.entries())
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([mm, v]) => ({
            name: MONTH_NAMES[Number(mm) - 1] || mm,
            [strA]: Math.round(v.a),
            [strB]: Math.round(v.b),
          })),
        series: [
          { key: strA, label: `${yearA} Revenue`, color: '#94A3B8', unit: 'INR' },
          { key: strB, label: `${yearB} Revenue`, color: CHART_PALETTE[0], unit: 'INR' },
        ],
      },
      `${yearA} vs ${yearB}`
    );

    const extraNotes = [...limitations];
    if (dailyA.length < 30 || dailyB.length < 30) {
      extraNotes.push(`Note: uneven coverage (${yearA}: ${dailyA.length} day(s), ${yearB}: ${dailyB.length} day(s)).`);
    }
    if (wantsStock && !hasBothYearsStock) {
      extraNotes.push(`Historical stock snapshots for both ${yearA} and ${yearB} are unavailable; showing revenue comparison instead.`);
    }

    return {
      operation: 'sales_comparison',
      success: true,
      dataSource: sourceLabel,
      dataPeriod: `${yearA} (${dailyA.length}d) vs ${yearB} (${dailyB.length}d)`,
      availableMetrics: available,
      unavailableMetrics: wantsStock && !hasBothYearsStock ? [...unavailable, `Stock snapshots (${yearA} vs ${yearB})`] : unavailable,
      limitations: extraNotes,
      summaryText: `${yearB} generated ${fmtInr(revB)} across ${dailyB.length} recorded day(s) vs ${yearA} ${fmtInr(revA)} across ${dailyA.length} recorded day(s) (${fmtPct(pct)} change).`,
      facts: [
        { label: `${yearA} Revenue (${dailyA.length}d)`, value: fmtInr(revA), rawValue: revA, unit: 'INR' },
        { label: `${yearB} Revenue (${dailyB.length}d)`, value: fmtInr(revB), rawValue: revB, unit: 'INR', delta: fmtPct(pct) },
        { label: 'Orders (A → B)', value: `${ordA.toLocaleString('en-IN')} → ${ordB.toLocaleString('en-IN')}` },
        ...(ds.hasMetric.profit ? [{ label: 'Profit (A → B)', value: `${fmtInr(profA)} → ${fmtInr(profB)}` }] : []),
      ],
      chart,
      resolvedPlan: plan,
    };
  }

  // Case 4: One of the years truly isn't present in this uploaded dataset — stay honest & show real available chart!
  const availableYears = Array.from(new Set(daily.map((d) => d.date.slice(0, 4)))).sort();
  const fallbackChart = buildFallbackChart(ds, plan, daily, [], attachMeta, fullPeriodLabel);
  return {
    operation: 'sales_comparison',
    success: false,
    dataSource: sourceLabel,
    dataPeriod: fullPeriodLabel,
    availableMetrics: available,
    unavailableMetrics: [...unavailable, `${dailyA.length === 0 ? yearA : yearB} records`],
    limitations,
    summaryText: `Dataset "${ds.name}" IS loaded (${fullPeriodLabel}), covering year(s): ${availableYears.join(', ') || 'none'}. It does not contain records for both ${yearA} and ${yearB} (${yearA}: ${dailyA.length} day(s), ${yearB}: ${dailyB.length} day(s)). Showing chart of the available data instead.`,
    facts: [
      { label: 'Years Present', value: availableYears.join(', ') || 'None' },
      { label: `${yearA} Days`, value: `${dailyA.length}` },
      { label: `${yearB} Days`, value: `${dailyB.length}` },
    ],
    chart: fallbackChart,
    resolvedPlan: plan,
  };
}

function execSalesComparison(
  plan: AnalyticalQueryPlan,
  ds: StoredDataset,
  daily: DailyBucket[],
  sourceLabel: string,
  fullPeriodLabel: string,
  available: string[],
  unavailable: string[],
  limitations: string[],
  attachMeta: (s: DynamicChartSpec, p: string) => DynamicChartSpec
): BiQueryResult {
  if (plan.years && plan.years.length >= 2) {
    return execYearComparison(plan, ds, daily, sourceLabel, fullPeriodLabel, available, unavailable, limitations, attachMeta);
  }
  if (daily.length < 2) {
    return noDataResult(plan, sourceLabel, fullPeriodLabel, 'At least 2 dated periods are required to compare sales.', available, unavailable, limitations);
  }
  const latest = daily[daily.length - 1].date;
  const metric = plan.metric === 'profit' && !ds.hasMetric.profit ? 'revenue' : plan.metric;

  let groupA: DailyBucket[] = [];
  let groupB: DailyBucket[] = [];
  let labelA = 'Period A';
  let labelB = 'Period B';

  if (plan.weekdays && plan.weekdays.length >= 2) {
    const wdA = plan.weekdays[0].toLowerCase();
    const wdB = plan.weekdays[1].toLowerCase();
    // Pick the most recent week containing both days, shifting back 7 days if shiftPreviousWeek requested
    const offsetDays = plan.shiftPreviousWeek ? 7 : 0;
    const anchorEnd = addDaysIso(latest, -offsetDays);
    const anchorStart = addDaysIso(anchorEnd, -6);
    const recentWeek = daily.filter((d) => d.date >= anchorStart && d.date <= anchorEnd);
    const dayA = recentWeek.find((d) => d.weekday.toLowerCase() === wdA);
    const dayB = recentWeek.find((d) => d.weekday.toLowerCase() === wdB);

    if (dayA && dayB) {
      groupA = [dayA];
      groupB = [dayB];
      labelA = `${dayA.weekday} (${dayA.date})`;
      labelB = `${dayB.weekday} (${dayB.date})`;
    } else {
      // Fallback: average all matching weekdays in dataset
      groupA = daily.filter((d) => d.weekday.toLowerCase() === wdA);
      groupB = daily.filter((d) => d.weekday.toLowerCase() === wdB);
      labelA = `${plan.weekdays[0]}s (avg)`;
      labelB = `${plan.weekdays[1]}s (avg)`;
    }
  } else if (plan.primaryRange && plan.comparisonRange) {
    groupA = daily.filter((d) => d.date >= plan.primaryRange!.start && d.date <= plan.primaryRange!.end);
    groupB = daily.filter((d) => d.date >= plan.comparisonRange!.start && d.date <= plan.comparisonRange!.end);
    labelA = plan.primaryRange.label || `${plan.primaryRange.start}–${plan.primaryRange.end}`;
    labelB = plan.comparisonRange.label || `${plan.comparisonRange.start}–${plan.comparisonRange.end}`;
  } else if (plan.periodPreset === 'today_vs_yesterday') {
    groupA = [daily[daily.length - 2]];
    groupB = [daily[daily.length - 1]];
    labelA = `Yesterday (${groupA[0].date})`;
    labelB = `Today (${groupB[0].date})`;
  } else if (plan.periodPreset === 'this_year_vs_last_year') {
    const splitIdx = Math.max(0, daily.length - 365);
    groupB = daily.slice(splitIdx);
    groupA = daily.slice(Math.max(0, splitIdx - 365), splitIdx);
    labelA = groupA.length ? `Previous Year (${groupA[0].date.slice(0, 7)}–${groupA[groupA.length - 1].date.slice(0, 7)})` : 'Previous Year';
    labelB = groupB.length ? `This Year (${groupB[0].date.slice(0, 7)}–${groupB[groupB.length - 1].date.slice(0, 7)})` : 'This Year';
  } else if (plan.periodPreset === 'this_month_vs_last_month') {
    const curMonth = latest.slice(0, 7);
    const prevDate = new Date(`${curMonth}-01T00:00:00Z`);
    prevDate.setUTCMonth(prevDate.getUTCMonth() - 1);
    const prevMonth = prevDate.toISOString().slice(0, 7);
    groupA = daily.filter((d) => d.date.slice(0, 7) === prevMonth);
    groupB = daily.filter((d) => d.date.slice(0, 7) === curMonth);
    labelA = `Last Month (${prevMonth})`;
    labelB = `This Month (${curMonth})`;
  } else {
    // last_7d_vs_prev_7d default
    groupB = daily.slice(-7);
    groupA = daily.slice(-14, -7);
    labelA = groupA.length ? `Prev 7D (${groupA[0].date}–${groupA[groupA.length - 1].date})` : 'Previous 7D';
    labelB = groupB.length ? `Last 7D (${groupB[0].date}–${groupB[groupB.length - 1].date})` : 'Last 7D';
  }

  if (groupA.length === 0 || groupB.length === 0) {
    return noDataResult(
      plan,
      sourceLabel,
      fullPeriodLabel,
      `Could not find records for both comparison periods (${labelA} had ${groupA.length} days; ${labelB} had ${groupB.length} days). Available date range: ${fullPeriodLabel}.`,
      available,
      unavailable,
      limitations
    );
  }

  const valA = sumBucketField(groupA, metric);
  const valB = sumBucketField(groupB, metric);
  const delta = valB - valA;
  const pct = valA !== 0 ? (delta / Math.abs(valA)) * 100 : 0;

  const revA = sumBucketField(groupA, 'revenue');
  const revB = sumBucketField(groupB, 'revenue');
  const ordA = sumBucketField(groupA, 'orders');
  const ordB = sumBucketField(groupB, 'orders');
  const profA = sumBucketField(groupA, 'profit');
  const profB = sumBucketField(groupB, 'profit');

  const unit = metricUnit(metric);
  const periodLabel = `${labelA} vs ${labelB}`;
  const chartType: DynamicChartType = plan.requestedChartType || 'grouped_bar';

  const chartData = [
    { name: labelA, [metric]: Math.round(valA), orders: ordA, ...(ds.hasMetric.profit ? { profit: Math.round(profA) } : {}) },
    { name: labelB, [metric]: Math.round(valB), orders: ordB, ...(ds.hasMetric.profit ? { profit: Math.round(profB) } : {}) },
  ];

  // If comparing two multi-day ranges of similar length, build day-by-day overlay chart
  const overlayChart =
    groupA.length >= 3 && groupB.length >= 3 && !plan.weekdays
      ? attachMeta(
          {
            id: `cht_cmp_overlay_${Date.now()}`,
            chart_type: plan.requestedChartType || 'comparison',
            title: `Day-by-Day ${metricLabel(metric)}: ${labelB} vs ${labelA}`,
            subtitle: `Change: ${fmtPct(pct)} (${delta >= 0 ? '+' : ''}${formatChartValue(delta, unit)})`,
            y_label: metricLabel(metric),
            unit,
            data: groupB.map((b, i) => ({
              name: `D${i + 1} (${b.date.slice(5)})`,
              current: Math.round(sumBucketField([b], metric)),
              previous: groupA[i] ? Math.round(sumBucketField([groupA[i]], metric)) : 0,
            })),
            series: [
              { key: 'current', label: labelB, color: CHART_PALETTE[0], unit, renderAs: 'bar' },
              { key: 'previous', label: labelA, color: '#94A3B8', unit, renderAs: 'line' },
            ],
          },
          periodLabel
        )
      : attachMeta(
          {
            id: `cht_cmp_${Date.now()}`,
            chart_type: chartType,
            title: `${metricLabel(metric)} Comparison: ${labelB} vs ${labelA}`,
            subtitle: `Difference: ${fmtPct(pct)}`,
            y_label: metricLabel(metric),
            unit,
            data: chartData,
            series: [
              { key: metric, label: metricLabel(metric), color: CHART_PALETTE[0], unit },
              ...(ds.hasMetric.profit && metric === 'revenue'
                ? [{ key: 'profit', label: 'Gross Profit', color: CHART_PALETTE[1], unit: 'INR' as ChartUnit }]
                : []),
            ],
          },
          periodLabel
        );

  const directionWord = delta > 0 ? 'higher than' : delta < 0 ? 'lower than' : 'equal to';
  return {
    operation: 'sales_comparison',
    success: true,
    dataSource: sourceLabel,
    dataPeriod: periodLabel,
    availableMetrics: available,
    unavailableMetrics: unavailable,
    limitations,
    summaryText: `${labelB} generated ${formatChartValue(valB, unit)} in ${metricLabel(metric).toLowerCase()} — ${Math.abs(pct).toFixed(1)}% ${directionWord} ${labelA} (${formatChartValue(valA, unit)}), a change of ${delta >= 0 ? '+' : ''}${formatChartValue(delta, unit)}.`,
    facts: [
      { label: labelA, value: formatChartValue(valA, unit), rawValue: valA, unit },
      { label: labelB, value: formatChartValue(valB, unit), rawValue: valB, unit, delta: fmtPct(pct) },
      { label: 'Absolute Change', value: `${delta >= 0 ? '+' : ''}${formatChartValue(delta, unit)}`, rawValue: delta, unit },
      { label: 'Percentage Change', value: fmtPct(pct), rawValue: pct, unit: 'pct' },
      { label: 'Orders (A → B)', value: `${ordA.toLocaleString('en-IN')} → ${ordB.toLocaleString('en-IN')}` },
      ...(ds.hasMetric.profit
        ? [{ label: 'Profit (A → B)', value: `${fmtInr(profA)} → ${fmtInr(profB)}` }]
        : []),
    ],
    table: {
      columns: ['Period', 'Days', 'Revenue', 'Orders', ...(ds.hasMetric.profit ? ['Profit', 'Margin %'] : [])],
      rows: [
        [labelA, groupA.length, fmtInr(revA), ordA, ...(ds.hasMetric.profit ? [fmtInr(profA), `${revA > 0 ? ((profA / revA) * 100).toFixed(1) : '0.0'}%`] : [])],
        [labelB, groupB.length, fmtInr(revB), ordB, ...(ds.hasMetric.profit ? [fmtInr(profB), `${revB > 0 ? ((profB / revB) * 100).toFixed(1) : '0.0'}%`] : [])],
      ],
    },
    chart: overlayChart,
    resolvedPlan: {
      ...plan,
      primaryRange: { start: groupA[0].date, end: groupA[groupA.length - 1].date, label: labelA },
      comparisonRange: { start: groupB[0].date, end: groupB[groupB.length - 1].date, label: labelB },
    },
  };
}

function execProductRanking(
  plan: AnalyticalQueryPlan,
  products: ProductBucket[],
  sourceLabel: string,
  fullPeriodLabel: string,
  available: string[],
  unavailable: string[],
  limitations: string[],
  attachMeta: (s: DynamicChartSpec, p: string) => DynamicChartSpec
): BiQueryResult {
  if (products.length === 0) {
    return noDataResult(plan, sourceLabel, fullPeriodLabel, 'No product records found in the active dataset. Map a product column first.', available, unavailable, limitations);
  }
  const metric = plan.metric === 'profit' && !products.some((p) => p.hasProfit) ? 'revenue' : plan.metric;
  const limit = plan.limit || 10;
  const sortAsc = plan.sortOrder === 'asc';
  const sorted = [...products].sort((a, b) =>
    sortAsc
      ? getProductMetricValue(a, metric) - getProductMetricValue(b, metric)
      : getProductMetricValue(b, metric) - getProductMetricValue(a, metric)
  );
  const top = sorted.slice(0, limit);
  const totalMetric = products.reduce((s, p) => s + getProductMetricValue(p, metric), 0);
  const topShare = totalMetric > 0 ? (top.reduce((s, p) => s + getProductMetricValue(p, metric), 0) / totalMetric) * 100 : 0;
  const unit = metricUnit(metric);
  const chartType: DynamicChartType = plan.requestedChartType || 'bar';

  const chart = attachMeta(
    {
      id: `cht_rank_${Date.now()}`,
      chart_type: chartType,
      title: `${sortAsc ? 'Bottom' : 'Top'} ${top.length} Products by ${metricLabel(metric)}`,
      subtitle: `${topShare.toFixed(1)}% of total ${metricLabel(metric).toLowerCase()}`,
      y_label: metricLabel(metric),
      unit,
      data: top.map((p) => {
        const val = getProductMetricValue(p, metric);
        const share = totalMetric > 0 ? Number(((val / totalMetric) * 100).toFixed(1)) : 0;
        return {
          name: p.name.length > 22 ? `${p.name.slice(0, 20)}…` : p.name,
          [metric]: Number(val.toFixed(1)),
          share_pct: share,
          ...(p.hasProfit && metric === 'revenue' ? { profit: Math.round(p.profit) } : {}),
        };
      }),
      series: [
        { key: metric, label: metricLabel(metric), color: CHART_PALETTE[0], unit },
        ...(chartType === 'grouped_bar' || chartType === 'stacked_bar'
          ? [{ key: 'profit', label: 'Profit', color: CHART_PALETTE[1], unit: 'INR' as ChartUnit }]
          : []),
      ],
    },
    fullPeriodLabel
  );

  const leader = top[0];
  const leaderVal = getProductMetricValue(leader, metric);
  const leaderShare = totalMetric > 0 ? (leaderVal / totalMetric) * 100 : 0;

  return {
    operation: 'product_ranking',
    success: true,
    dataSource: sourceLabel,
    dataPeriod: fullPeriodLabel,
    availableMetrics: available,
    unavailableMetrics: unavailable,
    limitations,
    summaryText: `Leading product by ${metricLabel(metric).toLowerCase()} is "${leader.name}" (${formatChartValue(leaderVal, unit)}, ${leaderShare.toFixed(1)}% share). The top ${top.length} products account for ${topShare.toFixed(1)}% of total ${metricLabel(metric).toLowerCase()}.`,
    facts: [
      { label: '#1 Product', value: leader.name },
      { label: `#1 ${metricLabel(metric)}`, value: formatChartValue(leaderVal, unit), rawValue: leaderVal, unit },
      { label: `Top ${top.length} Share`, value: `${topShare.toFixed(1)}%`, rawValue: topShare, unit: 'pct' },
      { label: 'Products Analysed', value: `${products.length}` },
    ],
    table: {
      columns: ['Rank', 'Product', 'Category', 'Revenue', 'Qty', 'Share %', ...(leader.hasProfit ? ['Profit', 'Margin %'] : [])],
      rows: top.map((p, i) => [
        i + 1,
        p.name,
        p.category,
        fmtInr(p.revenue),
        Number(p.quantity.toFixed(1)),
        `${totalMetric > 0 ? ((getProductMetricValue(p, metric) / totalMetric) * 100).toFixed(1) : '0.0'}%`,
        ...(leader.hasProfit ? [fmtInr(p.profit), `${p.margin_pct.toFixed(1)}%`] : []),
      ]),
    },
    chart,
    resolvedPlan: { ...plan, products: [leader.name] },
  };
}

function execProductCompare(
  plan: AnalyticalQueryPlan,
  ds: StoredDataset,
  products: ProductBucket[],
  sourceLabel: string,
  fullPeriodLabel: string,
  available: string[],
  unavailable: string[],
  limitations: string[],
  attachMeta: (s: DynamicChartSpec, p: string) => DynamicChartSpec
): BiQueryResult {
  const matched = matchProducts(products, plan.products || []);
  if (matched.length < 2) {
    return noDataResult(
      plan,
      sourceLabel,
      fullPeriodLabel,
      `Could not match both products (${(plan.products || []).join(', ')}) in the active dataset.`,
      available,
      unavailable,
      limitations
    );
  }
  const [a, b] = matched;
  const revDiff = a.revenue - b.revenue;
  const revPct = b.revenue > 0 ? (revDiff / b.revenue) * 100 : 0;

  const chart = attachMeta(
    {
      id: `cht_pcmp_${Date.now()}`,
      chart_type: plan.requestedChartType || 'grouped_bar',
      title: `Product Comparison: ${a.name} vs ${b.name}`,
      subtitle: `${a.name} vs ${b.name} (${fmtPct(revPct)} revenue difference)`,
      y_label: 'INR',
      unit: 'INR',
      data: [
        { name: 'Revenue', [a.name]: Math.round(a.revenue), [b.name]: Math.round(b.revenue) },
        ...(a.hasProfit || b.hasProfit ? [{ name: 'Gross Profit', [a.name]: Math.round(a.profit), [b.name]: Math.round(b.profit) }] : []),
        { name: 'Quantity', [a.name]: Math.round(a.quantity), [b.name]: Math.round(b.quantity) },
      ],
      series: [
        { key: a.name, label: a.name, color: CHART_PALETTE[0], unit: 'INR' },
        { key: b.name, label: b.name, color: CHART_PALETTE[1], unit: 'INR' },
      ],
    },
    fullPeriodLabel
  );

  // Add trend comparison when transaction dates exist
  const secondaryCharts: DynamicChartSpec[] = [];
  if (ds.rows.some((r) => r.date && r.product)) {
    const mapByDate = new Map<string, { a: number; b: number }>();
    for (const r of ds.rows) {
      if (!r.date || !r.product) continue;
      const isA = r.product.toLowerCase() === a.name.toLowerCase();
      const isB = r.product.toLowerCase() === b.name.toLowerCase();
      if (!isA && !isB) continue;
      const cur = mapByDate.get(r.date) || { a: 0, b: 0 };
      if (isA) cur.a += r.revenue || 0;
      if (isB) cur.b += r.revenue || 0;
      mapByDate.set(r.date, cur);
    }
    const dates = Array.from(mapByDate.keys()).sort();
    if (dates.length >= 2) {
      secondaryCharts.push(
        attachMeta(
          {
            id: `cht_pcmp_trend_${Date.now()}`,
            chart_type: 'line',
            title: `Revenue Trend Over Time: ${a.name} vs ${b.name}`,
            subtitle: `${dates[0]} to ${dates[dates.length - 1]}`,
            y_label: 'Revenue (INR)',
            unit: 'INR',
            data: dates.map((d) => ({
              name: d.slice(5),
              [a.name]: Math.round(mapByDate.get(d)!.a),
              [b.name]: Math.round(mapByDate.get(d)!.b),
            })),
            series: [
              { key: a.name, label: a.name, color: CHART_PALETTE[0], unit: 'INR' },
              { key: b.name, label: b.name, color: CHART_PALETTE[1], unit: 'INR' },
            ],
          },
          `${dates[0]} to ${dates[dates.length - 1]}`
        )
      );
    }
  }

  return {
    operation: 'product_compare',
    success: true,
    dataSource: sourceLabel,
    dataPeriod: fullPeriodLabel,
    availableMetrics: available,
    unavailableMetrics: unavailable,
    limitations,
    summaryText: `"${a.name}" generated ${fmtInr(a.revenue)} (${Number(a.quantity.toFixed(1))} units${a.hasProfit ? `, ${a.margin_pct}% margin` : ''}) vs "${b.name}" at ${fmtInr(b.revenue)} (${Number(b.quantity.toFixed(1))} units${b.hasProfit ? `, ${b.margin_pct}% margin` : ''}) — ${a.name} is ${fmtPct(revPct)} compared to ${b.name}.`,
    facts: [
      { label: a.name, value: fmtInr(a.revenue), rawValue: a.revenue, unit: 'INR' },
      { label: b.name, value: fmtInr(b.revenue), rawValue: b.revenue, unit: 'INR' },
      { label: 'Revenue Difference', value: `${revDiff >= 0 ? '+' : ''}${fmtInr(revDiff)} (${fmtPct(revPct)})` },
      { label: 'Quantity (A vs B)', value: `${Number(a.quantity.toFixed(1))} vs ${Number(b.quantity.toFixed(1))}` },
    ],
    table: {
      columns: ['Metric', a.name, b.name, 'Diff (A - B)'],
      rows: [
        ['Revenue', fmtInr(a.revenue), fmtInr(b.revenue), `${revDiff >= 0 ? '+' : ''}${fmtInr(revDiff)}`],
        ['Quantity Sold', Number(a.quantity.toFixed(1)), Number(b.quantity.toFixed(1)), Number((a.quantity - b.quantity).toFixed(1))],
        ['Orders', a.orders, b.orders, a.orders - b.orders],
        ...(a.hasProfit || b.hasProfit
          ? [
              ['Gross Profit', fmtInr(a.profit), fmtInr(b.profit), `${a.profit - b.profit >= 0 ? '+' : ''}${fmtInr(a.profit - b.profit)}`],
              ['Margin %', `${a.margin_pct}%`, `${b.margin_pct}%`, `${(a.margin_pct - b.margin_pct).toFixed(1)}%`],
            ]
          : []),
      ],
    },
    chart,
    secondaryCharts: secondaryCharts.length ? secondaryCharts : undefined,
    resolvedPlan: { ...plan, products: [a.name, b.name] },
  };
}

function execProductDetail(
  plan: AnalyticalQueryPlan,
  ds: StoredDataset,
  products: ProductBucket[],
  sourceLabel: string,
  fullPeriodLabel: string,
  available: string[],
  unavailable: string[],
  limitations: string[],
  attachMeta: (s: DynamicChartSpec, p: string) => DynamicChartSpec
): BiQueryResult {
  const matched = matchProducts(products, plan.products || []);
  if (matched.length === 0) {
    return noDataResult(
      plan,
      sourceLabel,
      fullPeriodLabel,
      `No matching product found for "${(plan.products || []).join(', ')}" in this dataset.`,
      available,
      unavailable,
      limitations
    );
  }
  const p = matched[0];
  const txRows = ds.rows.filter((r) => r.product && r.product.toLowerCase() === p.name.toLowerCase() && r.date);
  let chart: DynamicChartSpec | undefined;
  if (txRows.length >= 2) {
    const byDate = new Map<string, number>();
    txRows.forEach((r) => byDate.set(r.date!, (byDate.get(r.date!) || 0) + (r.revenue || 0)));
    const dates = Array.from(byDate.keys()).sort();
    chart = attachMeta(
      {
        id: `cht_prod_${Date.now()}`,
        chart_type: plan.requestedChartType || 'line',
        title: `${p.name} — Sales Trend`,
        subtitle: `Category: ${p.category}`,
        y_label: 'Revenue (INR)',
        unit: 'INR',
        data: dates.map((d) => ({ name: d.slice(5), revenue: Math.round(byDate.get(d)!) })),
        series: [{ key: 'revenue', label: 'Revenue', color: CHART_PALETTE[0], unit: 'INR' }],
      },
      `${dates[0]} to ${dates[dates.length - 1]}`
    );
  }

  return {
    operation: 'product_detail',
    success: true,
    dataSource: sourceLabel,
    dataPeriod: fullPeriodLabel,
    availableMetrics: available,
    unavailableMetrics: unavailable,
    limitations,
    summaryText: `${p.name} (${p.category}): revenue ${fmtInr(p.revenue)}, ${Number(p.quantity.toFixed(1))} units sold across ${p.orders} orders${p.hasProfit ? `, gross profit ${fmtInr(p.profit)} (${p.margin_pct}% margin)` : ''}${p.stock !== null ? `, current stock ${p.stock}` : ''}${p.days_of_cover !== null ? ` (${p.days_of_cover} days cover)` : ''}.`,
    facts: [
      { label: 'Revenue', value: fmtInr(p.revenue), rawValue: p.revenue, unit: 'INR' },
      { label: 'Quantity Sold', value: String(Number(p.quantity.toFixed(1))), rawValue: p.quantity, unit: 'units' },
      ...(p.hasProfit ? [{ label: 'Gross Profit', value: `${fmtInr(p.profit)} (${p.margin_pct}%)`, rawValue: p.profit, unit: 'INR' as ChartUnit }] : []),
      ...(p.stock !== null ? [{ label: 'Current Stock', value: String(p.stock), rawValue: p.stock, unit: 'units' as ChartUnit }] : []),
      ...(p.days_of_cover !== null ? [{ label: 'Days of Cover', value: `${p.days_of_cover}d`, rawValue: p.days_of_cover, unit: 'days' as ChartUnit }] : []),
    ],
    chart,
    resolvedPlan: { ...plan, products: [p.name] },
  };
}

function execHighMarginLowSales(
  plan: AnalyticalQueryPlan,
  ds: StoredDataset,
  products: ProductBucket[],
  sourceLabel: string,
  fullPeriodLabel: string,
  available: string[],
  unavailable: string[],
  limitations: string[],
  attachMeta: (s: DynamicChartSpec, p: string) => DynamicChartSpec
): BiQueryResult {
  if (!products.some((p) => p.hasProfit) || !ds.hasMetric.profit) {
    return noDataResult(plan, sourceLabel, fullPeriodLabel, 'High-margin / low-sales analysis requires profit or cost + price columns.', available, unavailable, limitations);
  }
  const revs = products.map((p) => p.revenue).sort((a, b) => a - b);
  const margins = products.map((p) => p.margin_pct).sort((a, b) => a - b);
  const medianRev = revs[Math.floor(revs.length / 2)] || 0;
  const medianMargin = margins[Math.floor(margins.length / 2)] || 0;

  const gems = products
    .filter((p) => p.margin_pct >= medianMargin && p.revenue <= medianRev)
    .sort((a, b) => b.margin_pct - a.margin_pct)
    .slice(0, plan.limit || 10);

  const chart = attachMeta(
    {
      id: `cht_gems_${Date.now()}`,
      chart_type: plan.requestedChartType || 'scatter',
      title: 'Product Revenue vs Profit Margin % (High-Margin Low-Sales Gems)',
      subtitle: `Median revenue: ${fmtInr(medianRev)} · Median margin: ${medianMargin.toFixed(1)}%`,
      unit: 'number',
      data: products.slice(0, 60).map((p) => ({
        name: p.name,
        revenue: Math.round(p.revenue),
        margin_pct: p.margin_pct,
      })),
      series: [{ key: 'margin_pct', label: 'Margin %', color: CHART_PALETTE[1], unit: 'pct' }],
      scatterKeys: {
        xKey: 'revenue',
        yKey: 'margin_pct',
        xLabel: 'Revenue (INR)',
        yLabel: 'Margin %',
        nameKey: 'name',
      },
    },
    fullPeriodLabel
  );

  return {
    operation: 'high_margin_low_sales',
    success: true,
    dataSource: sourceLabel,
    dataPeriod: fullPeriodLabel,
    availableMetrics: available,
    unavailableMetrics: unavailable,
    limitations,
    summaryText: `Identified ${gems.length} products with above-median profit margin (≥${medianMargin.toFixed(1)}%) and below-median revenue (≤${fmtInr(medianRev)}). Promoting these items increases profit without inflating stock cost.`,
    facts: [
      { label: 'Identified Gems', value: `${gems.length} SKUs` },
      { label: 'Median Margin', value: `${medianMargin.toFixed(1)}%`, unit: 'pct' },
      { label: 'Median Revenue', value: fmtInr(medianRev), unit: 'INR' },
      ...(gems[0] ? [{ label: 'Top Margin Gem', value: `${gems[0].name} (${gems[0].margin_pct}%)` }] : []),
    ],
    table: {
      columns: ['Product', 'Category', 'Revenue', 'Margin %', 'Profit', 'Qty'],
      rows: gems.map((p) => [p.name, p.category, fmtInr(p.revenue), `${p.margin_pct.toFixed(1)}%`, fmtInr(p.profit), Number(p.quantity.toFixed(1))]),
    },
    chart,
    resolvedPlan: plan,
  };
}

function execDecliningProducts(
  plan: AnalyticalQueryPlan,
  ds: StoredDataset,
  products: ProductBucket[],
  sourceLabel: string,
  fullPeriodLabel: string,
  available: string[],
  unavailable: string[],
  limitations: string[],
  attachMeta: (s: DynamicChartSpec, p: string) => DynamicChartSpec
): BiQueryResult {
  // Application DB has days_since_last_sale & margin_change_pct
  if (ds.sourceKind === 'database') {
    const declining = [...products]
      .filter((p) => (p.days_since_last_sale || 0) >= 30 || p.margin_change_pct < -0.5)
      .sort((a, b) => (b.days_since_last_sale || 0) - (a.days_since_last_sale || 0) || a.margin_change_pct - b.margin_change_pct)
      .slice(0, plan.limit || 10);
    const chart = attachMeta(
      {
        id: `cht_dec_${Date.now()}`,
        chart_type: plan.requestedChartType || 'bar',
        title: 'Slow / Declining Products (Days Since Last Sale)',
        subtitle: `${declining.length} products flagged with 30+ idle days or margin drop`,
        y_label: 'Days Idle',
        unit: 'days',
        data: declining.map((p) => ({
          name: p.name.length > 20 ? `${p.name.slice(0, 18)}…` : p.name,
          days_idle: p.days_since_last_sale || 0,
        })),
        series: [{ key: 'days_idle', label: 'Days Since Last Sale', color: '#E11D48', unit: 'days' }],
      },
      fullPeriodLabel
    );
    return {
      operation: 'declining_products',
      success: true,
      dataSource: sourceLabel,
      dataPeriod: fullPeriodLabel,
      availableMetrics: available,
      unavailableMetrics: unavailable,
      limitations,
      summaryText: `Found ${declining.length} declining or idle products (30+ days without sale or declining margin). Review reorders and shelf visibility.`,
      facts: [
        { label: 'Flagged Products', value: `${declining.length}` },
        ...(declining[0] ? [{ label: 'Longest Idle', value: `${declining[0].name} (${declining[0].days_since_last_sale}d)` }] : []),
      ],
      table: {
        columns: ['Product', 'Category', 'Days Idle', 'Margin Shift', 'Stock', 'Revenue (30D)'],
        rows: declining.map((p) => [p.name, p.category, `${p.days_since_last_sale || 0}d`, `${p.margin_change_pct}%`, p.stock ?? '—', fmtInr(p.revenue)]),
      },
      chart,
      resolvedPlan: plan,
    };
  }

  // Uploaded dataset: compute actual period-over-period decline between first half and second half!
  const dates = Array.from(new Set(ds.rows.map((r) => r.date).filter((d): d is string => Boolean(d)))).sort();
  if (dates.length < 4) {
    return noDataResult(plan, sourceLabel, fullPeriodLabel, 'Need at least 4 distinct dates in uploaded dataset to detect declining product trends.', available, unavailable, limitations);
  }
  const mid = dates[Math.floor(dates.length / 2)];
  const firstHalf = new Map<string, number>();
  const secondHalf = new Map<string, number>();
  for (const r of ds.rows) {
    if (!r.product || !r.date || r.revenue === null) continue;
    if (r.date < mid) firstHalf.set(r.product, (firstHalf.get(r.product) || 0) + r.revenue);
    else secondHalf.set(r.product, (secondHalf.get(r.product) || 0) + r.revenue);
  }
  const changes = Array.from(firstHalf.entries())
    .map(([name, prev]) => {
      const cur = secondHalf.get(name) || 0;
      const pct = prev > 0 ? ((cur - prev) / prev) * 100 : 0;
      return { name, prev, cur, delta: cur - prev, pct: Number(pct.toFixed(1)) };
    })
    .filter((x) => x.delta < 0)
    .sort((a, b) => a.pct - b.pct)
    .slice(0, plan.limit || 10);

  const chart = attachMeta(
    {
      id: `cht_dec_up_${Date.now()}`,
      chart_type: plan.requestedChartType || 'grouped_bar',
      title: 'Products With Declining Sales (First Half vs Second Half)',
      subtitle: `Split date: ${mid}`,
      y_label: 'Revenue (INR)',
      unit: 'INR',
      data: changes.map((c) => ({
        name: c.name.length > 18 ? `${c.name.slice(0, 16)}…` : c.name,
        first_half: Math.round(c.prev),
        second_half: Math.round(c.cur),
      })),
      series: [
        { key: 'first_half', label: `Before ${mid}`, color: '#94A3B8', unit: 'INR' },
        { key: 'second_half', label: `From ${mid}`, color: '#E11D48', unit: 'INR' },
      ],
    },
    fullPeriodLabel
  );

  return {
    operation: 'declining_products',
    success: true,
    dataSource: sourceLabel,
    dataPeriod: fullPeriodLabel,
    availableMetrics: available,
    unavailableMetrics: unavailable,
    limitations,
    summaryText: changes.length
      ? `${changes.length} product(s) declined between the first half (before ${mid}) and second half (from ${mid}). Steepest drop: "${changes[0].name}" (${changes[0].pct}%).`
      : `No products declined between the first half and second half of ${fullPeriodLabel}.`,
    facts: [
      { label: 'Declining Products', value: `${changes.length}` },
      ...(changes[0] ? [{ label: 'Steepest Drop', value: `${changes[0].name} (${changes[0].pct}%)` }] : []),
    ],
    table: {
      columns: ['Product', `Before ${mid}`, `From ${mid}`, 'Change %'],
      rows: changes.map((c) => [c.name, fmtInr(c.prev), fmtInr(c.cur), `${c.pct}%`]),
    },
    chart: changes.length ? chart : undefined,
    resolvedPlan: plan,
  };
}

function execCategoryBreakdown(
  plan: AnalyticalQueryPlan,
  products: ProductBucket[],
  sourceLabel: string,
  fullPeriodLabel: string,
  available: string[],
  unavailable: string[],
  limitations: string[],
  attachMeta: (s: DynamicChartSpec, p: string) => DynamicChartSpec
): BiQueryResult {
  if (products.length === 0) {
    return noDataResult(plan, sourceLabel, fullPeriodLabel, 'No category records available in this dataset.', available, unavailable, limitations);
  }
  const map = new Map<string, { category: string; revenue: number; profit: number; quantity: number; orders: number; hasProfit: boolean }>();
  for (const p of products) {
    const cur = map.get(p.category) || { category: p.category, revenue: 0, profit: 0, quantity: 0, orders: 0, hasProfit: false };
    cur.revenue += p.revenue;
    cur.profit += p.profit;
    cur.quantity += p.quantity;
    cur.orders += p.orders;
    if (p.hasProfit) cur.hasProfit = true;
    map.set(p.category, cur);
  }
  const list = Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
  const totalRev = list.reduce((s, c) => s + c.revenue, 0);
  const chartType: DynamicChartType = plan.requestedChartType || 'donut';

  const chart = attachMeta(
    {
      id: `cht_cat_${Date.now()}`,
      chart_type: chartType,
      title: `Category Breakdown (${metricLabel(plan.metric)})`,
      subtitle: `${list.length} categories · Total Revenue ${fmtInr(totalRev)}`,
      y_label: 'INR',
      unit: 'INR',
      data: list.map((c) => ({
        name: c.category,
        revenue: Math.round(c.revenue),
        profit: Math.round(c.profit),
        margin_pct: c.revenue > 0 ? Number(((c.profit / c.revenue) * 100).toFixed(1)) : 0,
      })),
      series: [
        { key: 'revenue', label: 'Revenue', color: CHART_PALETTE[0], unit: 'INR' },
        ...(list.some((c) => c.hasProfit) && ['grouped_bar', 'stacked_bar', 'comparison', 'multi_series'].includes(chartType)
          ? [{ key: 'profit', label: 'Profit', color: CHART_PALETTE[1], unit: 'INR' as ChartUnit }]
          : []),
      ],
    },
    fullPeriodLabel
  );

  return {
    operation: 'category_breakdown',
    success: true,
    dataSource: sourceLabel,
    dataPeriod: fullPeriodLabel,
    availableMetrics: available,
    unavailableMetrics: unavailable,
    limitations,
    summaryText: `Top category is "${list[0].category}" generating ${fmtInr(list[0].revenue)} (${totalRev > 0 ? ((list[0].revenue / totalRev) * 100).toFixed(1) : '0.0'}% share) across ${list.length} categories.`,
    facts: [
      { label: 'Top Category', value: list[0].category },
      { label: 'Top Share', value: `${totalRev > 0 ? ((list[0].revenue / totalRev) * 100).toFixed(1) : '0.0'}%`, unit: 'pct' },
      { label: 'Categories', value: `${list.length}` },
    ],
    table: {
      columns: ['Category', 'Revenue', 'Share %', ...(list.some((c) => c.hasProfit) ? ['Profit', 'Margin %'] : [])],
      rows: list.map((c) => [
        c.category,
        fmtInr(c.revenue),
        `${totalRev > 0 ? ((c.revenue / totalRev) * 100).toFixed(1) : '0.0'}%`,
        ...(list.some((x) => x.hasProfit) ? [fmtInr(c.profit), `${c.revenue > 0 ? ((c.profit / c.revenue) * 100).toFixed(1) : '0.0'}%`] : []),
      ]),
    },
    chart,
    resolvedPlan: plan,
  };
}

function execWeekdayVsWeekend(
  plan: AnalyticalQueryPlan,
  daily: DailyBucket[],
  sourceLabel: string,
  fullPeriodLabel: string,
  available: string[],
  unavailable: string[],
  limitations: string[],
  attachMeta: (s: DynamicChartSpec, p: string) => DynamicChartSpec
): BiQueryResult {
  if (daily.length === 0) {
    return noDataResult(plan, sourceLabel, fullPeriodLabel, 'No dated rows available for weekday vs weekend analysis.', available, unavailable, limitations);
  }
  const weekdays = daily.filter((d) => d.weekday !== 'Saturday' && d.weekday !== 'Sunday');
  const weekends = daily.filter((d) => d.weekday === 'Saturday' || d.weekday === 'Sunday');
  const wdAvgRev = weekdays.length ? weekdays.reduce((s, d) => s + d.revenue, 0) / weekdays.length : 0;
  const weAvgRev = weekends.length ? weekends.reduce((s, d) => s + d.revenue, 0) / weekends.length : 0;
  const wdAvgOrd = weekdays.length ? weekdays.reduce((s, d) => s + d.orders, 0) / weekdays.length : 0;
  const weAvgOrd = weekends.length ? weekends.reduce((s, d) => s + d.orders, 0) / weekends.length : 0;
  const lift = wdAvgRev > 0 ? ((weAvgRev - wdAvgRev) / wdAvgRev) * 100 : 0;

  const chart = attachMeta(
    {
      id: `cht_wknd_${Date.now()}`,
      chart_type: plan.requestedChartType || 'comparison',
      title: 'Weekday vs Weekend Average Daily Sales',
      subtitle: `Weekend revenue is ${fmtPct(lift)} vs weekday average`,
      y_label: 'Avg Daily Revenue (INR)',
      unit: 'INR',
      data: [
        { name: `Weekday (${weekdays.length}d)`, revenue: Math.round(wdAvgRev), orders: Math.round(wdAvgOrd) },
        { name: `Weekend (${weekends.length}d)`, revenue: Math.round(weAvgRev), orders: Math.round(weAvgOrd) },
      ],
      series: [
        { key: 'revenue', label: 'Avg Daily Revenue', color: CHART_PALETTE[0], unit: 'INR', yAxisId: 'left' },
        { key: 'orders', label: 'Avg Daily Orders', color: CHART_PALETTE[1], unit: 'orders', yAxisId: 'right', renderAs: 'line' },
      ],
    },
    fullPeriodLabel
  );

  return {
    operation: 'weekday_vs_weekend',
    success: true,
    dataSource: sourceLabel,
    dataPeriod: fullPeriodLabel,
    availableMetrics: available,
    unavailableMetrics: unavailable,
    limitations,
    summaryText: `Weekend days average ${fmtInr(weAvgRev)}/day (${weAvgOrd.toFixed(1)} orders/day) compared to ${fmtInr(wdAvgRev)}/day (${wdAvgOrd.toFixed(1)} orders/day) on weekdays — a ${fmtPct(lift)} difference.`,
    facts: [
      { label: 'Weekday Avg/Day', value: fmtInr(wdAvgRev), rawValue: wdAvgRev, unit: 'INR' },
      { label: 'Weekend Avg/Day', value: fmtInr(weAvgRev), rawValue: weAvgRev, unit: 'INR', delta: fmtPct(lift) },
      { label: 'Weekday Avg Orders', value: wdAvgOrd.toFixed(1), unit: 'orders' },
      { label: 'Weekend Avg Orders', value: weAvgOrd.toFixed(1), unit: 'orders' },
    ],
    chart,
    resolvedPlan: plan,
  };
}

function execBusiestPeriods(
  plan: AnalyticalQueryPlan,
  daily: DailyBucket[],
  sourceLabel: string,
  fullPeriodLabel: string,
  available: string[],
  unavailable: string[],
  limitations: string[],
  attachMeta: (s: DynamicChartSpec, p: string) => DynamicChartSpec
): BiQueryResult {
  if (daily.length === 0) {
    return noDataResult(plan, sourceLabel, fullPeriodLabel, 'No dated rows available to compute busiest sales periods.', available, unavailable, limitations);
  }
  const byWd = new Map<string, { days: number; revenue: number; orders: number }>();
  daily.forEach((d) => {
    const cur = byWd.get(d.weekday) || { days: 0, revenue: 0, orders: 0 };
    cur.days += 1;
    cur.revenue += d.revenue;
    cur.orders += d.orders;
    byWd.set(d.weekday, cur);
  });
  const ordered = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
    .filter((w) => byWd.has(w))
    .map((w) => {
      const s = byWd.get(w)!;
      return {
        name: w.slice(0, 3),
        fullName: w,
        avg_revenue: Math.round(s.revenue / s.days),
        avg_orders: Number((s.orders / s.days).toFixed(1)),
      };
    });
  const busiest = [...ordered].sort((a, b) => b.avg_revenue - a.avg_revenue)[0];
  const quietest = [...ordered].sort((a, b) => a.avg_revenue - b.avg_revenue)[0];

  const chart = attachMeta(
    {
      id: `cht_busy_${Date.now()}`,
      chart_type: plan.requestedChartType || 'bar',
      title: 'Average Sales & Orders by Day of Week',
      subtitle: `Busiest: ${busiest.fullName} · Quietest: ${quietest.fullName}`,
      y_label: 'Avg Revenue (INR)',
      unit: 'INR',
      data: ordered,
      series: [{ key: 'avg_revenue', label: 'Avg Daily Revenue', color: CHART_PALETTE[0], unit: 'INR' }],
    },
    fullPeriodLabel
  );

  return {
    operation: 'busiest_periods',
    success: true,
    dataSource: sourceLabel,
    dataPeriod: fullPeriodLabel,
    availableMetrics: available,
    unavailableMetrics: unavailable,
    limitations,
    summaryText: `Busiest day of the week is ${busiest.fullName} (avg ${fmtInr(busiest.avg_revenue)} & ${busiest.avg_orders} orders/day). Quietest day is ${quietest.fullName} (avg ${fmtInr(quietest.avg_revenue)} & ${quietest.avg_orders} orders/day).`,
    facts: [
      { label: 'Busiest Day', value: busiest.fullName },
      { label: 'Busiest Avg Rev', value: fmtInr(busiest.avg_revenue), unit: 'INR' },
      { label: 'Quietest Day', value: quietest.fullName },
      { label: 'Quietest Avg Rev', value: fmtInr(quietest.avg_revenue), unit: 'INR' },
    ],
    table: {
      columns: ['Weekday', 'Avg Revenue', 'Avg Orders'],
      rows: ordered.map((d) => [d.fullName, fmtInr(d.avg_revenue), d.avg_orders]),
    },
    chart,
    resolvedPlan: plan,
  };
}

function execSingleWeekday(
  plan: AnalyticalQueryPlan,
  daily: DailyBucket[],
  sourceLabel: string,
  fullPeriodLabel: string,
  available: string[],
  unavailable: string[],
  limitations: string[],
  attachMeta: (s: DynamicChartSpec, p: string) => DynamicChartSpec
): BiQueryResult {
  const targetWd = plan.weekdays![0];
  const targetLower = targetWd.toLowerCase();
  const baseWindow = plan.primaryRange
    ? daily.filter(
        (d) =>
          (!plan.primaryRange?.start || d.date >= plan.primaryRange.start) &&
          (!plan.primaryRange?.end || d.date <= plan.primaryRange.end)
      )
    : daily;

  const matched = baseWindow.filter((d) => {
    const wd = (d.weekday || getWeekdayFromIso(d.date) || '').toLowerCase();
    return wd === targetLower || wd.startsWith(targetLower.slice(0, 3));
  });

  if (matched.length === 0) {
    return noDataResult(
      plan,
      sourceLabel,
      fullPeriodLabel,
      `No ${targetWd} records found inside ${plan.primaryRange?.label || fullPeriodLabel}.`,
      available,
      unavailable,
      limitations
    );
  }

  const periodLabel = `${targetWd}s (${matched[0].date} to ${matched[matched.length - 1].date})`;
  const hasProfit = matched.some((d) => d.hasProfit);
  const totalRev = matched.reduce((s, d) => s + d.revenue, 0);
  const avgRev = totalRev / matched.length;
  const totalOrd = matched.reduce((s, d) => s + d.orders, 0);
  const avgOrd = totalOrd / matched.length;
  const totalProf = matched.reduce((s, d) => s + d.profit, 0);
  const overallAvg = baseWindow.length ? baseWindow.reduce((s, d) => s + d.revenue, 0) / baseWindow.length : 0;
  const deltaVsOverall = overallAvg > 0 ? ((avgRev - overallAvg) / overallAvg) * 100 : 0;

  const best = [...matched].sort((a, b) => b.revenue - a.revenue)[0];
  const lowest = [...matched].sort((a, b) => a.revenue - b.revenue)[0];

  // Plot latest 24 matching weekdays (or all if <=24) for readability
  const chartSlice = matched.slice(-24);
  const defaultType: DynamicChartType = plan.requestedChartType || (hasProfit ? 'multi_series' : 'bar');
  const includeProfit =
    hasProfit && !['pie', 'donut', 'radial_bar', 'treemap', 'funnel', 'waterfall'].includes(defaultType) &&
    (defaultType === 'multi_series' || plan.secondaryMetric === 'profit' || plan.metric === 'profit');

  const chart = attachMeta(
    {
      id: `cht_wd_${targetLower}_${Date.now()}`,
      chart_type: defaultType,
      title: `${targetWd} Sales Performance (${chartSlice.length} of ${matched.length} ${targetWd}s)`,
      subtitle: `Avg ${fmtInr(avgRev)}/${targetWd} (${fmtPct(deltaVsOverall)} vs overall daily avg ${fmtInr(overallAvg)})`,
      y_label: plan.metric === 'orders' ? 'Orders' : 'INR',
      unit: plan.metric === 'orders' ? 'orders' : 'INR',
      data: chartSlice.map((d) => ({
        name: d.date.slice(2),
        revenue: Math.round(d.revenue),
        ...(hasProfit ? { profit: Math.round(d.profit) } : {}),
        orders: d.orders,
      })),
      series:
        plan.metric === 'orders'
          ? [{ key: 'orders', label: `${targetWd} Orders`, color: CHART_PALETTE[0], unit: 'orders' }]
          : [
              {
                key: 'revenue',
                label: `${targetWd} Revenue`,
                color: CHART_PALETTE[0],
                unit: 'INR',
                renderAs: defaultType === 'multi_series' ? 'bar' : undefined,
              },
              ...(includeProfit
                ? [{ key: 'profit', label: `${targetWd} Profit`, color: CHART_PALETTE[1], unit: 'INR' as ChartUnit, renderAs: 'line' as const }]
                : []),
            ],
      insight: `Peak ${targetWd}: ${best.date} (${fmtInr(best.revenue)}). Lowest ${targetWd}: ${lowest.date} (${fmtInr(lowest.revenue)}).`,
    },
    periodLabel
  );

  // Secondary chart: Target weekday vs all 7 days of the week
  const byWd = new Map<string, { days: number; rev: number }>();
  baseWindow.forEach((d) => {
    const wd = d.weekday || getWeekdayFromIso(d.date) || '';
    const fullWd = WEEKDAYS.find((w) => w.toLowerCase().startsWith(wd.toLowerCase().slice(0, 3))) || wd;
    if (!fullWd) return;
    const cur = byWd.get(fullWd) || { days: 0, rev: 0 };
    cur.days += 1;
    cur.rev += d.revenue;
    byWd.set(fullWd, cur);
  });
  const compareAllChart = attachMeta(
    {
      id: `cht_wd_cmp_${Date.now()}`,
      chart_type: 'bar',
      title: `Avg Revenue: ${targetWd} vs All Days of Week`,
      subtitle: `${targetWd} averages ${fmtInr(avgRev)} (${fmtPct(deltaVsOverall)} vs store daily average)`,
      y_label: 'Avg Daily Revenue (INR)',
      unit: 'INR',
      data: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
        .filter((w) => byWd.has(w))
        .map((w) => {
          const s = byWd.get(w)!;
          return { name: w.slice(0, 3), avg_revenue: Math.round(s.rev / s.days) };
        }),
      series: [{ key: 'avg_revenue', label: 'Avg Daily Revenue', color: CHART_PALETTE[1], unit: 'INR' }],
    },
    fullPeriodLabel
  );

  return {
    operation: 'time_series',
    success: true,
    dataSource: sourceLabel,
    dataPeriod: periodLabel,
    availableMetrics: available,
    unavailableMetrics: unavailable,
    limitations,
    summaryText: `Across ${matched.length} ${targetWd}(s) from ${matched[0].date} to ${matched[matched.length - 1].date}, total revenue was ${fmtInr(totalRev)} — averaging ${fmtInr(avgRev)} per ${targetWd} (${fmtPct(deltaVsOverall)} vs overall daily average of ${fmtInr(overallAvg)}) and ${avgOrd.toFixed(1)} orders/${targetWd}.${hasProfit ? ` Gross profit totaled ${fmtInr(totalProf)} (${totalRev > 0 ? ((totalProf / totalRev) * 100).toFixed(1) : '0.0'}% margin).` : ''} Highest ${targetWd}: ${best.date} (${fmtInr(best.revenue)}); lowest: ${lowest.date} (${fmtInr(lowest.revenue)}).`,
    facts: [
      { label: `${targetWd}s Recorded`, value: `${matched.length}`, rawValue: matched.length, unit: 'number' },
      { label: `Total ${targetWd} Rev`, value: fmtInr(totalRev), rawValue: totalRev, unit: 'INR' },
      { label: `Avg ${targetWd} Rev`, value: fmtInr(avgRev), rawValue: avgRev, unit: 'INR', delta: fmtPct(deltaVsOverall) },
      { label: `Avg ${targetWd} Orders`, value: avgOrd.toFixed(1), rawValue: avgOrd, unit: 'orders' },
      { label: `Best ${targetWd}`, value: `${best.date} (${fmtInr(best.revenue)})`, rawValue: best.revenue, unit: 'INR' },
      ...(hasProfit ? [{ label: `${targetWd} Profit`, value: fmtInr(totalProf), rawValue: totalProf, unit: 'INR' as ChartUnit }] : []),
    ],
    table: {
      columns: ['Date', 'Revenue', 'Orders', ...(hasProfit ? ['Profit'] : [])],
      rows: [...matched]
        .slice(-12)
        .reverse()
        .map((d) => [d.date, fmtInr(d.revenue), d.orders, ...(hasProfit ? [fmtInr(d.profit)] : [])]),
    },
    chart,
    secondaryCharts: [compareAllChart],
    resolvedPlan: plan,
  };
}

function execTimeSeries(
  plan: AnalyticalQueryPlan,
  daily: DailyBucket[],
  sourceLabel: string,
  fullPeriodLabel: string,
  available: string[],
  unavailable: string[],
  limitations: string[],
  attachMeta: (s: DynamicChartSpec, p: string) => DynamicChartSpec
): BiQueryResult {
  if (daily.length === 0) {
    return noDataResult(plan, sourceLabel, fullPeriodLabel, 'No dated rows available for time-series visualization.', available, unavailable, limitations);
  }
  const hasProfit = daily.some((d) => d.hasProfit);
  let window = daily;
  if (plan.primaryRange) {
    window = daily.filter(
      (d) =>
        (!plan.primaryRange?.start || d.date >= plan.primaryRange.start) &&
        (!plan.primaryRange?.end || d.date <= plan.primaryRange.end)
    );
  } else if (plan.periodPreset === 'last_30d') window = daily.slice(-30);
  else if (plan.periodPreset === 'last_90d') window = daily.slice(-90);
  else if (plan.periodPreset === 'last_365d') window = daily.slice(-365);
  else if (plan.periodPreset === 'last_730d') window = daily.slice(-730);
  else if (plan.periodPreset === 'last_1095d') window = daily.slice(-1095);
  else if (plan.limit && plan.limit > 0) window = daily.slice(-plan.limit);

  if (window.length === 0) {
    return noDataResult(
      plan,
      sourceLabel,
      fullPeriodLabel,
      `No dated rows found inside the requested range${plan.primaryRange ? ` (${plan.primaryRange.start} to ${plan.primaryRange.end})` : ''}. Available dataset range: ${fullPeriodLabel}.`,
      available,
      unavailable,
      limitations
    );
  }

  const periodLabel = `${window[0].date} to ${window[window.length - 1].date}`;
  const gran = plan.granularity || (window.length > 60 ? 'monthly' : 'daily');
  const spansMultipleYears = window[0].date.slice(0, 4) !== window[window.length - 1].date.slice(0, 4);

  // Single-day view: compare that day against prior day, same weekday average, and overall daily average!
  if (window.length === 1) {
    const targetDay = window[0]!;
    const idxInAll = daily.findIndex((d) => d.date === targetDay.date);
    const prevDay = idxInAll > 0 ? daily[idxInAll - 1]! : null;
    const sameWdDays = daily.filter((d) => d.weekday === targetDay.weekday);
    const sameWdAvgRev = sameWdDays.length
      ? sameWdDays.reduce((s, d) => s + d.revenue, 0) / sameWdDays.length
      : targetDay.revenue;
    const sameWdAvgProf = sameWdDays.length
      ? sameWdDays.reduce((s, d) => s + d.profit, 0) / sameWdDays.length
      : targetDay.profit;
    const storeAvgRev = daily.reduce((s, d) => s + d.revenue, 0) / Math.max(1, daily.length);
    const storeAvgProf = daily.reduce((s, d) => s + d.profit, 0) / Math.max(1, daily.length);
    const vsStoreAvgPct = storeAvgRev > 0 ? ((targetDay.revenue - storeAvgRev) / storeAvgRev) * 100 : 0;
    const vsWeekdayAvgPct = sameWdAvgRev > 0 ? ((targetDay.revenue - sameWdAvgRev) / sameWdAvgRev) * 100 : 0;
    const marginPct = targetDay.revenue > 0 ? (targetDay.profit / targetDay.revenue) * 100 : 0;
    const aov = targetDay.orders > 0 ? Math.round(targetDay.revenue / targetDay.orders) : 0;

    const singleChartData = [
      {
        name: `${targetDay.date} (${targetDay.weekday.slice(0, 3)})`,
        revenue: Math.round(targetDay.revenue),
        ...(hasProfit ? { profit: Math.round(targetDay.profit) } : {}),
        orders: targetDay.orders,
      },
      ...(prevDay
        ? [
            {
              name: `Prev Day (${prevDay.date.slice(5)})`,
              revenue: Math.round(prevDay.revenue),
              ...(hasProfit ? { profit: Math.round(prevDay.profit) } : {}),
              orders: prevDay.orders,
            },
          ]
        : []),
      {
        name: `${targetDay.weekday.slice(0, 3)} Avg`,
        revenue: Math.round(sameWdAvgRev),
        ...(hasProfit ? { profit: Math.round(sameWdAvgProf) } : {}),
      },
      {
        name: 'Store Daily Avg',
        revenue: Math.round(storeAvgRev),
        ...(hasProfit ? { profit: Math.round(storeAvgProf) } : {}),
      },
    ];

    const singleChart = attachMeta(
      {
        id: `cht_day_${Date.now()}`,
        chart_type: 'bar',
        title: `Sales on ${targetDay.date} (${targetDay.weekday}) vs Benchmarks`,
        subtitle: `Revenue ${fmtInr(targetDay.revenue)} · ${fmtPct(vsWeekdayAvgPct)} vs ${targetDay.weekday} avg`,
        y_label: 'INR',
        unit: 'INR',
        data: singleChartData,
        series: [
          { key: 'revenue', label: 'Revenue', color: CHART_PALETTE[0], unit: 'INR' },
          ...(hasProfit ? [{ key: 'profit', label: 'Gross Profit', color: CHART_PALETTE[1], unit: 'INR' as ChartUnit }] : []),
        ],
      },
      targetDay.date
    );

    return {
      operation: 'time_series',
      success: true,
      dataSource: sourceLabel,
      dataPeriod: `${targetDay.date} (${targetDay.weekday})`,
      availableMetrics: available,
      unavailableMetrics: unavailable,
      limitations,
      summaryText: `On ${targetDay.date} (${targetDay.weekday}), the store recorded ${fmtInr(targetDay.revenue)} in revenue across ${targetDay.orders.toLocaleString('en-IN')} orders (avg bill ${fmtInr(aov)})${hasProfit ? ` and ${fmtInr(targetDay.profit)} gross profit (${marginPct.toFixed(1)}% margin)` : ''} — ${fmtPct(vsWeekdayAvgPct)} vs the ${targetDay.weekday} average (${fmtInr(sameWdAvgRev)}) and ${fmtPct(vsStoreAvgPct)} vs the overall daily average (${fmtInr(storeAvgRev)}).`,
      facts: [
        { label: 'Date', value: `${targetDay.date} (${targetDay.weekday})` },
        { label: 'Revenue', value: fmtInr(targetDay.revenue), rawValue: targetDay.revenue, unit: 'INR', delta: fmtPct(vsStoreAvgPct) },
        ...(hasProfit ? [{ label: 'Gross Profit', value: `${fmtInr(targetDay.profit)} (${marginPct.toFixed(1)}%)`, rawValue: targetDay.profit, unit: 'INR' as ChartUnit }] : []),
        { label: 'Orders', value: targetDay.orders.toLocaleString('en-IN'), rawValue: targetDay.orders, unit: 'orders' },
        { label: 'Avg Bill Value', value: fmtInr(aov), rawValue: aov, unit: 'INR' },
      ],
      table: {
        columns: ['Date', 'Weekday', 'Revenue', 'Orders', ...(hasProfit ? ['Profit', 'Margin %'] : [])],
        rows: [
          [
            targetDay.date,
            targetDay.weekday,
            fmtInr(targetDay.revenue),
            targetDay.orders.toLocaleString('en-IN'),
            ...(hasProfit ? [fmtInr(targetDay.profit), `${marginPct.toFixed(1)}%`] : []),
          ],
          ...(prevDay
            ? [
                [
                  prevDay.date,
                  `${prevDay.weekday} (Prior Day)`,
                  fmtInr(prevDay.revenue),
                  prevDay.orders.toLocaleString('en-IN'),
                  ...(hasProfit ? [fmtInr(prevDay.profit), `${prevDay.revenue > 0 ? ((prevDay.profit / prevDay.revenue) * 100).toFixed(1) : '0.0'}%`] : []),
                ],
              ]
            : []),
        ],
      },
      chart: singleChart,
      resolvedPlan: plan,
    };
  }

  let chartData: Array<Record<string, string | number | null>> = [];
  if (gran === 'monthly') {
    const byMonth = new Map<string, { revenue: number; profit: number; orders: number }>();
    window.forEach((d) => {
      const m = d.date.slice(0, 7);
      const cur = byMonth.get(m) || { revenue: 0, profit: 0, orders: 0 };
      cur.revenue += d.revenue;
      cur.profit += d.profit;
      cur.orders += d.orders;
      byMonth.set(m, cur);
    });
    chartData = Array.from(byMonth.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([m, v]) => {
        const [, mm] = m.split('-');
        return {
          name: `${MONTH_NAMES[Number(mm) - 1] || mm} ${m.slice(2, 4)}`,
          revenue: Math.round(v.revenue),
          ...(hasProfit ? { profit: Math.round(v.profit) } : {}),
          orders: v.orders,
        };
      });
  } else {
    chartData = window.map((d) => ({
      name: spansMultipleYears ? d.date.slice(2) : d.date.slice(5),
      revenue: Math.round(d.revenue),
      ...(hasProfit ? { profit: Math.round(d.profit) } : {}),
      orders: d.orders,
    }));
  }

  const dualProfit = hasProfit && (plan.secondaryMetric === 'profit' || plan.requestedChartType === 'multi_series');
  const chartType: DynamicChartType = plan.requestedChartType || (dualProfit ? 'multi_series' : gran === 'monthly' ? 'bar' : 'line');

  const chart = attachMeta(
    {
      id: `cht_ts_${Date.now()}`,
      chart_type: chartType,
      title: `${gran === 'monthly' ? 'Monthly' : 'Daily'} Revenue${dualProfit ? ' & Profit' : ''} (${periodLabel})`,
      subtitle: `${chartData.length} ${gran === 'monthly' ? 'months' : 'days'}`,
      y_label: 'INR',
      unit: 'INR',
      data: chartData,
      series: [
        { key: 'revenue', label: 'Revenue', color: CHART_PALETTE[0], unit: 'INR', renderAs: chartType === 'multi_series' ? 'bar' : undefined },
        ...(dualProfit && !['pie', 'donut', 'radial_bar', 'treemap', 'funnel', 'waterfall'].includes(chartType)
          ? [{ key: 'profit', label: 'Gross Profit', color: CHART_PALETTE[1], unit: 'INR' as ChartUnit, renderAs: 'line' as const }]
          : []),
      ],
    },
    periodLabel
  );

  const totalRev = window.reduce((s, d) => s + d.revenue, 0);
  const totalProf = window.reduce((s, d) => s + d.profit, 0);
  const totalOrders = window.reduce((s, d) => s + d.orders, 0);
  const bestDay = [...window].sort((a, b) => b.revenue - a.revenue)[0];
  const tableRows =
    gran === 'monthly'
      ? chartData.slice(-36).map((r) => [
          String(r.name),
          fmtInr(Number(r.revenue || 0)),
          Number(r.orders || 0).toLocaleString('en-IN'),
          ...(hasProfit ? [fmtInr(Number(r.profit || 0))] : []),
        ])
      : window.slice(-45).map((d) => [
          d.date,
          d.weekday,
          fmtInr(d.revenue),
          d.orders.toLocaleString('en-IN'),
          ...(hasProfit ? [fmtInr(d.profit)] : []),
        ]);

  return {
    operation: 'time_series',
    success: true,
    dataSource: sourceLabel,
    dataPeriod: periodLabel,
    availableMetrics: available,
    unavailableMetrics: unavailable,
    limitations,
    summaryText: `Showing ${gran} sales for ${periodLabel} (${window.length} days): total revenue ${fmtInr(totalRev)} (${totalOrders.toLocaleString('en-IN')} orders, avg ${fmtInr(totalRev / Math.max(1, window.length))}/day)${hasProfit ? `, gross profit ${fmtInr(totalProf)} (${totalRev > 0 ? ((totalProf / totalRev) * 100).toFixed(1) : '0.0'}% margin)` : ''}${bestDay && window.length > 1 ? `. Peak day: ${bestDay.date} (${fmtInr(bestDay.revenue)})` : ''}.`,
    facts: [
      { label: 'Total Revenue', value: fmtInr(totalRev), rawValue: totalRev, unit: 'INR' },
      ...(hasProfit ? [{ label: 'Gross Profit', value: fmtInr(totalProf), rawValue: totalProf, unit: 'INR' as ChartUnit }] : []),
      { label: 'Total Orders', value: totalOrders.toLocaleString('en-IN'), rawValue: totalOrders, unit: 'orders' },
      { label: 'Avg Daily Rev', value: fmtInr(totalRev / Math.max(1, window.length)), unit: 'INR' },
      { label: 'Days Covered', value: `${window.length}` },
    ],
    table: {
      columns:
        gran === 'monthly'
          ? ['Month', 'Revenue', 'Orders', ...(hasProfit ? ['Profit'] : [])]
          : ['Date', 'Weekday', 'Revenue', 'Orders', ...(hasProfit ? ['Profit'] : [])],
      rows: tableRows,
    },
    chart,
    resolvedPlan: plan,
  };
}

function execWeekdaySeries(
  plan: AnalyticalQueryPlan,
  daily: DailyBucket[],
  sourceLabel: string,
  fullPeriodLabel: string,
  available: string[],
  unavailable: string[],
  limitations: string[],
  attachMeta: (s: DynamicChartSpec, p: string) => DynamicChartSpec
): BiQueryResult {
  const targetWeekday = plan.weekdays?.[0] || 'Monday';
  const filteredByRange = plan.primaryRange
    ? daily.filter(
        (d) =>
          (!plan.primaryRange?.start || d.date >= plan.primaryRange.start) &&
          (!plan.primaryRange?.end || d.date <= plan.primaryRange.end)
      )
    : daily;
  const allMatches = filteredByRange.filter((d) => d.weekday.toLowerCase() === targetWeekday.toLowerCase());
  if (allMatches.length === 0) {
    return noDataResult(
      plan,
      sourceLabel,
      fullPeriodLabel,
      `No ${targetWeekday} records found${plan.primaryRange ? ` between ${plan.primaryRange.start} and ${plan.primaryRange.end}` : ''}. Available dataset range: ${fullPeriodLabel}.`,
      available,
      unavailable,
      limitations
    );
  }
  const count = Math.min(allMatches.length, Math.max(1, plan.limit || 8));
  const selected = allMatches.slice(-count);
  const allSameWeekday = daily.filter((d) => d.weekday.toLowerCase() === targetWeekday.toLowerCase());
  const baselineAvg =
    allSameWeekday.length > 0 ? allSameWeekday.reduce((s, d) => s + d.revenue, 0) / allSameWeekday.length : 0;

  const hasProfit = selected.some((d) => d.hasProfit);
  const totalRev = selected.reduce((s, d) => s + d.revenue, 0);
  const totalProf = selected.reduce((s, d) => s + d.profit, 0);
  const totalOrd = selected.reduce((s, d) => s + d.orders, 0);
  const avgRev = totalRev / selected.length;
  const vsBaselinePct = baselineAvg > 0 ? ((avgRev - baselineAvg) / baselineAvg) * 100 : 0;
  const periodLabel = `${selected[0]!.date} to ${selected[selected.length - 1]!.date} (Last ${selected.length} ${targetWeekday}s)`;

  const chart = attachMeta(
    {
      id: `cht_wds_${Date.now()}`,
      chart_type: plan.requestedChartType || 'bar',
      title: `Sales on Last ${selected.length} ${targetWeekday}s`,
      subtitle: `${selected[0]!.date} to ${selected[selected.length - 1]!.date} · Avg ${fmtInr(avgRev)} (${fmtPct(vsBaselinePct)} vs all ${targetWeekday}s)`,
      y_label: 'Revenue (INR)',
      unit: 'INR',
      data: selected.map((d) => ({
        name: d.date,
        revenue: Math.round(d.revenue),
        ...(hasProfit ? { profit: Math.round(d.profit) } : {}),
        orders: d.orders,
        baseline: Math.round(baselineAvg),
      })),
      series: [
        { key: 'revenue', label: `${targetWeekday} Revenue`, color: CHART_PALETTE[0], unit: 'INR' },
        ...(hasProfit && (plan.metric === 'profit' || plan.secondaryMetric === 'profit')
          ? [{ key: 'profit', label: 'Gross Profit', color: CHART_PALETTE[1], unit: 'INR' as ChartUnit, renderAs: 'line' as const }]
          : []),
      ],
    },
    periodLabel
  );

  return {
    operation: 'weekday_series',
    success: true,
    dataSource: sourceLabel,
    dataPeriod: periodLabel,
    availableMetrics: available,
    unavailableMetrics: unavailable,
    limitations,
    summaryText: `Last ${selected.length} ${targetWeekday}(s) (${selected[0]!.date} to ${selected[selected.length - 1]!.date}) generated ${fmtInr(totalRev)} total revenue (average ${fmtInr(avgRev)} per ${targetWeekday}, ${fmtPct(vsBaselinePct)} vs ${fmtInr(baselineAvg)} overall ${targetWeekday} average) across ${totalOrd.toLocaleString('en-IN')} orders${hasProfit ? ` and ${fmtInr(totalProf)} gross profit` : ''}.`,
    facts: [
      { label: `${targetWeekday}s Analysed`, value: `${selected.length}` },
      { label: 'Total Revenue', value: fmtInr(totalRev), rawValue: totalRev, unit: 'INR' },
      { label: `Avg / ${targetWeekday}`, value: fmtInr(avgRev), rawValue: avgRev, unit: 'INR', delta: fmtPct(vsBaselinePct) },
      { label: 'Total Orders', value: totalOrd.toLocaleString('en-IN'), rawValue: totalOrd, unit: 'orders' },
      ...(hasProfit ? [{ label: 'Gross Profit', value: fmtInr(totalProf), rawValue: totalProf, unit: 'INR' as ChartUnit }] : []),
    ],
    table: {
      columns: ['Date', 'Weekday', 'Revenue', 'Orders', ...(hasProfit ? ['Profit', 'Margin %'] : [])],
      rows: selected.map((d) => [
        d.date,
        d.weekday,
        fmtInr(d.revenue),
        d.orders.toLocaleString('en-IN'),
        ...(hasProfit ? [fmtInr(d.profit), `${d.revenue > 0 ? ((d.profit / d.revenue) * 100).toFixed(1) : '0.0'}%`] : []),
      ]),
    },
    chart,
    resolvedPlan: plan,
  };
}

function execAnomalyDetection(
  plan: AnalyticalQueryPlan,
  daily: DailyBucket[],
  ds: StoredDataset,
  sourceLabel: string,
  fullPeriodLabel: string,
  available: string[],
  unavailable: string[],
  limitations: string[],
  attachMeta: (s: DynamicChartSpec, p: string) => DynamicChartSpec
): BiQueryResult {
  const anomalies = ds.intelligence.anomalies;
  const chart =
    daily.length >= 4
      ? attachMeta(
          {
            id: `cht_anom_${Date.now()}`,
            chart_type: 'line',
            title: 'Daily Revenue Trend & Detected Outliers',
            subtitle: `${anomalies.length} unusual point(s) flagged via z-score`,
            y_label: 'Revenue (INR)',
            unit: 'INR',
            data: daily.slice(-60).map((d) => ({
              name: d.date.slice(5),
              revenue: Math.round(d.revenue),
              mean: Math.round(daily.reduce((s, x) => s + x.revenue, 0) / daily.length),
            })),
            series: [
              { key: 'revenue', label: 'Daily Revenue', color: CHART_PALETTE[0], unit: 'INR' },
              { key: 'mean', label: 'Dataset Mean', color: '#94A3B8', unit: 'INR' },
            ],
          },
          fullPeriodLabel
        )
      : undefined;

  return {
    operation: 'anomaly_detection',
    success: true,
    dataSource: sourceLabel,
    dataPeriod: fullPeriodLabel,
    availableMetrics: available,
    unavailableMetrics: unavailable,
    limitations,
    summaryText:
      anomalies.length > 0
        ? `Detected ${anomalies.length} unusual revenue/value point(s) (|z-score| ≥ 2.2). Most extreme: ${anomalies[0].description}`
        : `No statistically unusual spikes or drops detected across ${ds.rowCount} records.`,
    facts: [
      { label: 'Anomalies Flagged', value: `${anomalies.length}` },
      ...(anomalies[0] ? [{ label: 'Strongest Outlier', value: `${anomalies[0].label || anomalies[0].date} (z=${anomalies[0].zScore})` }] : []),
    ],
    table: anomalies.length
      ? {
          columns: ['Date / Row', 'Metric', 'Value', 'Expected Mean', 'Z-Score', 'Type'],
          rows: anomalies.map((a) => [a.date || a.label || `Row ${a.rowIndex + 1}`, a.column, fmtInr(a.value), fmtInr(a.expectedMean), a.zScore, a.direction.toUpperCase()]),
        }
      : undefined,
    chart,
    resolvedPlan: plan,
  };
}

function execDistribution(
  plan: AnalyticalQueryPlan,
  daily: DailyBucket[],
  ds: StoredDataset,
  sourceLabel: string,
  fullPeriodLabel: string,
  available: string[],
  unavailable: string[],
  limitations: string[],
  attachMeta: (s: DynamicChartSpec, p: string) => DynamicChartSpec
): BiQueryResult {
  const vals =
    daily.length >= 5
      ? daily.map((d) => d.revenue)
      : ds.rows.map((r) => r.revenue).filter((v): v is number => v !== null);
  const bins = buildHistogramBins(vals, 8);
  if (bins.length === 0) {
    return noDataResult(plan, sourceLabel, fullPeriodLabel, 'No numeric revenue values found to construct a histogram.', available, unavailable, limitations);
  }
  const chart = attachMeta(
    {
      id: `cht_hist_${Date.now()}`,
      chart_type: 'histogram',
      title: `Distribution of ${daily.length >= 5 ? 'Daily Revenue' : 'Order Revenue'}`,
      subtitle: `${vals.length} observations across ${bins.length} bins`,
      y_label: 'Frequency',
      unit: 'number',
      data: bins.map((b) => ({ name: b.name, frequency: b.count })),
      series: [{ key: 'frequency', label: 'Frequency', color: CHART_PALETTE[0], unit: 'number' }],
    },
    fullPeriodLabel
  );
  return {
    operation: 'distribution',
    success: true,
    dataSource: sourceLabel,
    dataPeriod: fullPeriodLabel,
    availableMetrics: available,
    unavailableMetrics: unavailable,
    limitations,
    summaryText: `Histogram distribution across ${vals.length} observations, binned into ${bins.length} equal ranges.`,
    facts: [
      { label: 'Observations', value: `${vals.length}` },
      { label: 'Min', value: fmtInr(Math.min(...vals)), unit: 'INR' },
      { label: 'Max', value: fmtInr(Math.max(...vals)), unit: 'INR' },
    ],
    chart,
    resolvedPlan: plan,
  };
}

function execScatter(
  plan: AnalyticalQueryPlan,
  products: ProductBucket[],
  daily: DailyBucket[],
  sourceLabel: string,
  fullPeriodLabel: string,
  available: string[],
  unavailable: string[],
  limitations: string[],
  attachMeta: (s: DynamicChartSpec, p: string) => DynamicChartSpec
): BiQueryResult {
  const useProducts = products.length >= 4 && products.some((p) => p.hasProfit);
  const data = useProducts
    ? products.slice(0, 80).map((p) => ({ name: p.name, x: Math.round(p.revenue), y: p.margin_pct }))
    : daily.slice(0, 120).map((d) => ({ name: d.date, x: d.orders, y: Math.round(d.revenue) }));

  if (data.length < 3) {
    return noDataResult(plan, sourceLabel, fullPeriodLabel, 'Need at least 3 paired numeric observations for a scatter plot.', available, unavailable, limitations);
  }
  const chart = attachMeta(
    {
      id: `cht_scat_${Date.now()}`,
      chart_type: 'scatter',
      title: useProducts ? 'Product Revenue vs Margin % Scatter' : 'Daily Orders vs Revenue Scatter',
      subtitle: `${data.length} data points`,
      unit: 'number',
      data,
      series: [{ key: 'y', label: useProducts ? 'Margin %' : 'Revenue', color: CHART_PALETTE[0] }],
      scatterKeys: useProducts
        ? { xKey: 'x', yKey: 'y', xLabel: 'Revenue (INR)', yLabel: 'Margin %', nameKey: 'name' }
        : { xKey: 'x', yKey: 'y', xLabel: 'Orders', yLabel: 'Revenue (INR)', nameKey: 'name' },
    },
    fullPeriodLabel
  );
  return {
    operation: 'scatter_analysis',
    success: true,
    dataSource: sourceLabel,
    dataPeriod: fullPeriodLabel,
    availableMetrics: available,
    unavailableMetrics: unavailable,
    limitations,
    summaryText: `Generated scatter plot of ${useProducts ? 'product revenue vs profit margin %' : 'daily orders vs revenue'} across ${data.length} data points.`,
    facts: [{ label: 'Data Points', value: `${data.length}` }],
    chart,
    resolvedPlan: plan,
  };
}

function execHeatmap(
  plan: AnalyticalQueryPlan,
  daily: DailyBucket[],
  sourceLabel: string,
  fullPeriodLabel: string,
  available: string[],
  unavailable: string[],
  limitations: string[],
  attachMeta: (s: DynamicChartSpec, p: string) => DynamicChartSpec
): BiQueryResult {
  if (daily.length < 7) {
    return noDataResult(plan, sourceLabel, fullPeriodLabel, 'Need at least 7 days of dated records to build a weekday × month heatmap.', available, unavailable, limitations);
  }
  const months = Array.from(new Set(daily.map((d) => d.date.slice(0, 7)))).sort().slice(-8);
  const wds = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const cells: Array<{ x: string; y: string; value: number }> = [];
  months.forEach((m) => {
    wds.forEach((wd) => {
      const matching = daily.filter((d) => d.date.slice(0, 7) === m && d.weekday.slice(0, 3) === wd);
      const avg = matching.length ? Math.round(matching.reduce((s, d) => s + d.revenue, 0) / matching.length) : 0;
      cells.push({ x: wd, y: m, value: avg });
    });
  });

  const chart = attachMeta(
    {
      id: `cht_hm_${Date.now()}`,
      chart_type: 'heatmap',
      title: 'Average Daily Revenue Heatmap (Month × Weekday)',
      subtitle: 'Darker cells represent higher average daily revenue',
      unit: 'INR',
      data: [],
      series: [],
      heatmapMeta: {
        xCategories: wds,
        yCategories: months,
        valueUnit: 'INR',
        cells,
      },
    },
    fullPeriodLabel
  );

  return {
    operation: 'heatmap_analysis',
    success: true,
    dataSource: sourceLabel,
    dataPeriod: fullPeriodLabel,
    availableMetrics: available,
    unavailableMetrics: unavailable,
    limitations,
    summaryText: `Heatmap displays average daily revenue across ${months.length} month(s) and 7 days of the week.`,
    facts: [{ label: 'Months Shown', value: `${months.length}` }],
    chart,
    resolvedPlan: plan,
  };
}

function execCustomerPatterns(
  plan: AnalyticalQueryPlan,
  ds: StoredDataset,
  sourceLabel: string,
  fullPeriodLabel: string,
  available: string[],
  unavailable: string[],
  limitations: string[],
  attachMeta: (s: DynamicChartSpec, p: string) => DynamicChartSpec
): BiQueryResult {
  // Application DB customers
  if (ds.customers && ds.customers.length > 0) {
    const custs = ds.customers;
    const totalSpend = custs.reduce((s, c) => s + c.total_spend_inr, 0);
    const repeat = custs.filter((c) => c.visits_90d > 1).length;
    const inactive = custs.filter((c) => c.days_since_last_visit >= 45).length;
    const top = [...custs].sort((a, b) => b.total_spend_inr - a.total_spend_inr).slice(0, 8);
    const chart = attachMeta(
      {
        id: `cht_cust_${Date.now()}`,
        chart_type: plan.requestedChartType || 'bar',
        title: 'Top Customers by Total Spend',
        subtitle: `${custs.length} profiled customers · ${repeat} repeat shoppers`,
        y_label: 'Total Spend (INR)',
        unit: 'INR',
        data: top.map((c) => ({ name: c.name.split(' ')[0], spend: c.total_spend_inr, visits: c.visits_90d })),
        series: [{ key: 'spend', label: 'Spend (INR)', color: CHART_PALETTE[0], unit: 'INR' }],
      },
      fullPeriodLabel
    );
    return {
      operation: 'customer_patterns',
      success: true,
      dataSource: sourceLabel,
      dataPeriod: fullPeriodLabel,
      availableMetrics: available,
      unavailableMetrics: unavailable,
      limitations,
      summaryText: `Across ${custs.length} profiled customers, total spend is ${fmtInr(totalSpend)} (repeat rate ${((repeat / custs.length) * 100).toFixed(1)}%, ${inactive} inactive ≥45d). Top shopper: ${top[0].name} (${fmtInr(top[0].total_spend_inr)} across ${top[0].visits_90d} visits).`,
      facts: [
        { label: 'Profiled Customers', value: `${custs.length}` },
        { label: 'Repeat Rate', value: `${((repeat / custs.length) * 100).toFixed(1)}%`, unit: 'pct' },
        { label: 'Inactive (45D+)', value: `${inactive}` },
        { label: 'Top Customer Spend', value: fmtInr(top[0].total_spend_inr), unit: 'INR' },
      ],
      table: {
        columns: ['Customer', 'Segment', 'Visits', 'Total Spend', 'Avg Bill', 'Days Idle'],
        rows: top.map((c) => [c.name, c.segment, c.visits_90d, fmtInr(c.total_spend_inr), fmtInr(c.avg_bill_inr), `${c.days_since_last_visit}d`]),
      },
      chart,
      resolvedPlan: plan,
    };
  }

  // Uploaded dataset customer aggregation
  if (!ds.hasMetric.customer) {
    return noDataResult(plan, sourceLabel, fullPeriodLabel, 'Customer pattern analysis requires a customer_id column, which is not mapped in this dataset.', available, unavailable, limitations);
  }
  const map = new Map<string, { id: string; spend: number; orders: Set<string>; rows: number }>();
  ds.rows.forEach((r) => {
    if (!r.customer_id) return;
    const cur = map.get(r.customer_id) || { id: r.customer_id, spend: 0, orders: new Set<string>(), rows: 0 };
    cur.spend += r.revenue || 0;
    cur.rows += 1;
    if (r.order_id) cur.orders.add(r.order_id);
    map.set(r.customer_id, cur);
  });
  const list = Array.from(map.values())
    .map((c) => ({ id: c.id, spend: c.spend, visits: c.orders.size || c.rows }))
    .sort((a, b) => b.spend - a.spend);
  const repeat = list.filter((c) => c.visits > 1).length;
  const chart = attachMeta(
    {
      id: `cht_cust_up_${Date.now()}`,
      chart_type: 'bar',
      title: 'Top Customers by Revenue (Uploaded Dataset)',
      subtitle: `${list.length} unique customers`,
      y_label: 'Revenue (INR)',
      unit: 'INR',
      data: list.slice(0, 10).map((c) => ({ name: c.id, spend: Math.round(c.spend) })),
      series: [{ key: 'spend', label: 'Revenue', color: CHART_PALETTE[0], unit: 'INR' }],
    },
    fullPeriodLabel
  );
  return {
    operation: 'customer_patterns',
    success: true,
    dataSource: sourceLabel,
    dataPeriod: fullPeriodLabel,
    availableMetrics: available,
    unavailableMetrics: unavailable,
    limitations,
    summaryText: `Found ${list.length} unique customer IDs (${repeat} repeat customers, ${((repeat / Math.max(1, list.length)) * 100).toFixed(1)}% repeat rate). Highest spender: ${list[0].id} (${fmtInr(list[0].spend)} across ${list[0].visits} orders).`,
    facts: [
      { label: 'Unique Customers', value: `${list.length}` },
      { label: 'Repeat Rate', value: `${((repeat / Math.max(1, list.length)) * 100).toFixed(1)}%`, unit: 'pct' },
      { label: 'Top Customer', value: `${list[0].id} (${fmtInr(list[0].spend)})` },
    ],
    chart,
    resolvedPlan: plan,
  };
}

function execInventoryHealth(
  plan: AnalyticalQueryPlan,
  ds: StoredDataset,
  products: ProductBucket[],
  sourceLabel: string,
  fullPeriodLabel: string,
  available: string[],
  unavailable: string[],
  limitations: string[],
  attachMeta: (s: DynamicChartSpec, p: string) => DynamicChartSpec
): BiQueryResult {
  if (!ds.hasMetric.stock) {
    return noDataResult(plan, sourceLabel, fullPeriodLabel, 'Inventory analysis requires stock/quantity columns, which are not mapped in this dataset.', available, unavailable, limitations);
  }
  const lowItems = products
    .filter((p) => p.stock !== null && ((p.days_of_cover !== null && p.days_of_cover <= 5) || p.stock <= 20))
    .sort((a, b) => (a.days_of_cover ?? a.stock ?? 999) - (b.days_of_cover ?? b.stock ?? 999))
    .slice(0, 10);
  const chart = attachMeta(
    {
      id: `cht_inv_${Date.now()}`,
      chart_type: 'bar',
      title: 'Lowest Stock Items Requiring Attention',
      subtitle: `${lowItems.length} low-stock item(s)`,
      y_label: lowItems.some((i) => i.days_of_cover !== null) ? 'Days of Cover' : 'Stock Units',
      unit: lowItems.some((i) => i.days_of_cover !== null) ? 'days' : 'units',
      data: lowItems.map((p) => ({
        name: p.name.length > 18 ? `${p.name.slice(0, 16)}…` : p.name,
        value: p.days_of_cover !== null ? p.days_of_cover : p.stock || 0,
      })),
      series: [{ key: 'value', label: lowItems.some((i) => i.days_of_cover !== null) ? 'Days of Cover' : 'Stock', color: '#D97706' }],
    },
    fullPeriodLabel
  );
  return {
    operation: 'inventory_health',
    success: true,
    dataSource: sourceLabel,
    dataPeriod: fullPeriodLabel,
    availableMetrics: available,
    unavailableMetrics: unavailable,
    limitations,
    summaryText: `Found ${lowItems.length} low-stock / urgent reorder item(s)${lowItems[0] ? `, led by "${lowItems[0].name}" (${lowItems[0].stock} on hand${lowItems[0].days_of_cover !== null ? `, ${lowItems[0].days_of_cover}d cover` : ''})` : ''}.`,
    facts: [
      { label: 'Low Stock SKUs', value: `${lowItems.length}` },
      ...(ds.batches?.length ? [{ label: 'Expiring Batches', value: `${ds.batches.length}` }] : []),
    ],
    table: {
      columns: ['Product', 'Category', 'Stock', 'Days Cover', 'Revenue'],
      rows: lowItems.map((p) => [p.name, p.category, p.stock ?? '—', p.days_of_cover !== null ? `${p.days_of_cover}d` : '—', fmtInr(p.revenue)]),
    },
    chart,
    resolvedPlan: plan,
  };
}

function execDatasetCompare(
  dsA: StoredDataset,
  dsB: StoredDataset,
  sourceLabel: string,
  periodA: string,
  available: string[],
  unavailable: string[],
  limitations: string[]
): BiQueryResult {
  const dailyA = getDailyBuckets(dsA);
  const dailyB = getDailyBuckets(dsB);
  const revA = dailyA.reduce((s, d) => s + d.revenue, 0);
  const revB = dailyB.reduce((s, d) => s + d.revenue, 0);
  const ordA = dailyA.reduce((s, d) => s + d.orders, 0);
  const ordB = dailyB.reduce((s, d) => s + d.orders, 0);
  const profA = dailyA.reduce((s, d) => s + d.profit, 0);
  const profB = dailyB.reduce((s, d) => s + d.profit, 0);

  const avgDailyA = dailyA.length ? revA / dailyA.length : 0;
  const avgDailyB = dailyB.length ? revB / dailyB.length : 0;

  return {
    operation: 'dataset_compare',
    success: true,
    dataSource: `Combined: ${sourceLabel} vs ${dsB.name}`,
    dataPeriod: `${periodA} vs ${dsB.intelligence.dateRange ? `${dsB.intelligence.dateRange.start} to ${dsB.intelligence.dateRange.end}` : `${dsB.rowCount} rows`}`,
    availableMetrics: available,
    unavailableMetrics: unavailable,
    limitations: [...limitations, 'Cross-dataset comparison aligns aggregate metrics; verify overlapping date ranges and currency units.'],
    summaryText: `${dsA.name}: ${fmtInr(revA)} total (${fmtInr(avgDailyA)}/day, ${ordA} orders) vs ${dsB.name}: ${fmtInr(revB)} total (${fmtInr(avgDailyB)}/day, ${ordB} orders).`,
    facts: [
      { label: `${dsA.name} Revenue`, value: fmtInr(revA), unit: 'INR' },
      { label: `${dsB.name} Revenue`, value: fmtInr(revB), unit: 'INR' },
      { label: 'Avg Daily (A vs B)', value: `${fmtInr(avgDailyA)} vs ${fmtInr(avgDailyB)}` },
    ],
    table: {
      columns: ['Metric', dsA.name, dsB.name],
      rows: [
        ['Records / Days', dailyA.length || dsA.rowCount, dailyB.length || dsB.rowCount],
        ['Total Revenue', fmtInr(revA), fmtInr(revB)],
        ['Avg Daily Revenue', fmtInr(avgDailyA), fmtInr(avgDailyB)],
        ['Total Orders', ordA, ordB],
        ['Total Profit', dsA.hasMetric.profit ? fmtInr(profA) : 'N/A', dsB.hasMetric.profit ? fmtInr(profB) : 'N/A'],
      ],
    },
    chart: {
      id: `cht_ds_cmp_${Date.now()}`,
      chart_type: 'grouped_bar',
      title: `Dataset Comparison: ${dsA.name} vs ${dsB.name}`,
      subtitle: 'Average daily revenue & total comparison',
      y_label: 'INR',
      unit: 'INR',
      data: [
        { name: 'Avg Daily Rev', [dsA.name]: Math.round(avgDailyA), [dsB.name]: Math.round(avgDailyB) },
        { name: 'Total Revenue', [dsA.name]: Math.round(revA), [dsB.name]: Math.round(revB) },
      ],
      series: [
        { key: dsA.name, label: dsA.name, color: CHART_PALETTE[0], unit: 'INR' },
        { key: dsB.name, label: dsB.name, color: CHART_PALETTE[1], unit: 'INR' },
      ],
      dataSourceLabel: `Combined: ${dsA.name} vs ${dsB.name}`,
    },
    resolvedPlan: { operation: 'dataset_compare', metric: 'revenue', compareDatasetId: dsB.id },
  };
}

// ---------------------------------------------------------------------------
// Real Data-Backed AI Business Advisor Audit Engine (ZERO hardcoded advice!)
// ---------------------------------------------------------------------------

export function runAdvisorAudit(
  ds: StoredDataset,
  filters?: {
    periodPreset?: '7d' | '30d' | '90d' | '365d' | '730d' | '1095d' | 'all' | 'custom';
    customDays?: number;
    startDate?: string;
    endDate?: string;
    category?: string;
    product?: string;
    area?: string;
  }
): DataBackedRecommendation[] {
  const recs: DataBackedRecommendation[] = [];
  const sourceLabel = ds.sourceKind === 'database'
    ? `${ds.name}${ds.isSyntheticDemo ? ' (Synthetic Demo DB)' : ''}`
    : `Uploaded File: ${ds.filename}`;

  const allDaily = getDailyBuckets(ds);
  let daily = allDaily;
  if (filters?.periodPreset === 'custom' && allDaily.length > 0) {
    if (filters.startDate || filters.endDate) {
      daily = allDaily.filter(
        (d) =>
          (!filters.startDate || d.date >= filters.startDate) &&
          (!filters.endDate || d.date <= filters.endDate)
      );
    } else if (filters.customDays && filters.customDays > 0) {
      daily = allDaily.slice(-Math.min(allDaily.length, Math.max(1, Math.round(filters.customDays))));
    }
  } else if (filters?.periodPreset && filters.periodPreset !== 'all' && allDaily.length > 0) {
    const n =
      filters.periodPreset === '7d'
        ? 7
        : filters.periodPreset === '30d'
        ? 30
        : filters.periodPreset === '90d'
        ? 90
        : filters.periodPreset === '1095d'
        ? 1095
        : filters.periodPreset === '730d'
        ? 730
        : 365;
    daily = allDaily.slice(-n);
  }
  const customRange =
    filters?.periodPreset === 'custom' && daily.length > 0
      ? { start: daily[0].date, end: daily[daily.length - 1].date }
      : undefined;
  const periodLabel = daily.length ? `${daily[0].date} to ${daily[daily.length - 1].date}` : `${ds.rowCount} rows`;
  const categoriesFilter = filters?.category && filters.category !== 'all' ? [filters.category] : undefined;
  let products = getProductBuckets(ds, customRange, categoriesFilter);
  if (filters?.product && filters.product !== 'all') {
    products = products.filter((p) => p.product_id === filters.product || p.name === filters.product);
  }

  // 1) Sales trend / decline driver analysis
  if (allDaily.length >= 14) {
    const cur7 = allDaily.slice(-7);
    const prev7 = allDaily.slice(-14, -7);
    const curRev = cur7.reduce((s, d) => s + d.revenue, 0);
    const prevRev = prev7.reduce((s, d) => s + d.revenue, 0);
    const curOrd = cur7.reduce((s, d) => s + d.orders, 0);
    const prevOrd = prev7.reduce((s, d) => s + d.orders, 0);
    const pctRev = prevRev > 0 ? ((curRev - prevRev) / prevRev) * 100 : 0;
    const pctOrd = prevOrd > 0 ? ((curOrd - prevOrd) / prevOrd) * 100 : 0;
    const curAov = curOrd > 0 ? curRev / curOrd : 0;
    const prevAov = prevOrd > 0 ? prevRev / prevOrd : 0;
    const pctAov = prevAov > 0 ? ((curAov - prevAov) / prevAov) * 100 : 0;

    recs.push({
      id: `adv_sales_${pctRev < 0 ? 'decline' : 'growth'}`,
      title:
        pctRev < -1
          ? `Address ${Math.abs(pctRev).toFixed(1)}% 7-day revenue drop`
          : `Sustain ${pctRev >= 0 ? '+' : ''}${pctRev.toFixed(1)}% 7-day revenue momentum`,
      area: 'Sales Recovery',
      priority: pctRev < -5 ? 'critical' : pctRev < 0 ? 'high' : 'medium',
      dataSource: sourceLabel,
      dataPeriod: `${prev7[0].date}–${cur7[cur7.length - 1].date}`,
      observedEvidence: `Latest 7 days revenue: ${fmtInr(curRev)} vs previous 7 days: ${fmtInr(prevRev)} (${fmtPct(pctRev)}). Orders changed ${fmtPct(pctOrd)} (${prevOrd} → ${curOrd}); avg order value changed ${fmtPct(pctAov)} (${fmtInr(prevAov)} → ${fmtInr(curAov)}).`,
      reasoning:
        Math.abs(pctOrd) > Math.abs(pctAov)
          ? `Revenue movement was driven primarily by customer order volume (${fmtPct(pctOrd)}) rather than basket size (${fmtPct(pctAov)}).`
          : `Revenue movement was driven primarily by average order value (${fmtPct(pctAov)}) rather than order count (${fmtPct(pctOrd)}).`,
      recommendedAction:
        pctRev < 0
          ? 'Audit stockouts on top-volume items and run targeted traffic offers on the quietest weekdays to recover order count.'
          : 'Protect availability on top revenue drivers and test bundle upsells to lift average order value further.',
      supportingMetrics: [
        { label: 'Current 7D Rev', value: fmtInr(curRev), unit: 'INR' },
        { label: 'Previous 7D Rev', value: fmtInr(prevRev), unit: 'INR' },
        { label: 'Orders Δ', value: fmtPct(pctOrd), unit: 'pct' },
        { label: 'AOV Δ', value: fmtPct(pctAov), unit: 'pct' },
      ],
      estimatedImpact: pctRev < 0 ? `Recovering to prior 7D run-rate represents ~${fmtInr(prevRev - curRev)}/week.` : 'Baseline maintained; incremental lift depends on promo response.',
      limitations: 'External factors (competitor discounts, weather, holidays) and unlogged lost sales from empty shelves are not recorded in transaction logs.',
      route: '/sales',
    });
  }

  // 2) Promotional timing from real weekday traffic
  if (daily.length >= 7) {
    const byWd = new Map<string, { days: number; rev: number; ord: number }>();
    daily.forEach((d) => {
      const c = byWd.get(d.weekday) || { days: 0, rev: 0, ord: 0 };
      c.days += 1;
      c.rev += d.revenue;
      c.ord += d.orders;
      byWd.set(d.weekday, c);
    });
    const list = Array.from(byWd.entries()).map(([wd, v]) => ({ wd, avgRev: v.rev / v.days, avgOrd: v.ord / v.days }));
    if (list.length >= 2) {
      list.sort((a, b) => a.avgRev - b.avgRev);
      const low = list[0];
      const high = list[list.length - 1];
      const gapPct = low.avgRev > 0 ? ((high.avgRev - low.avgRev) / low.avgRev) * 100 : 0;
      recs.push({
        id: 'adv_promo_timing',
        title: `Schedule traffic promotions on ${low.wd}s (not ${high.wd}s)`,
        area: 'Promotions',
        priority: gapPct > 20 ? 'high' : 'medium',
        dataSource: sourceLabel,
        dataPeriod: periodLabel,
        observedEvidence: `${high.wd}s average ${fmtInr(high.avgRev)}/day (${high.avgOrd.toFixed(1)} orders) vs ${low.wd}s averaging ${fmtInr(low.avgRev)}/day (${low.avgOrd.toFixed(1)} orders) — a ${gapPct.toFixed(1)}% peak-to-trough gap.`,
        reasoning: `Running blanket discounts on ${high.wd}s cannibalizes margin on organic peak demand, while targeted bundles on ${low.wd}s lift underutilized capacity.`,
        recommendedAction: `Concentrate mid-week combo offers & WhatsApp reminders on ${low.wd} morning and preserve full margins on ${high.wd} peak traffic.`,
        supportingMetrics: [
          { label: `Quietest (${low.wd})`, value: fmtInr(low.avgRev), unit: 'INR' },
          { label: `Busiest (${high.wd})`, value: fmtInr(high.avgRev), unit: 'INR' },
          { label: 'Gap', value: `+${gapPct.toFixed(1)}%`, unit: 'pct' },
        ],
        estimatedImpact: 'Not reliably estimable without historical promotion A/B conversion data.',
        limitations: 'Assumes staffing and supplier delivery capacity can support shifted mid-week demand.',
      });
    }
  }

  // 3) High-margin, low-sales products needing attention
  if (products.length >= 4 && products.some((p) => p.hasProfit)) {
    const revs = products.map((p) => p.revenue).sort((a, b) => a - b);
    const margins = products.map((p) => p.margin_pct).sort((a, b) => a - b);
    const medRev = revs[Math.floor(revs.length / 2)] || 0;
    const medMargin = margins[Math.floor(margins.length / 2)] || 0;
    const gems = products
      .filter((p) => p.margin_pct >= medMargin && p.revenue <= medRev && p.revenue > 0)
      .sort((a, b) => b.margin_pct - a.margin_pct)
      .slice(0, 4);

    if (gems.length > 0) {
      recs.push({
        id: 'adv_focus_gems',
        title: `Boost visibility on ${gems.length} high-margin, low-sales products`,
        area: 'Products',
        priority: 'high',
        dataSource: sourceLabel,
        dataPeriod: periodLabel,
        observedEvidence: `${gems.map((g) => `${g.name} (${g.margin_pct}% margin, ${fmtInr(g.revenue)} rev)`).join('; ')} all outperform the median margin (${medMargin.toFixed(1)}%) while trailing median sales (${fmtInr(medRev)}).`,
        reasoning: 'Growing unit volume on high-margin items yields significantly more gross profit per extra rupee of revenue than pushing low-margin staples.',
        recommendedAction: `Move ${gems[0].name} and ${gems[1]?.name || 'companion SKUs'} to eye-level shelves or checkout displays and feature them in staff recommendations.`,
        supportingMetrics: [
          { label: 'Median Margin', value: `${medMargin.toFixed(1)}%`, unit: 'pct' },
          { label: 'Top Gem Margin', value: `${gems[0].margin_pct}%`, unit: 'pct' },
          { label: 'Top Gem Rev', value: fmtInr(gems[0].revenue), unit: 'INR' },
        ],
        estimatedImpact: `A 25% sales lift on these ${gems.length} items would add ~${fmtInr(gems.reduce((s, g) => s + g.profit * 0.25, 0))} in gross profit.`,
        limitations: 'Estimate assumes margin holds constant without discounting and local customer elasticity responds to placement.',
        route: '/profit',
      });
    }
  }

  // 4) Low-margin / discounting leakage
  if (products.some((p) => p.discount > 0 || p.margin_change_pct < -1)) {
    const leaky = [...products]
      .filter((p) => p.discount > 0 || p.margin_change_pct < -1)
      .sort((a, b) => b.discount - a.discount || a.margin_change_pct - b.margin_change_pct)
      .slice(0, 4);
    const totalDisc = leaky.reduce((s, p) => s + p.discount, 0);
    recs.push({
      id: 'adv_margin_leakage',
      title: `Tighten discounting on margin-sensitive products`,
      area: 'Pricing & Margins',
      priority: totalDisc > 20000 ? 'critical' : 'high',
      dataSource: sourceLabel,
      dataPeriod: periodLabel,
      observedEvidence: `Highest discount/margin erosion concentrated in: ${leaky.map((p) => `${p.name} (disc ${fmtInr(p.discount)}, shift ${p.margin_change_pct}%)`).join('; ')}.`,
      reasoning: 'Flat discounts on fast-moving low-margin staples directly reduce gross profit without necessarily increasing total basket profitability.',
      recommendedAction: `Cap ad-hoc discounts on ${leaky[0].name} and replace flat % cuts with minimum-basket bundle thresholds.`,
      supportingMetrics: [
        { label: 'Top-4 Discounts', value: fmtInr(totalDisc), unit: 'INR' },
        { label: 'Lead SKU Margin', value: `${leaky[0].margin_pct}%`, unit: 'pct' },
      ],
      estimatedImpact: `Reducing unnecessary flat discounts by 30% preserves ~${fmtInr(totalDisc * 0.3)} in gross profit.`,
      limitations: 'Estimate does not model potential volume churn if customers are highly price-sensitive to specific items.',
      route: '/profit',
    });
  }

  // 5) Bundling recommendation (co-occurrence in uploaded orders OR top category pairing)
  const orderItems = new Map<string, Set<string>>();
  for (const r of ds.rows) {
    if (r.order_id && r.product) {
      const s = orderItems.get(r.order_id) || new Set<string>();
      s.add(r.product);
      orderItems.set(r.order_id, s);
    }
  }
  const pairCounts = new Map<string, number>();
  orderItems.forEach((items) => {
    const arr = Array.from(items).sort();
    for (let i = 0; i < arr.length; i++) {
      for (let j = i + 1; j < arr.length; j++) {
        const key = `${arr[i]}|||${arr[j]}`;
        pairCounts.set(key, (pairCounts.get(key) || 0) + 1);
      }
    }
  });
  const topPair = Array.from(pairCounts.entries()).sort((a, b) => b[1] - a[1])[0];
  if (topPair && topPair[1] >= 2) {
    const [a, b] = topPair[0].split('|||');
    recs.push({
      id: 'adv_bundle_real',
      title: `Bundle "${a}" + "${b}"`,
      area: 'Bundling',
      priority: 'medium',
      dataSource: sourceLabel,
      dataPeriod: periodLabel,
      observedEvidence: `"${a}" and "${b}" appeared together in ${topPair[1]} distinct orders across ${orderItems.size} multi-item orders.`,
      reasoning: 'Actual order co-occurrence proves natural customer affinity; co-locating or bundling reduces friction and lifts average basket size.',
      recommendedAction: `Place "${a}" and "${b}" side by side and test a small combo offer rather than individual item discounts.`,
      supportingMetrics: [
        { label: 'Co-occurrence', value: `${topPair[1]} orders` },
        { label: 'Total Orders Checked', value: `${orderItems.size}` },
      ],
      estimatedImpact: 'Not reliably estimable prior to running a 14-day bundle test.',
      limitations: 'Based on observed bill co-occurrence; causation requires A/B placement tracking.',
    });
  } else if (products.length >= 2) {
    // Fallback strictly grounded in top-revenue staple + highest-margin complementary SKU
    const topRev = [...products].sort((a, b) => b.revenue - a.revenue)[0];
    const highMarginOther = [...products]
      .filter((p) => p.name !== topRev.name && p.category !== topRev.category)
      .sort((a, b) => b.margin_pct - a.margin_pct)[0];
    if (topRev && highMarginOther) {
      recs.push({
        id: 'adv_bundle_cross_cat',
        title: `Test cross-category bundle: ${topRev.name} + ${highMarginOther.name}`,
        area: 'Bundling',
        priority: 'medium',
        dataSource: sourceLabel,
        dataPeriod: periodLabel,
        observedEvidence: `"${topRev.name}" leads traffic/revenue (${fmtInr(topRev.revenue)}), while "${highMarginOther.name}" carries a higher margin (${highMarginOther.margin_pct}%).`,
        reasoning: 'Pairing your highest-traffic staple with a higher-margin complementary category exposes frequent shoppers to profitable SKUs without heavy discounting.',
        recommendedAction: `Run a 2-week end-cap pairing display linking ${topRev.name} with ${highMarginOther.name} and track attach rate.`,
        supportingMetrics: [
          { label: topRev.name, value: fmtInr(topRev.revenue), unit: 'INR' },
          { label: `${highMarginOther.name} Margin`, value: `${highMarginOther.margin_pct}%`, unit: 'pct' },
        ],
        estimatedImpact: 'Hypothesis — requires basket-level line-item tracking to validate attach rate.',
        limitations: 'No multi-item bill-level IDs in summary dataset; pairing uses revenue + margin complementarity.',
      });
    }
  }

  // 6) Inventory / Stockout risk (when stock data exists)
  if (ds.hasMetric.stock) {
    const urgent = products
      .filter((p) => p.stock !== null && ((p.days_of_cover !== null && p.days_of_cover <= 3) || p.stock <= 10))
      .sort((a, b) => (a.days_of_cover ?? 999) - (b.days_of_cover ?? 999));
    if (urgent.length > 0) {
      recs.push({
        id: 'adv_stockout_risk',
        title: `Replenish ${urgent.length} urgent low-stock SKU(s) immediately`,
        area: 'Inventory',
        priority: 'critical',
        dataSource: sourceLabel,
        dataPeriod: periodLabel,
        observedEvidence: `${urgent.slice(0, 3).map((u) => `${u.name} (${u.stock} left${u.days_of_cover !== null ? `, ${u.days_of_cover}d cover` : ''})`).join('; ')} are critically low.`,
        reasoning: 'Stockouts on active sellers drive lost revenue and cause customers to switch stores for their entire basket.',
        recommendedAction: `Issue supplier purchase orders today for the ${urgent.length} flagged SKU(s).`,
        supportingMetrics: [
          { label: 'Critical SKUs', value: `${urgent.length}` },
          ...(ds.batches?.length ? [{ label: 'Expiring Batches', value: `${ds.batches.length}` }] : []),
        ],
        estimatedImpact: `Protects active daily demand across ${urgent.length} fast-turning item(s).`,
        limitations: 'Lost unfulfilled walk-aways during prior stockouts are not recorded in POS logs.',
        route: '/inventory?filter=stockout_risk',
      });
    }
  }

  // 7) Filter by requested focus area if specified
  if (filters?.area && filters.area !== 'all') {
    return recs.filter((r) => r.area.toLowerCase() === filters.area!.toLowerCase());
  }

  return recs;
}
