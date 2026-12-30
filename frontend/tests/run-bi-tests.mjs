import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as XLSX from 'xlsx';

import {
  buildStoredDatasetFromParsed,
  detectRowIssues,
  parseDelimitedText,
  parseExcelBuffer,
  parseJsonText,
  parseTxtText,
  parseXmlText,
  suggestFieldMapping,
} from '../src/services/fileParser.ts';
import {
  executeAnalyticalQuery,
  parseNaturalLanguageQuery,
  runAdvisorAudit,
} from '../src/services/biQueryEngine.ts';
import {
  buildHistogramBins,
  chartDataToCsv,
  detectRequestedChartType,
  validateChartSpec,
} from '../src/services/chartEngine.ts';
import { callRealAiModel } from '../src/services/aiEngine.ts';
import { getApplicationDatabaseDataset } from '../src/services/datasetStore.ts';
import { generateDemandForecast } from '../src/services/forecastEngine.ts';
import { profileColumns } from '../src/services/datasetIntelligence.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixture = (name) => fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS  ${name}`);
  } catch (err) {
    console.error(`FAIL  ${name}`);
    console.error('      ', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  }
}

const DEFAULT_CLEAN = {
  removeDuplicates: true,
  excludeInvalidRows: true,
  trimWhitespace: true,
  fillMissingNumericsWithZero: false,
};

function makeDatasetFromParsed(filename, format, parsed, cleaning = DEFAULT_CLEAN) {
  const mapping = suggestFieldMapping(parsed.headers);
  const { duplicateIndices, invalidIndices } = detectRowIssues(parsed.headers, parsed.rows, mapping);
  return buildStoredDatasetFromParsed(
    {
      filename,
      format,
      fileSizeBytes: 1000,
      headers: parsed.headers,
      rows: parsed.rows,
      suggestedMapping: mapping,
      columnProfiles: profileColumns(parsed.headers, parsed.rows),
      duplicateIndices,
      invalidIndices,
      warnings: parsed.warnings || [],
    },
    mapping,
    cleaning,
    filename
  );
}

// 1) JSON Upload + Math Accuracy + Product Analysis + Follow-Up Context
await test('JSON parsing, product ranking, revenue/profit math & anomaly detection', async () => {
  const parsed = parseJsonText(fixture('sales_2026.json'));
  assert.equal(parsed.rows.length, 19);
  const ds = makeDatasetFromParsed('sales_2026.json', 'json', parsed);

  assert.equal(ds.hasMetric.revenue, true);
  assert.equal(ds.hasMetric.profit, true);
  assert.equal(ds.hasMetric.customer, true);

  // Arabica Coffee: 4+6+5+10+3+2+8+12+30 = 80 units * 250 = ₹20,000 rev; cost = 80*140 = ₹11,200; profit = ₹8,800
  const plan1 = parseNaturalLanguageQuery('Which product generates the highest revenue?', ds);
  const res1 = executeAnalyticalQuery(plan1, ds);
  assert.equal(res1.success, true);
  assert.equal(res1.facts[0].value, 'Arabica Coffee');
  assert.equal(res1.facts[1].rawValue, 20000);

  // Follow-up: "Compare it with the second-highest product"
  const ctx = {
    datasetId: ds.id,
    lastPlan: res1.resolvedPlan,
    lastProducts: res1.resolvedPlan.products,
    lastMetric: 'revenue',
  };
  const planFollow = parseNaturalLanguageQuery('Compare it with the second-highest product', ds, ctx);
  assert.equal(planFollow.operation, 'product_compare');
  const resFollow = executeAnalyticalQuery(planFollow, ds);
  assert.equal(resFollow.success, true);
  assert.equal(resFollow.facts[0].rawValue, 20000); // Arabica Coffee
  assert.equal(resFollow.facts[1].rawValue, 2400); // Matcha Tea: 4 * 600 = 2400
  assert.ok(resFollow.chart, 'Expected comparison chart');

  // Verify anomaly detection catches 2026-12-16 spike (₹7,500)
  assert.ok(ds.intelligence.anomalies.some((a) => a.date === '2026-12-16'), 'Expected spike anomaly on 2026-12-16');

  // High-margin, low-sales detection should surface Matcha Tea (66.7% margin!)
  const gemPlan = parseNaturalLanguageQuery('Identify products with low sales but high profit margins', ds);
  const gemRes = executeAnalyticalQuery(gemPlan, ds);
  assert.equal(gemRes.success, true);
  assert.ok(gemRes.summaryText.includes('Matcha Tea') || JSON.stringify(gemRes.table).includes('Matcha Tea'));

  // Verify order co-occurrence bundling recommendation finds Arabica Coffee + Butter Croissant (ORD-001 & ORD-007)
  const recs = runAdvisorAudit(ds);
  assert.ok(recs.length >= 3, 'Expected >=3 real-data advisor recommendations');
  assert.ok(recs.some((r) => r.area === 'Bundling' && r.observedEvidence.includes('Arabica Coffee') && r.observedEvidence.includes('Butter Croissant')));
});

