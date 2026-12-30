/**
 * Real Persistent SQLite Database Engine (Node v26 built-in `node:sqlite`)
 * Single source of truth: `backend/bizlytics.db`
 *
 * Implements:
 *  - Versioned schema migrations (`schema_migrations`)
 *  - Normalized tables with foreign keys, indexes, and constraints
 *  - WAL journal mode & transactional writes
 *  - Parameterized prepared statements everywhere (SQL injection safe)
 *  - Native SQLite backup & verified restore
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync, backup } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const BACKEND_DIR = path.resolve(__dirname, '..');
export const PROJECT_DIR = path.resolve(BACKEND_DIR, '..');
export const MOCK_DATA_DIR = path.join(PROJECT_DIR, 'mock-data');
export const DB_PATH = process.env.SQLITE_DB_PATH || path.join(BACKEND_DIR, 'bizlytics.db');

export const DEMO_DATASET_ID = 'db_malabar_fresh_mart';
export const DEMO_STORE_ID = 'str_kochi_01';

let dbInstance = null;

export function getDb() {
  if (dbInstance) return dbInstance;
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  runMigrations(db);
  ensureSeeded(db);
  dbInstance = db;
  return db;
}

export function closeDb() {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // ignore
    }
    dbInstance = null;
  }
}

export function withTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }
}

function runMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const applied = new Set(
    db.prepare('SELECT version FROM schema_migrations').all().map((r) => r.version)
  );

  const migrations = [
    {
      version: 1,
      name: 'initial_bizlytics_sqlite_schema',
      sql: `
        CREATE TABLE IF NOT EXISTS supermarkets (
          store_id TEXT PRIMARY KEY,
          store_name TEXT NOT NULL,
          location TEXT NOT NULL DEFAULT '',
          state TEXT NOT NULL DEFAULT '',
          store_size TEXT NOT NULL DEFAULT 'medium',
          currency TEXT NOT NULL DEFAULT 'INR',
          sku_count INTEGER NOT NULL DEFAULT 0,
          categories_json TEXT NOT NULL DEFAULT '[]',
          active_dataset_id TEXT
        );

        CREATE TABLE IF NOT EXISTS datasets (
          dataset_id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          filename TEXT NOT NULL,
          source_kind TEXT NOT NULL CHECK(source_kind IN ('database', 'uploaded')),
          format TEXT NOT NULL,
          is_synthetic_demo INTEGER NOT NULL DEFAULT 0,
          row_count INTEGER NOT NULL DEFAULT 0,
          raw_row_count INTEGER NOT NULL DEFAULT 0,
          excluded_row_count INTEGER NOT NULL DEFAULT 0,
          product_count INTEGER NOT NULL DEFAULT 0,
          quality_score INTEGER NOT NULL DEFAULT 0,
          quality_status TEXT NOT NULL DEFAULT 'good',
          date_start TEXT,
          date_end TEXT,
          headers_json TEXT NOT NULL DEFAULT '[]',
          mapping_json TEXT NOT NULL DEFAULT '{}',
          cleaning_json TEXT NOT NULL DEFAULT '{}',
          intelligence_json TEXT NOT NULL DEFAULT '{}',
          has_metric_json TEXT NOT NULL DEFAULT '{}',
          uploaded_at_iso TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS daily_ledger (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          dataset_id TEXT NOT NULL,
          date TEXT NOT NULL,
          label TEXT NOT NULL,
          weekday TEXT NOT NULL,
          net_sales_inr REAL NOT NULL DEFAULT 0,
          cogs_inr REAL NOT NULL DEFAULT 0,
          gross_profit_inr REAL NOT NULL DEFAULT 0,
          discount_inr REAL NOT NULL DEFAULT 0,
          returns_inr REAL NOT NULL DEFAULT 0,
          bills_count INTEGER NOT NULL DEFAULT 0,
          UNIQUE(dataset_id, date),
          FOREIGN KEY (dataset_id) REFERENCES datasets(dataset_id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_daily_ledger_ds_date ON daily_ledger(dataset_id, date);

        CREATE TABLE IF NOT EXISTS products (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          dataset_id TEXT NOT NULL,
          product_id TEXT NOT NULL,
          sku TEXT NOT NULL DEFAULT '',
          name TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'Uncategorized',
          unit TEXT NOT NULL DEFAULT 'piece',
          current_stock REAL NOT NULL DEFAULT 0,
          minimum_stock REAL NOT NULL DEFAULT 0,
          stock_in_transit REAL NOT NULL DEFAULT 0,
          avg_daily_demand REAL NOT NULL DEFAULT 0,
          supplier_name TEXT NOT NULL DEFAULT 'Local Supplier',
          supplier_lead_time_days INTEGER NOT NULL DEFAULT 2,
          safety_stock REAL NOT NULL DEFAULT 0,
          purchase_cost_inr REAL NOT NULL DEFAULT 0,
          selling_price_inr REAL NOT NULL DEFAULT 0,
          expiry_tracking INTEGER NOT NULL DEFAULT 0,
          nearest_expiry_date TEXT,
          days_since_last_sale INTEGER NOT NULL DEFAULT 0,
          margin_shift REAL NOT NULL DEFAULT 0,
          units_sold_30d REAL NOT NULL DEFAULT 0,
          net_sales_30d REAL NOT NULL DEFAULT 0,
          cogs_30d REAL NOT NULL DEFAULT 0,
          gross_profit_30d REAL NOT NULL DEFAULT 0,
          discount_given_30d REAL NOT NULL DEFAULT 0,
          return_loss_30d REAL NOT NULL DEFAULT 0,
          UNIQUE(dataset_id, product_id),
          FOREIGN KEY (dataset_id) REFERENCES datasets(dataset_id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_products_ds_cat ON products(dataset_id, category);

        CREATE TABLE IF NOT EXISTS sales_transactions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          dataset_id TEXT NOT NULL,
          row_index INTEGER NOT NULL,
          date TEXT,
          weekday TEXT,
          order_id TEXT,
          product_id TEXT,
          product TEXT,
          category TEXT,
          quantity REAL,
          revenue REAL,
          unit_price REAL,
          cost REAL,
          profit REAL,
          discount REAL,
          returns REAL,
          stock REAL,
          supplier TEXT,
          lead_time_days REAL,
          expiry_date TEXT,
          customer_id TEXT,
          raw_json TEXT NOT NULL DEFAULT '{}',
          FOREIGN KEY (dataset_id) REFERENCES datasets(dataset_id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_tx_ds_date ON sales_transactions(dataset_id, date);
        CREATE INDEX IF NOT EXISTS idx_tx_ds_product ON sales_transactions(dataset_id, product);

        CREATE TABLE IF NOT EXISTS batches (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          dataset_id TEXT NOT NULL,
          batch_id TEXT NOT NULL,
          batch_no TEXT NOT NULL,
          product_id TEXT NOT NULL,
          product_name TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT '',
          quantity REAL NOT NULL DEFAULT 0,
          unit TEXT NOT NULL DEFAULT 'piece',
          expiry_date TEXT NOT NULL,
          days_to_expiry INTEGER NOT NULL DEFAULT 0,
          stock_value_inr REAL NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'fresh',
          FOREIGN KEY (dataset_id) REFERENCES datasets(dataset_id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_batches_ds_exp ON batches(dataset_id, expiry_date);

        CREATE TABLE IF NOT EXISTS customers (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          dataset_id TEXT NOT NULL,
          customer_id TEXT NOT NULL,
          name TEXT NOT NULL,
          phone_e164 TEXT NOT NULL DEFAULT '',
          segment TEXT NOT NULL DEFAULT '',
          visits_90d INTEGER NOT NULL DEFAULT 0,
          total_spend_inr REAL NOT NULL DEFAULT 0,
          avg_bill_inr REAL NOT NULL DEFAULT 0,
          days_since_last_visit INTEGER NOT NULL DEFAULT 0,
          favorite_category TEXT NOT NULL DEFAULT '',
          UNIQUE(dataset_id, customer_id),
          FOREIGN KEY (dataset_id) REFERENCES datasets(dataset_id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS basket_pairs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          dataset_id TEXT NOT NULL,
          pair_id TEXT NOT NULL,
          item_a TEXT NOT NULL,
          item_b TEXT NOT NULL,
          co_occurrence_bills INTEGER NOT NULL DEFAULT 0,
          support_pct REAL NOT NULL DEFAULT 0,
          confidence_pct REAL NOT NULL DEFAULT 0,
          lift REAL NOT NULL DEFAULT 0,
          merchandising_tip TEXT NOT NULL DEFAULT '',
          FOREIGN KEY (dataset_id) REFERENCES datasets(dataset_id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS purchase_orders (
          po_id TEXT PRIMARY KEY,
          supplier_name TEXT NOT NULL,
          scheduled_date TEXT NOT NULL,
          status TEXT NOT NULL CHECK(status IN ('pending', 'ordered', 'received')),
          total_cost_inr REAL NOT NULL DEFAULT 0,
          items_json TEXT NOT NULL DEFAULT '[]',
          created_at_iso TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS stock_adjustments (
          id TEXT PRIMARY KEY,
          product_id TEXT NOT NULL,
          product_name TEXT NOT NULL,
          qty_added REAL NOT NULL,
          purchase_cost_inr REAL NOT NULL DEFAULT 0,
          supplier_name TEXT NOT NULL DEFAULT '',
          expiry_date TEXT,
          added_at_iso TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS decisions (
          decision_id TEXT PRIMARY KEY,
          action_id TEXT NOT NULL,
          title TEXT NOT NULL,
          decision TEXT NOT NULL,
          status TEXT NOT NULL,
          note TEXT,
          expected_impact_inr REAL,
          recorded_at_iso TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS conversations (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          dataset_id TEXT NOT NULL,
          context_json TEXT NOT NULL DEFAULT '{}',
          created_at_iso TEXT NOT NULL,
          updated_at_iso TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS conversation_messages (
          id TEXT PRIMARY KEY,
          conversation_id TEXT NOT NULL,
          role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
          payload_json TEXT NOT NULL,
          created_at_iso TEXT NOT NULL,
          FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_conv_msg_cid ON conversation_messages(conversation_id, created_at_iso);

        CREATE TABLE IF NOT EXISTS app_settings (
          key TEXT PRIMARY KEY,
          value_json TEXT NOT NULL,
          updated_at_iso TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS analysis_metadata (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          dataset_id TEXT NOT NULL,
          analysis_type TEXT NOT NULL,
          summary TEXT NOT NULL,
          metrics_json TEXT NOT NULL DEFAULT '{}',
          created_at_iso TEXT NOT NULL,
          FOREIGN KEY (dataset_id) REFERENCES datasets(dataset_id) ON DELETE CASCADE
        );
      `,
    },
    {
      version: 2,
      name: 'add_product_daily_sales_and_batch_actions',
      sql: `
        CREATE TABLE IF NOT EXISTS product_daily_sales (
          dataset_id TEXT NOT NULL,
          product_id TEXT NOT NULL,
          date TEXT NOT NULL,
          units_sold REAL NOT NULL DEFAULT 0,
          revenue_inr REAL NOT NULL DEFAULT 0,
          cost_inr REAL NOT NULL DEFAULT 0,
          PRIMARY KEY (dataset_id, product_id, date),
          FOREIGN KEY (dataset_id) REFERENCES datasets(dataset_id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_pds_ds_prod ON product_daily_sales(dataset_id, product_id, date);
        CREATE INDEX IF NOT EXISTS idx_pds_ds_date ON product_daily_sales(dataset_id, date);
      `,
    },
  ];

  const insertMig = db.prepare(
    'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
  );
  for (const m of migrations) {
    if (applied.has(m.version)) continue;
    withTransaction(db, () => {
      db.exec(m.sql);
      insertMig.run(m.version, m.name, new Date().toISOString());
    });
  }
}

function seedProductDailySalesIfEmpty(db) {
  const existing = db
    .prepare('SELECT COUNT(*) AS c FROM product_daily_sales WHERE dataset_id = ?')
    .get(DEMO_DATASET_ID).c;
  if (existing > 0) return;

  const ledger = db
    .prepare('SELECT date, weekday, net_sales_inr FROM daily_ledger WHERE dataset_id = ? ORDER BY date ASC')
    .all(DEMO_DATASET_ID);
  const products = db
    .prepare('SELECT product_id, avg_daily_demand, purchase_cost_inr, selling_price_inr, days_since_last_sale FROM products WHERE dataset_id = ? ORDER BY product_id ASC')
    .all(DEMO_DATASET_ID);
  if (!ledger.length || !products.length) return;

  const avgStoreSales = ledger.reduce((s, d) => s + d.net_sales_inr, 0) / ledger.length || 1;
  const totalDays = ledger.length;

  // Deterministic pseudo-variation (hash of string, zero Math.random()) so forecasts stay 100% reproducible
  const hashWave = (str) => {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return ((h >>> 0) % 1000) / 1000; // 0..1
  };

  withTransaction(db, () => {
    const ins = db.prepare(`
      INSERT OR REPLACE INTO product_daily_sales
        (dataset_id, product_id, date, units_sold, revenue_inr, cost_inr)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    for (const p of products) {
      const baseDemand = Number(p.avg_daily_demand || 0);
      const idleDays = Number(p.days_since_last_sale || 0);
      const sell = Number(p.selling_price_inr || 0);
      const cost = Number(p.purchase_cost_inr || 0);

      for (let i = 0; i < totalDays; i++) {
        const d = ledger[i];
        const daysFromEnd = totalDays - 1 - i;
        // Respect dead/slow stock idle window honestly
        if (idleDays > 0 && daysFromEnd < idleDays) {
          ins.run(DEMO_DATASET_ID, p.product_id, d.date, 0, 0, 0);
          continue;
        }
        const dayIndexFactor = d.net_sales_inr / avgStoreSales;
        // Deterministic ±12% product-level day variation
        const wave = 0.88 + hashWave(`${p.product_id}:${d.date}`) * 0.24;
        const rawUnits = baseDemand * dayIndexFactor * wave;
        const units = baseDemand >= 3 ? Math.max(0, Math.round(rawUnits)) : Math.max(0, Number(rawUnits.toFixed(1)));
        const rev = Math.round(units * sell);
        const cogs = Math.round(units * cost);
        ins.run(DEMO_DATASET_ID, p.product_id, d.date, units, rev, cogs);
      }
    }
  });
}

function loadJson(filename) {
  return JSON.parse(fs.readFileSync(path.join(MOCK_DATA_DIR, filename), 'utf8'));
}

function ensureSeeded(db) {
  const annual = loadJson('annual-analytics-365d.json');
  const ledgerRows = annual.daily_ledger_1095d || annual.daily_ledger_730d || annual.daily_ledger_365d || [];
  const existing = db.prepare('SELECT dataset_id FROM datasets WHERE dataset_id = ?').get(DEMO_DATASET_ID);
  if (existing) {
    const curLedgerCount = db
      .prepare('SELECT COUNT(*) AS c FROM daily_ledger WHERE dataset_id = ?')
      .get(DEMO_DATASET_ID).c;
    if (ledgerRows.length > curLedgerCount) {
      withTransaction(db, () => {
        db.prepare('DELETE FROM daily_ledger WHERE dataset_id = ?').run(DEMO_DATASET_ID);
        db.prepare('DELETE FROM product_daily_sales WHERE dataset_id = ?').run(DEMO_DATASET_ID);
        const insLedger = db.prepare(`
          INSERT OR REPLACE INTO daily_ledger
            (dataset_id, date, label, weekday, net_sales_inr, cogs_inr, gross_profit_inr, discount_inr, returns_inr, bills_count)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const r of ledgerRows) {
          insLedger.run(
            DEMO_DATASET_ID, r.date, r.label, r.weekday,
            r.net_sales_inr, r.cogs_inr, r.gross_profit_inr,
            r.discount_inr || 0, r.returns_inr || 0, r.bills_count
          );
        }
        db.prepare(`
          UPDATE datasets
          SET name = ?, filename = ?, row_count = ?, raw_row_count = ?, date_start = ?, date_end = ?
          WHERE dataset_id = ?
        `).run(
          'App Database — Malabar Fresh Mart (3Y · 1,095D)',
          'bizlytics.db (1,095d 3-year reconciled ledger + 90 SKUs)',
          ledgerRows.length,
          ledgerRows.length,
          ledgerRows[0]?.date || null,
          ledgerRows[ledgerRows.length - 1]?.date || null,
          DEMO_DATASET_ID
        );
      });
    }
    seedProductDailySalesIfEmpty(db);
    return;
  }

  const inv = loadJson('inventory-overview.json');
  const profit = loadJson('profit-intelligence.json');
  const customers = loadJson('customers-intelligence.json');
  const me = loadJson('me.json');
  const nowIso = new Date().toISOString();

  const profitLookup = new Map();
  for (const p of profit.top_profit_products || []) profitLookup.set(p.product_id, p);
  for (const p of profit.declining_margin_products || []) profitLookup.set(p.product_id, p);

  withTransaction(db, () => {
    db.prepare(`
      INSERT OR REPLACE INTO supermarkets
        (store_id, store_name, location, state, store_size, currency, sku_count, categories_json, active_dataset_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      DEMO_STORE_ID,
      me.supermarket.store_name,
      me.supermarket.location,
      me.supermarket.state,
      me.supermarket.store_size,
      me.supermarket.currency,
      inv.items.length,
      JSON.stringify(me.supermarket.categories || []),
      DEMO_DATASET_ID
    );

    const dateStart = ledgerRows[0]?.date || null;
    const dateEnd = ledgerRows[ledgerRows.length - 1]?.date || null;

    db.prepare(`
      INSERT INTO datasets
        (dataset_id, name, filename, source_kind, format, is_synthetic_demo, row_count, raw_row_count,
         excluded_row_count, product_count, quality_score, quality_status, date_start, date_end,
         headers_json, mapping_json, cleaning_json, intelligence_json, has_metric_json, uploaded_at_iso)
      VALUES (?, ?, ?, 'database', 'database', 1, ?, ?, 0, ?, 92, 'good', ?, ?, ?, ?, '{}', ?, ?, ?)
    `).run(
      DEMO_DATASET_ID,
      'App Database — Malabar Fresh Mart (3Y · 1,095D)',
      'bizlytics.db (1,095d 3-year reconciled ledger + 90 SKUs)',
      ledgerRows.length,
      ledgerRows.length,
      inv.items.length,
      dateStart,
      dateEnd,
      JSON.stringify(['date', 'weekday', 'revenue', 'cost', 'profit', 'discount', 'returns', 'orders']),
      JSON.stringify({ date: 'date', revenue: 'revenue', cost: 'cost', profit: 'profit', discount: 'discount', returns: 'returns', order_id: 'orders' }),
      JSON.stringify({
        summary: `Reconciled 1,095-day (3-Year) SQLite database (${dateStart} to ${dateEnd}) across ${inv.items.length} products and ${ledgerRows.length} daily ledger entries. Synthetic demonstration dataset.`,
        qualityScore: 92,
        qualityStatus: 'good',
      }),
      JSON.stringify({ date: true, revenue: true, profit: true, cost: true, quantity: true, orders: true, product: true, category: true, discount: true, returns: true, stock: true, expiry: true, customer: true }),
      nowIso
    );

    const insLedger = db.prepare(`
      INSERT OR REPLACE INTO daily_ledger
        (dataset_id, date, label, weekday, net_sales_inr, cogs_inr, gross_profit_inr, discount_inr, returns_inr, bills_count)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const r of ledgerRows) {
      insLedger.run(
        DEMO_DATASET_ID, r.date, r.label, r.weekday,
        r.net_sales_inr, r.cogs_inr, r.gross_profit_inr,
        r.discount_inr || 0, r.returns_inr || 0, r.bills_count
      );
    }

    const insProd = db.prepare(`
      INSERT OR REPLACE INTO products
        (dataset_id, product_id, sku, name, category, unit, current_stock, minimum_stock, stock_in_transit,
         avg_daily_demand, supplier_name, supplier_lead_time_days, safety_stock, purchase_cost_inr, selling_price_inr,
         expiry_tracking, nearest_expiry_date, days_since_last_sale, margin_shift,
         units_sold_30d, net_sales_30d, cogs_30d, gross_profit_30d, discount_given_30d, return_loss_30d)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const item of inv.items) {
      const pm = profitLookup.get(item.product_id);
      const units = Number(((item.avg_daily_demand || 0) * 30).toFixed(1));
      const rev = pm ? pm.net_sales_inr : Math.round(units * item.selling_price_inr);
      const cogs = pm ? pm.cogs_inr : Math.round(units * item.purchase_cost_inr);
      const gp = pm ? pm.gross_profit_inr : rev - cogs;
      insProd.run(
        DEMO_DATASET_ID, item.product_id, item.sku || '', item.name, item.category, item.unit,
        item.current_stock || 0, item.minimum_stock || 0, item.stock_in_transit || 0,
        item.avg_daily_demand || 0, item.supplier_name || 'Local Supplier',
        item.supplier_lead_time_days || 2, item.safety_stock || 0,
        item.purchase_cost_inr || 0, item.selling_price_inr || 0,
        item.expiry_tracking ? 1 : 0, item.nearest_expiry_date || null,
        item.days_since_last_sale || 0, pm ? pm.margin_change_pct || 0 : 0,
        units, rev, cogs, gp, pm ? pm.discount_given_inr || 0 : 0, pm ? pm.return_loss_inr || 0 : 0
      );
    }

    const insBatch = db.prepare(`
      INSERT INTO batches
        (dataset_id, batch_id, batch_no, product_id, product_name, category, quantity, unit, expiry_date, days_to_expiry, stock_value_inr, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const b of inv.expiring_batches || []) {
      insBatch.run(
        DEMO_DATASET_ID, b.batch_id, b.batch_no, b.product_id, b.product_name, b.category,
        b.quantity, b.unit, b.expiry_date, b.days_to_expiry, b.stock_value_inr, b.status
      );
    }

    const insCust = db.prepare(`
      INSERT OR REPLACE INTO customers
        (dataset_id, customer_id, name, phone_e164, segment, visits_90d, total_spend_inr, avg_bill_inr, days_since_last_visit, favorite_category)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const c of customers.high_value_customers || []) {
      insCust.run(
        DEMO_DATASET_ID, c.customer_id, c.name, c.phone_e164 || '', c.segment,
        c.visits_90d, c.total_spend_inr, c.avg_bill_inr, c.days_since_last_visit, c.favorite_category
      );
    }

    const insBasket = db.prepare(`
      INSERT INTO basket_pairs
        (dataset_id, pair_id, item_a, item_b, co_occurrence_bills, support_pct, confidence_pct, lift, merchandising_tip)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const p of customers.basket_associations || []) {
      insBasket.run(
        DEMO_DATASET_ID, p.pair_id, p.item_a, p.item_b, p.co_occurrence_bills,
        p.support_pct, p.confidence_pct, p.lift, p.merchandising_tip || ''
      );
    }

    // Seed initial default settings
    db.prepare(`
      INSERT OR REPLACE INTO app_settings (key, value_json, updated_at_iso) VALUES (?, ?, ?)
    `).run('monthly_sales_target_inr', JSON.stringify(5000000), nowIso);

    db.prepare(`
      INSERT OR REPLACE INTO app_settings (key, value_json, updated_at_iso) VALUES (?, ?, ?)
    `).run('theme', JSON.stringify('light'), nowIso);

    db.prepare(`
      INSERT OR REPLACE INTO purchase_orders (po_id, supplier_name, scheduled_date, status, total_cost_inr, items_json, created_at_iso)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      'PO-2026-104', 'Palakkad Agro Mills', '2026-12-30', 'ordered', 62415,
      JSON.stringify([{ product_id: 'PRD-001', name: 'Palakkad Matta Rice (5 kg)', unit: 'packet', qty: 219, unit_cost_inr: 285 }]),
      '2026-12-28T17:15:00+05:30'
    );
  });

  seedProductDailySalesIfEmpty(db);
}

export function getDbStatus(db) {
  const tables = [
    'datasets', 'daily_ledger', 'products', 'product_daily_sales', 'sales_transactions', 'batches',
    'customers', 'basket_pairs', 'purchase_orders', 'stock_adjustments',
    'decisions', 'conversations', 'conversation_messages', 'app_settings', 'analysis_metadata',
  ];
  const counts = {};
  for (const t of tables) {
    counts[t] = db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c;
  }
  const mig = db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get();
  let sizeBytes = 0;
  try {
    sizeBytes = fs.statSync(DB_PATH).size;
  } catch {
    sizeBytes = 0;
  }
  return {
    engine: 'SQLite (node:sqlite WAL)',
    dbPath: DB_PATH,
    schemaVersion: mig?.v || 0,
    sizeBytes,
    tables: counts,
  };
}

export async function createBackupBuffer(db) {
  const tmpPath = path.join(BACKEND_DIR, `.backup-${Date.now()}.db`);
  try {
    await backup(db, tmpPath);
    return fs.readFileSync(tmpPath);
  } finally {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore
    }
  }
}

export function restoreFromBuffer(buffer) {
  // Verify SQLite magic header ("SQLite format 3\0") before touching DB file!
  if (!buffer || buffer.length < 100) {
    throw new Error('Backup file is too small or empty.');
  }
  const header = buffer.subarray(0, 16).toString('utf8');
  if (!header.startsWith('SQLite format 3\0')) {
    throw new Error('Invalid backup file: not a valid SQLite 3 database.');
  }
  const tmpPath = path.join(BACKEND_DIR, `.restore-${Date.now()}.db`);
  fs.writeFileSync(tmpPath, buffer);
  // Sanity-check integrity with a temporary read connection
  const probe = new DatabaseSync(tmpPath);
  try {
    const check = probe.prepare('PRAGMA integrity_check').get();
    if (check?.integrity_check !== 'ok') {
      throw new Error('SQLite backup failed integrity check.');
    }
    const tables = probe
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all()
      .map((r) => r.name);
    if (!tables.includes('datasets')) {
      throw new Error('Backup database does not contain Bizlytics schema tables.');
    }
  } finally {
    probe.close();
  }

  closeDb();
  fs.copyFileSync(tmpPath, DB_PATH);
  try {
    fs.unlinkSync(tmpPath);
    // Clean stale WAL/SHM files so SQLite reads fresh restored DB
    for (const ext of ['-wal', '-shm']) {
      if (fs.existsSync(DB_PATH + ext)) fs.unlinkSync(DB_PATH + ext);
    }
  } catch {
    // ignore
  }
  return getDb();
}
