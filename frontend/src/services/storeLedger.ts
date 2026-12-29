import { useEffect, useState } from 'react';
import type { InventoryProductItem } from '@contracts/types';
import {
  persistPoToSqlite,
  persistStockAdjustmentToSqlite,
  updateBatchStatusInSqlite,
  updatePoStatusInSqlite,
} from './sqliteApi';

export type PurchaseOrderStatus = 'pending' | 'ordered' | 'received';
export type BatchActionStatus = 'markdown' | 'quarantined' | 'cleared';
export type ActionPlanStatus = 'pending' | 'completed' | 'dismissed' | 'postponed';

export interface ActionPlanStatusRecord {
  status: ActionPlanStatus;
  updated_at_ist: string;
}

export interface StockAdjustmentEntry {
  id: string;
  product_id: string;
  product_name: string;
  qty_added: number;
  purchase_cost_inr: number;
  supplier_name: string;
  expiry_date?: string;
  added_at_ist: string;
}

export interface PurchaseOrderEntry {
  po_id: string;
  created_at_ist: string;
  scheduled_date: string;
  status: PurchaseOrderStatus;
  supplier_name: string;
  total_cost_inr: number;
  items: Array<{
    product_id: string;
    name: string;
    unit: string;
    qty: number;
    unit_cost_inr: number;
  }>;
}

export interface VerifiedOcrImportEntry {
  id: string;
  imported_at_ist: string;
  source_filename: string;
  record_date: string;
  record_type: 'sale' | 'purchase';
  product_id?: string;
  product_name: string;
  qty: number;
  unit_price_inr: number;
  total_inr: number;
}

interface StoreLedgerState {
  adjustments: StockAdjustmentEntry[];
  purchaseOrders: PurchaseOrderEntry[];
  ocrImports: VerifiedOcrImportEntry[];
  actionPlanStatuses: Record<string, ActionPlanStatusRecord>;
  batchStatuses: Record<string, BatchActionStatus>;
}

const STORAGE_KEY = 'bizlytics_store_ledger_v1';
const CHANGE_EVENT = 'bizlytics_store_ledger_changed';

function nowIst(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, '+05:30');
}

function defaultState(): StoreLedgerState {
  return {
    adjustments: [],
    purchaseOrders: [
      {
        po_id: 'PO-2026-104',
        created_at_ist: '2026-12-28T17:15:00+05:30',
        scheduled_date: '2026-12-30',
        status: 'ordered',
        supplier_name: 'Palakkad Agro Mills',
        total_cost_inr: 62415,
        items: [
          {
            product_id: 'PRD-001',
            name: 'Palakkad Matta Rice (5 kg)',
            unit: 'packet',
            qty: 219,
            unit_cost_inr: 285,
          },
        ],
      },
      {
        po_id: 'PO-2026-101',
        created_at_ist: '2026-12-25T10:30:00+05:30',
        scheduled_date: '2026-12-27',
        status: 'received',
        supplier_name: 'Milma Ernakulam Dairy Union',
        total_cost_inr: 24000,
        items: [
          {
            product_id: 'PRD-027',
            name: 'Milma Rich Milk (500 ml)',
            unit: 'packet',
            qty: 1000,
            unit_cost_inr: 24,
          },
        ],
      },
    ],
    ocrImports: [],
    actionPlanStatuses: {},
    batchStatuses: {},
  };
}

export function readStoreLedger(): StoreLedgerState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw) as Partial<StoreLedgerState>;
    return {
      adjustments: Array.isArray(parsed.adjustments) ? parsed.adjustments : [],
      purchaseOrders: Array.isArray(parsed.purchaseOrders)
        ? parsed.purchaseOrders
        : defaultState().purchaseOrders,
      ocrImports: Array.isArray(parsed.ocrImports) ? parsed.ocrImports : [],
      actionPlanStatuses:
        parsed.actionPlanStatuses && typeof parsed.actionPlanStatuses === 'object'
          ? parsed.actionPlanStatuses
          : {},
      batchStatuses:
        parsed.batchStatuses && typeof parsed.batchStatuses === 'object'
          ? parsed.batchStatuses
          : {},
    };
  } catch {
    return defaultState();
  }
}