// 2) Sales comparison + Follow-up "What about the previous week?"
await test('Sales comparisons (exact dates, Monday vs Tuesday, follow-up previous week, 7D vs prev 7D)', async () => {
  const ds = makeDatasetFromParsed('sales_2026.json', 'json', parseJsonText(fixture('sales_2026.json')));

  const cmpDates = parseNaturalLanguageQuery('Compare sales between 2026-12-01 and 2026-12-02', ds);
  const cmpRes = executeAnalyticalQuery(cmpDates, ds);
  assert.equal(cmpRes.success, true);
  // Dec 1: 4*250 + 2*120 = 1240; Dec 2: 6*250 + 1*600 = 2100
  assert.equal(cmpRes.facts[0].rawValue, 1240);
  assert.equal(cmpRes.facts[1].rawValue, 2100);
  assert.equal(cmpRes.facts[2].rawValue, 860);

  const wdPlan = parseNaturalLanguageQuery('Compare sales between Monday and Tuesday', ds);
  const wdRes = executeAnalyticalQuery(wdPlan, ds);
  assert.equal(wdRes.success, true);
  assert.ok(wdRes.resolvedPlan.weekdays?.length === 2);

  // Follow-up shifts 7 days back without losing weekday context
  const prevPlan = parseNaturalLanguageQuery('What about the previous week?', ds, {
    datasetId: ds.id,
    lastPlan: wdRes.resolvedPlan,
    lastWeekdays: wdRes.resolvedPlan.weekdays,
    lastDateRange: wdRes.resolvedPlan.primaryRange,
    lastComparisonRange: wdRes.resolvedPlan.comparisonRange,
  });
  assert.equal(prevPlan.shiftPreviousWeek, true);
  const prevRes = executeAnalyticalQuery(prevPlan, ds);
  assert.equal(prevRes.success, true);
  assert.notEqual(prevRes.dataPeriod, wdRes.dataPeriod);
});

// 3) CSV Parsing + Quoted Commas + Duplicate & Invalid Row Detection
await test('CSV RFC-4180 parsing, duplicate & negative detection, cleaning', async () => {
  const parsed = parseDelimitedText(fixture('sales_2026.csv'));
  assert.equal(parsed.rows.length, 5);
  assert.equal(parsed.rows[0].product, 'Matta Rice, 5kg'); // quoted comma preserved!

  const mapping = suggestFieldMapping(parsed.headers);
  const issues = detectRowIssues(parsed.headers, parsed.rows, mapping);
  assert.equal(issues.duplicateIndices.length, 1, 'Expected 1 duplicate row');
  assert.equal(issues.invalidIndices.length, 1, 'Expected 1 invalid negative-quantity row');

  const dsClean = makeDatasetFromParsed('sales_2026.csv', 'csv', parsed, DEFAULT_CLEAN);
  assert.equal(dsClean.rowCount, 3);
  assert.equal(dsClean.excludedRowCount, 2);
  assert.equal(dsClean.hasMetric.profit, true);
});

