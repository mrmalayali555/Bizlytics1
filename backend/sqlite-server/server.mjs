/**
 * Bizlytics Persistent SQLite API Server (Node v26 + `node:sqlite`)
 * Zero external server deps — serves `/v1/*` directly from `backend/bizlytics.db`.
 */
import http from 'node:http';
import { URL } from 'node:url';
import {
  createBackupBuffer,
  DEMO_DATASET_ID,
  DEMO_STORE_ID,
  getDb,
  getDbStatus,
  restoreFromBuffer,
  withTransaction,
} from './db.mjs';

const PORT = Number(process.env.PORT || process.env.SQLITE_PORT || 8000);
const HOST = process.env.HOST || '127.0.0.1';

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-AI-Provider,X-AI-Api-Key,X-AI-Model,X-AI-Base-Url');
}

function sendJson(res, status, payload) {
  setCors(res);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function readRawBody(req, maxBytes = 35 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Request payload exceeds size limit.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJsonBody(req) {
  const buf = await readRawBody(req);
  if (buf.length === 0) return {};
  return JSON.parse(buf.toString('utf8'));
}

function computeProductStatus(p) {
  const daysSince = Number(p.days_since_last_sale || 0);
  const avgDaily = Number(p.avg_daily_demand || 0);
  const doc = avgDaily > 0 ? Number(p.current_stock || 0) / avgDaily : 999;
  if (daysSince >= 90) return 'dead_stock';
  if (daysSince >= 45) return 'slow_moving';
  if (doc <= Number(p.supplier_lead_time_days || 1)) return 'stockout_risk';
  const rop = Number(p.safety_stock || 0) + avgDaily * Number(p.supplier_lead_time_days || 1);
  if (Number(p.current_stock || 0) <= rop || Number(p.current_stock || 0) <= Number(p.minimum_stock || 0)) {
    return 'low_stock';
  }
  return 'healthy';
}

function mapProductRow(p) {
  const avgDaily = Number(p.avg_daily_demand || 0);
  const current = Number(p.current_stock || 0);
  const lead = Number(p.supplier_lead_time_days || 1);
  const safety = Number(p.safety_stock || 0);
  const transit = Number(p.stock_in_transit || 0);
  const doc = avgDaily > 0 ? Number((current / avgDaily).toFixed(1)) : 999;
  const rop = Number((safety + avgDaily * lead).toFixed(1));
  const target = safety + avgDaily * (lead + 7);
  const suggested = Math.max(0, Math.ceil(target - current - transit));
  const stockVal = Math.round(current * Number(p.purchase_cost_inr || 0));
  return {
    product_id: p.product_id,
    sku: p.sku,
    name: p.name,
    category: p.category,
    unit: p.unit,
    current_stock: current,
    minimum_stock: p.minimum_stock,
    stock_in_transit: transit,
    avg_daily_demand: avgDaily,
    days_of_cover: doc,
    supplier_name: p.supplier_name,
    supplier_lead_time_days: lead,
    safety_stock: safety,
    reorder_point: rop,
    suggested_purchase_qty: suggested,
    purchase_cost_inr: p.purchase_cost_inr,
    selling_price_inr: p.selling_price_inr,
    stock_valuation_inr: stockVal,
    expiry_tracking: Boolean(p.expiry_tracking),
    nearest_expiry_date: p.nearest_expiry_date,
    days_since_last_sale: p.days_since_last_sale,
    status: computeProductStatus(p),
    units_sold_30d: p.units_sold_30d,
    net_sales_30d: p.net_sales_30d,
    gross_profit_30d: p.gross_profit_30d,
    margin_shift: p.margin_shift,
    discount_given_30d: p.discount_given_30d,
    return_loss_30d: p.return_loss_30d,
  };
}

function getActiveDatasetId(db) {
  const store = db.prepare('SELECT active_dataset_id FROM supermarkets WHERE store_id = ?').get(DEMO_STORE_ID);
  return store?.active_dataset_id || DEMO_DATASET_ID;
}

function dataQualityBanner(ds) {
  if (!ds) {
    return {
      score: 0,
      status: 'poor',
      warning_message: 'No dataset stored in SQLite.',
      is_synthetic_demo: false,
      data_source_label: 'No dataset loaded',
    };
  }
  return {
    score: ds.quality_score,
    status: ds.quality_status,
    warning_message: null,
    is_synthetic_demo: Boolean(ds.is_synthetic_demo),
    data_source_label: ds.is_synthetic_demo
      ? `SQLite Database — ${ds.name} (Synthetic Demo)`
      : `SQLite Uploaded Dataset — ${ds.filename}`,
  };
}

// ---------------------------------------------------------------------------
// Request Handler
// ---------------------------------------------------------------------------

async function handleRequest(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  let pathname = parsedUrl.pathname.replace(/\/+$/, '') || '/';
  // Support both /v1/... and /api/v1/...
  if (pathname.startsWith('/api/v1/')) pathname = pathname.slice(4);
  else if (pathname === '/api/v1') pathname = '/v1';

  const db = getDb();
  const nowIso = new Date().toISOString();

  try {
    // Health
    if (pathname === '/health' && req.method === 'GET') {
      const status = getDbStatus(db);
      return sendJson(res, 200, { status: 'ok', database: status.engine, schemaVersion: status.schemaVersion });
    }

    // DB Status / Backup / Restore
    if (pathname === '/v1/db/status' && req.method === 'GET') {
      return sendJson(res, 200, getDbStatus(db));
    }

    if (pathname === '/v1/db/backup' && req.method === 'GET') {
      const buf = await createBackupBuffer(db);
      setCors(res);
      res.writeHead(200, {
        'Content-Type': 'application/x-sqlite3',
        'Content-Disposition': `attachment; filename="bizlytics-backup-${new Date().toISOString().slice(0, 10)}.db"`,
        'Content-Length': buf.length,
      });
      res.end(buf);
      return;
    }

    if (pathname === '/v1/db/restore' && req.method === 'POST') {
      const buf = await readRawBody(req, 50 * 1024 * 1024);
      const nextDb = restoreFromBuffer(buf);
      return sendJson(res, 200, { ok: true, status: getDbStatus(nextDb) });
    }

    // Settings CRUD (SQLite)
    if (pathname === '/v1/settings' && req.method === 'GET') {
      const rows = db.prepare('SELECT key, value_json, updated_at_iso FROM app_settings').all();
      const map = {};
      for (const r of rows) {
        try {
          map[r.key] = JSON.parse(r.value_json);
        } catch {
          map[r.key] = r.value_json;
        }
      }
      return sendJson(res, 200, { settings: map });
    }

    const settingMatch = pathname.match(/^\/v1\/settings\/([^/]+)$/);
    if (settingMatch && req.method === 'PUT') {
      const key = decodeURIComponent(settingMatch[1]);
      const body = await readJsonBody(req);
      db.prepare(`
        INSERT OR REPLACE INTO app_settings (key, value_json, updated_at_iso) VALUES (?, ?, ?)
      `).run(key, JSON.stringify(body.value), nowIso);
      return sendJson(res, 200, { key, value: body.value, updated_at_iso: nowIso });
    }

    // Datasets CRUD (Full SQLite persistence for uploaded datasets!)
    if (pathname === '/v1/datasets' && req.method === 'GET') {
      const activeId = getActiveDatasetId(db);
      const rows = db.prepare('SELECT * FROM datasets ORDER BY source_kind ASC, uploaded_at_iso DESC').all();
      const list = rows.map((r) => ({
        id: r.dataset_id,
        name: r.name,
        filename: r.filename,
        sourceKind: r.source_kind,
        format: r.format,
        isSyntheticDemo: Boolean(r.is_synthetic_demo),
        rowCount: r.row_count,
        rawRowCount: r.raw_row_count,
        excludedRowCount: r.excluded_row_count,
        productCount: r.product_count,
        qualityScore: r.quality_score,
        qualityStatus: r.quality_status,
        dateStart: r.date_start,
        dateEnd: r.date_end,
        headers: JSON.parse(r.headers_json || '[]'),
        mapping: JSON.parse(r.mapping_json || '{}'),
        cleaningOptions: JSON.parse(r.cleaning_json || '{}'),
        intelligence: JSON.parse(r.intelligence_json || '{}'),
        hasMetric: JSON.parse(r.has_metric_json || '{}'),
        uploadedAtIso: r.uploaded_at_iso,
        isActive: r.dataset_id === activeId,
      }));
      return sendJson(res, 200, { activeDatasetId: activeId, datasets: list });
    }

    const dsDetailMatch = pathname.match(/^\/v1\/datasets\/([^/]+)$/);
    if (dsDetailMatch && req.method === 'GET') {
      const id = decodeURIComponent(dsDetailMatch[1]);
      const r = db.prepare('SELECT * FROM datasets WHERE dataset_id = ?').get(id);
      if (!r) return sendJson(res, 404, { error: 'Dataset not found' });

      const dailySeries = db
        .prepare('SELECT date, weekday, net_sales_inr AS revenue, cogs_inr AS cost, gross_profit_inr AS profit, discount_inr AS discount, returns_inr AS returns, bills_count AS orders FROM daily_ledger WHERE dataset_id = ? ORDER BY date ASC')
        .all(id);
      const txRows = db
        .prepare('SELECT * FROM sales_transactions WHERE dataset_id = ? ORDER BY row_index ASC')
        .all(id)
        .map((t) => ({
          rowIndex: t.row_index,
          date: t.date,
          weekday: t.weekday,
          order_id: t.order_id,
          product_id: t.product_id,
          product: t.product,
          category: t.category,
          quantity: t.quantity,
          revenue: t.revenue,
          unit_price: t.unit_price,
          cost: t.cost,
          profit: t.profit,
          discount: t.discount,
          returns: t.returns,
          stock: t.stock,
          supplier: t.supplier,
          lead_time_days: t.lead_time_days,
          expiry_date: t.expiry_date,
          customer_id: t.customer_id,
          raw: JSON.parse(t.raw_json || '{}'),
        }));
      const products = db.prepare('SELECT * FROM products WHERE dataset_id = ? ORDER BY product_id ASC').all(id).map(mapProductRow);

      return sendJson(res, 200, {
        id: r.dataset_id,
        name: r.name,
        filename: r.filename,
        sourceKind: r.source_kind,
        format: r.format,
        isSyntheticDemo: Boolean(r.is_synthetic_demo),
        rowCount: r.row_count,
        rawRowCount: r.raw_row_count,
        excludedRowCount: r.excluded_row_count,
        headers: JSON.parse(r.headers_json || '[]'),
        mapping: JSON.parse(r.mapping_json || '{}'),
        cleaningOptions: JSON.parse(r.cleaning_json || '{}'),
        intelligence: JSON.parse(r.intelligence_json || '{}'),
        hasMetric: JSON.parse(r.has_metric_json || '{}'),
        uploadedAtIso: r.uploaded_at_iso,
        dailySeries: dailySeries.length ? dailySeries : undefined,
        rows: txRows,
        productCatalog: products.length ? products : undefined,
      });
    }

    if (pathname === '/v1/datasets' && req.method === 'POST') {
      const ds = await readJsonBody(req);
      if (!ds || !ds.id || !ds.name) {
        return sendJson(res, 400, { error: 'Dataset payload requires id and name.' });
      }
      withTransaction(db, () => {
        db.prepare(`
          INSERT OR REPLACE INTO datasets
            (dataset_id, name, filename, source_kind, format, is_synthetic_demo, row_count, raw_row_count,
             excluded_row_count, product_count, quality_score, quality_status, date_start, date_end,
             headers_json, mapping_json, cleaning_json, intelligence_json, has_metric_json, uploaded_at_iso)
          VALUES (?, ?, ?, 'uploaded', ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          ds.id,
          ds.name,
          ds.filename || ds.name,
          ds.format || 'csv',
          ds.rowCount || 0,
          ds.rawRowCount || ds.rowCount || 0,
          ds.excludedRowCount || 0,
          new Set((ds.rows || []).map((x) => x.product).filter(Boolean)).size,
          ds.intelligence?.qualityScore ?? 80,
          ds.intelligence?.qualityStatus || 'good',
          ds.intelligence?.dateRange?.start || null,
          ds.intelligence?.dateRange?.end || null,
          JSON.stringify(ds.headers || []),
          JSON.stringify(ds.mapping || {}),
          JSON.stringify(ds.cleaningOptions || {}),
          JSON.stringify(ds.intelligence || {}),
          JSON.stringify(ds.hasMetric || {}),
          ds.uploadedAtIso || nowIso
        );

        db.prepare('DELETE FROM sales_transactions WHERE dataset_id = ?').run(ds.id);
        const insTx = db.prepare(`
          INSERT INTO sales_transactions
            (dataset_id, row_index, date, weekday, order_id, product_id, product, category,
             quantity, revenue, unit_price, cost, profit, discount, returns, stock,
             supplier, lead_time_days, expiry_date, customer_id, raw_json)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        (ds.rows || []).forEach((r, idx) => {
          insTx.run(
            ds.id, r.rowIndex ?? idx, r.date ?? null, r.weekday ?? null,
            r.order_id ?? null, r.product_id ?? null, r.product ?? null, r.category ?? null,
            r.quantity ?? null, r.revenue ?? null, r.unit_price ?? null, r.cost ?? null,
            r.profit ?? null, r.discount ?? null, r.returns ?? null, r.stock ?? null,
            r.supplier ?? null, r.lead_time_days ?? null, r.expiry_date ?? null,
            r.customer_id ?? null, JSON.stringify(r.raw || {})
          );
        });

        db.prepare(`
          INSERT INTO analysis_metadata (dataset_id, analysis_type, summary, metrics_json, created_at_iso)
          VALUES (?, 'dataset_upload', ?, ?, ?)
        `).run(
          ds.id,
          ds.intelligence?.summary || `Imported ${ds.name}`,
          JSON.stringify({ qualityScore: ds.intelligence?.qualityScore ?? 0, rowCount: ds.rowCount || 0 }),
          nowIso
        );
      });
      return sendJson(res, 201, { ok: true, id: ds.id });
    }

    if (dsDetailMatch && req.method === 'DELETE') {
      const id = decodeURIComponent(dsDetailMatch[1]);
      if (id === DEMO_DATASET_ID) {
        return sendJson(res, 400, { error: 'Cannot delete the core application database dataset.' });
      }
      db.prepare('DELETE FROM datasets WHERE dataset_id = ?').run(id);
      if (getActiveDatasetId(db) === id) {
        db.prepare('UPDATE supermarkets SET active_dataset_id = ? WHERE store_id = ?').run(DEMO_DATASET_ID, DEMO_STORE_ID);
      }
      return sendJson(res, 200, { ok: true, deletedId: id });
    }

    if (pathname === '/v1/datasets/active' && req.method === 'PUT') {
      const { datasetId } = await readJsonBody(req);
      const exists = db.prepare('SELECT dataset_id FROM datasets WHERE dataset_id = ?').get(datasetId);
      if (!exists) return sendJson(res, 404, { error: 'Dataset not found in SQLite.' });
      db.prepare('UPDATE supermarkets SET active_dataset_id = ? WHERE store_id = ?').run(datasetId, DEMO_STORE_ID);
      return sendJson(res, 200, { activeDatasetId: datasetId });
    }

    // Conversations CRUD (SQLite)
    if (pathname === '/v1/conversations' && req.method === 'GET') {
      const convs = db.prepare('SELECT * FROM conversations ORDER BY updated_at_iso DESC LIMIT 50').all();
      const getMsgs = db.prepare('SELECT payload_json FROM conversation_messages WHERE conversation_id = ? ORDER BY created_at_iso ASC');
      return sendJson(res, 200, {
        conversations: convs.map((c) => ({
          id: c.id,
          title: c.title,
          datasetId: c.dataset_id,
          createdAtIso: c.created_at_iso,
          updatedAtIso: c.updated_at_iso,
          context: JSON.parse(c.context_json || '{}'),
          messages: getMsgs.all(c.id).map((m) => JSON.parse(m.payload_json)),
        })),
      });
    }

    const convMatch = pathname.match(/^\/v1\/conversations\/([^/]+)$/);
    if (convMatch && req.method === 'PUT') {
      const id = decodeURIComponent(convMatch[1]);
      const body = await readJsonBody(req);
      withTransaction(db, () => {
        db.prepare(`
          INSERT OR REPLACE INTO conversations (id, title, dataset_id, context_json, created_at_iso, updated_at_iso)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(
          id,
          body.title || 'Analysis',
          body.datasetId || DEMO_DATASET_ID,
          JSON.stringify(body.context || {}),
          body.createdAtIso || nowIso,
          body.updatedAtIso || nowIso
        );
        db.prepare('DELETE FROM conversation_messages WHERE conversation_id = ?').run(id);
        const ins = db.prepare('INSERT INTO conversation_messages (id, conversation_id, role, payload_json, created_at_iso) VALUES (?, ?, ?, ?, ?)');
        for (const msg of body.messages || []) {
          ins.run(msg.id, id, msg.role, JSON.stringify(msg), msg.timestampIso || nowIso);
        }
      });
      return sendJson(res, 200, { ok: true, id });
    }

    if (convMatch && req.method === 'DELETE') {
      const id = decodeURIComponent(convMatch[1]);
      db.prepare('DELETE FROM conversations WHERE id = ?').run(id);
      return sendJson(res, 200, { ok: true, id });
    }

    // Purchase Orders & Stock Adjustments CRUD (SQLite)
    if (pathname === '/v1/ledger/po' && req.method === 'GET') {
      const rows = db.prepare('SELECT * FROM purchase_orders ORDER BY created_at_iso DESC').all();
      return sendJson(res, 200, {
        purchaseOrders: rows.map((r) => ({ ...r, items: JSON.parse(r.items_json || '[]') })),
      });
    }

    if (pathname === '/v1/ledger/po' && req.method === 'POST') {
      const po = await readJsonBody(req);
      db.prepare(`
        INSERT OR REPLACE INTO purchase_orders (po_id, supplier_name, scheduled_date, status, total_cost_inr, items_json, created_at_iso)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(po.po_id, po.supplier_name, po.scheduled_date, po.status || 'pending', po.total_cost_inr || 0, JSON.stringify(po.items || []), po.created_at_iso || nowIso);
      return sendJson(res, 201, { ok: true, po_id: po.po_id });
    }

    const poMatch = pathname.match(/^\/v1\/ledger\/po\/([^/]+)$/);
    if (poMatch && req.method === 'PATCH') {
      const poId = decodeURIComponent(poMatch[1]);
      const { status } = await readJsonBody(req);
      db.prepare('UPDATE purchase_orders SET status = ? WHERE po_id = ?').run(status, poId);
      return sendJson(res, 200, { ok: true, po_id: poId, status });
    }

    if (pathname === '/v1/ledger/stock' && req.method === 'POST') {
      const adj = await readJsonBody(req);
      withTransaction(db, () => {
        db.prepare(`
          INSERT INTO stock_adjustments (id, product_id, product_name, qty_added, purchase_cost_inr, supplier_name, expiry_date, added_at_iso)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(adj.id, adj.product_id, adj.product_name, adj.qty_added, adj.purchase_cost_inr || 0, adj.supplier_name || '', adj.expiry_date || null, nowIso);
        db.prepare(`
          UPDATE products SET current_stock = current_stock + ?, purchase_cost_inr = CASE WHEN ? > 0 THEN ? ELSE purchase_cost_inr END WHERE dataset_id = ? AND product_id = ?
        `).run(adj.qty_added, adj.purchase_cost_inr || 0, adj.purchase_cost_inr || 0, DEMO_DATASET_ID, adj.product_id);
        if (adj.expiry_date) {
          const prod = db.prepare('SELECT category, unit FROM products WHERE dataset_id = ? AND product_id = ?').get(DEMO_DATASET_ID, adj.product_id);
          const daysToExp = Math.round((new Date(adj.expiry_date + 'T00:00:00Z').getTime() - new Date('2026-12-29T00:00:00Z').getTime()) / 86400000);
          const bId = `BAT-MAN-${Date.now()}`;
          db.prepare(`
            INSERT INTO batches (dataset_id, batch_id, batch_no, product_id, product_name, category, quantity, unit, expiry_date, days_to_expiry, stock_value_inr, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            DEMO_DATASET_ID,
            bId,
            `MAN-${String(Date.now()).slice(-4)}`,
            adj.product_id,
            adj.product_name,
            prod?.category || 'General',
            adj.qty_added,
            prod?.unit || 'piece',
            adj.expiry_date,
            daysToExp,
            Math.round(adj.qty_added * (adj.purchase_cost_inr || 0)),
            daysToExp < 0 ? 'expired' : daysToExp <= 14 ? 'expiring_soon' : 'fresh'
          );
        }
      });
      return sendJson(res, 201, { ok: true, id: adj.id });
    }

    // Batch Expiry Actions CRUD (SQLite)
    if (pathname === '/v1/ledger/batches' && req.method === 'POST') {
      const b = await readJsonBody(req);
      const bId = b.batch_id || `BAT-${Date.now()}`;
      const daysToExp = Number.isFinite(Number(b.days_to_expiry))
        ? Number(b.days_to_expiry)
        : Math.round((new Date(b.expiry_date + 'T00:00:00Z').getTime() - new Date('2026-12-29T00:00:00Z').getTime()) / 86400000);
      db.prepare(`
        INSERT INTO batches (dataset_id, batch_id, batch_no, product_id, product_name, category, quantity, unit, expiry_date, days_to_expiry, stock_value_inr, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        DEMO_DATASET_ID, bId, b.batch_no || bId, b.product_id, b.product_name, b.category || 'General',
        Number(b.quantity || 0), b.unit || 'piece', b.expiry_date, daysToExp, Number(b.stock_value_inr || 0),
        b.status || (daysToExp < 0 ? 'expired' : daysToExp <= 14 ? 'expiring_soon' : 'fresh')
      );
      return sendJson(res, 201, { ok: true, batch_id: bId });
    }

    const batchMatch = pathname.match(/^\/v1\/ledger\/batches\/([^/]+)$/);
    if (batchMatch && req.method === 'PATCH') {
      const batchId = decodeURIComponent(batchMatch[1]);
      const { status: nextStatus } = await readJsonBody(req);
      const allowed = new Set(['fresh', 'expiring_soon', 'expired', 'markdown', 'quarantined', 'cleared']);
      if (!allowed.has(nextStatus)) {
        return sendJson(res, 400, { error: `Invalid batch status: ${nextStatus}` });
      }
      const existing = db.prepare('SELECT * FROM batches WHERE dataset_id = ? AND batch_id = ?').get(DEMO_DATASET_ID, batchId);
      if (!existing) return sendJson(res, 404, { error: 'Batch not found' });

      withTransaction(db, () => {
        db.prepare('UPDATE batches SET status = ? WHERE dataset_id = ? AND batch_id = ?').run(nextStatus, DEMO_DATASET_ID, batchId);
        // If quarantining or clearing stock for the first time, deduct from live shelf stock
        if (
          (nextStatus === 'quarantined' || nextStatus === 'cleared') &&
          existing.status !== 'quarantined' &&
          existing.status !== 'cleared'
        ) {
          db.prepare('UPDATE products SET current_stock = MAX(0, current_stock - ?) WHERE dataset_id = ? AND product_id = ?')
            .run(Number(existing.quantity || 0), DEMO_DATASET_ID, existing.product_id);
        }
      });
      return sendJson(res, 200, { ok: true, batch_id: batchId, status: nextStatus });
    }

    // Consent & Data Erasure
    if (pathname === '/v1/consent' && req.method === 'POST') {
      const body = await readJsonBody(req);
      db.prepare('INSERT OR REPLACE INTO app_settings (key, value_json, updated_at_iso) VALUES (?, ?, ?)')
        .run('dpdp_consent', JSON.stringify(body), nowIso);
      return sendJson(res, 200, {
        consent_id: `cns_${Date.now()}`,
        accepted: Boolean(body.accepted ?? true),
        purpose_version: body.purpose_version || '2026.1',
        purposes: body.purposes || [],
        recorded_at_ist: nowIso,
      });
    }

    if (pathname === '/v1/data' && req.method === 'DELETE') {
      const count = db.prepare('SELECT COUNT(*) AS c FROM sales_transactions').get().c +
        db.prepare('SELECT COUNT(*) AS c FROM daily_ledger').get().c;
      withTransaction(db, () => {
        db.prepare('DELETE FROM datasets WHERE source_kind = ?').run('uploaded');
        db.prepare('DELETE FROM conversations').run();
        db.prepare('DELETE FROM stock_adjustments').run();
        db.prepare('DELETE FROM decisions').run();
        db.prepare('UPDATE supermarkets SET active_dataset_id = ? WHERE store_id = ?').run(DEMO_DATASET_ID, DEMO_STORE_ID);
      });
      return sendJson(res, 200, {
        deletion_id: `del_${Date.now()}`,
        status: 'deleted',
        deleted_records_count: count,
        deleted_at_ist: nowIso,
        dpdp_notice: 'Uploaded datasets, conversations, decisions, and adjustments were erased from SQLite. Core demo DB remains intact.',
      });
    }

    // Core Application Endpoints backed strictly by SQLite
    if (pathname === '/v1/auth/login' && req.method === 'POST') {
      return sendJson(res, 200, {
        access_token: 'sqlite_session_token',
        token_type: 'Bearer',
        expires_in_seconds: 86400,
        user: { user_id: 'usr_malabar_01', name: 'Anand Menon', phone_or_email: '+919847011220', role: 'owner', preferred_language: 'en' },
      });
    }

    if (pathname === '/v1/me' && req.method === 'GET') {
      const store = db.prepare('SELECT * FROM supermarkets WHERE store_id = ?').get(DEMO_STORE_ID);
      const ds = db.prepare('SELECT * FROM datasets WHERE dataset_id = ?').get(store?.active_dataset_id || DEMO_DATASET_ID);
      return sendJson(res, 200, {
        user: { user_id: 'usr_malabar_01', name: 'Anand Menon', phone_or_email: '+919847011220', role: 'owner', preferred_language: 'en' },
        supermarket: store ? {
          store_id: store.store_id,
          store_name: store.store_name,
          location: store.location,
          state: store.state,
          store_size: store.store_size,
          currency: store.currency,
          sku_count: store.sku_count,
          categories: JSON.parse(store.categories_json || '[]'),
        } : {},
        consent: { consent_id: 'cns_sqlite', accepted: true, purpose_version: '2026.1', purposes: ['analytics'], recorded_at_ist: nowIso },
        active_dataset: ds ? {
          dataset_id: ds.dataset_id,
          filename: ds.filename,
          source_type: ds.format,
          is_synthetic_demo: Boolean(ds.is_synthetic_demo),
          row_count: ds.row_count,
          product_count: ds.product_count,
          quality_score: ds.quality_score,
          quality_status: ds.quality_status,
          uploaded_at_ist: ds.uploaded_at_iso,
        } : null,
      });
    }

    if (pathname === '/v1/overview/summary' && req.method === 'GET') {
      const period = parsedUrl.searchParams.get('period') || '30d';
      const dsId = DEMO_DATASET_ID;
      const ds = db.prepare('SELECT * FROM datasets WHERE dataset_id = ?').get(dsId);
      const allDays = db.prepare('SELECT * FROM daily_ledger WHERE dataset_id = ? ORDER BY date ASC').all(dsId);
      const n = period === '7d' ? 7 : period === '90d' ? 90 : period === '365d' ? 365 : 30;
      const window = allDays.slice(-n);
      const prev = allDays.slice(-(n * 2), -n);
      const sales = window.reduce((s, r) => s + r.net_sales_inr, 0);
      const profit = window.reduce((s, r) => s + r.gross_profit_inr, 0);
      const bills = window.reduce((s, r) => s + r.bills_count, 0);
      const prevSales = prev.reduce((s, r) => s + r.net_sales_inr, 0);
      const prevProfit = prev.reduce((s, r) => s + r.gross_profit_inr, 0);

      const prods = db.prepare('SELECT * FROM products WHERE dataset_id = ?').all(dsId);
      const catMap = new Map();
      for (const p of prods) {
        const c = catMap.get(p.category) || { category: p.category, net_sales_inr: 0, gross_profit_inr: 0, units_sold: 0 };
        c.net_sales_inr += p.net_sales_30d;
        c.gross_profit_inr += p.gross_profit_30d;
        c.units_sold += p.units_sold_30d;
        catMap.set(p.category, c);
      }
      const totalCatSales = Array.from(catMap.values()).reduce((s, c) => s + c.net_sales_inr, 0) || 1;
      const topCategories = Array.from(catMap.values())
        .map((c) => ({
          ...c,
          margin_pct: Number(((c.gross_profit_inr / Math.max(1, c.net_sales_inr)) * 100).toFixed(1)),
          share_pct: Number(((c.net_sales_inr / totalCatSales) * 100).toFixed(1)),
        }))
        .sort((a, b) => b.net_sales_inr - a.net_sales_inr);

      // Build real weekly series from daily_ledger rows
      const weeksMap = new Map();
      for (const d of window) {
        const dt = new Date(`${d.date}T00:00:00Z`);
        const dayOffset = (dt.getUTCDay() + 6) % 7; // Monday start
        dt.setUTCDate(dt.getUTCDate() - dayOffset);
        const key = dt.toISOString().slice(0, 10);
        const cur = weeksMap.get(key) || { date_or_week: key, label: `W${weeksMap.size + 1} (${d.label})`, net_sales_inr: 0, gross_profit_inr: 0, bills_count: 0 };
        cur.net_sales_inr += d.net_sales_inr;
        cur.gross_profit_inr += d.gross_profit_inr;
        cur.bills_count += d.bills_count;
        weeksMap.set(key, cur);
      }

      return sendJson(res, 200, {
        generated_at_ist: nowIso,
        period,
        store_name: 'Malabar Fresh Mart (Edappally, Kochi)',
        currency: 'INR',
        data_quality: dataQualityBanner(ds),
        kpis: {
          todays_sales_inr: allDays[allDays.length - 1]?.net_sales_inr || 0,
          period_sales_inr: Math.round(sales),
          gross_profit_inr: Math.round(profit),
          gross_margin_pct: Number(((profit / Math.max(1, sales)) * 100).toFixed(1)),
          bills_count: bills,
          avg_bill_value_inr: Math.round(sales / Math.max(1, bills)),
          sales_vs_previous_period_pct: prevSales ? Number((((sales - prevSales) / prevSales) * 100).toFixed(1)) : 0,
          profit_vs_previous_period_pct: prevProfit ? Number((((profit - prevProfit) / prevProfit) * 100).toFixed(1)) : 0,
        },
        daily_revenue_series: window.map((d) => ({
          date_or_week: d.date,
          label: d.label,
          net_sales_inr: d.net_sales_inr,
          gross_profit_inr: d.gross_profit_inr,
          bills_count: d.bills_count,
        })),
        weekly_revenue_series: Array.from(weeksMap.values()),
        top_categories: topCategories,
        best_performing_products: prods
          .sort((a, b) => b.gross_profit_30d - a.gross_profit_30d)
          .slice(0, 8)
          .map((p) => ({
            product_id: p.product_id,
            sku: p.sku,
            name: p.name,
            category: p.category,
            unit: p.unit,
            units_sold: p.units_sold_30d,
            net_sales_inr: p.net_sales_30d,
            gross_profit_inr: p.gross_profit_30d,
            margin_pct: Number(((p.gross_profit_30d / Math.max(1, p.net_sales_30d)) * 100).toFixed(1)),
          })),
        top_recommendation: topCategories[0] ? {
          action_id: 'rec_overview_top_cat',
          title: `Protect availability in ${topCategories[0].category}`,
          category: 'Overview Insight',
          observed: `${topCategories[0].category} leads revenue share at ${topCategories[0].share_pct}% (₹${Math.round(topCategories[0].net_sales_inr).toLocaleString('en-IN')}, ${topCategories[0].margin_pct}% margin).`,
          supporting_data: [
            { label: 'Share', value: `${topCategories[0].share_pct}%`, source_module: 'SQLite Overview' },
            { label: 'Margin', value: `${topCategories[0].margin_pct}%`, source_module: 'SQLite Overview' },
          ],
          why_it_matters: 'Stockouts in your top revenue department disproportionately hurt total sales.',
          recommended_action: `Prioritize reorder checks and shelf space for ${topCategories[0].category}.`,
          expected_impact: 'Protects core store revenue share.',
          expected_impact_inr: null,
          route: '/inventory',
          status: 'open',
        } : null,
      });
    }

    if (pathname === '/v1/inventory/overview' && req.method === 'GET') {
      const ds = db.prepare('SELECT * FROM datasets WHERE dataset_id = ?').get(DEMO_DATASET_ID);
      const rawItems = db.prepare('SELECT * FROM products WHERE dataset_id = ? ORDER BY product_id ASC').all(DEMO_DATASET_ID).map(mapProductRow);
      const batches = db.prepare('SELECT * FROM batches WHERE dataset_id = ? ORDER BY expiry_date ASC').all(DEMO_DATASET_ID);
      const activeBatches = batches.filter((b) => b.status !== 'quarantined' && b.status !== 'cleared');

      const expiringIds = new Set(activeBatches.filter((b) => b.status === 'expiring_soon' || b.status === 'markdown').map((b) => b.product_id));
      const expiredIds = new Set(activeBatches.filter((b) => b.status === 'expired').map((b) => b.product_id));

      const catMap = new Map();
      for (const item of rawItems) {
        const c = catMap.get(item.category) || {
          category: item.category,
          stock_valuation_inr: 0,
          at_risk_value_inr: 0,
          low_stock_count: 0,
          expiring_count: 0,
        };
        c.stock_valuation_inr += item.stock_valuation_inr;
        if (item.status === 'low_stock' || item.status === 'stockout_risk') {
          c.at_risk_value_inr += item.stock_valuation_inr;
          c.low_stock_count += 1;
        }
        catMap.set(item.category, c);
      }
      for (const b of activeBatches) {
        const c = catMap.get(b.category);
        if (c) c.expiring_count += 1;
      }
      const categoryBreakdown = Array.from(catMap.values()).sort((a, b) => b.stock_valuation_inr - a.stock_valuation_inr);

      const filter = parsedUrl.searchParams.get('filter') || 'all';
      const category = parsedUrl.searchParams.get('category') || 'all';
      const search = (parsedUrl.searchParams.get('search') || '').trim().toLowerCase();
      const filtered = rawItems.filter((item) => {
        if (category !== 'all' && item.category !== category) return false;
        if (search && !item.name.toLowerCase().includes(search) && !item.category.toLowerCase().includes(search) && !item.sku.toLowerCase().includes(search)) return false;
        if (filter === 'stockout_risk') return item.status === 'stockout_risk';
        if (filter === 'low_stock') return item.status === 'low_stock' || item.status === 'stockout_risk';
        if (filter === 'expiring') return expiringIds.has(item.product_id);
        if (filter === 'expired') return expiredIds.has(item.product_id);
        if (filter === 'dead_stock') return item.status === 'dead_stock';
        if (filter === 'slow_moving') return item.status === 'slow_moving' || item.status === 'dead_stock';
        return true;
      });

      return sendJson(res, 200, {
        generated_at_ist: nowIso,
        currency: 'INR',
        data_quality: dataQualityBanner(ds),
        summary: {
          total_products: rawItems.length,
          total_stock_units: Math.round(rawItems.reduce((s, i) => s + i.current_stock, 0)),
          total_stock_valuation_inr: Math.round(rawItems.reduce((s, i) => s + i.stock_valuation_inr, 0)),
          low_stock_count: rawItems.filter((i) => i.status === 'low_stock').length,
          stockout_risk_count: rawItems.filter((i) => i.status === 'stockout_risk').length,
          approaching_expiry_count: activeBatches.filter((b) => b.status === 'expiring_soon' || b.status === 'markdown').length,
          expired_count: activeBatches.filter((b) => b.status === 'expired').length,
          slow_moving_count: rawItems.filter((i) => i.status === 'slow_moving').length,
          dead_stock_count: rawItems.filter((i) => i.status === 'dead_stock').length,
          dead_stock_value_inr: Math.round(rawItems.filter((i) => i.status === 'slow_moving' || i.status === 'dead_stock').reduce((s, i) => s + i.stock_valuation_inr, 0)),
          recommended_po_total_inr: Math.round(rawItems.reduce((s, i) => s + i.suggested_purchase_qty * i.purchase_cost_inr, 0)),
        },
        category_breakdown: categoryBreakdown,
        expiry_buckets: [
          { bucket: 'expired', label: 'Already Expired', batch_count: activeBatches.filter((b) => b.days_to_expiry < 0).length, value_inr: activeBatches.filter((b) => b.days_to_expiry < 0).reduce((s, b) => s + b.stock_value_inr, 0) },
          { bucket: '0-3d', label: '0–3 Days', batch_count: activeBatches.filter((b) => b.days_to_expiry >= 0 && b.days_to_expiry <= 3).length, value_inr: activeBatches.filter((b) => b.days_to_expiry >= 0 && b.days_to_expiry <= 3).reduce((s, b) => s + b.stock_value_inr, 0) },
          { bucket: '4-7d', label: '4–7 Days', batch_count: activeBatches.filter((b) => b.days_to_expiry >= 4 && b.days_to_expiry <= 7).length, value_inr: activeBatches.filter((b) => b.days_to_expiry >= 4 && b.days_to_expiry <= 7).reduce((s, b) => s + b.stock_value_inr, 0) },
          { bucket: '8-14d', label: '8–14 Days', batch_count: activeBatches.filter((b) => b.days_to_expiry >= 8).length, value_inr: activeBatches.filter((b) => b.days_to_expiry >= 8).reduce((s, b) => s + b.stock_value_inr, 0) },
        ],
        pagination: { page: 1, limit: 500, total: filtered.length, total_pages: 1, has_next: false },
        items: filtered,
        expiring_batches: batches,
        top_recommendation: {
          action_id: 'rec_expiry_clearance',
          title: `Action ${activeBatches.filter((b) => b.days_to_expiry < 0).length} expired & ${activeBatches.filter((b) => b.days_to_expiry >= 0 && b.days_to_expiry <= 14).length} expiring batch(es)`,
          category: 'Expiry & Waste Prevention',
          observed: `Active stock includes ${rawItems.filter((i) => i.status === 'stockout_risk').length} stockout-risk SKUs and ${activeBatches.length} active expiry-tracked batches.`,
          supporting_data: [
            { label: 'Stockout SKUs', value: `${rawItems.filter((i) => i.status === 'stockout_risk').length}`, source_module: 'SQLite Inventory' },
            { label: 'Active Batches', value: `${activeBatches.length}`, source_module: 'SQLite Batches' },
          ],
          why_it_matters: 'Timely quarantine and markdowns prevent spoilage loss and stockout drift.',
          recommended_action: 'Use the Batch Expiry Action Console to quarantine expired batches and mark down near-expiry stock.',
          expected_impact: 'Reduces perishable write-off risk.',
          expected_impact_inr: null,
          route: '/inventory?filter=expiring',
          status: 'open',
        },
      });
    }

    if (pathname === '/v1/profit/intelligence' && req.method === 'GET') {
      const period = parsedUrl.searchParams.get('period') || '30d';
      const ds = db.prepare('SELECT * FROM datasets WHERE dataset_id = ?').get(DEMO_DATASET_ID);
      const allDays = db.prepare('SELECT * FROM daily_ledger WHERE dataset_id = ? ORDER BY date ASC').all(DEMO_DATASET_ID);
      const n = period === '7d' ? 7 : period === '90d' ? 90 : period === '365d' ? 365 : 30;
      const window = allDays.slice(-n);
      const scale = n / 30;

      const net = window.reduce((s, d) => s + d.net_sales_inr, 0);
      const cogs = window.reduce((s, d) => s + d.cogs_inr, 0);
      const gp = window.reduce((s, d) => s + d.gross_profit_inr, 0);
      const disc = window.reduce((s, d) => s + d.discount_inr, 0);
      const ret = window.reduce((s, d) => s + d.returns_inr, 0);

      const prods = db.prepare('SELECT * FROM products WHERE dataset_id = ?').all(DEMO_DATASET_ID).map(mapProductRow);
      const slowCapital = prods
        .filter((p) => p.status === 'slow_moving' || p.status === 'dead_stock')
        .sort((a, b) => b.days_since_last_sale - a.days_since_last_sale);

      const catMap = new Map();
      for (const p of prods) {
        const c = catMap.get(p.category) || { category: p.category, net_sales_inr: 0, gross_profit_inr: 0, units_sold: 0 };
        c.net_sales_inr += p.net_sales_30d * scale;
        c.gross_profit_inr += p.gross_profit_30d * scale;
        c.units_sold += p.units_sold_30d * scale;
        catMap.set(p.category, c);
      }
      const totalCatSales = Array.from(catMap.values()).reduce((s, c) => s + c.net_sales_inr, 0) || 1;
      const categoryProfits = Array.from(catMap.values())
        .map((c) => ({
          category: c.category,
          net_sales_inr: Math.round(c.net_sales_inr),
          gross_profit_inr: Math.round(c.gross_profit_inr),
          margin_pct: Number(((c.gross_profit_inr / Math.max(1, c.net_sales_inr)) * 100).toFixed(1)),
          units_sold: Math.round(c.units_sold),
          share_pct: Number(((c.net_sales_inr / totalCatSales) * 100).toFixed(1)),
        }))
        .sort((a, b) => b.gross_profit_inr - a.gross_profit_inr);

      const mapProfitProd = (p) => ({
        product_id: p.product_id,
        name: p.name,
        category: p.category,
        net_sales_inr: Math.round(p.net_sales_30d * scale),
        cogs_inr: Math.round((p.net_sales_30d - p.gross_profit_30d) * scale),
        gross_profit_inr: Math.round(p.gross_profit_30d * scale),
        margin_pct: Number(((p.gross_profit_30d / Math.max(1, p.net_sales_30d)) * 100).toFixed(1)),
        margin_change_pct: Number(p.margin_shift || 0),
        discount_given_inr: Math.round((p.discount_given_30d || 0) * scale),
        return_loss_inr: Math.round((p.return_loss_30d || 0) * scale),
      });

      return sendJson(res, 200, {
        generated_at_ist: nowIso,
        period,
        currency: 'INR',
        data_quality: dataQualityBanner(ds),
        summary: {
          net_sales_inr: Math.round(net),
          cogs_inr: Math.round(cogs),
          gross_profit_inr: Math.round(gp),
          gross_margin_pct: Number(((gp / Math.max(1, net)) * 100).toFixed(1)),
          discount_impact_inr: Math.round(disc),
          return_impact_inr: Math.round(ret),
          slow_moving_capital_inr: Math.round(slowCapital.reduce((s, p) => s + p.stock_valuation_inr, 0)),
        },
        category_profits: categoryProfits,
        top_profit_products: [...prods].sort((a, b) => b.gross_profit_30d - a.gross_profit_30d).slice(0, 8).map(mapProfitProd),
        declining_margin_products: [...prods].filter((p) => (p.margin_shift || 0) < 0).sort((a, b) => a.margin_shift - b.margin_shift).slice(0, 6).map(mapProfitProd),
        slow_moving_capital: slowCapital.map((p) => ({
          product_id: p.product_id,
          name: p.name,
          category: p.category,
          current_stock: p.current_stock,
          days_since_last_sale: p.days_since_last_sale,
          tied_up_capital_inr: p.stock_valuation_inr,
          suggested_clearance_action: p.days_since_last_sale >= 90 ? 'Pause PO & run 25% clearance shelf.' : 'Bundle with fast staples at 15% combo.',
        })),
        top_recommendation: {
          action_id: 'rec_profit_margin',
          title: `Protect gross margin (${Number(((gp / Math.max(1, net)) * 100).toFixed(1))}%)`,
          category: 'Profit Intelligence',
          observed: `Gross profit is ₹${Math.round(gp).toLocaleString('en-IN')} on ₹${Math.round(net).toLocaleString('en-IN')} net sales; discounts reduced profit by ₹${Math.round(disc).toLocaleString('en-IN')}.`,
          supporting_data: [
            { label: 'Gross Profit', value: `₹${Math.round(gp).toLocaleString('en-IN')}`, source_module: 'SQLite Profit' },
            { label: 'Discounts', value: `₹${Math.round(disc).toLocaleString('en-IN')}`, source_module: 'SQLite Profit' },
          ],
          why_it_matters: 'Uncontrolled flat discounts erode margin on low-margin staples.',
          recommended_action: 'Shift flat staple discounts into high-margin bundle offers.',
          expected_impact: `Curbing 30% of flat discounts preserves ~₹${Math.round(disc * 0.3).toLocaleString('en-IN')} (estimate).`,
          expected_impact_inr: Math.round(disc * 0.3),
          route: '/profit',
          status: 'open',
        },
      });
    }

    // Customers Intelligence (SQLite)
    if (pathname === '/v1/customers/intelligence' && req.method === 'GET') {
      const ds = db.prepare('SELECT * FROM datasets WHERE dataset_id = ?').get(DEMO_DATASET_ID);
      const custs = db.prepare('SELECT * FROM customers WHERE dataset_id = ? ORDER BY total_spend_inr DESC').all(DEMO_DATASET_ID);
      const pairs = db.prepare('SELECT * FROM basket_pairs WHERE dataset_id = ? ORDER BY confidence_pct DESC').all(DEMO_DATASET_ID);
      const prods = db.prepare('SELECT * FROM products WHERE dataset_id = ? ORDER BY net_sales_30d DESC LIMIT 6').all(DEMO_DATASET_ID);

      const segMap = new Map();
      for (const c of custs) {
        const list = segMap.get(c.segment) || [];
        list.push(c);
        segMap.set(c.segment, list);
      }
      const totalCust = Math.max(1, custs.length);
      const segments = Array.from(segMap.entries()).map(([name, list], i) => {
        const rev = list.reduce((s, c) => s + c.total_spend_inr, 0);
        const visits = list.reduce((s, c) => s + c.visits_90d, 0);
        return {
          segment_id: `seg_${i + 1}`,
          name,
          customer_count: list.length,
          share_pct: Number(((list.length / totalCust) * 100).toFixed(1)),
          revenue_inr: Math.round(rev),
          avg_bill_value_inr: Math.round(rev / Math.max(1, visits)),
          avg_frequency_30d: Number((visits / list.length / 3).toFixed(1)),
          description: `${name} derived from SQLite customer records.`,
        };
      });
      const totalVisits = custs.reduce((s, c) => s + c.visits_90d, 0);
      const totalSpend = custs.reduce((s, c) => s + c.total_spend_inr, 0);

      return sendJson(res, 200, {
        generated_at_ist: nowIso,
        currency: 'INR',
        data_quality: dataQualityBanner(ds),
        customer_data_available: custs.length > 0,
        customer_coverage_pct: custs.length > 0 ? 64 : 0,
        summary: {
          total_identified_customers: custs.length,
          repeat_customers: custs.filter((c) => c.visits_90d > 1).length,
          new_customers: custs.filter((c) => c.visits_90d <= 2).length,
          inactive_customers: custs.filter((c) => c.days_since_last_visit >= 45).length,
          avg_purchase_frequency_30d: Number((totalVisits / totalCust / 3).toFixed(1)),
          avg_purchase_value_inr: Math.round(totalSpend / Math.max(1, totalVisits)),
        },
        segments,
        high_value_customers: custs,
        frequent_items: prods.map((p) => ({
          product_id: p.product_id,
          sku: p.sku,
          name: p.name,
          category: p.category,
          unit: p.unit,
          units_sold: p.units_sold_30d,
          net_sales_inr: p.net_sales_30d,
          gross_profit_inr: p.gross_profit_30d,
          margin_pct: Number(((p.gross_profit_30d / Math.max(1, p.net_sales_30d)) * 100).toFixed(1)),
        })),
        basket_associations: pairs,
        top_recommendation: pairs[0] ? {
          action_id: 'rec_basket_cross_sell',
          title: `Co-locate ${pairs[0].item_a} + ${pairs[0].item_b}`,
          category: 'Customer Intelligence',
          observed: `${pairs[0].confidence_pct}% of ${pairs[0].item_a} bills also include ${pairs[0].item_b} (${pairs[0].lift}x lift, ${pairs[0].co_occurrence_bills} bills).`,
          supporting_data: [
            { label: 'Confidence', value: `${pairs[0].confidence_pct}%`, source_module: 'SQLite Basket' },
            { label: 'Lift', value: `${pairs[0].lift}x`, source_module: 'SQLite Basket' },
          ],
          why_it_matters: 'Strategic shelf adjacency raises average basket size without cutting margin.',
          recommended_action: pairs[0].merchandising_tip || `Place ${pairs[0].item_a} beside ${pairs[0].item_b} near checkout.`,
          expected_impact: 'Validate over a 14-day placement test.',
          expected_impact_inr: null,
          route: '/customers',
          status: 'open',
        } : null,
      });
    }

    // Advisor Recommendations (Derived Live from SQLite!)
    if (pathname === '/v1/advisor/recommendations' && req.method === 'GET') {
      const ds = db.prepare('SELECT * FROM datasets WHERE dataset_id = ?').get(DEMO_DATASET_ID);
      const prods = db.prepare('SELECT * FROM products WHERE dataset_id = ?').all(DEMO_DATASET_ID).map(mapProductRow);
      const batches = db.prepare("SELECT * FROM batches WHERE dataset_id = ? AND status NOT IN ('quarantined', 'cleared')").all(DEMO_DATASET_ID);
      const pairs = db.prepare('SELECT * FROM basket_pairs WHERE dataset_id = ? ORDER BY confidence_pct DESC LIMIT 1').all(DEMO_DATASET_ID);
      const decisions = db.prepare('SELECT * FROM decisions ORDER BY recorded_at_iso DESC').all();
      const statusMap = new Map(decisions.map((d) => [d.action_id, d.status]));

      const stockouts = prods.filter((p) => p.status === 'stockout_risk');
      const slow = prods.filter((p) => p.status === 'slow_moving' || p.status === 'dead_stock');
      const slowVal = slow.reduce((s, p) => s + p.stock_valuation_inr, 0);
      const expiredCount = batches.filter((b) => b.days_to_expiry < 0).length;
      const expSoon = batches.filter((b) => b.days_to_expiry >= 0 && b.days_to_expiry <= 14);
      const expVal = expSoon.reduce((s, b) => s + b.stock_value_inr, 0);
      const poBudget = Math.round(prods.reduce((s, p) => s + p.suggested_purchase_qty * p.purchase_cost_inr, 0));

      const recommendations = [
        {
          action_id: 'rec_reorder_staples_dairy',
          title: `Reorder ${stockouts.length} critical stockout-risk SKUs`,
          category: 'Smart Inventory',
          observed: `${stockouts.length} SKUs have days of cover at or below supplier lead time.`,
          supporting_data: [
            { label: 'Stockout-risk SKUs', value: `${stockouts.length}`, source_module: 'SQLite Inventory' },
            { label: 'Total PO budget', value: `₹${poBudget.toLocaleString('en-IN')}`, source_module: 'SQLite Inventory' },
          ],
          why_it_matters: 'Stockouts on daily staples drive shoppers to competing stores.',
          recommended_action: 'Open Inventory and schedule POs for critical low-cover items.',
          expected_impact: `Protects active staple sales across ${stockouts.length} SKUs.`,
          expected_impact_inr: null,
          route: '/inventory?filter=stockout_risk',
          status: statusMap.get('rec_reorder_staples_dairy') || 'open',
        },
        {
          action_id: 'rec_expiry_clearance',
          title: `Act on ${expiredCount} expired & ${expSoon.length} expiring batch(es)`,
          category: 'Expiry & Waste Prevention',
          observed: `${expiredCount} batch(es) past expiry and ${expSoon.length} expiring within 14 days (₹${Math.round(expVal).toLocaleString('en-IN')} at risk).`,
          supporting_data: [
            { label: 'Expired batches', value: `${expiredCount}`, source_module: 'SQLite Batches' },
            { label: 'Expiring ≤14d value', value: `₹${Math.round(expVal).toLocaleString('en-IN')}`, source_module: 'SQLite Batches' },
          ],
          why_it_matters: 'Perishable stock loses 100% value past expiry.',
          recommended_action: 'Quarantine expired batches and apply 20% markdown to 0–3 day batches.',
          expected_impact: `Recovers up to ~₹${Math.round(expVal * 0.72).toLocaleString('en-IN')} before write-off (estimate).`,
          expected_impact_inr: Math.round(expVal * 0.72),
          route: '/inventory?filter=expiring',
          status: statusMap.get('rec_expiry_clearance') || 'open',
        },
        {
          action_id: 'rec_slow_capital_release',
          title: `Release ₹${Math.round(slowVal).toLocaleString('en-IN')} in slow/dead stock`,
          category: 'Working Capital',
          observed: `${slow.length} SKUs have not sold in 45+ days.`,
          supporting_data: [
            { label: 'Slow/dead SKUs', value: `${slow.length}`, source_module: 'SQLite Inventory' },
            { label: 'Locked capital', value: `₹${Math.round(slowVal).toLocaleString('en-IN')}`, source_module: 'SQLite Inventory' },
          ],
          why_it_matters: 'Tied-up cash reduces budget for fast-moving daily essentials.',
          recommended_action: 'Pause repeat orders and run a weekend clearance display.',
          expected_impact: `Frees working capital (not incremental profit).`,
          expected_impact_inr: Math.round(slowVal * 0.75),
          route: '/inventory?filter=dead_stock',
          status: statusMap.get('rec_slow_capital_release') || 'open',
        },
        ...(pairs[0]
          ? [{
              action_id: 'rec_basket_cross_sell',
              title: `Co-locate ${pairs[0].item_a} + ${pairs[0].item_b}`,
              category: 'Customer Intelligence',
              observed: `${pairs[0].confidence_pct}% confidence (${pairs[0].lift}x lift) across ${pairs[0].co_occurrence_bills} bills.`,
              supporting_data: [{ label: 'Lift', value: `${pairs[0].lift}x`, source_module: 'SQLite Basket' }],
              why_it_matters: 'Raises basket size without cutting margin on core items.',
              recommended_action: pairs[0].merchandising_tip || 'Place side-by-side near checkout.',
              expected_impact: 'Not reliably estimable before 14-day A/B tracking.',
              expected_impact_inr: null,
              route: '/customers',
              status: statusMap.get('rec_basket_cross_sell') || 'open',
            }]
          : []),
      ];

      return sendJson(res, 200, {
        generated_at_ist: nowIso,
        ai_engine: 'analytics_fallback',
        is_fallback: true,
        data_quality: dataQualityBanner(ds),
        recommendations,
        decision_log: decisions.map((d) => ({
          decision_id: d.decision_id,
          action_id: d.action_id,
          title: d.title,
          decision: d.decision,
          status: d.status,
          note: d.note,
          recorded_at_ist: d.recorded_at_iso,
          expected_impact_inr: d.expected_impact_inr,
        })),
      });
    }

    const actionMatch = pathname.match(/^\/v1\/advisor\/actions\/([^/]+)\/respond$/);
    if (actionMatch && req.method === 'POST') {
      const actionId = decodeURIComponent(actionMatch[1]);
      const body = await readJsonBody(req);
      const statusMap = { accept: 'accepted', modify: 'modified', dismiss: 'dismissed' };
      const status = statusMap[body.decision] || 'open';
      const decisionId = `dec_${Date.now()}`;
      db.prepare(`
        INSERT INTO decisions (decision_id, action_id, title, decision, status, note, expected_impact_inr, recorded_at_iso)
        VALUES (?, ?, ?, ?, ?, ?, NULL, ?)
      `).run(decisionId, actionId, body.title || actionId, body.decision || 'accept', status, body.note || null, nowIso);
      return sendJson(res, 200, {
        decision_id: decisionId,
        action_id: actionId,
        title: body.title || actionId,
        decision: body.decision || 'accept',
        status,
        note: body.note || null,
        recorded_at_ist: nowIso,
        expected_impact_inr: null,
      });
    }

    if (pathname === '/v1/advisor/ask' && req.method === 'POST') {
      const body = await readJsonBody(req);
      return sendJson(res, 200, {
        query_id: `adv_${Date.now()}`,
        question: body.question || '',
        language: body.language || 'en',
        ai_engine: 'analytics_fallback',
        is_fallback: true,
        fallback_reason: 'No server-side AI API key configured in SQLite API server. Use the AI Analyst sidebar / Advisor page with a configured AI provider key for live AI explanations.',
        answer: 'AI service unavailable on server endpoint — no fabricated AI response generated. Deterministic calculations remain available directly inside the AI Analyst and Advisor views.',
        recommendation: null,
        suggested_questions: [],
        answered_at_ist: nowIso,
      });
    }

    // Real SQLite-backed history series for Demand Forecasting Engine (INCLUDING real per-product daily history!)
    if (pathname === '/v1/forecast/history' && req.method === 'GET') {
      const dsId = parsedUrl.searchParams.get('datasetId') || getActiveDatasetId(db);
      const product = parsedUrl.searchParams.get('product') || 'all';
      const metric = parsedUrl.searchParams.get('metric') || 'revenue';

      const txCount = db.prepare('SELECT COUNT(*) AS c FROM sales_transactions WHERE dataset_id = ?').get(dsId).c;
      if (txCount > 0) {
        const colExpr = metric === 'quantity' ? 'quantity' : metric === 'orders' ? '1' : 'revenue';
        const rows = product !== 'all'
          ? db.prepare(`SELECT date, SUM(COALESCE(${colExpr}, 0)) AS value FROM sales_transactions WHERE dataset_id = ? AND product = ? AND date IS NOT NULL GROUP BY date ORDER BY date ASC`).all(dsId, product)
          : db.prepare(`SELECT date, SUM(COALESCE(${colExpr}, 0)) AS value FROM sales_transactions WHERE dataset_id = ? AND date IS NOT NULL GROUP BY date ORDER BY date ASC`).all(dsId);
        const products = db.prepare('SELECT DISTINCT product AS name, COUNT(DISTINCT date) AS days FROM sales_transactions WHERE dataset_id = ? AND product IS NOT NULL GROUP BY product ORDER BY days DESC').all(dsId);
        return sendJson(res, 200, { datasetId: dsId, source: 'sales_transactions', metric, product, products, points: rows });
      }

      // Application database: REAL per-product daily sales from `product_daily_sales`!
      if (product !== 'all') {
        const pCol = metric === 'quantity' ? 'units_sold' : 'revenue_inr';
        const prodRow = db.prepare('SELECT product_id, name FROM products WHERE dataset_id = ? AND (product_id = ? OR name = ?)').get(dsId, product, product);
        const targetPid = prodRow?.product_id || product;
        const points = db.prepare(`SELECT date, ${pCol} AS value FROM product_daily_sales WHERE dataset_id = ? AND product_id = ? ORDER BY date ASC`).all(dsId, targetPid);
        const prodList = db.prepare('SELECT p.product_id, p.name, COUNT(s.date) AS days FROM products p LEFT JOIN product_daily_sales s ON s.dataset_id = p.dataset_id AND s.product_id = p.product_id WHERE p.dataset_id = ? GROUP BY p.product_id ORDER BY p.name ASC').all(dsId);
        return sendJson(res, 200, {
          datasetId: dsId,
          source: 'product_daily_sales',
          metric,
          product: prodRow?.name || product,
          products: prodList,
          points,
        });
      }

      const field = metric === 'orders' ? 'bills_count' : metric === 'profit' ? 'gross_profit_inr' : 'net_sales_inr';
      const points = db.prepare(`SELECT date, ${field} AS value FROM daily_ledger WHERE dataset_id = ? ORDER BY date ASC`).all(dsId);
      const prodList = db.prepare('SELECT p.product_id, p.name, COUNT(s.date) AS days FROM products p LEFT JOIN product_daily_sales s ON s.dataset_id = p.dataset_id AND s.product_id = p.product_id WHERE p.dataset_id = ? GROUP BY p.product_id ORDER BY p.name ASC').all(dsId);
      return sendJson(res, 200, {
        datasetId: dsId,
        source: 'daily_ledger',
        metric,
        product: 'all',
        products: prodList,
        points,
      });
    }

    if (pathname === '/v1/advisor/providers' && req.method === 'GET') {
      return sendJson(res, 200, {
        providers: [
          { id: 'gemini', label: 'Google Gemini', default_model: 'gemini-2.5-flash', key_url: 'https://aistudio.google.com/apikey', server_key_configured: Boolean(process.env.GEMINI_API_KEYS || process.env.GEMINI_API_KEY) },
          { id: 'openai', label: 'OpenAI (ChatGPT)', default_model: 'gpt-4o-mini', key_url: 'https://platform.openai.com/api-keys', server_key_configured: Boolean(process.env.OPENAI_API_KEY) },
          { id: 'anthropic', label: 'Anthropic (Claude)', default_model: 'claude-3-5-haiku-latest', key_url: 'https://console.anthropic.com/settings/keys', server_key_configured: Boolean(process.env.ANTHROPIC_API_KEY) },
          { id: 'groq', label: 'Groq', default_model: 'llama-3.1-8b-instant', key_url: 'https://console.groq.com/keys', server_key_configured: Boolean(process.env.GROQ_API_KEY) },
          { id: 'openrouter', label: 'OpenRouter', default_model: 'openai/gpt-4o-mini', key_url: 'https://openrouter.ai/keys', server_key_configured: Boolean(process.env.OPENROUTER_API_KEY) },
          { id: 'custom', label: 'Custom (OpenAI-compatible)', default_model: '', key_url: '', server_key_configured: false },
        ],
      });
    }

    return sendJson(res, 404, { error: `Unknown endpoint: ${req.method} ${pathname}` });
  } catch (err) {
    console.error('[sqlite-server]', err);
    return sendJson(res, 500, { error: err instanceof Error ? err.message : 'Internal SQLite server error' });
  }
}

export function startServer() {
  getDb(); // Initialize schema + migrations + idempotent seed before accepting traffic
  const server = http.createServer(handleRequest);
  server.listen(PORT, HOST, () => {
    const status = getDbStatus(getDb());
    console.log(`Bizlytics SQLite Server running at http://${HOST}:${PORT}`);
    console.log(`Database: ${status.dbPath} (schema v${status.schemaVersion}, ${Math.round(status.sizeBytes / 1024)} KB)`);
  });
  return server;
}

if (process.argv[1] && process.argv[1].endsWith('server.mjs')) {
  startServer();
}