function writeStoreLedger(next: StoreLedgerState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage limits
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
  }
}

export function useStoreLedger(): StoreLedgerState {
  const [state, setState] = useState<StoreLedgerState>(() => readStoreLedger());

  useEffect(() => {
    const sync = () => setState(readStoreLedger());
    window.addEventListener(CHANGE_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(CHANGE_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  return state;
}

export function addManualStockEntry(entry: Omit<StockAdjustmentEntry, 'id' | 'added_at_ist'>): void {
  const cur = readStoreLedger();
  const created: StockAdjustmentEntry = {
    ...entry,
    id: `STK-${Date.now()}`,
    added_at_ist: nowIst(),
  };
  writeStoreLedger({
    ...cur,
    adjustments: [created, ...cur.adjustments],
  });
  void persistStockAdjustmentToSqlite(created);
}

export function createPurchaseOrderEntry(input: {
  supplier_name: string;
  scheduled_date: string;
  status?: PurchaseOrderStatus;
  items: PurchaseOrderEntry['items'];
}): PurchaseOrderEntry {
  const cur = readStoreLedger();
  const totalCost = input.items.reduce((s, it) => s + it.qty * it.unit_cost_inr, 0);
  const po: PurchaseOrderEntry = {
    po_id: `PO-${new Date().getFullYear()}-${Math.floor(200 + Math.random() * 799)}`,
    created_at_ist: nowIst(),
    scheduled_date: input.scheduled_date,
    status: input.status || 'pending',
    supplier_name: input.supplier_name,
    total_cost_inr: totalCost,
    items: input.items,
  };
  writeStoreLedger({
    ...cur,
    purchaseOrders: [po, ...cur.purchaseOrders],
  });
  void persistPoToSqlite(po);
  return po;
}

export function updatePurchaseOrderStatus(poId: string, nextStatus: PurchaseOrderStatus): void {
  const cur = readStoreLedger();
  const target = cur.purchaseOrders.find((p) => p.po_id === poId);
  if (!target || target.status === nextStatus) return;

  const newAdjustments = [...cur.adjustments];
  if (nextStatus === 'received' && target.status !== 'received') {
    for (const line of target.items) {
      const adj: StockAdjustmentEntry = {
        id: `STK-${poId}-${line.product_id}`,
        product_id: line.product_id,
        product_name: line.name,
        qty_added: line.qty,
        purchase_cost_inr: line.unit_cost_inr,
        supplier_name: target.supplier_name,
        added_at_ist: nowIst(),
      };
      newAdjustments.unshift(adj);
      void persistStockAdjustmentToSqlite(adj);
    }
  }

  writeStoreLedger({
    ...cur,
    adjustments: newAdjustments,
    purchaseOrders: cur.purchaseOrders.map((p) =>
      p.po_id === poId ? { ...p, status: nextStatus } : p
    ),
  });
  void updatePoStatusInSqlite(poId, nextStatus);
}

export function setBatchActionStatus(batchId: string, status: BatchActionStatus): void {
  const cur = readStoreLedger();
  writeStoreLedger({
    ...cur,
    batchStatuses: {
      ...cur.batchStatuses,
      [batchId]: status,
    },
  });
  void updateBatchStatusInSqlite(batchId, status);
}

export function importVerifiedOcrRecords(
  records: Array<Omit<VerifiedOcrImportEntry, 'id' | 'imported_at_ist'>>
): void {
  if (records.length === 0) return;
  const cur = readStoreLedger();
  const stamp = nowIst();
  const newOcr: VerifiedOcrImportEntry[] = records.map((r, idx) => ({
    ...r,
    id: `OCR-${Date.now()}-${idx}`,
    imported_at_ist: stamp,
  }));

  const newAdjustments = [...cur.adjustments];
  for (const r of newOcr) {
    if (r.record_type === 'purchase' && r.product_id && r.qty > 0) {
      newAdjustments.unshift({
        id: `STK-${r.id}`,
        product_id: r.product_id,
        product_name: r.product_name,
        qty_added: r.qty,
        purchase_cost_inr: r.unit_price_inr,
        supplier_name: 'OCR Paper Purchase Register',
        added_at_ist: stamp,
      });
    }
  }

  writeStoreLedger({
    ...cur,
    adjustments: newAdjustments,
    ocrImports: [...newOcr, ...cur.ocrImports],
  });
}

export function applyInventoryLedgerOverlays(
  baseItems: InventoryProductItem[],
  ledger: StoreLedgerState
): InventoryProductItem[] {
  const addedByPid = new Map<string, { qty: number; latestCost?: number; nearestExpiry?: string }>();
  for (const adj of ledger.adjustments) {
    const cur = addedByPid.get(adj.product_id) || { qty: 0 };
    cur.qty += adj.qty_added;
    if (adj.purchase_cost_inr > 0) cur.latestCost = adj.purchase_cost_inr;
    if (adj.expiry_date) cur.nearestExpiry = adj.expiry_date;
    addedByPid.set(adj.product_id, cur);
  }

  const orderedInTransitByPid = new Map<string, number>();
  for (const po of ledger.purchaseOrders) {
    if (po.status === 'ordered') {
      for (const line of po.items) {
        orderedInTransitByPid.set(
          line.product_id,
          (orderedInTransitByPid.get(line.product_id) || 0) + line.qty
        );
      }
    }
  }

  // Sales OCR rows decrement stock lightly when matched to a product ID
  const ocrSoldByPid = new Map<string, number>();
  for (const rec of ledger.ocrImports) {
    if (rec.record_type === 'sale' && rec.product_id) {
      ocrSoldByPid.set(rec.product_id, (ocrSoldByPid.get(rec.product_id) || 0) + rec.qty);
    }
  }

  return baseItems.map((item) => {
    const adj = addedByPid.get(item.product_id);
    const transitExtra = orderedInTransitByPid.get(item.product_id) || 0;
    const soldExtra = ocrSoldByPid.get(item.product_id) || 0;
    if (!adj && transitExtra === 0 && soldExtra === 0) return item;

    const newStock = Math.max(0, item.current_stock + (adj?.qty || 0) - soldExtra);
    const newTransit = item.stock_in_transit + transitExtra;
    const newCost = adj?.latestCost || item.purchase_cost_inr;
    const demand = Math.max(0.2, item.avg_daily_demand);
    const newDoc = Number((newStock / demand).toFixed(1));
    const netPos = newStock + newTransit;

    let newStatus = item.status;
    if (item.days_since_last_sale < 45) {
      if (newDoc <= item.supplier_lead_time_days) newStatus = 'stockout_risk';
      else if (netPos < item.reorder_point) newStatus = 'low_stock';
      else newStatus = 'healthy';
    }

    const newSuggested =
      item.days_since_last_sale >= 45 || netPos >= item.reorder_point
        ? 0
        : Math.max(
            0,
            Math.round(demand * (item.supplier_lead_time_days + 7) + item.safety_stock - netPos)
          );

    return {
      ...item,
      current_stock: newStock,
      stock_in_transit: newTransit,
      purchase_cost_inr: newCost,
      days_of_cover: newDoc,
      stock_valuation_inr: Math.round(newStock * newCost),
      suggested_purchase_qty: newSuggested,
      status: newStatus,
      nearest_expiry_date: adj?.nearestExpiry || item.nearest_expiry_date,
    };
  });
}

export function classifyVelocity(item: InventoryProductItem): 'fast' | 'medium' | 'slow' | 'dead' | 'overstocked' {
  if (item.status === 'dead_stock' || item.days_since_last_sale >= 90) return 'dead';
  if (item.status === 'slow_moving' || item.days_since_last_sale >= 45) return 'slow';
  if (item.days_of_cover >= 35) return 'overstocked';
  if (item.avg_daily_demand >= 12) return 'fast';
  return 'medium';
}

export function setActionPlanTaskStatus(actionId: string, status: ActionPlanStatus): void {
  const cur = readStoreLedger();
  writeStoreLedger({
    ...cur,
    actionPlanStatuses: {
      ...cur.actionPlanStatuses,
      [actionId]: {
        status,
        updated_at_ist: nowIst(),
      },
    },
  });
}
