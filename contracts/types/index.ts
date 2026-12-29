/**
 * Shared TypeScript Contract Types for Bizlytics (Kerala Supermarket Analytics)
 * Source of truth: /contracts/openapi.yaml (v2.0.0)
 * Currency convention: Integer INR rupees
 * Date/Time convention: ISO 8601 with IST offset (+05:30) or YYYY-MM-DD
 */

export type LanguageCode = 'en' | 'ml' | 'hi' | 'ta' | 'te' | 'mr' | 'bn';

export type UnitOfMeasurement = 'kg' | 'g' | 'litre' | 'ml' | 'piece' | 'packet' | 'box';

export type QualityStatus = 'good' | 'warning' | 'poor';

export type ActionDecision = 'accept' | 'modify' | 'dismiss';

export type ActionStatus = 'open' | 'accepted' | 'modified' | 'dismissed';

export type OverviewPeriod = '7d' | '30d' | '90d' | '365d';

export type ForecastHorizon = '7d' | '30d';

export type InventoryFilter =
  | 'all'
  | 'low_stock'
  | 'stockout_risk'
  | 'expiring'
  | 'expired'
  | 'slow_moving'
  | 'dead_stock';

export interface ErrorResponse {
  error: {
    code: string;
    message: string;
    request_id: string;
    timestamp_ist: string;
  };
}

export interface DataQualityBanner {
  score: number;
  status: QualityStatus;
  warning_message: string | null;
  is_synthetic_demo: boolean;
  data_source_label: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  total_pages: number;
  has_next: boolean;
}

export interface LoginRequest {
  phone_or_email: string;
  otp_or_password: string;
}

export interface UserProfile {
  user_id: string;
  name: string;
  phone_or_email: string;
  role: 'owner' | 'manager' | 'accountant';
  preferred_language: LanguageCode;
}

export interface LoginResponse {
  access_token: string;
  token_type: 'Bearer';
  expires_in_seconds: number;
  user: UserProfile;
}

export interface SupermarketProfile {
  store_id: string;
  store_name: string;
  location: string;
  state: string;
  store_size: 'small' | 'medium';
  currency: 'INR';
  sku_count: number;
  categories: string[];
}

export interface ConsentRequest {
  purpose_version: string;
  accepted: boolean;
  purposes: string[];
  language?: LanguageCode;
}

export interface ConsentStatus {
  consent_id: string;
  accepted: boolean;
  purpose_version: string;
  purposes: string[];
  recorded_at_ist: string;
}

export interface DatasetSummary {
  dataset_id: string;
  filename: string;
  source_type: 'csv' | 'xlsx' | 'demo';
  is_synthetic_demo: boolean;
  row_count: number;
  product_count: number;
  quality_score: number;
  quality_status: QualityStatus;
  uploaded_at_ist: string;
}

export interface MeResponse {
  user: UserProfile;
  supermarket: SupermarketProfile;
  consent: ConsentStatus | null;
  active_dataset: DatasetSummary | null;
}

export interface DataDeletionResponse {
  deletion_id: string;
  status: 'deleted';
  deleted_records_count: number;
  deleted_at_ist: string;
  dpdp_notice: string;
}

export interface UnsupportedFieldInfo {
  column_name: string;
  reason: string;
}

export interface DatasetUploadResponse {
  dataset_id: string;
  filename: string;
  source_type: 'csv' | 'xlsx' | 'demo';
  is_synthetic_demo: boolean;
  row_count: number;
  product_count: number;
  categories_detected: string[];
  detected_columns: string[];
  suggested_mapping: Record<string, string>;
  unsupported_fields: UnsupportedFieldInfo[];
  sample_rows: Array<Record<string, string>>;
  uploaded_at_ist: string;
}

export interface QualityCheckItem {
  check_id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  affected_rows: number;
  details: string;
}

