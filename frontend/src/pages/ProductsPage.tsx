import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Apple,
  Calculator,
  CalendarHeart,
  Coffee,
  Cookie,
  Milk,
  Plus,
  Search,
  Snowflake,
  Sparkles,
  SprayCan,
  TrendingUp,
  Wheat,
} from 'lucide-react';
import { useInventoryOverview } from '@/api/hooks';
import { AiPageBar, StatCard, StateBoundary } from '@/components/ui';
import { ProductOrderEstimatorModal } from '@/components/products/ProductOrderEstimatorModal';
import { useDatasetStore } from '@/services/datasetStore';
import { applyInventoryLedgerOverlays, useStoreLedger } from '@/services/storeLedger';
import {
  evaluateAllProductsForSeason,
  FESTIVAL_SEASONS,
  type FestivalSeasonId,
} from '@/services/seasonalIntelligence';
import { formatINR, formatShortDate } from '@/utils/formatters';

const CATEGORY_ICON_MAP: Record<string, { icon: typeof Wheat; box: string }> = {
  'Rice, Flour & Staples': { icon: Wheat, box: 'bg-warning-soft text-on-warning-soft' },
  'Fruits & Vegetables': { icon: Apple, box: 'bg-success-soft text-on-success-soft' },
  'Milk & Dairy Products': { icon: Milk, box: 'bg-primary-soft text-primary' },
  'Snacks & Packaged Foods': { icon: Cookie, box: 'bg-accent-soft text-accent' },
  Beverages: { icon: Coffee, box: 'bg-teal-soft text-on-teal-soft' },
  'Personal Care': { icon: Sparkles, box: 'bg-accent-soft text-accent' },
  'Household Essentials': { icon: SprayCan, box: 'bg-primary-soft text-primary' },
  'Frozen & Refrigerated': { icon: Snowflake, box: 'bg-teal-soft text-on-teal-soft' },
};

