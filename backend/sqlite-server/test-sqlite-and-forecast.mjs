import assert from 'node:assert/strict';
import fs from 'node:fs';
import { closeDb, createBackupBuffer, DB_PATH, getDb, getDbStatus, restoreFromBuffer } from './db.mjs';

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`PASS  ${name}`);
}

await test('SQLite DB initializes, runs migrations v2, seeds 1,095 days (3Y), 90 SKUs & 98,550 product daily rows', () => {
  const db = getDb();
  const status = getDbStatus(db);
  assert.equal(status.schemaVersion, 2);
  assert.equal(status.tables.daily_ledger, 1095);
  assert.equal(status.tables.products, 90);
  assert.equal(status.tables.product_daily_sales, 90 * 1095);
  assert.ok(fs.existsSync(DB_PATH), 'SQLite file must exist on disk');
});

await test('SQLite persists uploaded records across close & reopen', () => {
  const db = getDb();
  const testId = 'ds_test_persist';
  db.prepare(`
    INSERT OR REPLACE INTO datasets
      (dataset_id, name, filename, source_kind, format, row_count, uploaded_at_iso)
    VALUES (?, 'Persist Test', 'persist.csv', 'uploaded', 'csv', 2, ?)
  `).run(testId, new Date().toISOString());
  db.prepare(`
    INSERT INTO sales_transactions (dataset_id, row_index, date, product, revenue, cost, profit)
    VALUES (?, 0, '2026-12-01', 'Test Coffee', 500, 300, 200)
  `).run(testId);

  closeDb();
  const db2 = getDb();
  const found = db2.prepare('SELECT * FROM sales_transactions WHERE dataset_id = ?').get(testId);
  assert.ok(found, 'Record must survive DB restart');
  assert.equal(found.product, 'Test Coffee');
  assert.equal(found.revenue, 500);

  // Clean up test row (cascade removes transactions!)
  db2.prepare('DELETE FROM datasets WHERE dataset_id = ?').run(testId);
  const after = db2.prepare('SELECT COUNT(*) AS c FROM sales_transactions WHERE dataset_id = ?').get(testId).c;
  assert.equal(after, 0, 'Foreign key ON DELETE CASCADE must remove child rows');
});

await test('SQLite parameterized queries safely prevent SQL injection', () => {
  const db = getDb();
  const malicious = "' OR '1'='1";
  const rows = db.prepare('SELECT * FROM products WHERE name = ?').all(malicious);
  assert.equal(rows.length, 0);
});

await test('SQLite backup & integrity-checked restore work cleanly', async () => {
  const db = getDb();
  const buf = await createBackupBuffer(db);
  assert.ok(buf.length > 10000);
  assert.equal(buf.subarray(0, 16).toString('utf8'), 'SQLite format 3\0');

  assert.throws(() => restoreFromBuffer(Buffer.from('not a sqlite file'.repeat(10))), /not a valid sqlite/i);
  const restored = restoreFromBuffer(buf);
  assert.equal(getDbStatus(restored).tables.daily_ledger, 1095);
});

console.log(`\nSQLite test groups passed: ${passed}`);
closeDb();