export interface DatasetQualityReport {
  dataset_id: string;
  is_synthetic_demo: boolean;
  overall_score: number;
  status: QualityStatus;
  summary_message: string;
  row_count: number;
  preserved_records_count: number;
  product_count: number;
  date_range: {
    start_date: string;
    end_date: string;
  };
  checks: QualityCheckItem[];
  unsupported_fields: UnsupportedFieldInfo[];
  warnings: string[];
}

export interface ColumnMappingRequest {
  mappings: Record<string, string>;
}

export interface ColumnMappingResponse {
  dataset_id: string;
  status: 'ready';
  quality_score: number;
  quality_status: QualityStatus;
  mapped_fields_count: number;
  updated_at_ist: string;
}

export interface RevenueSeriesPoint {
  date_or_week: string;
  label: string;
  net_sales_inr: number;
  gross_profit_inr: number;
  bills_count: number;
}

export interface CategoryPerformanceItem {
  category: string;
  net_sales_inr: number;
  gross_profit_inr: number;
  margin_pct: number;
  units_sold: number;
  share_pct: number;
}

export interface TopProductPerformance {
  product_id: string;
  sku: string;
  name: string;
  category: string;
  unit: UnitOfMeasurement;
  units_sold: number;
  net_sales_inr: number;
  gross_profit_inr: number;
  margin_pct: number;
}

export interface SupportingMetric {
  label: string;
  value: string;
  source_module: string;
}

export interface StructuredRecommendation {
  action_id: string;
  title: string;
  category: string;
  observed: string;
  supporting_data: SupportingMetric[];
  why_it_matters: string;
  recommended_action: string;
  expected_impact: string;
  expected_impact_inr: number | null;
  route: string;
  status: ActionStatus;
}

export interface OverviewSummaryResponse {
  generated_at_ist: string;
  period: OverviewPeriod;
  store_name: string;
  currency: 'INR';
  data_quality: DataQualityBanner;
  kpis: {
    todays_sales_inr: number;
    period_sales_inr: number;
    gross_profit_inr: number;
    gross_margin_pct: number;
    bills_count: number;
    avg_bill_value_inr: number;
    sales_vs_previous_period_pct: number;
    profit_vs_previous_period_pct: number;
  };
  daily_revenue_series: RevenueSeriesPoint[];
  weekly_revenue_series: RevenueSeriesPoint[];
  top_categories: CategoryPerformanceItem[];
  best_performing_products: TopProductPerformance[];
  top_recommendation: StructuredRecommendation;
}

export interface ProductBatchInfo {
  batch_id: string;
  batch_no: string;
  product_id: string;
  product_name: string;
  category: string;
  quantity: number;
  unit: UnitOfMeasurement;
  expiry_date: string;
  days_to_expiry: number;
  stock_value_inr: number;
  status: 'expired' | 'expiring_soon' | 'fresh';
}

export interface InventoryProductItem {
  product_id: string;
  sku: string;
  name: string;
  category: string;
  unit: UnitOfMeasurement;
  current_stock: number;
  minimum_stock: number;
  stock_in_transit: number;
  avg_daily_demand: number;
  days_of_cover: number;
  supplier_name: string;
  supplier_lead_time_days: number;
  safety_stock: number;
  reorder_point: number;
  suggested_purchase_qty: number;
  purchase_cost_inr: number;
  selling_price_inr: number;
  stock_valuation_inr: number;
  expiry_tracking: boolean;
  nearest_expiry_date: string | null;
  days_since_last_sale: number;
  status: 'healthy' | 'low_stock' | 'stockout_risk' | 'slow_moving' | 'dead_stock';
}

export interface CategoryInventorySummary {
  category: string;
  stock_valuation_inr: number;
  at_risk_value_inr: number;
  low_stock_count: number;
  expiring_count: number;
}

export interface ExpiryBucketSummary {
  bucket: 'expired' | '0-3d' | '4-7d' | '8-14d';
  label: string;
  batch_count: number;
  value_inr: number;
}