export function ProductsPage() {
  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState(searchParams.get('q') || '');
  const [selectedCat, setSelectedCat] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [maxCoverDays, setMaxCoverDays] = useState<string>('');
  const [minMarginPct, setMinMarginPct] = useState<string>('');
  const [seasonId, setSeasonId] = useState<FestivalSeasonId>('auto');
  const [showAllRows, setShowAllRows] = useState(false);
  const [estimatorProductId, setEstimatorProductId] = useState<string | null>(null);

  const { activeId } = useDatasetStore();
  const ledger = useStoreLedger();
  const invQ = useInventoryOverview({ filter: 'all', page: 1, limit: 100 });
  const rawData = invQ.data;
  const liveItems = useMemo(
    () => (rawData ? applyInventoryLedgerOverlays(rawData.items, ledger) : []),
    [rawData, ledger]
  );
  const data = useMemo(
    () => (rawData ? { ...rawData, items: liveItems } : undefined),
    [rawData, liveItems]
  );

  const seasonalEvaluation = useMemo(() => {
    if (!data) return [];
    return evaluateAllProductsForSeason(data.items, seasonId);
  }, [data, seasonId]);

  const seasonalMap = useMemo(() => {
    const m = new Map<string, (typeof seasonalEvaluation)[number]>();
    seasonalEvaluation.forEach((rec) => m.set(rec.product.product_id, rec));
    return m;
  }, [seasonalEvaluation]);

  const activeSeasonCfg = FESTIVAL_SEASONS[seasonId];

  const expiringSet = useMemo(() => {
    const s = new Set<string>();
    data?.expiring_batches.forEach((b) => s.add(b.product_id));
    return s;
  }, [data]);

  const catCounts = useMemo(() => {
    const map = new Map<string, number>();
    data?.items.forEach((item) => {
      map.set(item.category, (map.get(item.category) || 0) + 1);
    });
    return Array.from(map.entries());
  }, [data]);

  const filteredItems = useMemo(() => {
    if (!data) return [];
    const maxCover = maxCoverDays.trim() ? Number(maxCoverDays) : null;
    const minMargin = minMarginPct.trim() ? Number(minMarginPct) : null;
    return data.items.filter((item) => {
      const q = search.trim().toLowerCase();
      const matchQ =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        item.supplier_name.toLowerCase().includes(q);
      const matchCat = selectedCat === 'All' || item.category === selectedCat;
      const isExp = expiringSet.has(item.product_id);
      const matchStatus =
        statusFilter === 'All' ||
        (statusFilter === 'Low Stock' && (item.status === 'low_stock' || item.status === 'stockout_risk')) ||
        (statusFilter === 'Near Expiry' && isExp) ||
        (statusFilter === 'In Stock' && item.status === 'healthy' && !isExp) ||
        (statusFilter === 'Slow Moving' && (item.status === 'slow_moving' || item.status === 'dead_stock'));
      if (maxCover !== null && Number.isFinite(maxCover) && item.days_of_cover > maxCover) return false;
      const unitMarginPct =
        item.selling_price_inr > 0
          ? ((item.selling_price_inr - item.purchase_cost_inr) / item.selling_price_inr) * 100
          : 0;
      if (minMargin !== null && Number.isFinite(minMargin) && unitMarginPct < minMargin) return false;
      return matchQ && matchCat && matchStatus;
    });
  }, [data, search, selectedCat, statusFilter, expiringSet, maxCoverDays, minMarginPct]);

  return (
    <StateBoundary
      isLoading={invQ.isLoading}
      isError={invQ.isError}
      isEmpty={!invQ.isLoading && !invQ.isError && (!data || data.items.length === 0)}
      dataQuality={data?.data_quality}
      onRetry={() => void invQ.refetch()}
    >
      {data && (
        <div className="flex flex-col gap-6">
          {/* Header Row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[18px] font-semibold text-on-surface">Supermarket SKUs &amp; Categories</h2>
              <p className="text-[13px] text-text-secondary">
                Track purchase cost, selling price, stock cover, and batch expiry across {data.summary.total_products} store items.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setEstimatorProductId(
                    data.items.find((i) => i.status === 'stockout_risk')?.product_id ||
                      data.items[0]?.product_id ||
                      null
                  )
                }
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-[13px] font-semibold text-white hover:bg-accent"
              >
                <Calculator className="h-4 w-4" />
                <span>AI Order Qty Estimator</span>
              </button>
              <Link
                to="/upload"
                className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-[13px] font-semibold text-white hover:bg-primary"
              >
                <Plus className="h-4 w-4" />
                <span>Import POS Sheet</span>
              </Link>
            </div>
          </div>

          <AiPageBar
            moduleTitle={`Catalog & ${activeSeasonCfg.name} (${data.summary.total_products} SKUs)`}
            autoAnalyze
            analyzeKey={`${seasonId}:${selectedCat}:${statusFilter}`}
            liveData={{
              selected_festival_season: activeSeasonCfg.name,
              festival_headline: activeSeasonCfg.headline,
              total_products_analyzed: data.summary.total_products,
              stock_up_priority_count: seasonalEvaluation.filter((e) => e.priorityTag === 'Stock Up Priority').length,
              trim_clear_count: seasonalEvaluation.filter((e) => e.priorityTag === 'Trim / Clear').length,
              category_sku_counts: catCounts.map(([cat, count]) => ({ category: cat, count })),
              top_seasonal_winners: seasonalEvaluation.slice(0, 12).map((s) => ({
                name: s.product.name,
                category: s.product.category,
                lift_pct: s.projectedSeasonalLiftPct,
                extra_units_needed: s.recommendedExtraUnits,
                current_stock: s.product.current_stock,
              })),
              slow_items_to_trim: seasonalEvaluation
                .filter((s) => s.priorityTag === 'Trim / Clear')
                .slice(0, 6)
                .map((s) => ({ name: s.product.name, days_idle: s.product.days_since_last_sale })),
            }}
            sideAgentPrompt={`Analyze all ${data.summary.total_products} products for ${activeSeasonCfg.name}: which sweets, snacks, staples & seasonal products should we stock more of and what should we trim? Show a graph.`}
          />

          {/* Festival & Seasonality Product Analyzer (Diwali Sweets, Onam, Christmas, Vishu) */}
          <section className="card-surface p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <CalendarHeart className="h-4 w-4 text-accent" />
                  <h3 className="text-[15px] font-bold text-primary">
                    Seasonal &amp; Festival Product Planner ({data.summary.total_products} SKUs Analyzed)
                  </h3>
                </div>
                <p className="text-[12px] text-text-secondary">
                  {activeSeasonCfg.headline}
                </p>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(['auto', 'diwali', 'onam', 'christmas', 'vishu', 'all_year'] as FestivalSeasonId[]).map((sid) => (
                  <button
                    key={sid}
                    type="button"
                    onClick={() => setSeasonId(sid)}
                    className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition ${
                      seasonId === sid
                        ? 'bg-primary text-white'
                        : 'border border-border bg-surface text-on-surface-subtle hover:border-accent'
                    }`}
                  >
                    {sid === 'auto'
                      ? 'Auto Detect (Today + Internet)'
                      : sid === 'diwali'
                      ? 'Diwali Sweets & Snacks'
                      : sid === 'onam'
                      ? 'Onam Harvest'
                      : sid === 'christmas'
                      ? 'Christmas & New Year'
                      : sid === 'vishu'
                      ? 'Vishu Summer'
                      : 'Full 1Y (365D)'}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl bg-teal-soft/50 border border-teal/20 px-4 py-2.5 text-[12px] text-on-teal-soft font-medium flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong>Seasonal Action:</strong> {activeSeasonCfg.actionTip}
              </span>
              <span className="font-semibold">
                {seasonalEvaluation.filter((e) => e.priorityTag === 'Stock Up Priority').length} Stock-Up SKUs ·{' '}
                {seasonalEvaluation.filter((e) => e.priorityTag === 'Trim / Clear').length} Trim SKUs
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {seasonalEvaluation.slice(0, 4).map((rec) => (
                <div key={rec.product.product_id} className="rounded-xl border border-border bg-surface p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-bold text-on-accent-soft">
                      +{rec.projectedSeasonalLiftPct}% Demand
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal">
                      <TrendingUp className="h-3 w-3" />
                      +{rec.recommendedExtraUnits} {rec.product.unit}
                    </span>
                  </div>
                  <p className="text-[13px] font-semibold text-on-surface line-clamp-1">{rec.product.name}</p>
                  <p className="text-[11px] text-text-secondary line-clamp-2">{rec.reason}</p>
                  <button
                    type="button"
                    onClick={() => setEstimatorProductId(rec.product.product_id)}
                    className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-accent hover:underline"
                  >
                    <Calculator className="h-3 w-3" />
                    <span>Estimate AI Order Qty →</span>
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* 4 Metric Cards */}
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Total Products"
              value={String(data.summary.total_products)}
              helperText="Active store SKUs"
            />
            <StatCard
              label="Total Categories"
              value={String(catCounts.length)}
              helperText="Supermarket departments"
            />
            <StatCard
              label="Low & Stockout SKUs"
              value={String(data.summary.low_stock_count + data.summary.stockout_risk_count)}
              valueTone="error"
              helperText="Below reorder point"
            />
            <StatCard
              label="Near-Expiry Batches"
              value={String(data.summary.approaching_expiry_count + data.summary.expired_count)}
              valueTone="warning"
              helperText="Expiring within 14 days / expired"
            />
          </section>

          {/* Browse by Category Tiles */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-on-surface">Browse by Category</h3>
              <button
                type="button"
                onClick={() => setSelectedCat('All')}
                className="text-[12px] font-semibold text-accent hover:underline"
              >
                Show All ({data.summary.total_products})
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {catCounts.map(([catName, count]) => {
                const cfg = CATEGORY_ICON_MAP[catName] || { icon: PackageFallback, box: 'bg-primary-soft text-primary' };
                const Icon = cfg.icon;
                const active = selectedCat === catName;
                return (
                  <button
                    key={catName}
                    type="button"
                    onClick={() => setSelectedCat((prev) => (prev === catName ? 'All' : catName))}
                    className={`card-surface flex items-center gap-3 p-3 text-left transition ${
                      active ? 'border-accent ring-1 ring-accent' : 'hover:border-accent/60'
                    }`}
                  >
                    <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${cfg.box}`}>
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold text-on-surface">{catName}</p>
                      <p className="text-[12px] text-text-secondary tabular-nums">{count} SKUs</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Searchable & Filterable Product Table */}
          <section className="card-surface overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-text-secondary" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search product, barcode, supplier..."
                  className="w-full rounded-lg border border-border bg-surface pl-9 pr-3 py-2 text-[13px] text-on-surface focus:border-accent focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter category"
                  value={selectedCat}
                  onChange={(e) => setSelectedCat(e.target.value)}
                  className="rounded-lg border border-border bg-surface px-3 py-2 text-[12px] font-medium text-on-surface"
                >
                  <option value="All">All Categories</option>
                  {catCounts.map(([c]) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter stock status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="rounded-lg border border-border bg-surface px-3 py-2 text-[12px] font-medium text-on-surface"
                >
                  <option value="All">All Stock Status</option>
                  <option value="In Stock">In Stock</option>
                  <option value="Low Stock">Low Stock</option>
                  <option value="Near Expiry">Near Expiry</option>
                  <option value="Slow Moving">Slow Moving</option>
                </select>

                <label className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[11px] text-text-secondary">
                  <span>Cover ≤</span>
                  <input
                    type="number"
                    min={0}
                    placeholder="All"
                    value={maxCoverDays}
                    onChange={(e) => setMaxCoverDays(e.target.value)}
                    aria-label="Maximum days of stock cover"
                    className="w-12 rounded border border-border bg-white px-1 py-0.5 text-center text-[11px] text-on-surface"
                  />
                  <span>d</span>
                </label>

                <label className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[11px] text-text-secondary">
                  <span>Margin ≥</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    placeholder="0"
                    value={minMarginPct}
                    onChange={(e) => setMinMarginPct(e.target.value)}
                    aria-label="Minimum product margin percentage"
                    className="w-12 rounded border border-border bg-white px-1 py-0.5 text-center text-[11px] text-on-surface"
                  />
                  <span>%</span>
                </label>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] border-collapse text-left">
                <thead className="border-b border-border bg-surface-subtle text-[12px] font-semibold text-on-surface-subtle">
                  <tr>
                    <th className="px-4 py-3">Product Name</th>
                    <th className="px-4 py-3">SKU / Barcode</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3 text-right">Purchase Cost</th>
                    <th className="px-4 py-3 text-right">Selling Price</th>
                    <th className="px-4 py-3 text-right">Stock</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Festival Demand ({seasonId.toUpperCase()})</th>
                    <th className="px-4 py-3">Supplier</th>
                    <th className="px-4 py-3">Expiry Date</th>
                    <th className="px-4 py-3 text-right">AI Order Plan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-[13px]">
                  {(showAllRows ? filteredItems : filteredItems.slice(0, 35)).map((item) => {
                    const isExpiring = expiringSet.has(item.product_id);
                    const sRec = seasonalMap.get(item.product_id);
                    const badge =
                      item.status === 'stockout_risk' || item.status === 'low_stock'
                        ? { text: 'Low Stock', cls: 'bg-error-soft text-on-error-soft' }
                        : isExpiring
                        ? { text: 'Near Expiry', cls: 'bg-warning-soft text-on-warning-soft' }
                        : item.status === 'slow_moving' || item.status === 'dead_stock'
                        ? { text: 'Slow Moving', cls: 'bg-surface-subtle text-text-secondary' }
                        : { text: 'In Stock', cls: 'bg-success-soft text-on-success-soft' };
                    return (
                      <tr key={item.product_id} className="hover:bg-surface">
                        <td className="px-4 py-3 font-semibold text-on-surface">{item.name}</td>
                        <td className="px-4 py-3 font-mono text-[12px] text-text-secondary">{item.sku}</td>
                        <td className="px-4 py-3 text-text-secondary">{item.category}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{formatINR(item.purchase_cost_inr)}</td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums">
                          {formatINR(item.selling_price_inr)}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-semibold tabular-nums ${
                            item.status === 'stockout_risk' ? 'text-error' : 'text-on-surface'
                          }`}
                        >
                          {item.current_stock} {item.unit}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-block rounded-full px-2.5 py-0.5 text-[12px] font-medium ${badge.cls}`}>
                            {badge.text}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          {sRec ? (
                            <span
                              className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                sRec.priorityTag === 'Stock Up Priority'
                                  ? 'bg-accent-soft text-on-accent-soft'
                                  : sRec.priorityTag === 'Trim / Clear'
                                  ? 'bg-error-soft text-on-error-soft'
                                  : 'bg-surface-subtle text-text-secondary'
                              }`}
                            >
                              {sRec.priorityTag} (+{sRec.projectedSeasonalLiftPct}%)
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-4 py-3 text-on-surface">{item.supplier_name}</td>
                        <td className="px-4 py-3 tabular-nums text-text-secondary">
                          {item.nearest_expiry_date ? formatShortDate(item.nearest_expiry_date) : '—'}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => setEstimatorProductId(item.product_id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-accent/40 bg-accent-soft/50 px-2.5 py-1 text-[11px] font-semibold text-on-accent-soft hover:bg-accent hover:text-white transition-colors"
                          >
                            <Calculator className="h-3 w-3" />
                            <span>Estimate</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 text-[12px] text-text-secondary">
              <span>
                Showing {showAllRows ? filteredItems.length : Math.min(35, filteredItems.length)} of {filteredItems.length} matching products
              </span>
              {filteredItems.length > 35 && (
                <button
                  type="button"
                  onClick={() => setShowAllRows((v) => !v)}
                  className="font-semibold text-accent hover:underline"
                >
                  {showAllRows ? 'Show Compact View (35)' : `Show All ${filteredItems.length} Products`}
                </button>
              )}
            </div>
          </section>
        </div>
      )}

      {data && (
        <ProductOrderEstimatorModal
          open={Boolean(estimatorProductId)}
          onClose={() => setEstimatorProductId(null)}
          items={data.items}
          expiringBatches={data.expiring_batches}
          initialProductId={estimatorProductId || data.items[0]?.product_id || ''}
          initialSeasonId={seasonId}
          activeDatasetId={activeId}
        />
      )}
    </StateBoundary>
  );
}

function PackageFallback(props: React.SVGProps<SVGSVGElement>) {
  return <Wheat {...props} />;
}
