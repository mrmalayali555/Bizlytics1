import { useMemo, useState } from 'react';
import { Calendar, CheckCircle2, Info, PackagePlus, Plus, Search, Truck, X } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import type { InventoryFilter } from '@contracts/types';
import { useInventoryOverview } from '@/api/hooks';
import {
  AiPageBar,
  ChartWrapper,
  StatCard,
  StateBoundary,
} from '@/components/ui';
import { BizBarChart } from '@/components/charts/RechartsKit';
import {
  addManualStockEntry,
  applyInventoryLedgerOverlays,
  classifyVelocity,
  createPurchaseOrderEntry,
  setBatchActionStatus,
  updatePurchaseOrderStatus,
  useStoreLedger,
} from '@/services/storeLedger';
import { formatINR, formatINRCompact, formatShortDate } from '@/utils/formatters';

type ExtendedInventoryFilter = InventoryFilter | 'overstocked' | 'fast' | 'medium';
type InventorySortKey = 'po_desc' | 'cover_asc' | 'cover_desc' | 'val_desc' | 'name_asc';

export function InventoryPage() {
  const [searchParams] = useSearchParams();
  const initialFilter = (searchParams.get('filter') as ExtendedInventoryFilter) || 'all';

  const [filter, setFilter] = useState<ExtendedInventoryFilter>(initialFilter);
  const [sortBy, setSortBy] = useState<InventorySortKey>('po_desc');
  const [search, setSearch] = useState('');
  const [maxCoverInput, setMaxCoverInput] = useState('');
  const [minCoverInput, setMinCoverInput] = useState('');
  const [batchMaxDaysInput, setBatchMaxDaysInput] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [inspectedProductId, setInspectedProductId] = useState<string | null>(null);
  const [showAssumptions, setShowAssumptions] = useState(false);
  const [poToast, setPoToast] = useState<string | null>(null);
  const [scheduledDate, setScheduledDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  });

  // Manual Stock Entry form state
  const [showAddStock, setShowAddStock] = useState(false);
  const [addProductId, setAddProductId] = useState('PRD-001');
  const [addQty, setAddQty] = useState('50');
  const [addCost, setAddCost] = useState('');
  const [addSupplier, setAddSupplier] = useState('');
  const [addExpiry, setAddExpiry] = useState('');

  const ledger = useStoreLedger();
  const apiFilter: InventoryFilter =
    filter === 'overstocked' || filter === 'fast' || filter === 'medium' ? 'all' : filter;

  const invQ = useInventoryOverview({
    filter: apiFilter,
    page: 1,
    limit: 100,
  });
  const baseData = invQ.data;

  // Apply live manual stock adjustments, Ordered PO stock-in-transit, and verified OCR imports
  const allLiveItems = useMemo(
    () => (baseData ? applyInventoryLedgerOverlays(baseData.items, ledger) : []),
    [baseData, ledger]
  );

  const selectedProductForAdd = useMemo(
    () => allLiveItems.find((i) => i.product_id === addProductId) || allLiveItems[0],
    [allLiveItems, addProductId]
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const maxCover = maxCoverInput.trim() ? Number(maxCoverInput) : null;
    const minCover = minCoverInput.trim() ? Number(minCoverInput) : null;
    const list = allLiveItems.filter((item) => {
      if (filter === 'overstocked' && classifyVelocity(item) !== 'overstocked') return false;
      if (filter === 'fast' && classifyVelocity(item) !== 'fast') return false;
      if (filter === 'medium' && classifyVelocity(item) !== 'medium') return false;
      if (maxCover !== null && Number.isFinite(maxCover) && item.days_of_cover > maxCover) return false;
      if (minCover !== null && Number.isFinite(minCover) && item.days_of_cover < minCover) return false;
      if (q && !item.name.toLowerCase().includes(q) && !item.category.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'cover_asc') return a.days_of_cover - b.days_of_cover;
      if (sortBy === 'cover_desc') return b.days_of_cover - a.days_of_cover;
      if (sortBy === 'val_desc') return b.stock_valuation_inr - a.stock_valuation_inr;
      if (sortBy === 'name_asc') return a.name.localeCompare(b.name);
      return b.suggested_purchase_qty * b.purchase_cost_inr - a.suggested_purchase_qty * a.purchase_cost_inr;
    });
  }, [allLiveItems, filter, search, sortBy, maxCoverInput, minCoverInput]);

  const filteredBatches = useMemo(() => {
    const base = baseData?.expiring_batches || [];
    const mapped = base.map((b) => {
      const override = ledger.batchStatuses[b.batch_id];
      return override ? { ...b, actionStatus: override } : { ...b, actionStatus: b.status };
    });
    const maxDays = batchMaxDaysInput.trim() ? Number(batchMaxDaysInput) : null;
    if (maxDays === null || !Number.isFinite(maxDays)) return mapped;
    return mapped.filter((b) => b.days_to_expiry <= maxDays);
  }, [baseData, ledger.batchStatuses, batchMaxDaysInput]);

  const inspectedItem = useMemo(
    () => allLiveItems.find((i) => i.product_id === inspectedProductId) || null,
    [allLiveItems, inspectedProductId]
  );

  const liveSummary = useMemo(() => {
    if (!baseData) return null;
    return {
      totalProducts: allLiveItems.length,
      totalUnits: allLiveItems.reduce((s, i) => s + i.current_stock, 0),
      totalValuation: allLiveItems.reduce((s, i) => s + i.stock_valuation_inr, 0),
      stockoutCount: allLiveItems.filter((i) => i.status === 'stockout_risk').length,
      lowStockCount: allLiveItems.filter((i) => i.status === 'low_stock').length,
      slowCount: allLiveItems.filter((i) => i.status === 'slow_moving').length,
      deadCount: allLiveItems.filter((i) => i.status === 'dead_stock').length,
      overstockedCount: allLiveItems.filter((i) => classifyVelocity(i) === 'overstocked').length,
      fastCount: allLiveItems.filter((i) => classifyVelocity(i) === 'fast').length,
      mediumCount: allLiveItems.filter((i) => classifyVelocity(i) === 'medium').length,
      deadSlowValue: allLiveItems
        .filter((i) => i.status === 'slow_moving' || i.status === 'dead_stock')
        .reduce((s, i) => s + i.stock_valuation_inr, 0),
      recommendedPoTotal: allLiveItems.reduce(
        (s, i) => s + i.suggested_purchase_qty * i.purchase_cost_inr,
        0
      ),
    };
  }, [baseData, allLiveItems]);

  const data = baseData;
  const isEmpty =
    !invQ.isLoading && !invQ.isError && (!data || (data.items.length === 0 && !search && filter === 'all'));

  const liveBatches = useMemo(() => {
    const base = data?.expiring_batches || [];
    return base.map((b) => {
      const override = ledger.batchStatuses[b.batch_id];
      return override ? { ...b, actionStatus: override } : { ...b, actionStatus: b.status };
    });
  }, [data, ledger.batchStatuses]);

  const activeBatches = useMemo(
    () => liveBatches.filter((b) => b.actionStatus !== 'quarantined' && b.actionStatus !== 'cleared'),
    [liveBatches]
  );

  const liveExpiryBuckets = useMemo(() => [
    {
      bucket: 'expired' as const,
      label: 'Already Expired',
      batch_count: activeBatches.filter((b) => b.days_to_expiry < 0).length,
      value_inr: activeBatches.filter((b) => b.days_to_expiry < 0).reduce((s, b) => s + b.stock_value_inr, 0),
    },
    {
      bucket: '0-3d' as const,
      label: '0–3 Days',
      batch_count: activeBatches.filter((b) => b.days_to_expiry >= 0 && b.days_to_expiry <= 3).length,
      value_inr: activeBatches.filter((b) => b.days_to_expiry >= 0 && b.days_to_expiry <= 3).reduce((s, b) => s + b.stock_value_inr, 0),
    },
    {
      bucket: '4-7d' as const,
      label: '4–7 Days',
      batch_count: activeBatches.filter((b) => b.days_to_expiry >= 4 && b.days_to_expiry <= 7).length,
      value_inr: activeBatches.filter((b) => b.days_to_expiry >= 4 && b.days_to_expiry <= 7).reduce((s, b) => s + b.stock_value_inr, 0),
    },
    {
      bucket: '8-14d' as const,
      label: '8–14 Days',
      batch_count: activeBatches.filter((b) => b.days_to_expiry >= 8).length,
      value_inr: activeBatches.filter((b) => b.days_to_expiry >= 8).reduce((s, b) => s + b.stock_value_inr, 0),
    },
  ], [activeBatches]);

  const liveCategoryBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    allLiveItems.forEach((it) => {
      map.set(it.category, (map.get(it.category) || 0) + it.stock_valuation_inr);
    });
    return Array.from(map.entries())
      .map(([category, stock_valuation_inr]) => ({ category, stock_valuation_inr }))
      .sort((a, b) => b.stock_valuation_inr - a.stock_valuation_inr);
  }, [allLiveItems]);

  const totalCatValuation = Math.max(
    1,
    liveCategoryBreakdown.reduce((a, c) => a + c.stock_valuation_inr, 0)
  );

  const criticalItems = allLiveItems.filter((i) => i.status === 'stockout_risk').slice(0, 4);
  const reorderQueue = allLiveItems.filter((i) => i.suggested_purchase_qty > 0);
  const overstockedLead =
    allLiveItems.find((i) => classifyVelocity(i) === 'overstocked') ||
    allLiveItems.find((i) => i.status === 'slow_moving');
  const expiring7dLead = activeBatches.find(
    (b) => b.days_to_expiry >= 1 && b.days_to_expiry <= 7
  );
  const expiring7dCount = activeBatches.filter((b) => b.days_to_expiry >= 0 && b.days_to_expiry <= 7).length;
  const expiring14dCount = activeBatches.filter((b) => b.days_to_expiry >= 0 && b.days_to_expiry <= 14).length;
  const expiredActiveCount = activeBatches.filter((b) => b.days_to_expiry < 0).length;

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCreatePo = () => {
    const picked =
      selectedIds.size > 0
        ? allLiveItems.filter((i) => selectedIds.has(i.product_id))
        : reorderQueue.slice(0, 3);
    if (picked.length === 0) {
      setPoToast('Select at least one SKU or pick an item needing reorder.');
      return;
    }

    const po = createPurchaseOrderEntry({
      supplier_name: picked[0].supplier_name,
      scheduled_date: scheduledDate,
      status: 'pending',
      items: picked.map((it) => ({
        product_id: it.product_id,
        name: it.name,
        unit: it.unit,
        qty: Math.max(1, it.suggested_purchase_qty || Math.round(it.avg_daily_demand * 7)),
        unit_cost_inr: it.purchase_cost_inr,
      })),
    });
    setSelectedIds(new Set());
    setPoToast(
      `Created Purchase Order ${po.po_id} (${picked.length} SKU(s), ${formatINR(po.total_cost_inr)}) scheduled for ${po.scheduled_date} (Pending).`
    );
  };

  const handleManualStockSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProductForAdd) return;
    const qty = Math.max(1, Number(addQty || 0));
    const cost = Math.max(1, Number(addCost || selectedProductForAdd.purchase_cost_inr));
    const sup = addSupplier.trim() || selectedProductForAdd.supplier_name;

    addManualStockEntry({
      product_id: selectedProductForAdd.product_id,
      product_name: selectedProductForAdd.name,
      qty_added: qty,
      purchase_cost_inr: cost,
      supplier_name: sup,
      expiry_date: addExpiry || undefined,
    });
    setPoToast(
      `Added +${qty} ${selectedProductForAdd.unit} of ${selectedProductForAdd.name} (${formatINR(qty * cost)}) to live stock.`
    );
    setShowAddStock(false);
    setAddExpiry('');
  };

  return (
    <StateBoundary
      isLoading={invQ.isLoading}
      isError={invQ.isError}
      isEmpty={isEmpty}
      dataQuality={data?.data_quality}
      onRetry={() => void invQ.refetch()}
    >
      {data && liveSummary && (
        <div className="flex flex-col gap-6">
          {poToast && (
            <div role="status" className="flex items-center justify-between rounded-xl border border-success/30 bg-success-soft px-4 py-3 text-[13px] font-medium text-on-success-soft">
              <span className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-success" />
                {poToast}
              </span>
              <button type="button" onClick={() => setPoToast(null)} className="text-xs font-semibold underline">
                Dismiss
              </button>
            </div>
          )}

          {/* Live AI Analysis Bar */}
          <AiPageBar
            moduleTitle="Inventory & Expiry Control"
            liveData={{
              filter,
              total_products: liveSummary.totalProducts,
              stockout_risk_count: liveSummary.stockoutCount,
              overstocked_count: liveSummary.overstockedCount,
              expired_count: data.summary.expired_count,
              expiring_within_7d_batches: expiring7dCount,
              expiring_within_14d_batches: expiring14dCount,
              dead_stock_value_inr: liveSummary.deadSlowValue,
              recommended_po_total_inr: liveSummary.recommendedPoTotal,
              top_filtered_items: filteredItems.slice(0, 6).map((i) => ({
                name: i.name,
                stock: i.current_stock,
                cover_days: i.days_of_cover,
                reorder_qty: i.suggested_purchase_qty,
                status: i.status,
              })),
            }}
            sideAgentPrompt="Which products should I reorder tomorrow and which dead-stock or expiring items should I clear with a graph?"
          />

          {/* Top Action Toolbar: Add Stock Manually + Import CSV + Overstocked Quick Focus */}
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-white p-3.5">
            <div className="flex flex-wrap items-center gap-2 text-[12px] text-text-secondary">
              <span className="font-semibold text-on-surface">Stock &amp; Replenishment Actions:</span>
              <span>
                Velocity mix — Fast ({liveSummary.fastCount}) · Medium ({liveSummary.mediumCount}) · Overstocked ({liveSummary.overstockedCount}) · Slow/Dead ({liveSummary.slowCount + liveSummary.deadCount})
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const p = allLiveItems.find((x) => x.product_id === addProductId) || allLiveItems[0];
                  if (p) {
                    setAddCost(String(p.purchase_cost_inr));
                    setAddSupplier(p.supplier_name);
                  }
                  setShowAddStock((v) => !v);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-[12px] font-semibold text-white hover:bg-accent"
              >
                <PackagePlus className="h-3.5 w-3.5" />
                <span>{showAddStock ? 'Close Stock Form' : 'Add Stock Manually'}</span>
              </button>
              <Link
                to="/upload"
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-2 text-[12px] font-semibold text-on-surface hover:bg-surface-subtle"
              >
                <Plus className="h-3.5 w-3.5 text-accent" />
                <span>Import Stock / OCR</span>
              </Link>
            </div>
          </section>

          {/* Priority 4: Manual Stock Entry Form */}
          {showAddStock && (
            <form
              onSubmit={handleManualStockSubmit}
              className="card-surface p-5 space-y-4 border-l-4 border-l-accent"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-[15px] font-semibold text-on-surface">Add Stock Batch Manually</h3>
                  <p className="text-[12px] text-text-secondary">
                    Updates current shelf stock, valuation, Days of Cover, and suggested PO quantities live.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <label className="block text-[11px] font-semibold text-on-surface-subtle lg:col-span-2">
                  Select Product
                  <select
                    value={addProductId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setAddProductId(nextId);
                      const p = allLiveItems.find((i) => i.product_id === nextId);
                      if (p) {
                        setAddCost(String(p.purchase_cost_inr));
                        setAddSupplier(p.supplier_name);
                      }
                    }}
                    className="mt-1 w-full rounded-lg border border-border bg-surface px-2.5 py-2 text-[12px] text-on-surface"
                  >
                    {allLiveItems.map((p) => (
                      <option key={p.product_id} value={p.product_id}>
                        {p.name} (Now: {p.current_stock} {p.unit})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-[11px] font-semibold text-on-surface-subtle">
                  Quantity ({selectedProductForAdd?.unit || 'units'})
                  <input
                    type="number"
                    min={1}
                    required
                    value={addQty}
                    onChange={(e) => setAddQty(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-border bg-surface px-2.5 py-2 text-[12px]"
                  />
                </label>

                <label className="block text-[11px] font-semibold text-on-surface-subtle">
                  Purchase Cost (₹ / unit)
                  <input
                    type="number"
                    min={1}
                    required
                    value={addCost || (selectedProductForAdd?.purchase_cost_inr ?? '')}
                    onChange={(e) => setAddCost(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-border bg-surface px-2.5 py-2 text-[12px]"
                  />
                </label>

                <label className="block text-[11px] font-semibold text-on-surface-subtle">
                  Expiry Date (Optional)
                  <input
                    type="date"
                    value={addExpiry}
                    onChange={(e) => setAddExpiry(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-border bg-surface px-2.5 py-2 text-[12px]"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-end justify-between gap-3">
                <label className="block min-w-[240px] flex-1 text-[11px] font-semibold text-on-surface-subtle">
                  Supplier Name
                  <input
                    type="text"
                    value={addSupplier || selectedProductForAdd?.supplier_name || ''}
                    onChange={(e) => setAddSupplier(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-border bg-surface px-2.5 py-2 text-[12px]"
                  />
                </label>

                <button
                  type="submit"
                  className="touch-target rounded-lg bg-teal px-5 py-2 text-[13px] font-semibold text-white hover:opacity-90"
                >
                  Save Stock Receipt
                </button>
              </div>
            </form>
          )}

          {/* Top 4 KPIs */}
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Total Stock Value"
              value={formatINR(liveSummary.totalValuation)}
              helperText={`Across ${liveSummary.totalProducts} SKUs (${liveSummary.totalUnits.toLocaleString('en-IN')} units)`}
            />
            <StatCard
              label="Stockout & Low-Stock Count"
              value={`${liveSummary.stockoutCount + liveSummary.lowStockCount} SKUs`}
              valueTone="error"
              helperText={`${liveSummary.stockoutCount} critical within supplier lead time`}
            />
            <StatCard
              label="Overstocked / Slow & Dead"
              value={`${liveSummary.overstockedCount + liveSummary.slowCount + liveSummary.deadCount} SKUs`}
              helperText={`${liveSummary.overstockedCount} overstocked (≥35d) · ${formatINR(liveSummary.deadSlowValue)} idle`}
            />
            <StatCard
              label="Expiring Within 7d / 14d"
              value={`${expiring7dCount} / ${expiring14dCount} Batches`}
              valueTone="warning"
              helperText={`${expiredActiveCount} already expired batch(es) to quarantine`}
            />
          </section>

          {/* Priority 3: Data-Backed Item Recommendations Strip (Click to inspect SKU record) */}
          {(overstockedLead || expiring7dLead) && (
            <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {overstockedLead && (
                <article
                  onClick={() => setInspectedProductId(overstockedLead.product_id)}
                  className="card-surface cursor-pointer p-4 space-y-1.5 border-l-4 border-l-warning transition hover:border-accent"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-block rounded-full bg-warning-soft px-2.5 py-0.5 text-[11px] font-semibold text-on-warning-soft">
                      Overstock / Slow-Movement Alert
                    </span>
                    <span className="text-[11px] font-semibold text-accent">Click to inspect SKU →</span>
                  </div>
                  <h3 className="text-[14px] font-semibold text-on-surface">{overstockedLead.name}</h3>
                  <p className="text-[12px] leading-relaxed text-on-surface-subtle">
                    Your store currently holds <strong>{overstockedLead.current_stock} {overstockedLead.unit}</strong> ({overstockedLead.days_of_cover} days of cover at {overstockedLead.avg_daily_demand}/day recent rate). Purchasing additional stock right now is unnecessary — pause the next PO and allow shelf sell-through.
                  </p>
                </article>
              )}

              {expiring7dLead && (
                <article
                  onClick={() => setInspectedProductId(expiring7dLead.product_id)}
                  className="card-surface cursor-pointer p-4 space-y-1.5 border-l-4 border-l-error transition hover:border-accent"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-block rounded-full bg-error-soft px-2.5 py-0.5 text-[11px] font-semibold text-on-error-soft">
                      Expiring Within 7 Days ({expiring7dLead.days_to_expiry}d left)
                    </span>
                    <span className="text-[11px] font-semibold text-accent">Click to inspect SKU →</span>
                  </div>
                  <h3 className="text-[14px] font-semibold text-on-surface">{expiring7dLead.product_name}</h3>
                  <p className="text-[12px] leading-relaxed text-on-surface-subtle">
                    <strong>{expiring7dLead.quantity} {expiring7dLead.unit}</strong> ({formatINR(expiring7dLead.stock_value_inr)} value, Batch {expiring7dLead.batch_no}) expires on {formatShortDate(expiring7dLead.expiry_date)}. Move to a front shelf with a 15–20% markdown before expiry.
                  </p>
                </article>
              )}
            </section>
          )}

          {/* Selected Product Inspection Panel */}
          {inspectedItem && (
            <section className="card-surface p-5 space-y-3 border-l-4 border-l-primary">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wide text-accent">
                    Inspected Inventory Record · {inspectedItem.sku}
                  </span>
                  <h3 className="text-[16px] font-bold text-primary">{inspectedItem.name}</h3>
                  <p className="text-[12px] text-text-secondary">
                    {inspectedItem.category} · Supplier: {inspectedItem.supplier_name} · Lead time: {inspectedItem.supplier_lead_time_days}d
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectedProductId(null)}
                  aria-label="Close inspected SKU panel"
                  className="rounded-lg border border-border bg-surface p-1.5 text-text-secondary hover:text-on-surface"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 text-[12px] sm:grid-cols-3 lg:grid-cols-6">
                <div className="rounded-lg bg-surface p-2.5">
                  <span className="text-text-secondary">Stock On Hand</span>
                  <p className="font-bold text-on-surface tabular-nums">{inspectedItem.current_stock} {inspectedItem.unit}</p>
                </div>
                <div className="rounded-lg bg-surface p-2.5">
                  <span className="text-text-secondary">In Transit (PO)</span>
                  <p className="font-bold text-accent tabular-nums">{inspectedItem.stock_in_transit} {inspectedItem.unit}</p>
                </div>
                <div className="rounded-lg bg-surface p-2.5">
                  <span className="text-text-secondary">Days of Cover</span>
                  <p className="font-bold text-on-surface tabular-nums">{inspectedItem.days_of_cover}d</p>
                </div>
                <div className="rounded-lg bg-surface p-2.5">
                  <span className="text-text-secondary">Reorder Point</span>
                  <p className="font-bold text-on-surface tabular-nums">{inspectedItem.reorder_point} {inspectedItem.unit}</p>
                </div>
                <div className="rounded-lg bg-surface p-2.5">
                  <span className="text-text-secondary">Valuation / Cost</span>
                  <p className="font-bold text-primary tabular-nums">{formatINR(inspectedItem.stock_valuation_inr)}</p>
                </div>
                <div className="rounded-lg bg-surface p-2.5">
                  <span className="text-text-secondary">Suggested Order</span>
                  <p className="font-bold text-teal tabular-nums">
                    {inspectedItem.suggested_purchase_qty > 0 ? `${inspectedItem.suggested_purchase_qty} ${inspectedItem.unit}` : 'None needed'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setAddProductId(inspectedItem.product_id);
                    setAddCost(String(inspectedItem.purchase_cost_inr));
                    setAddSupplier(inspectedItem.supplier_name);
                    setShowAddStock(true);
                  }}
                  className="rounded-lg bg-primary px-3 py-1.5 text-[11px] font-semibold text-white"
                >
                  Add Stock for This SKU
                </button>
                {inspectedItem.suggested_purchase_qty > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const po = createPurchaseOrderEntry({
                        supplier_name: inspectedItem.supplier_name,
                        scheduled_date: scheduledDate,
                        status: 'pending',
                        items: [
                          {
                            product_id: inspectedItem.product_id,
                            name: inspectedItem.name,
                            unit: inspectedItem.unit,
                            qty: inspectedItem.suggested_purchase_qty,
                            unit_cost_inr: inspectedItem.purchase_cost_inr,
                          },
                        ],
                      });
                      setPoToast(`Scheduled ${po.po_id} for ${inspectedItem.name} (${formatINR(po.total_cost_inr)}).`);
                    }}
                    className="rounded-lg border border-accent/40 bg-accent-soft px-3 py-1.5 text-[11px] font-semibold text-accent"
                  >
                    Create 1-SKU PO ({inspectedItem.suggested_purchase_qty} {inspectedItem.unit})
                  </button>
                )}
              </div>
            </section>
          )}

          {/* Row 2: Stock Distribution by Category + Velocity Breakdown */}
          <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            <article className="xl:col-span-6 card-surface p-5 space-y-4">
              <div>
                <h3 className="text-[15px] font-semibold text-on-surface">Stock Distribution by Category</h3>
                <p className="text-[12px] text-text-secondary">Closing inventory valuation in ₹</p>
              </div>
              <div className="space-y-3">
                {liveCategoryBreakdown.slice(0, 5).map((cat, idx) => {
                  const pct = Math.round((cat.stock_valuation_inr / totalCatValuation) * 100);
                  const colors = ['bg-primary', 'bg-accent', 'bg-teal', 'bg-primary', 'bg-teal'];
                  return (
                    <div key={cat.category} className="space-y-1">
                      <div className="flex items-center justify-between text-[13px]">
                        <span className="font-medium text-on-surface">{cat.category}</span>
                        <span className="font-semibold text-on-surface tabular-nums">
                          {formatINRCompact(cat.stock_valuation_inr)} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-surface-subtle">
                        <div
                          className={`h-full rounded-full ${colors[idx % colors.length]}`}
                          style={{ width: `${Math.max(8, pct * 2)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </article>

            <article className="xl:col-span-6 card-surface p-5 space-y-4">
              <div>
                <h3 className="text-[15px] font-semibold text-on-surface">Movement Tiers &amp; Critical Stockouts</h3>
                <p className="text-[12px] text-text-secondary">
                  Days of Cover = Current Stock ÷ Avg Daily Demand
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-xl border border-teal/20 bg-teal-soft/50 p-3">
                  <p className="text-[11px] font-semibold text-on-teal-soft">Fast / Medium</p>
                  <p className="mt-1 text-[18px] font-bold text-on-surface tabular-nums">
                    {liveSummary.fastCount} / {liveSummary.mediumCount}
                  </p>
                  <p className="text-[11px] text-text-secondary">Active SKUs</p>
                </div>
                <div className="rounded-xl border border-warning/25 bg-warning-soft/50 p-3">
                  <p className="text-[11px] font-semibold text-on-warning-soft">Overstocked</p>
                  <p className="mt-1 text-[18px] font-bold text-on-surface tabular-nums">
                    {liveSummary.overstockedCount} SKUs
                  </p>
                  <p className="text-[11px] text-text-secondary">≥35d cover</p>
                </div>
                <div className="rounded-xl border border-border bg-surface p-3">
                  <p className="text-[11px] font-semibold text-text-secondary">Slow / Dead</p>
                  <p className="mt-1 text-[18px] font-bold text-on-surface tabular-nums">
                    {liveSummary.slowCount + liveSummary.deadCount} SKUs
                  </p>
                  <p className="text-[11px] text-text-secondary">
                    {formatINRCompact(liveSummary.deadSlowValue)} tied up
                  </p>
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <p className="text-[12px] font-semibold text-on-surface">
                  Current Stock vs Reorder Point (Critical Items)
                </p>
                {criticalItems.map((item) => (
                  <div
                    key={item.product_id}
                    className="flex items-center justify-between gap-2 text-[13px] border-b border-border/60 pb-1.5"
                  >
                    <span className="truncate text-on-surface">{item.name}</span>
                    <span className="shrink-0 font-semibold text-error tabular-nums">
                      {item.current_stock} / {item.reorder_point} {item.unit}
                    </span>
                  </div>
                ))}
              </div>
            </article>
          </section>

          {/* Row 3: Batch Expiry Risk Chart + Stockout & Expiry Risk Panel */}
          <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            <div className="xl:col-span-7">
              <ChartWrapper
                title="Batch Expiry Risk Timeline (Distinct Windows)"
                subtitle="Live non-overlapping batch totals (updates immediately on Quarantine/Clear actions)"
                footerSlot={
                  <span className="text-[11px] text-text-secondary">
                    Expired: {expiredActiveCount} · Expiring ≤7d: {formatINR(liveExpiryBuckets.filter((b) => b.bucket === '0-3d' || b.bucket === '4-7d').reduce((s, b) => s + b.value_inr, 0))} · Expiring ≤14d: {formatINR(liveExpiryBuckets.filter((b) => b.bucket !== 'expired').reduce((s, b) => s + b.value_inr, 0))}
                  </span>
                }
              >
                <BizBarChart
                  data={liveExpiryBuckets.map((b) => ({ name: b.label, value_inr: b.value_inr }))}
                  height={224}
                  yTickFormatter={(v) => `₹${Math.round(v / 1000)}k`}
                  tooltipFormatter={(val, name) => [formatINR(val), name]}
                  series={[{ key: 'value_inr', label: 'At-Risk Batch Value', color: '#0F9D8A' }]}
                />
              </ChartWrapper>
            </div>

            <article className="xl:col-span-5 card-surface p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[15px] font-semibold text-on-surface">Purchase Order Pipeline (Demo)</h3>
                <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-semibold text-accent">
                  {ledger.purchaseOrders.length} Orders
                </span>
              </div>

              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {ledger.purchaseOrders.map((po) => (
                  <div
                    key={po.po_id}
                    className="rounded-xl border border-border bg-surface p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[12px] font-semibold text-on-surface truncate">
                          {po.po_id} · {po.supplier_name}
                        </p>
                        <p className="text-[11px] text-text-secondary">
                          Scheduled: {po.scheduled_date} · {po.items.length} SKU(s) · {formatINR(po.total_cost_inr)}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          po.status === 'received'
                            ? 'bg-success-soft text-on-success-soft'
                            : po.status === 'ordered'
                            ? 'bg-accent-soft text-accent'
                            : 'bg-warning-soft text-on-warning-soft'
                        }`}
                      >
                        {po.status}
                      </span>
                    </div>

                    {po.status !== 'received' && (
                      <div className="flex items-center gap-2 pt-0.5">
                        {po.status === 'pending' && (
                          <button
                            type="button"
                            onClick={() => {
                              updatePurchaseOrderStatus(po.po_id, 'ordered');
                              setPoToast(`${po.po_id} marked Ordered — stock in transit updated.`);
                            }}
                            className="inline-flex items-center gap-1 rounded bg-primary px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-accent"
                          >
                            <Truck className="h-3 w-3" />
                            <span>Mark Ordered</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            updatePurchaseOrderStatus(po.po_id, 'received');
                            setPoToast(`${po.po_id} marked Received — stock added to shelf inventory.`);
                          }}
                          className="rounded border border-teal/40 bg-teal-soft px-2.5 py-1 text-[11px] font-semibold text-on-teal-soft hover:opacity-90"
                        >
                          Mark Received (+Stock)
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </article>
          </section>

          {/* Functional Batch Expiry Management Table (Persisted to SQLite) */}
          <section className="card-surface overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-4">
              <div>
                <h3 className="text-[15px] font-semibold text-on-surface">
                  Batch Expiry Action Console ({filteredBatches.length} Batches)
                </h3>
                <p className="text-[12px] text-text-secondary">
                  Apply 20% markdowns, quarantine expired stock, or mark batches cleared — saved to SQLite &amp; updates KPIs live.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1 text-[11px] font-semibold text-text-secondary">
                  <span>Expiring ≤</span>
                  <input
                    type="number"
                    min={0}
                    max={90}
                    placeholder="All"
                    value={batchMaxDaysInput}
                    onChange={(e) => setBatchMaxDaysInput(e.target.value)}
                    aria-label="Custom expiry window days"
                    className="w-12 rounded border border-border bg-white px-1.5 py-0.5 text-center text-[11px] text-on-surface"
                  />
                  <span>days</span>
                </label>
                <span className="rounded-full bg-error-soft px-2.5 py-0.5 text-[11px] font-bold text-on-error-soft">
                  {expiredActiveCount} Expired Active
                </span>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-[12px]">
                <thead className="bg-surface-subtle border-b border-border font-semibold text-on-surface-subtle">
                  <tr>
                    <th className="px-4 py-2.5">Batch</th>
                    <th className="px-4 py-2.5">Product</th>
                    <th className="px-4 py-2.5 text-right">Qty</th>
                    <th className="px-4 py-2.5 text-right">Value</th>
                    <th className="px-4 py-2.5">Expiry</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredBatches.map((b) => (
                    <tr key={b.batch_id} className={b.actionStatus === 'quarantined' || b.actionStatus === 'cleared' ? 'opacity-60' : ''}>
                      <td className="px-4 py-2.5 font-mono text-[11px]">{b.batch_no}</td>
                      <td className="px-4 py-2.5 font-semibold text-on-surface">{b.product_name}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{b.quantity} {b.unit}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(b.stock_value_inr)}</td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        {formatShortDate(b.expiry_date)}{' '}
                        <span className={`text-[11px] font-semibold ${b.days_to_expiry < 0 ? 'text-error' : b.days_to_expiry <= 3 ? 'text-warning' : 'text-text-secondary'}`}>
                          ({b.days_to_expiry < 0 ? `${Math.abs(b.days_to_expiry)}d ago` : `${b.days_to_expiry}d left`})
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          b.actionStatus === 'expired' ? 'bg-error-soft text-on-error-soft'
                          : b.actionStatus === 'markdown' ? 'bg-accent-soft text-accent'
                          : b.actionStatus === 'quarantined' ? 'bg-surface-subtle text-text-secondary'
                          : b.actionStatus === 'cleared' ? 'bg-success-soft text-on-success-soft'
                          : 'bg-warning-soft text-on-warning-soft'
                        }`}>
                          {b.actionStatus.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1.5">
                        {b.actionStatus !== 'quarantined' && b.actionStatus !== 'cleared' && (
                          <>
                            {b.days_to_expiry >= 0 && b.actionStatus !== 'markdown' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setBatchActionStatus(b.batch_id, 'markdown');
                                  setPoToast(`Marked ${b.batch_no} (${b.product_name}) for 20% clearance markdown.`);
                                }}
                                className="rounded bg-accent-soft px-2 py-1 text-[10px] font-semibold text-accent hover:bg-accent hover:text-white"
                              >
                                20% Markdown
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setBatchActionStatus(b.batch_id, 'quarantined');
                                setPoToast(`Quarantined ${b.batch_no} (${b.product_name}) and removed from active risk.`);
                              }}
                              className="rounded bg-error-soft px-2 py-1 text-[10px] font-semibold text-on-error-soft hover:bg-error hover:text-white"
                            >
                              Quarantine
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setBatchActionStatus(b.batch_id, 'cleared');
                                setPoToast(`Marked ${b.batch_no} (${b.product_name}) as sold / cleared.`);
                              }}
                              className="rounded bg-teal-soft px-2 py-1 text-[10px] font-semibold text-on-teal-soft hover:bg-teal hover:text-white"
                            >
                              Mark Cleared
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Row 4: Reorder Recommendations Table */}
          <section className="card-surface overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-[15px] font-semibold text-on-surface">Reorder &amp; Stock Velocity Ledger</h3>
                  <button
                    type="button"
                    onClick={() => setShowAssumptions((v) => !v)}
                    className="inline-flex items-center gap-1 rounded bg-surface px-2 py-0.5 text-[11px] font-semibold text-accent border border-border"
                  >
                    <Info className="h-3 w-3" />
                    <span>{showAssumptions ? 'Hide Formulas' : 'Formula Assumptions'}</span>
                  </button>
                </div>
                <p className="text-[12px] text-text-secondary">
                  Click any product row to inspect full batch/supplier record and calculation assumptions
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-text-secondary" />
                  <input
                    type="search"
                    placeholder="Filter SKU..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="rounded-lg border border-border bg-surface pl-8 pr-3 py-1.5 text-[12px]"
                  />
                </div>
                <select
                  aria-label="Filter inventory"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value as ExtendedInventoryFilter)}
                  className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[12px] font-medium"
                >
                  <option value="all">All Status ({allLiveItems.length})</option>
                  <option value="stockout_risk">Stockout Risk</option>
                  <option value="low_stock">Low Stock</option>
                  <option value="overstocked">Overstocked (≥35d)</option>
                  <option value="fast">Fast-Moving</option>
                  <option value="medium">Medium-Moving</option>
                  <option value="slow_moving">Slow-Moving</option>
                  <option value="dead_stock">Dead Stock</option>
                  <option value="expiring">Expiring Soon</option>
                  <option value="expired">Expired</option>
                </select>
                <select
                  aria-label="Sort inventory"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as InventorySortKey)}
                  className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[12px] font-medium"
                >
                  <option value="po_desc">Sort: Highest PO Value</option>
                  <option value="cover_asc">Sort: Lowest Cover (d)</option>
                  <option value="cover_desc">Sort: Highest Cover (d)</option>
                  <option value="val_desc">Sort: Highest Valuation</option>
                  <option value="name_asc">Sort: Name (A–Z)</option>
                </select>
                <label className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2 py-1 text-[11px] text-text-secondary">
                  <span>Cover d</span>
                  <input
                    type="number"
                    min={0}
                    placeholder="Min"
                    value={minCoverInput}
                    onChange={(e) => setMinCoverInput(e.target.value)}
                    aria-label="Minimum days of cover"
                    className="w-11 rounded border border-border bg-white px-1 py-0.5 text-center text-[11px] text-on-surface"
                  />
                  <span>–</span>
                  <input
                    type="number"
                    min={0}
                    placeholder="Max"
                    value={maxCoverInput}
                    onChange={(e) => setMaxCoverInput(e.target.value)}
                    aria-label="Maximum days of cover"
                    className="w-11 rounded border border-border bg-white px-1 py-0.5 text-center text-[11px] text-on-surface"
                  />
                </label>
                <label className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2 py-1 text-[11px] text-text-secondary">
                  <Calendar className="h-3.5 w-3.5" />
                  <input
                    type="date"
                    aria-label="Schedule PO date"
                    value={scheduledDate}
                    onChange={(e) => setScheduledDate(e.target.value)}
                    className="bg-transparent text-[11px] font-semibold text-on-surface"
                  />
                </label>
                <button
                  type="button"
                  onClick={handleCreatePo}
                  className="rounded-lg bg-accent px-3.5 py-2 text-[12px] font-semibold text-white hover:bg-primary"
                >
                  Schedule PO ({selectedIds.size || Math.min(3, reorderQueue.length)} SKU)
                </button>
              </div>
            </div>

            {showAssumptions && (
              <div className="grid grid-cols-1 gap-3 border-b border-border bg-surface p-4 text-[12px] sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <p className="font-bold text-primary">Avg Daily Demand</p>
                  <p className="text-text-secondary">Estimated from trailing 30-day unit run-rate per SKU (excluding zero-sale slow specialty periods).</p>
                </div>
                <div>
                  <p className="font-bold text-primary">Lead Time &amp; Safety Stock</p>
                  <p className="text-text-secondary">Uses supplier-specific delivery lag (2–6 days) plus shelf buffer units protecting weekend spikes.</p>
                </div>
                <div>
                  <p className="font-bold text-primary">Reorder Point &amp; Cover</p>
                  <p className="text-text-secondary">Cover = Stock ÷ Daily Demand. ROP = (Demand × Lead Time) + Safety Stock.</p>
                </div>
                <div>
                  <p className="font-bold text-primary">Incoming Inventory</p>
                  <p className="text-text-secondary">Purchase Orders marked &ldquo;Ordered&rdquo; add to Stock in Transit and reduce new PO suggestions automatically.</p>
                </div>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full min-w-[880px] border-collapse text-left text-[13px]">
                <thead className="border-b border-border bg-surface-subtle text-[12px] font-semibold text-on-surface-subtle">
                  <tr>
                    <th className="w-10 px-4 py-3"></th>
                    <th className="px-4 py-3">Product</th>
                    <th className="px-4 py-3">Velocity</th>
                    <th className="px-4 py-3 text-right">Current Stock</th>
                    <th className="px-4 py-3 text-right">Days of Cover</th>
                    <th className="px-4 py-3 text-right">Avg Daily Demand</th>
                    <th className="px-4 py-3 text-right">Lead / Safety</th>
                    <th className="px-4 py-3 text-right">Reorder Point</th>
                    <th className="px-4 py-3 text-right">Suggested Reorder Qty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredItems.slice(0, 25).map((item) => {
                    const vel = classifyVelocity(item);
                    const velBadge =
                      vel === 'overstocked'
                        ? { label: 'Overstocked', cls: 'bg-warning-soft text-on-warning-soft' }
                        : vel === 'dead'
                        ? { label: 'Dead Stock', cls: 'bg-error-soft text-on-error-soft' }
                        : vel === 'slow'
                        ? { label: 'Slow', cls: 'bg-surface-subtle text-text-secondary' }
                        : vel === 'fast'
                        ? { label: 'Fast', cls: 'bg-teal-soft text-on-teal-soft' }
                        : { label: 'Medium', cls: 'bg-accent-soft text-accent' };
                    return (
                      <tr key={item.product_id} className="hover:bg-surface">
                        <td className="px-4 py-3">
                          <input
                            type="checkbox"
                            aria-label={`Select ${item.name}`}
                            checked={selectedIds.has(item.product_id)}
                            onChange={() => toggleSelect(item.product_id)}
                            className="h-4 w-4 rounded border-border-strong text-accent"
                          />
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => setInspectedProductId(item.product_id)}
                            className="text-left hover:underline"
                          >
                            <p className="font-semibold text-primary">{item.name}</p>
                          </button>
                          <p className="text-[11px] text-text-secondary">
                            {item.supplier_name}
                            {item.stock_in_transit > 0 ? ` · ${item.stock_in_transit} in transit` : ''}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${velBadge.cls}`}>
                            {velBadge.label}
                          </span>
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-semibold tabular-nums ${
                            item.status === 'stockout_risk' ? 'text-error' : 'text-on-surface'
                          }`}
                        >
                          {item.current_stock} {item.unit}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-semibold tabular-nums ${
                            item.days_of_cover <= item.supplier_lead_time_days
                              ? 'text-error'
                              : vel === 'overstocked'
                              ? 'text-warning'
                              : 'text-on-surface'
                          }`}
                        >
                          {item.days_of_cover}d
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-text-secondary">
                          {item.avg_daily_demand} / day
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-text-secondary">
                          {item.supplier_lead_time_days}d · +{item.safety_stock}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {item.reorder_point} {item.unit}
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-primary tabular-nums">
                          {item.suggested_purchase_qty > 0
                            ? `${item.suggested_purchase_qty} ${item.unit}`
                            : vel === 'overstocked'
                            ? 'Hold (Excess)'
                            : vel === 'slow' || vel === 'dead'
                            ? 'Pause (Slow)'
                            : 'Healthy'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </StateBoundary>
  );
}
