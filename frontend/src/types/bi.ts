/**
 * Unified Business Intelligence, Multi-Format Dataset & Dynamic Visualization Types
 */

export type SupportedUploadFormat =
  | 'csv'
  | 'tsv'
  | 'xlsx'
  | 'xls'
  | 'json'
  | 'jsonl'
  | 'xml'
  | 'txt'
  | 'pdf'
  | 'parquet'
  | 'database';

export type CanonicalBusinessField =
  | 'date'
  | 'order_id'
  | 'product_id'
  | 'product'
  | 'category'
  | 'quantity'
  | 'revenue'
  | 'unit_price'
  | 'cost'
  | 'unit_cost'
  | 'profit'
  | 'discount'
  | 'returns'
  | 'stock'
  | 'supplier'
  | 'lead_time_days'
  | 'expiry_date'
  | 'customer_id';

export type DetectedColumnType =
  | 'date'
  | 'currency'
  | 'number'
  | 'boolean'
  | 'categorical'
  | 'id'
  | 'text';

export interface ColumnProfile {
  name: string;
  inferredType: DetectedColumnType;
  nonNullCount: number;
  nullCount: number;
  nullPct: number;
  uniqueCount: number;
  sampleValues: string[];
  description: string;
  numericStats?: {
    min: number;
    max: number;
    mean: number;
    median: number;
    stdDev: number;
    sum: number;
  };
  dateRange?: {
    min: string;
    max: string;
  };
  topValues?: Array<{ value: string; count: number }>;
}

export interface DataQualityIssue {
  id: string;
  severity: 'info' | 'warning' | 'error';
  code:
    | 'MISSING_VALUES'
    | 'DUPLICATE_ROWS'
    | 'INVALID_NUMBERS'
    | 'NEGATIVE_VALUES'
    | 'INVALID_DATES'
    | 'HIGH_CARDINALITY'
    | 'SMALL_SAMPLE'
    | 'MISSING_KEY_FIELDS';
  message: string;
  affectedRows: number;
  column?: string;
}

export interface DatasetCorrelation {
  columnA: string;
  columnB: string;
  pearsonR: number;
  strength: 'strong' | 'moderate' | 'weak';
  direction: 'positive' | 'negative';
  interpretation: string;
}

export interface DatasetAnomaly {
  rowIndex: number;
  column: string;
  value: number;
  expectedMean: number;
  zScore: number;
  date?: string;
  label?: string;
  direction: 'spike' | 'drop';
  description: string;
}

export interface DatasetIntelligenceSummary {
  generatedAtIso: string;
  recordCount: number;
  columnCount: number;
  dateRange: { start: string; end: string } | null;
  summary: string;
  qualityScore: number;
  qualityStatus: 'good' | 'warning' | 'poor';
  columns: ColumnProfile[];
  missingValuesTotal: number;
  duplicateRowsCount: number;
  invalidRowsCount: number;
  warnings: DataQualityIssue[];
  trends: Array<{
    metric: string;
    direction: 'up' | 'down' | 'flat';
    changePct: number;
    description: string;
  }>;
  correlations: DatasetCorrelation[];
  anomalies: DatasetAnomaly[];
}

export interface CleaningOptions {
  removeDuplicates: boolean;
  excludeInvalidRows: boolean;
  trimWhitespace: boolean;
  fillMissingNumericsWithZero: boolean;
}

export interface NormalizedTransactionRow {
  rowIndex: number;
  date: string | null; // YYYY-MM-DD
  weekday: string | null; // Monday..Sunday
  order_id: string | null;
  product_id: string | null;
  product: string | null;
  category: string | null;
  quantity: number | null;
  revenue: number | null;
  unit_price: number | null;
  cost: number | null;
  profit: number | null;
  discount: number | null;
  returns: number | null;
  stock: number | null;
  supplier: string | null;
  lead_time_days: number | null;
  expiry_date: string | null;
  customer_id: string | null;
  raw: Record<string, string | number | boolean | null>;
}

export interface ParsedFileResult {
  filename: string;
  format: SupportedUploadFormat;
  fileSizeBytes: number;
  sheetNames?: string[];
  selectedSheet?: string;
  headers: string[];
  rows: Array<Record<string, string | number | boolean | null>>;
  suggestedMapping: Partial<Record<CanonicalBusinessField, string>>;
  columnProfiles: ColumnProfile[];
  duplicateIndices: number[];
  invalidIndices: number[];
  warnings: string[];
}