export interface InventoryOverviewResponse {
  generated_at_ist: string;
  currency: 'INR';
  data_quality: DataQualityBanner;
  summary: {
    total_products: number;
    total_stock_units: number;
    total_stock_valuation_inr: number;
    low_stock_count: number;
    stockout_risk_count: number;
    approaching_expiry_count: number;
    expired_count: number;
    slow_moving_count: number;
    dead_stock_count: number;
    dead_stock_value_inr: number;
    recommended_po_total_inr: number;
  };
  category_breakdown: CategoryInventorySummary[];
  expiry_buckets: ExpiryBucketSummary[];
  pagination: PaginationMeta;
  items: InventoryProductItem[];
  expiring_batches: ProductBatchInfo[];
  top_recommendation: StructuredRecommendation;
}

export interface ForecastSeriesPoint {
  date: string;
  label: string;
  actual_inr: number | null;
  predicted_inr: number | null;
  lower_bound_inr: number | null;
  upper_bound_inr: number | null;
}

export interface CategoryForecastSummary {
  category: string;
  historical_avg_daily_inr: number;
  forecast_total_inr: number;
  change_pct: number;
}

export interface WeekdayPatternPoint {
  weekday: string;
  avg_sales_inr: number;
  avg_bills: number;
}

export interface ForecastProductOption {
  product_id: string;
  name: string;
  category: string;
  unit: UnitOfMeasurement;
  current_stock: number;
  avg_daily_demand: number;
}

export interface ForecastAccuracyMeta {
  model_name: string;
  history_days_used: number;
  mape_pct: number;
  mae_inr: number;
  confidence_level_pct: number;
  confidence_label: string;
  limitations: string[];
}

export interface DemandForecastResponse {
  generated_at_ist: string;
  horizon: ForecastHorizon;
  category: string;
  currency: 'INR';
  data_quality: DataQualityBanner;
  total_forecast_inr: number;
  accuracy: ForecastAccuracyMeta;
  series: ForecastSeriesPoint[];
  category_forecasts: CategoryForecastSummary[];
  weekday_pattern: WeekdayPatternPoint[];
  product_options: ForecastProductOption[];
  top_recommendation: StructuredRecommendation;
}

export interface ProductForecastPoint {
  date: string;
  label: string;
  actual_units: number | null;
  predicted_units: number | null;
  lower_bound_units: number | null;
  upper_bound_units: number | null;
}

export interface ProductForecastResponse {
  generated_at_ist: string;
  product_id: string;
  name: string;
  category: string;
  unit: UnitOfMeasurement;
  current_stock: number;
  days_of_cover: number;
  reorder_point: number;
  suggested_purchase_qty: number;
  accuracy: ForecastAccuracyMeta;
  series: ProductForecastPoint[];
  top_recommendation: StructuredRecommendation;
}

export interface RfmSegment {
  segment_id: string;
  name: string;
  customer_count: number;
  share_pct: number;
  revenue_inr: number;
  avg_bill_value_inr: number;
  avg_frequency_30d: number;
  description: string;
}

export type CustomerCadenceStatus =
  | 'due_sunday_saturday_offer'
  | 'missed_expected_next_saturday'
  | 'churned_60d'
  | 'active_regular';

export type CustomerCampaignStage =
  | 'ready_saturday_send'
  | 'missed_followup_next_sat'
  | 'churn_recovery_ready'
  | 'sent';

export interface CustomerBillLineItem {
  name: string;
  qty: number;
  amount_inr: number;
}

export interface CustomerPurchaseBill {
  bill_id: string;
  date: string;
  weekday: string;
  total_inr: number;
  discount_inr: number;
  items: CustomerBillLineItem[];
}

export interface CustomerPurchasedItem {
  product_id: string;
  name: string;
  category: string;
  total_qty: number;
  total_spend_inr: number;
  buy_count: number;
  last_bought_date: string;
}