// 4) TSV, XML, TXT & Real Excel (.xlsx) Parsing
await test('TSV, XML, TXT, and real Excel (.xlsx) workbook parsing', async () => {
  const tsv = parseDelimitedText(fixture('sales_2026.tsv'), '\t');
  assert.equal(tsv.rows.length, 3);
  assert.equal(tsv.rows[0].product, 'Milma Milk');

  const xml = parseXmlText(fixture('sales_2026.xml'));
  assert.equal(xml.rows.length, 2);
  assert.equal(xml.rows[0].product, 'Cashew Pack');

  const txt = parseTxtText('Product  Qty  Revenue\nApples  10  500\nMangoes  5  600');
  assert.equal(txt.rows.length, 2);
  assert.equal(txt.headers[0], 'Product');

  // Generate a real .xlsx binary workbook in memory with SheetJS and parse it back!
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet([
    { date: '2026-12-01', product: 'Idli Batter', category: 'Fresh', quantity: 10, revenue: 700, cost: 400 },
    { date: '2026-12-02', product: 'Filter Coffee', category: 'Beverages', quantity: 5, revenue: 1250, cost: 750 },
  ]);
  XLSX.utils.book_append_sheet(wb, ws, 'Sales');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  const xlParsed = await parseExcelBuffer(buf);
  assert.equal(xlParsed.selectedSheet, 'Sales');
  assert.equal(xlParsed.rows.length, 2);
  assert.equal(xlParsed.rows[1].product, 'Filter Coffee');
});

// 5) Invalid files return clean helpful error messages
await test('Invalid/empty JSON, CSV, XML throw descriptive errors', async () => {
  assert.throws(() => parseJsonText(''), /empty/i);
  assert.throws(() => parseJsonText('{not json'), /invalid json/i);
  assert.throws(() => parseDelimitedText('only_header_no_rows'), /at least one data row/i);
  assert.throws(() => parseXmlText(''), /empty/i);
});

// 6) Dynamic Chart Engine (all 12 types detected & validated + CSV export)
await test('Dynamic chart detection, validation, histogram binning & CSV export', async () => {
  assert.equal(detectRequestedChartType('show a heatmap'), 'heatmap');
  assert.equal(detectRequestedChartType('plot a scatter chart'), 'scatter');
  assert.equal(detectRequestedChartType('make a donut chart'), 'donut');
  assert.equal(detectRequestedChartType('histogram distribution'), 'histogram');
  assert.equal(detectRequestedChartType('stacked bar chart'), 'stacked_bar');
  assert.equal(detectRequestedChartType('grouped bar chart'), 'grouped_bar');

  const bins = buildHistogramBins([10, 20, 25, 30, 50, 90, 100], 4);
  assert.equal(bins.reduce((s, b) => s + b.count, 0), 7);

  const spec = validateChartSpec({
    chart_type: 'bar',
    title: 'Test Chart',
    subtitle: 'Sub',
    unit: 'INR',
    data: [{ name: 'A', revenue: 100 }, { name: 'B', revenue: 200 }],
  });
  assert.ok(spec);
  assert.ok(chartDataToCsv(spec).includes('name,revenue'));
  assert.equal(validateChartSpec({ bad: true }), null);
});

// 7) Honest AI Unavailability (NO fake AI response when unconfigured!)
await test('Unconfigured AI returns honest unavailable error (never fakes AI answer)', async () => {
  const res = await callRealAiModel({
    system: 'test',
    messages: [{ role: 'user', content: 'hello' }],
  });
  assert.equal(res.ok, false);
  assert.equal(res.unavailable, true);
  assert.match(res.message, /no ai model/i);
});