export interface StoredDataset {
  id: string;
  name: string;
  filename: string;
  sourceKind: 'database' | 'uploaded';
  isSyntheticDemo: boolean;
  format: SupportedUploadFormat;
  uploadedAtIso: string;
  rowCount: number;
  rawRowCount: number;
  excludedRowCount: number;
  cleaningOptions: CleaningOptions;
  headers: string[];
  mapping: Partial<Record<CanonicalBusinessField, string>>;
  /** Normalized analytical records when transaction-level data exists */
  rows: NormalizedTransactionRow[];
  /** Optional daily ledger aggregate rows (e.g. from application 365-day database) */
  dailySeries?: Array<{
    date: string;
    weekday: string;
    revenue: number;
    cost: number;
    profit: number;
    discount: number;
    returns: number;
    orders: number;
  }>;
  /** Optional Year-over-Year annual summary (e.g. 2025 vs 2026 on App DB) */
  yoySummary?: {
    currentYear: number;
    previousYear: number;
    currentSalesInr: number;
    previousSalesInr: number;
    salesGrowthPct: number;
    currentOrders: number;
    previousOrders: number;
    trafficGrowthPct: number;
  };
  /** Optional monthly Year-over-Year comparison series */
  yoyMonthlySeries?: Array<{
    month_key: string;
    month_label: string;
    current_sales_inr: number;
    prev_year_sales_inr: number;
    current_profit_inr?: number;
    current_orders: number;
    prev_year_orders: number;
    yoy_sales_pct: number;
    festival_highlight?: string | null;
  }>;
  /** Optional product catalog rows (for stock/margin/velocity queries) */
  productCatalog?: Array<{
    product_id: string;
    sku: string;
    name: string;
    category: string;
    unit: string;
    current_stock: number;
    minimum_stock: number;
    stock_in_transit: number;
    avg_daily_demand: number;
    supplier_name: string;
    supplier_lead_time_days: number;
    safety_stock: number;
    reorder_point: number;
    suggested_purchase_qty: number;
    purchase_cost_inr: number;
    selling_price_inr: number;
    stock_valuation_inr: number;
    days_of_cover: number;
    days_since_last_sale: number;
    expiry_tracking: boolean;
    nearest_expiry_date: string | null;
    status: string;
    units_sold_30d?: number;
    net_sales_30d?: number;
    gross_profit_30d?: number;
    margin_pct?: number;
    margin_change_pct?: number;
    discount_given_30d?: number;
    return_loss_30d?: number;
  }>;
  /** Optional batch expiry records */
  batches?: Array<{
    batch_no: string;
    product_id: string;
    product_name: string;
    category: string;
    quantity: number;
    unit: string;
    expiry_date: string;
    days_to_expiry: number;
    stock_value_inr: number;
    status: string;
  }>;
  /** Optional customer records */
  customers?: Array<{
    customer_id: string;
    name: string;
    segment: string;
    visits_90d: number;
    total_spend_inr: number;
    avg_bill_inr: number;
    days_since_last_visit: number;
    favorite_category: string;
    preferred_visit_day?: string;
    cadence_status?: string;
  }>;
  intelligence: DatasetIntelligenceSummary;
  hasMetric: {
    date: boolean;
    revenue: boolean;
    profit: boolean;
    cost: boolean;
    quantity: boolean;
    orders: boolean;
    product: boolean;
    category: boolean;
    discount: boolean;
    returns: boolean;
    stock: boolean;
    expiry: boolean;
    customer: boolean;
  };
}

// ---------------------------------------------------------------------------
// Dynamic Visualization Engine Types (ALL 12 chart types)
// ---------------------------------------------------------------------------

export type DynamicChartType =
  | 'line'
  | 'bar'
  | 'horizontal_bar'
  | 'grouped_bar'
  | 'stacked_bar'
  | 'pie'
  | 'donut'
  | 'area'
  | 'scatter'
  | 'histogram'
  | 'heatmap'
  | 'comparison'
  | 'multi_series'
  | 'radar'
  | 'radial_bar'
  | 'treemap'
  | 'funnel'
  | 'waterfall';

export type ChartUnit = 'INR' | 'pct' | 'units' | 'days' | 'number' | 'orders';

export interface ChartSeriesMeta {
  key: string;
  label: string;
  color?: string;
  unit?: ChartUnit;
  yAxisId?: 'left' | 'right';
  renderAs?: 'bar' | 'line' | 'area';
}

export interface DynamicChartSpec {
  id: string;
  chart_type: DynamicChartType;
  title: string;
  subtitle: string;
  x_label?: string;
  y_label?: string;
  y_right_label?: string;
  unit: ChartUnit;
  data: Array<Record<string, string | number | null>>;
  series: ChartSeriesMeta[];
  /** Used specifically for scatter plots */
  scatterKeys?: { xKey: string; yKey: string; xLabel: string; yLabel: string; nameKey?: string };
  /** Used specifically for heatmap matrix grids */
  heatmapMeta?: {
    xCategories: string[];
    yCategories: string[];
    valueUnit: ChartUnit;
    cells: Array<{ x: string; y: string; value: number }>;
  };
  /** Optional annotation / key observation produced from real math */
  insight?: string;
  dataSourceLabel?: string;
  dataPeriodLabel?: string;
}

// ---------------------------------------------------------------------------
// Deterministic Analytical Query Plan & Results
// ---------------------------------------------------------------------------