export interface HighValueCustomer {
  customer_id: string;
  name: string;
  phone_e164: string;
  segment: string;
  visits_90d: number;
  total_spend_inr: number;
  avg_bill_inr: number;
  days_since_last_visit: number;
  favorite_category: string;
  preferred_visit_day?: string;
  preferred_day_share_pct?: number;
  avg_gap_days?: number;
  last_visit_date?: string;
  next_expected_visit?: string;
  cadence_status?: CustomerCadenceStatus;
  coupon_code?: string;
  coupon_offer_text?: string;
  whatsapp_campaign_stage?: CustomerCampaignStage;
  top_items_purchased?: CustomerPurchasedItem[];
  purchase_history?: CustomerPurchaseBill[];
}

export interface MarketBasketPair {
  pair_id: string;
  item_a: string;
  item_b: string;
  co_occurrence_bills: number;
  support_pct: number;
  confidence_pct: number;
  lift: number;
  merchandising_tip: string;
}

export interface CustomerIntelligenceResponse {
  generated_at_ist: string;
  currency: 'INR';
  data_quality: DataQualityBanner;
  customer_data_available: boolean;
  customer_coverage_pct: number;
  summary: {
    total_identified_customers: number;
    repeat_customers: number;
    new_customers: number;
    inactive_customers: number;
    avg_purchase_frequency_30d: number;
    avg_purchase_value_inr: number;
  };
  segments: RfmSegment[];
  high_value_customers: HighValueCustomer[];
  frequent_items: TopProductPerformance[];
  basket_associations: MarketBasketPair[];
  top_recommendation: StructuredRecommendation;
}

export interface ProductProfitItem {
  product_id: string;
  name: string;
  category: string;
  net_sales_inr: number;
  cogs_inr: number;
  gross_profit_inr: number;
  margin_pct: number;
  margin_change_pct: number;
  discount_given_inr: number;
  return_loss_inr: number;
}

export interface SlowCapitalItem {
  product_id: string;
  name: string;
  category: string;
  current_stock: number;
  days_since_last_sale: number;
  tied_up_capital_inr: number;
  suggested_clearance_action: string;
}

export interface ProfitIntelligenceResponse {
  generated_at_ist: string;
  period: OverviewPeriod;
  currency: 'INR';
  data_quality: DataQualityBanner;
  summary: {
    net_sales_inr: number;
    cogs_inr: number;
    gross_profit_inr: number;
    gross_margin_pct: number;
    discount_impact_inr: number;
    return_impact_inr: number;
    slow_moving_capital_inr: number;
  };
  category_profits: CategoryPerformanceItem[];
  top_profit_products: ProductProfitItem[];
  declining_margin_products: ProductProfitItem[];
  slow_moving_capital: SlowCapitalItem[];
  top_recommendation: StructuredRecommendation;
}

export interface ActionRespondRequest {
  decision: ActionDecision;
  note?: string;
}

export interface ActionDecisionRecord {
  decision_id: string;
  action_id: string;
  title: string;
  decision: ActionDecision;
  status: ActionStatus;
  note: string | null;
  recorded_at_ist: string;
  expected_impact_inr: number | null;
}

export interface AdvisorRecommendationsResponse {
  generated_at_ist: string;
  ai_engine: 'gemini' | 'analytics_fallback';
  is_fallback: boolean;
  data_quality: DataQualityBanner;
  recommendations: StructuredRecommendation[];
  decision_log: ActionDecisionRecord[];
}

export interface AdvisorProvider {
  id: string;
  label: string;
  default_model: string;
  key_url: string;
  notes?: string;
  server_key_configured: boolean;
}

export interface AdvisorProvidersResponse {
  providers: AdvisorProvider[];
}

export interface AdvisorAskRequest {
  question: string;
  language: LanguageCode;
  provider?: string;
  api_key?: string;
  model?: string;
  base_url?: string;
}

export interface AdvisorAskResponse {
  query_id: string;
  question: string;
  language: LanguageCode;
  ai_engine: 'gemini' | 'analytics_fallback';
  is_fallback: boolean;
  answer: string;
  recommendation: StructuredRecommendation;
  suggested_questions: string[];
  answered_at_ist: string;
  ai_provider?: string | null;
  ai_model?: string | null;
  fallback_reason?: string | null;
}