// 8) Application Database (3-Year / 1,095D Malabar Fresh Mart) end-to-end BI query verification
await test('Application Database supports all analytical queries & advisor audit', async () => {
  const ds = getApplicationDatabaseDataset();
  assert.ok(ds.dailySeries.length >= 365, `Expected >=365 days, got ${ds.dailySeries.length}`);
  assert.equal(ds.productCatalog.length, 90);
  const queries = [
    'Compare sales between yesterday and today',
    'Compare sales from the last 7 days with the previous 7 days',
    "Compare this month's sales with last month's sales",
    'Which day had the highest revenue?',
    'What is the average daily revenue?',
    'What is the total profit this month?',
    'Create a graph showing weekday versus weekend sales',
    'Show a heatmap of sales',
    'Show a histogram distribution of revenue',
    'Plot a scatter chart of revenue vs margin',
    'Identify products with low sales but high profit margins',
    'Which product generates the highest revenue?',
    'Identify unusual changes in sales',
    'Show monthly revenue for the entire year',
    'Display the percentage contribution of each category to total revenue',
    'Analyse customer purchasing patterns',
  ];
  for (const q of queries) {
    const plan = parseNaturalLanguageQuery(q, ds);
    const res = executeAnalyticalQuery(plan, ds);
    assert.equal(res.success, true, `Query failed: ${q} (${res.summaryText})`);
    assert.ok(res.dataPeriod.length > 0, `Missing data period for: ${q}`);
    assert.ok(res.dataSource.length > 0, `Missing data source for: ${q}`);
  }
  const recs = runAdvisorAudit(ds);
  assert.ok(recs.length >= 4, `Expected >=4 advisor recs, got ${recs.length}`);
  assert.ok(recs.every((r) => r.observedEvidence && r.reasoning && r.dataPeriod && r.dataSource));
});

// 9) Real Statistical Demand Forecasting Engine (Holt-Winters, Holt, WMA, backtesting, insufficient data)
await test('Demand forecasting engine selects models, backtests out-of-sample, refuses <14d', async () => {
  // < 14 days MUST honestly refuse
  const shortRes = generateDemandForecast([
    { date: '2026-12-01', value: 100 },
    { date: '2026-12-02', value: 120 },
  ], 7);
  assert.equal(shortRes.sufficientData, false);
  assert.equal(shortRes.statusMessage, 'Insufficient historical data to generate a reliable forecast.');
  assert.equal(shortRes.accuracy.evaluated, false);

  // 365-day real Application Database -> Holt-Winters triple exponential smoothing + blind holdout backtest
  const ds = getApplicationDatabaseDataset();
  const pts = ds.dailySeries.map((d) => ({ date: d.date, value: d.revenue }));
  const hw = generateDemandForecast(pts, 30);
  assert.equal(hw.sufficientData, true);
  assert.match(hw.modelName, /Holt-Winters/i);
  assert.equal(hw.accuracy.evaluated, true);
  assert.ok(hw.accuracy.mae > 0 && hw.accuracy.rmse > 0);
  assert.ok(hw.accuracy.wapePct >= 0 && hw.accuracy.wapePct < 50, `Unexpected WAPE: ${hw.accuracy.wapePct}`);
  assert.equal(hw.confidenceJustified, true);
  assert.equal(hw.series.filter((s) => s.actual === null).length, 30);

  // Deterministic check (zero randomness!)
  const hw2 = generateDemandForecast(pts, 30);
  assert.equal(hw.totalPredicted, hw2.totalPredicted);

  // 90-day horizon check
  const hw90 = generateDemandForecast(pts, 90);
  assert.equal(hw90.series.filter((s) => s.actual === null).length, 90);

  // 20-day history -> WMA
  const wma = generateDemandForecast(pts.slice(-20), 7);
  assert.equal(wma.sufficientData, true);
  assert.match(wma.modelName, /Weighted Moving Average/i);
});

