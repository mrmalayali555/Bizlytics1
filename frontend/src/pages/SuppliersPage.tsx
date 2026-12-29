import { useMemo, useState } from 'react';
import { CheckCircle2, Truck } from 'lucide-react';
import { useInventoryOverview } from '@/api/hooks';
import { AiPageBar, StatCard, StateBoundary } from '@/components/ui';
import {
  applyInventoryLedgerOverlays,
  createPurchaseOrderEntry,
  updatePurchaseOrderStatus,
  useStoreLedger,
} from '@/services/storeLedger';
import { formatINR } from '@/utils/formatters';

export function SuppliersPage() {
  const invQ = useInventoryOverview({ filter: 'all', page: 1, limit: 100 });
  const ledger = useStoreLedger();
  const data = invQ.data;
  const [selectedSupplier, setSelectedSupplier] = useState<string | null>(null);
  const [poConfirm, setPoConfirm] = useState<string | null>(null);

  const liveItems = useMemo(
    () => (data ? applyInventoryLedgerOverlays(data.items, ledger) : []),
    [data, ledger]
  );

  const suppliers = useMemo(() => {
    if (!data) return [];
    const map = new Map<
      string,
      {
        name: string;
        skuCount: number;
        leadTimeDays: number;
        stockValuationInr: number;
        recommendedPoInr: number;
        urgentCount: number;
        items: typeof liveItems;
      }
    >();

    for (const item of liveItems) {
      const existing = map.get(item.supplier_name) || {
        name: item.supplier_name,
        skuCount: 0,
        leadTimeDays: item.supplier_lead_time_days,
        stockValuationInr: 0,
        recommendedPoInr: 0,
        urgentCount: 0,
        items: [],
      };
      existing.skuCount += 1;
      existing.stockValuationInr += item.stock_valuation_inr;
      existing.recommendedPoInr += item.suggested_purchase_qty * item.purchase_cost_inr;
      if (item.status === 'stockout_risk' || item.status === 'low_stock') {
        existing.urgentCount += 1;
      }
      existing.items.push(item);
      map.set(item.supplier_name, existing);
    }

    return Array.from(map.values()).sort((a, b) => b.recommendedPoInr - a.recommendedPoInr);
  }, [data, liveItems]);

  const activeSupplier =
    suppliers.find((s) => s.name === selectedSupplier) || suppliers[0] || null;

  const avgLead =
    suppliers.length > 0
      ? (suppliers.reduce((a, s) => a + s.leadTimeDays, 0) / suppliers.length).toFixed(1)
      : '0';

  return (
    <StateBoundary
      isLoading={invQ.isLoading}
      isError={invQ.isError}
      isEmpty={!invQ.isLoading && !invQ.isError && suppliers.length === 0}
      dataQuality={data?.data_quality}
      onRetry={() => void invQ.refetch()}
    >
      {data && (
        <div className="flex flex-col gap-6">
          {poConfirm && (
            <div role="status" className="flex items-center justify-between rounded-xl border border-success/30 bg-success-soft px-4 py-3 text-[13px] font-medium text-on-success-soft">
              <span className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-success" />
                {poConfirm}
              </span>
              <button type="button" onClick={() => setPoConfirm(null)} className="text-xs font-semibold underline">
                Dismiss
              </button>
            </div>
          )}

          <AiPageBar
            moduleTitle={`Suppliers (${activeSupplier?.name || 'All'})`}
            liveData={{
              total_suppliers: suppliers.length,
              avg_lead_days: avgLead,
              recommended_po_total_inr: data.summary.recommended_po_total_inr,
              top_suppliers: suppliers.slice(0, 4).map((s) => ({
                name: s.name,
                lead_days: s.leadTimeDays,
                urgent_skus: s.urgentCount,
                po_inr: s.recommendedPoInr,
              })),
            }}
            sideAgentPrompt="Which suppliers have urgent reorders and longest lead times? Show a graph."
          />

          {/* Top 4 KPIs */}
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Active Distributors"
              value={String(suppliers.length)}
              helperText="Kerala FMCG, dairy & agro suppliers"
            />
            <StatCard
              label="Recommended PO Budget"
              value={formatINR(data.summary.recommended_po_total_inr)}
              helperText="Based on Reorder Point calculations"
            />
            <StatCard
              label="Urgent Restock Suppliers"
              value={String(suppliers.filter((s) => s.urgentCount > 0).length)}
              valueTone="warning"
              helperText="Have items below safety stock"
            />
            <StatCard
              label="Average Lead Time"
              value={`${avgLead} days`}
              helperText="Used in Reorder Point formula"
            />
          </section>

          {/* Distributor Table */}
          <section className="card-surface overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
              <div>
                <h2 className="text-[15px] font-semibold text-on-surface">Distributor &amp; Procurement Ledger</h2>
                <p className="text-[12px] text-text-secondary">
                  Select a supplier to inspect supplied SKUs, lead time, and calculated reorder POs
                </p>
              </div>
              {activeSupplier && (
                <button
                  type="button"
                  onClick={() => {
                    const poItems = activeSupplier.items.filter((i) => i.suggested_purchase_qty > 0);
                    const lines = (poItems.length > 0 ? poItems : activeSupplier.items.slice(0, 2)).map((i) => ({
                      product_id: i.product_id,
                      name: i.name,
                      unit: i.unit,
                      qty: Math.max(1, i.suggested_purchase_qty || Math.round(i.avg_daily_demand * 5)),
                      unit_cost_inr: i.purchase_cost_inr,
                    }));
                    const tomorrow = new Date();
                    tomorrow.setDate(tomorrow.getDate() + 1);
                    const po = createPurchaseOrderEntry({
                      supplier_name: activeSupplier.name,
                      scheduled_date: tomorrow.toISOString().slice(0, 10),
                      status: 'pending',
                      items: lines,
                    });
                    setPoConfirm(
                      `Created ${po.po_id} for ${activeSupplier.name} (${formatINR(po.total_cost_inr)}, scheduled ${po.scheduled_date}).`
                    );
                  }}
                  className="rounded-lg bg-accent px-4 py-2 text-[12px] font-semibold text-white hover:bg-primary"
                >
                  Create &amp; Schedule PO for {activeSupplier.name.split(' ')[0]}
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] border-collapse text-left text-[13px]">
                <thead className="border-b border-border bg-surface-subtle text-[12px] font-semibold text-on-surface-subtle">
                  <tr>
                    <th className="px-4 py-3">Distributor Name</th>
                    <th className="px-4 py-3 text-right">SKUs Supplied</th>
                    <th className="px-4 py-3 text-right">Lead Time</th>
                    <th className="px-4 py-3 text-right">Stock Valuation</th>
                    <th className="px-4 py-3 text-right">Suggested PO Value</th>
                    <th className="px-4 py-3">Restock Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {suppliers.map((sup) => {
                    const isSelected = activeSupplier?.name === sup.name;
                    return (
                      <tr
                        key={sup.name}
                        onClick={() => setSelectedSupplier(sup.name)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-accent-soft/45' : 'hover:bg-surface'
                        }`}
                      >
                        <td className="px-4 py-3 font-semibold text-on-surface flex items-center gap-2">
                          <Truck className="h-4 w-4 text-primary shrink-0" />
                          <span>{sup.name}</span>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">{sup.skuCount} SKUs</td>
                        <td className="px-4 py-3 text-right tabular-nums">{sup.leadTimeDays} days</td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {formatINR(sup.stockValuationInr)}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums text-primary">
                          {formatINR(sup.recommendedPoInr)}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                              sup.urgentCount > 0
                                ? 'bg-warning-soft text-on-warning-soft'
                                : 'bg-success-soft text-on-success-soft'
                            }`}
                          >
                            {sup.urgentCount > 0 ? `${sup.urgentCount} Urgent` : 'Healthy'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Selected Supplier Detail Card */}
          {activeSupplier && (
            <section className="card-surface p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                <div>
                  <span className="text-[12px] font-semibold text-accent">Selected Supplier Detail</span>
                  <h3 className="text-[18px] font-semibold text-on-surface">{activeSupplier.name}</h3>
                  <p className="text-[12px] text-text-secondary">
                    Lead Time: {activeSupplier.leadTimeDays} days · Supplied SKUs: {activeSupplier.skuCount}
                  </p>
                </div>
                <span className="rounded-full bg-warning-soft px-3 py-1 text-[12px] font-semibold text-on-warning-soft tabular-nums">
                  Suggested PO: {formatINR(activeSupplier.recommendedPoInr)}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {activeSupplier.items.slice(0, 6).map((item) => (
                  <div key={item.product_id} className="rounded-xl border border-border bg-surface p-3.5 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[13px] font-semibold text-on-surface">{item.name}</p>
                      <span className="font-semibold text-[13px] text-on-surface tabular-nums">
                        {formatINR(item.purchase_cost_inr)}/{item.unit}
                      </span>
                    </div>
                    <p className="text-[12px] text-text-secondary tabular-nums">
                      Stock: {item.current_stock} {item.unit} · Reorder Pt: {item.reorder_point} {item.unit}
                    </p>
                    <p className="text-[12px] font-semibold text-accent tabular-nums">
                      {item.suggested_purchase_qty > 0
                        ? `Suggested Order: ${item.suggested_purchase_qty} ${item.unit}`
                        : 'Stock cover healthy'}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Active PO Statuses */}
          <section className="card-surface p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-on-surface">Purchase Orders Status (Pending · Ordered · Received)</h3>
              <span className="text-[11px] text-text-secondary">Shared live demonstration ledger</span>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {ledger.purchaseOrders.map((po) => (
                <div key={po.po_id} className="rounded-xl border border-border bg-surface p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold text-on-surface">{po.po_id}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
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
                  <p className="text-[12px] text-text-secondary">
                    {po.supplier_name} · Delivery: {po.scheduled_date} · {formatINR(po.total_cost_inr)}
                  </p>
                  {po.status !== 'received' && (
                    <div className="flex gap-2">
                      {po.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => updatePurchaseOrderStatus(po.po_id, 'ordered')}
                          className="rounded bg-primary px-2.5 py-1 text-[11px] font-semibold text-white"
                        >
                          Order Now
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          updatePurchaseOrderStatus(po.po_id, 'received');
                          setPoConfirm(`${po.po_id} marked Received — stock updated across Inventory.`);
                        }}
                        className="rounded bg-teal-soft px-2.5 py-1 text-[11px] font-semibold text-on-teal-soft"
                      >
                        Receive Stock
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </StateBoundary>
  );
}
