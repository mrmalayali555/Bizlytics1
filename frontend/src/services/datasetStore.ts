import { useEffect, useState } from 'react';
import annualData from '@mock-data/annual-analytics-365d.json';
import inventoryData from '@mock-data/inventory-overview.json';
import profitData from '@mock-data/profit-intelligence.json';
import customerData from '@mock-data/customers-intelligence.json';
import type { InventoryProductItem } from '@contracts/types';
import type { StoredDataset } from '@/types/bi';
import { buildDatasetIntelligence, getWeekdayFromIso } from './datasetIntelligence';
import { applyInventoryLedgerOverlays, readStoreLedger } from './storeLedger';
import {
  deleteDatasetFromSqlite,
  fetchDatasetByIdFromSqlite,
  fetchDatasetsListFromSqlite,
  persistDatasetToSqlite,
} from './sqliteApi';

export const APP_DATABASE_ID = 'db_malabar_fresh_mart';
export const COMBINED_SOURCE_PREFIX = 'combined:';

const IDB_NAME = 'bizlytics_datasets_db_v1';
const IDB_STORE = 'datasets';
const ACTIVE_KEY = 'bizlytics_active_dataset_id_v1';
const CHANGE_EVENT = 'bizlytics_datasets_changed';

let memoryUploadedDatasets: StoredDataset[] = [];
let hydrated = false;
let hydratingPromise: Promise<void> | null = null;
let cachedAppDb: StoredDataset | null = null;
let cachedAppDbLedgerStamp = '';