// 10) Year-over-Year (2025 vs 2026, "b/w" shorthand) & Guaranteed Chart Generation
await test('Year comparisons (b/w 2025 and 2026 sales & stock) and guaranteed chart generation', async () => {
  const ds = getApplicationDatabaseDataset();

  // Sales b/w 2025 and 2026
  const pSales = parseNaturalLanguageQuery('check the sale b/w 2025 and 2026', ds);
  assert.deepEqual(pSales.years, [2025, 2026]);
  const rSales = executeAnalyticalQuery(pSales, ds);
  assert.equal(rSales.success, true);
  assert.equal(rSales.facts[0].rawValue, ds.yoySummary.previousSalesInr);
  assert.equal(rSales.facts[1].rawValue, ds.yoySummary.currentSalesInr);
  assert.ok(validateChartSpec(rSales.chart), 'Expected valid 2025 vs 2026 sales chart');
  assert.equal(rSales.chart.data.length, 12);

  // Stock b/w 2025 and 2026 (honest note + YoY sales chart + live current stock secondary chart)
  const pStock = parseNaturalLanguageQuery('check b/w the stock b/w 2025 and 2026', ds);
  assert.equal(pStock.yearStockQuery, true);
  const rStock = executeAnalyticalQuery(pStock, ds);
  assert.equal(rStock.success, true);
  assert.ok(validateChartSpec(rStock.chart), 'Expected valid primary chart for stock YoY query');
  assert.ok(rStock.secondaryCharts && validateChartSpec(rStock.secondaryCharts[0]), 'Expected valid live current stock secondary chart');
  assert.match(rStock.summaryText, /historical 2025 stock snapshots are not recorded/i);

  // Generic chart asks MUST ALWAYS return a valid chart
  for (const prompt of ['make a graph', 'create a chart', 'make a bar graph of sales', 'plot a graph', 'show me a graph']) {
    const plan = parseNaturalLanguageQuery(prompt, ds);
    const res = executeAnalyticalQuery(plan, ds);
    assert.equal(res.success, true, `Failed for prompt: ${prompt}`);
    assert.ok(validateChartSpec(res.chart), `Expected valid chart for prompt: ${prompt}`);
  }

  // Chart follow-up without explicit type reuses previous plan and attaches chart
  const ctx = {
    datasetId: ds.id,
    lastPlan: { operation: 'dataset_overview', metric: 'revenue', wantsChart: false },
    lastMetric: 'revenue',
  };
  const fuPlan = parseNaturalLanguageQuery('make a graph of that', ds, ctx);
  assert.equal(fuPlan.wantsChart, true);
  const fuRes = executeAnalyticalQuery(fuPlan, ds);
  assert.ok(validateChartSpec(fuRes.chart), 'Expected valid chart on follow-up "make a graph of that"');

  // Weekday vs weekend uses dual-axis comparison (ComposedChart)
  const wkPlan = parseNaturalLanguageQuery('Create a graph showing weekday versus weekend sales', ds);
  const wkRes = executeAnalyticalQuery(wkPlan, ds);
  assert.equal(wkRes.chart.chart_type, 'comparison');
  assert.ok(validateChartSpec(wkRes.chart));

  // Uploaded dataset with only 2026 data honestly reports loaded years & still returns a chart
  const upDs = makeDatasetFromParsed('sales_2026.json', 'json', parseJsonText(fixture('sales_2026.json')));
  const upPlan = parseNaturalLanguageQuery('compare sales b/w 2025 and 2026', upDs);
  const upRes = executeAnalyticalQuery(upPlan, upDs);
  assert.match(upRes.summaryText, /IS loaded/i);
  assert.match(upRes.summaryText, /2026/);
  assert.ok(validateChartSpec(upRes.chart), 'Expected chart of available data even when one year is absent');
});

