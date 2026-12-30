/**
 * Client for the persistent SQLite API server (`backend/sqlite-server/server.mjs`).
 * Graceful offline handling: returns typed errors when the SQLite server isn't running.
 */

export interface SqliteDbStatus {
  engine: string;
  dbPath: string;
  schemaVersion: number;
  sizeBytes: number;
  tables: Record<string, number>;
}

const API_ORIGIN =
  (typeof import.meta !== 'undefined' && (import.meta.env?.VITE_SQLITE_URL as string | undefined)?.trim()) ||
  '';

function endpoint(path: string): string {
  return API_ORIGIN ? `${API_ORIGIN.replace(/\/+$/, '')}${path}` : path;
}

export async function fetchSqliteStatus(): Promise<{ ok: true; status: SqliteDbStatus } | { ok: false; error: string }> {
  try {
    const res = await fetch(endpoint('/v1/db/status'));
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const status = (await res.json()) as SqliteDbStatus;
    return { ok: true, status };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'SQLite server unreachable' };
  }
}

export async function downloadSqliteBackup(): Promise<void> {
  const res = await fetch(endpoint('/v1/db/backup'));
  if (!res.ok) throw new Error(`Backup download failed (HTTP ${res.status})`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `bizlytics-sqlite-backup-${new Date().toISOString().slice(0, 10)}.db`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function restoreSqliteBackup(file: File): Promise<SqliteDbStatus> {
  const buf = await file.arrayBuffer();
  const res = await fetch(endpoint('/v1/db/restore'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: buf,
  });
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; status?: SqliteDbStatus; error?: string };
  if (!res.ok || !json.status) {
    throw new Error(json.error || `Restore failed (HTTP ${res.status})`);
  }
  return json.status;
}

export async function fetchDatasetsListFromSqlite(): Promise<
  | {
      ok: true;
      activeDatasetId: string;
      datasets: Array<{ id: string; name: string; sourceKind: string; rowCount: number }>;
    }
  | { ok: false; error: string }
> {
  try {
    const res = await fetch(endpoint('/v1/datasets'));
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const json = (await res.json()) as {
      activeDatasetId?: string;
      datasets?: Array<{ id: string; name: string; sourceKind: string; rowCount: number }>;
    };
    return {
      ok: true,
      activeDatasetId: json.activeDatasetId || '',
      datasets: Array.isArray(json.datasets) ? json.datasets : [],
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'SQLite unreachable' };
  }
}

export async function fetchDatasetByIdFromSqlite(
  datasetId: string
): Promise<{ ok: true; dataset: import('@/types/bi').StoredDataset } | { ok: false; error: string }> {
  try {
    const res = await fetch(endpoint(`/v1/datasets/${encodeURIComponent(datasetId)}`));
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const dataset = (await res.json()) as import('@/types/bi').StoredDataset;
    return { ok: true, dataset };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'SQLite unreachable' };
  }
}

export async function persistDatasetToSqlite(dataset: unknown): Promise<boolean> {
  try {
    const res = await fetch(endpoint('/v1/datasets'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dataset),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function deleteDatasetFromSqlite(datasetId: string): Promise<boolean> {
  try {
    const res = await fetch(endpoint(`/v1/datasets/${encodeURIComponent(datasetId)}`), {
      method: 'DELETE',
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function persistConversationToSqlite(conv: { id: string } & Record<string, unknown>): Promise<boolean> {
  try {
    const res = await fetch(endpoint(`/v1/conversations/${encodeURIComponent(conv.id)}`), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(conv),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function saveAppSettingSqlite(key: string, value: unknown): Promise<boolean> {
  try {
    const res = await fetch(endpoint(`/v1/settings/${encodeURIComponent(key)}`), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchForecastHistoryFromSqlite(params: {
  datasetId: string;
  product: string;
  metric: 'revenue' | 'quantity' | 'orders';
}): Promise<{
  ok: true;
  source: string;
  products: Array<{ product_id?: string; name: string; days?: number }>;
  points: Array<{ date: string; value: number }>;
} | { ok: false; error: string }> {
  try {
    const qs = new URLSearchParams({
      datasetId: params.datasetId,
      product: params.product,
      metric: params.metric,
    });
    const res = await fetch(endpoint(`/v1/forecast/history?${qs.toString()}`));
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const data = await res.json();
    return {
      ok: true,
      source: data.source || 'sqlite',
      products: Array.isArray(data.products) ? data.products : [],
      points: Array.isArray(data.points) ? data.points : [],
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'SQLite unreachable' };
  }
}

export async function fetchPurchaseOrdersFromSqlite(): Promise<
  | { ok: true; purchaseOrders: Array<{ po_id: string; supplier_name: string; scheduled_date: string; status: string; total_cost_inr: number; created_at_iso: string; items: Array<{ product_id: string; name: string; unit: string; qty: number; unit_cost_inr: number }> }> }
  | { ok: false; error: string }
> {
  try {
    const res = await fetch(endpoint('/v1/ledger/po'));
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const data = (await res.json()) as { purchaseOrders?: Array<{ po_id: string; supplier_name: string; scheduled_date: string; status: string; total_cost_inr: number; created_at_iso: string; items: Array<{ product_id: string; name: string; unit: string; qty: number; unit_cost_inr: number }> }> };
    return { ok: true, purchaseOrders: Array.isArray(data.purchaseOrders) ? data.purchaseOrders : [] };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'SQLite unreachable' };
  }
}

export async function persistPoToSqlite(po: unknown): Promise<boolean> {
  try {
    const res = await fetch(endpoint('/v1/ledger/po'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(po),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function updatePoStatusInSqlite(poId: string, status: string): Promise<boolean> {
  try {
    const res = await fetch(endpoint(`/v1/ledger/po/${encodeURIComponent(poId)}`), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function persistStockAdjustmentToSqlite(adj: unknown): Promise<boolean> {
  try {
    const res = await fetch(endpoint('/v1/ledger/stock'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(adj),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function updateBatchStatusInSqlite(batchId: string, status: string): Promise<boolean> {
  try {
    const res = await fetch(endpoint(`/v1/ledger/batches/${encodeURIComponent(batchId)}`), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function createBatchInSqlite(batch: unknown): Promise<boolean> {
  try {
    const res = await fetch(endpoint('/v1/ledger/batches'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(batch),
    });
    return res.ok;
  } catch {
    return false;
  }
}