function notifyChange() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
  }
}

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGetAll(): Promise<StoredDataset[]> {
  const db = await openIdb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as StoredDataset[]) : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function idbPut(dataset: StoredDataset): Promise<void> {
  const db = await openIdb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(dataset);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbDelete(id: string): Promise<void> {
  const db = await openIdb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function hydrateDatasetStore(): Promise<void> {
  if (hydrated) return;
  if (!hydratingPromise) {
    hydratingPromise = idbGetAll()
      .then(async (rows) => {
        const byId = new Map<string, StoredDataset>();
        for (const row of rows) {
          if (row?.id && row.id !== APP_DATABASE_ID) {
            byId.set(row.id, row);
          }
        }

        // Also hydrate uploaded datasets persisted in SQLite so switching origins/clearing storage preserves them
        try {
          const remote = await fetchDatasetsListFromSqlite();
          if (remote.ok) {
            const uploadedMeta = remote.datasets.filter(
              (d) => d.sourceKind === 'uploaded' && d.id !== APP_DATABASE_ID && !byId.has(d.id)
            );
            const details = await Promise.all(
              uploadedMeta.slice(0, 12).map((m) => fetchDatasetByIdFromSqlite(m.id))
            );
            for (const det of details) {
              if (det.ok && det.dataset?.id) {
                byId.set(det.dataset.id, det.dataset);
              }
            }
          }
        } catch {
          // ignore if SQLite server is offline
        }

        if (byId.size > 0) {
          memoryUploadedDatasets = Array.from(byId.values()).sort((a, b) =>
            b.uploadedAtIso.localeCompare(a.uploadedAtIso)
          );
        }
        hydrated = true;
        notifyChange();
      });
  }
  await hydratingPromise;
}

if (typeof window !== 'undefined') {
  void hydrateDatasetStore();
}

/**
 * Builds the Application Database dataset strictly from the real reconciled store records
 * (365-day daily ledger + 90 products + batches + customers + live ledger overlays).
 * Clearly marked `isSyntheticDemo: true` so the UI never hides the demo source.
 */
export function getApplicationDatabaseDataset(): StoredDataset {
  const ledger = readStoreLedger();
  const stamp = `${ledger.adjustments.length}:${ledger.purchaseOrders.length}:${ledger.ocrImports.length}`;
  if (cachedAppDb && cachedAppDbLedgerStamp === stamp) return cachedAppDb;

  const overlaidItems = applyInventoryLedgerOverlays(
    inventoryData.items as InventoryProductItem[],
    ledger
  );

  // Build daily ledger series (1,095 days / 3 Years) with verified OCR sale entries folded into the day
  const ocrByDate = new Map<string, number>();
  for (const rec of ledger.ocrImports) {
    if (rec.record_type === 'sale') {
      ocrByDate.set(rec.record_date, (ocrByDate.get(rec.record_date) || 0) + rec.total_inr);
    }
  }

  const rawLedgerRows = annualData.daily_ledger_1095d || annualData.daily_ledger_730d || annualData.daily_ledger_365d;
  const dailySeries = rawLedgerRows.map((d) => {
    const extraRev = ocrByDate.get(d.date) || 0;
    const rev = d.net_sales_inr + extraRev;
    const cost = d.cogs_inr;
    const prof = d.gross_profit_inr + (extraRev > 0 ? Math.round(extraRev * 0.22) : 0);
    return {
      date: d.date,
      weekday: getWeekdayFromIso(d.date) || d.weekday,
      revenue: rev,
      cost,
      profit: prof,
      discount: d.discount_inr || 0,
      returns: d.returns_inr || 0,
      orders: d.bills_count + (extraRev > 0 ? 1 : 0),
    };
  });

  // Merge exact product profit metadata when available
  const profitLookup = new Map<string, (typeof profitData.top_profit_products)[number]>();
  profitData.top_profit_products.forEach((p) => profitLookup.set(p.product_id, p));
  profitData.declining_margin_products.forEach((p) => profitLookup.set(p.product_id, p));

  const productCatalog = overlaidItems.map((item) => {
    const pm = profitLookup.get(item.product_id);
    const estUnits30d = Math.max(0, Number((item.avg_daily_demand * 30).toFixed(1)));
    const netSales30d = pm ? pm.net_sales_inr : Math.round(estUnits30d * item.selling_price_inr);
    const cogs30d = pm ? pm.cogs_inr : Math.round(estUnits30d * item.purchase_cost_inr);
    const grossProfit30d = pm ? pm.gross_profit_inr : netSales30d - cogs30d;
    const marginPct =
      pm
        ? pm.margin_pct
        : netSales30d > 0
        ? Number(((grossProfit30d / netSales30d) * 100).toFixed(1))
        : item.selling_price_inr > 0
        ? Number((((item.selling_price_inr - item.purchase_cost_inr) / item.selling_price_inr) * 100).toFixed(1))
        : 0;
    return {
      product_id: item.product_id,
      sku: item.sku,
      name: item.name,
      category: item.category,
      unit: item.unit,
      current_stock: item.current_stock,
      minimum_stock: item.minimum_stock,
      stock_in_transit: item.stock_in_transit,
      avg_daily_demand: item.avg_daily_demand,
      supplier_name: item.supplier_name,
      supplier_lead_time_days: item.supplier_lead_time_days,
      safety_stock: item.safety_stock,
      reorder_point: item.reorder_point,
      suggested_purchase_qty: item.suggested_purchase_qty,
      purchase_cost_inr: item.purchase_cost_inr,
      selling_price_inr: item.selling_price_inr,
      stock_valuation_inr: item.stock_valuation_inr,
      days_of_cover: item.days_of_cover,
      days_since_last_sale: item.days_since_last_sale,
      expiry_tracking: item.expiry_tracking,
      nearest_expiry_date: item.nearest_expiry_date,
      status: item.status,
      units_sold_30d: estUnits30d,
      net_sales_30d: netSales30d,
      gross_profit_30d: grossProfit30d,
      margin_pct: marginPct,
      margin_change_pct: pm ? pm.margin_change_pct : 0,
      discount_given_30d: pm ? pm.discount_given_inr : 0,
      return_loss_30d: pm ? pm.return_loss_inr : 0,
    };
  });

  // Expose daily series as raw/normalized rows for intelligence & uniform chart/query ops
  const rawDailyRows = dailySeries.map((d) => ({
    date: d.date,
    weekday: d.weekday,
    revenue: d.revenue,
    cost: d.cost,
    profit: d.profit,
    discount: d.discount,
    returns: d.returns,
    orders: d.orders,
  }));

  const normalizedDaily = dailySeries.map((d, idx) => ({
    rowIndex: idx,
    date: d.date,
    weekday: d.weekday,
    order_id: null,
    product_id: null,
    product: null,
    category: null,
    quantity: null,
    revenue: d.revenue,
    unit_price: null,
    cost: d.cost,
    profit: d.profit,
    discount: d.discount,
    returns: d.returns,
    stock: null,
    supplier: null,
    lead_time_days: null,
    expiry_date: null,
    customer_id: null,
    raw: rawDailyRows[idx],
  }));

  const headers = ['date', 'weekday', 'revenue', 'cost', 'profit', 'discount', 'returns', 'orders'];
  const intelligence = buildDatasetIntelligence(
    'Malabar Fresh Mart (Application Database)',
    headers,
    rawDailyRows,
    normalizedDaily,
    0,
    0
  );

  const yoySummary = {
    currentYear: 2026,
    previousYear: 2025,
    currentSalesInr: annualData.annual_summary.net_sales_inr,
    previousSalesInr: annualData.annual_summary.prev_year_net_sales_inr,
    salesGrowthPct: annualData.annual_summary.yoy_sales_growth_pct,
    currentOrders: annualData.annual_summary.total_bills_count,
    previousOrders: annualData.annual_summary.prev_year_bills_count,
    trafficGrowthPct: annualData.annual_summary.yoy_traffic_growth_pct,
  };

  const yoyMonthlySeries = annualData.monthly_series.map((m) => ({
    month_key: m.month_key,
    month_label: m.month_label,
    current_sales_inr: m.net_sales_inr,
    prev_year_sales_inr: m.prev_year_sales_inr,
    current_profit_inr: m.gross_profit_inr,
    current_orders: m.bills_count,
    prev_year_orders: m.prev_year_bills_count,
    yoy_sales_pct: m.yoy_sales_pct,
    festival_highlight: m.festival_highlight,
  }));

  const ds: StoredDataset = {
    id: APP_DATABASE_ID,
    name: 'App Database — Malabar Fresh Mart (3Y · 1,095D)',
    filename: 'application_database (1,095d 3-year ledger + 90 SKUs)',
    sourceKind: 'database',
    isSyntheticDemo: true,
    format: 'database',
    uploadedAtIso: annualData.generated_at_ist,
    rowCount: dailySeries.length,
    rawRowCount: dailySeries.length,
    excludedRowCount: 0,
    cleaningOptions: {
      removeDuplicates: false,
      excludeInvalidRows: false,
      trimWhitespace: true,
      fillMissingNumericsWithZero: false,
    },
    headers,
    mapping: {
      date: 'date',
      revenue: 'revenue',
      cost: 'cost',
      profit: 'profit',
      discount: 'discount',
      returns: 'returns',
      order_id: 'orders',
    },
    rows: normalizedDaily,
    dailySeries,
    yoySummary,
    yoyMonthlySeries,
    productCatalog,
    batches: inventoryData.expiring_batches.map((b) => ({
      batch_no: b.batch_no,
      product_id: b.product_id,
      product_name: b.product_name,
      category: b.category,
      quantity: b.quantity,
      unit: b.unit,
      expiry_date: b.expiry_date,
      days_to_expiry: b.days_to_expiry,
      stock_value_inr: b.stock_value_inr,
      status: b.status,
    })),
    customers: customerData.high_value_customers.map((c) => ({
      customer_id: c.customer_id,
      name: c.name,
      segment: c.segment,
      visits_90d: c.visits_90d,
      total_spend_inr: c.total_spend_inr,
      avg_bill_inr: c.avg_bill_inr,
      days_since_last_visit: c.days_since_last_visit,
      favorite_category: c.favorite_category,
    })),
    intelligence,
    hasMetric: {
      date: true,
      revenue: true,
      profit: true,
      cost: true,
      quantity: true,
      orders: true,
      product: true,
      category: true,
      discount: true,
      returns: true,
      stock: true,
      expiry: true,
      customer: true,
    },
  };

  cachedAppDb = ds;
  cachedAppDbLedgerStamp = stamp;
  return ds;
}

export function listUploadedDatasets(): StoredDataset[] {
  return [...memoryUploadedDatasets];
}

export function listAllDatasets(): StoredDataset[] {
  return [getApplicationDatabaseDataset(), ...memoryUploadedDatasets];
}

export function getDatasetById(id?: string | null): StoredDataset | null {
  if (!id || id === APP_DATABASE_ID) return getApplicationDatabaseDataset();
  return memoryUploadedDatasets.find((d) => d.id === id) || null;
}

export function getActiveDatasetId(): string {
  try {
    const saved = localStorage.getItem(ACTIVE_KEY);
    if (saved) return saved;
  } catch {
    // ignore storage errors
  }
  return APP_DATABASE_ID;
}

export function getActiveDataset(): StoredDataset {
  const id = getActiveDatasetId();
  return getDatasetById(id) || getApplicationDatabaseDataset();
}

export function setActiveDatasetId(id: string): void {
  try {
    localStorage.setItem(ACTIVE_KEY, id);
  } catch {
    // ignore storage errors
  }
  notifyChange();
}

export async function saveUploadedDataset(dataset: StoredDataset, activate = true): Promise<StoredDataset> {
  memoryUploadedDatasets = [
    dataset,
    ...memoryUploadedDatasets.filter((d) => d.id !== dataset.id),
  ];
  await idbPut(dataset);
  // Persist to SQLite backend when running (non-blocking if offline)
  void persistDatasetToSqlite(dataset);
  if (activate) {
    setActiveDatasetId(dataset.id);
  } else {
    notifyChange();
  }
  return dataset;
}

export async function deleteUploadedDataset(id: string): Promise<void> {
  if (id === APP_DATABASE_ID) return;
  memoryUploadedDatasets = memoryUploadedDatasets.filter((d) => d.id !== id);
  await idbDelete(id);
  void deleteDatasetFromSqlite(id);
  if (getActiveDatasetId() === id) {
    setActiveDatasetId(APP_DATABASE_ID);
  } else {
    notifyChange();
  }
}

export function clearMemoryUploadedDatasetsForTests(): void {
  memoryUploadedDatasets = [];
  cachedAppDb = null;
  notifyChange();
}

export function useDatasetStore() {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    void hydrateDatasetStore();
    const onChange = () => setTick((n) => n + 1);
    window.addEventListener(CHANGE_EVENT, onChange);
    window.addEventListener('bizlytics_store_ledger_changed', onChange);
    return () => {
      window.removeEventListener(CHANGE_EVENT, onChange);
      window.removeEventListener('bizlytics_store_ledger_changed', onChange);
    };
  }, []);

  const datasets = listAllDatasets();
  const uploaded = listUploadedDatasets();
  const activeId = getActiveDatasetId();
  const activeDataset = getDatasetById(activeId) || getApplicationDatabaseDataset();

  return {
    tick,
    datasets,
    uploaded,
    appDatabase: datasets[0],
    activeDataset,
    activeId: activeDataset.id,
    setActiveDatasetId,
    saveUploadedDataset,
    deleteUploadedDataset,
  };
}