// 11) All 18 Recharts Dynamic Chart Types (including Radar, Radial Bar, Treemap, Funnel, Waterfall, Horizontal Bar)
await test('All 6 newly added chart types (radar, radial_bar, treemap, funnel, waterfall, horizontal_bar) detect & validate', async () => {
  const ds = getApplicationDatabaseDataset();
  const cases = [
    ['Show a radar chart of category revenue', 'radar'],
    ['Create a spider chart of categories', 'radar'],
    ['Make a radial bar chart of sales', 'radial_bar'],
    ['Show a treemap of categories', 'treemap'],
    ['Create a funnel chart of top products', 'funnel'],
    ['Plot a waterfall chart of monthly sales', 'waterfall'],
    ['Show a horizontal bar chart of top 10 products', 'horizontal_bar'],
  ];
  for (const [prompt, expectedType] of cases) {
    assert.equal(detectRequestedChartType(prompt), expectedType, `Detection mismatch for: ${prompt}`);
    const plan = parseNaturalLanguageQuery(prompt, ds);
    assert.equal(plan.requestedChartType, expectedType, `Plan chart type mismatch for: ${prompt}`);
    const res = executeAnalyticalQuery(plan, ds);
    assert.equal(res.success, true, `Execution failed for: ${prompt}`);
    const valid = validateChartSpec(res.chart);
    assert.ok(valid, `Chart spec invalid for: ${prompt}`);
    assert.equal(valid.chart_type, expectedType, `Output chart type mismatch for: ${prompt}`);
  }
});

// 12) Single-weekday queries & graphs ("graph on sales on monday")
await test('Single-weekday queries (e.g. "graph on sales on monday") filter accurately and render charts', async () => {
  const ds = getApplicationDatabaseDataset();

  const monPlan = parseNaturalLanguageQuery('graph on sales on monday', ds);
  assert.equal(monPlan.operation, 'time_series');
  assert.deepEqual(monPlan.weekdays, ['Monday']);
  assert.equal(monPlan.wantsChart, true);

  const monRes = executeAnalyticalQuery(monPlan, ds);
  assert.equal(monRes.success, true);
  assert.ok(monRes.facts[0].rawValue >= 50, `Expected >=50 Mondays in 365D DB, got ${monRes.facts[0].rawValue}`);
  assert.ok(validateChartSpec(monRes.chart), 'Expected valid Monday sales chart');
  assert.match(monRes.chart.title, /Monday/i);
  assert.ok(monRes.secondaryCharts && validateChartSpec(monRes.secondaryCharts[0]), 'Expected Monday vs all-weekdays chart');

  // Explicit chart type + plural weekday
  const sunPlan = parseNaturalLanguageQuery('line chart of sundays sales', ds);
  assert.deepEqual(sunPlan.weekdays, ['Sunday']);
  assert.equal(sunPlan.requestedChartType, 'line');
  const sunRes = executeAnalyticalQuery(sunPlan, ds);
  assert.equal(sunRes.success, true);
  assert.equal(validateChartSpec(sunRes.chart).chart_type, 'line');

  // Safe abbreviation ("on mon")
  const abbrPlan = parseNaturalLanguageQuery('sales graph on mon', ds);
  assert.deepEqual(abbrPlan.weekdays, ['Monday']);

  // "sunscreen" MUST NOT falsely trigger Sunday
  const productPlan = parseNaturalLanguageQuery('sales of sunscreen', ds);
  assert.ok(!productPlan.weekdays || productPlan.weekdays.length === 0, 'sunscreen should not match Sunday');

  // Two weekdays without "compare" keyword still compares both
  const pairPlan = parseNaturalLanguageQuery('graph monday and tuesday sales', ds);
  assert.equal(pairPlan.operation, 'sales_comparison');
  assert.deepEqual(pairPlan.weekdays, ['Monday', 'Tuesday']);
});

console.log(`\nTotal passed: ${passed} test group(s)`);