export type QueryOperation =
  | 'sales_comparison'
  | 'product_ranking'
  | 'product_detail'
  | 'product_compare'
  | 'time_series'
  | 'weekday_series'
  | 'weekday_vs_weekend'
  | 'category_breakdown'
  | 'customer_patterns'
  | 'inventory_health'
  | 'anomaly_detection'
  | 'distribution'
  | 'scatter_analysis'
  | 'heatmap_analysis'
  | 'dataset_overview'
  | 'dataset_compare'
  | 'advisor_audit'
  | 'high_margin_low_sales'
  | 'declining_products'
  | 'busiest_periods'
  | 'highest_revenue_day'
  | 'average_daily_revenue'
  | 'total_profit';

export type MetricField = 'revenue' | 'profit' | 'orders' | 'quantity' | 'margin_pct' | 'avg_order_value';

export interface DateRangeFilter {
  start: string; // YYYY-MM-DD
  end: string;   // YYYY-MM-DD
  label?: string;
}

export interface AnalyticalQueryPlan {
  operation: QueryOperation;
  metric: MetricField;
  secondaryMetric?: MetricField;
  primaryRange?: DateRangeFilter;
  comparisonRange?: DateRangeFilter;
  periodPreset?:
    | 'today_vs_yesterday'
    | 'last_7d_vs_prev_7d'
    | 'this_month_vs_last_month'
    | 'this_year_vs_last_year'
    | 'last_30d'
    | 'last_90d'
    | 'last_365d'
    | 'last_730d'
    | 'last_1095d'
    | 'all_time';
  granularity?: 'daily' | 'weekly' | 'monthly' | 'weekday';
  weekdays?: string[]; // e.g. ['Monday', 'Tuesday']
  years?: number[]; // e.g. [2025, 2026]
  yearStockQuery?: boolean;
  shiftPreviousWeek?: boolean;
  products?: string[];
  categories?: string[];
  limit?: number;
  sortOrder?: 'desc' | 'asc';
  requestedChartType?: DynamicChartType | null;
  wantsChart?: boolean;
  includeComparison?: boolean;
  compareDatasetId?: string;
}

export interface VerifiedMetricFact {
  label: string;
  value: string;
  rawValue?: number;
  unit?: ChartUnit;
  delta?: string;
}

export interface BiQueryResult {
  operation: QueryOperation;
  success: boolean;
  dataSource: string;
  dataPeriod: string;
  availableMetrics: string[];
  unavailableMetrics: string[];
  limitations: string[];
  summaryText: string;
  facts: VerifiedMetricFact[];
  table?: {
    columns: string[];
    rows: Array<Array<string | number>>;
  };
  chart?: DynamicChartSpec;
  secondaryCharts?: DynamicChartSpec[];
  resolvedPlan: AnalyticalQueryPlan;
}

// ---------------------------------------------------------------------------
// Advisor Recommendation Types
// ---------------------------------------------------------------------------

export interface DataBackedRecommendation {
  id: string;
  title: string;
  area: 'Products' | 'Promotions' | 'Pricing & Margins' | 'Bundling' | 'Inventory' | 'Sales Recovery' | 'Customers';
  priority: 'critical' | 'high' | 'medium';
  dataSource: string;
  dataPeriod: string;
  observedEvidence: string;
  reasoning: string;
  recommendedAction: string;
  supportingMetrics: VerifiedMetricFact[];
  estimatedImpact: string;
  limitations: string;
  route?: string;
}

// ---------------------------------------------------------------------------
// Honest AI Chat, Conversation Persistence & Streaming
// ---------------------------------------------------------------------------

export interface ConversationContextState {
  datasetId: string;
  lastPlan?: AnalyticalQueryPlan;
  lastDateRange?: DateRangeFilter;
  lastComparisonRange?: DateRangeFilter;
  lastWeekdays?: string[];
  lastProducts?: string[];
  lastCategories?: string[];
  lastMetric?: MetricField;
  lastChartType?: DynamicChartType | null;
}

export type AiStatusKind =
  | 'live_ai'
  | 'ai_unavailable'
  | 'ai_error'
  | 'deterministic_only';

export interface ChatAnalysisMessage {
  id: string;
  role: 'user' | 'assistant';
  timestampIso: string;
  question: string;
  /** Strictly accurate label — NEVER fakes AI status */
  aiStatus: AiStatusKind;
  provider?: string;
  model?: string;
  errorMessage?: string;
  /** Natural-language answer produced by a REAL AI model (only when aiStatus === 'live_ai') */
  aiAnswer?: string;
  aiExplanation?: string;
  /** Deterministically computed results straight from the real dataset (always verifiable!) */
  verifiedResult?: BiQueryResult;
  charts?: DynamicChartSpec[];
  dataSource: string;
  dataPeriod: string;
  limitations?: string[];
  route?: string;
}

export interface ConversationSession {
  id: string;
  title: string;
  datasetId: string;
  createdAtIso: string;
  updatedAtIso: string;
  context: ConversationContextState;
  messages: ChatAnalysisMessage[];
}

export interface AiStreamProgress {
  stage: 'planning' | 'querying' | 'charting' | 'explaining' | 'streaming' | 'done' | 'error';
  message: string;
}
