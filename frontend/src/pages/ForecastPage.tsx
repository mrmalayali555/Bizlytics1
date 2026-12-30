import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Database, TrendingDown, TrendingUp } from 'lucide-react';
import { useDatasetStore } from '@/services/datasetStore';
import {
  generateDemandForecast,
  type DailyPoint,
  type ForecastHorizonDays,
} from '@/services/forecastEngine';
import { fetchForecastHistoryFromSqlite } from '@/services/sqliteApi';
import {
  BizBarChart,
  BizComposedChart,
  BizLineChart,
  RECHARTS_PALETTE,
} from '@/components/charts/RechartsKit';
import { formatINR, formatINRCompact } from '@/utils/formatters';

const HORIZONS: ForecastHorizonDays[] = [7, 14, 30, 60, 90];
const HISTORY_WINDOWS = [
  { value: 0, label: 'All History (3Y · 1,095D)' },
  { value: 30, label: 'Last 30 Days' },
  { value: 60, label: 'Last 60 Days' },
  { value: 90, label: 'Last 90 Days' },
  { value: 180, label: 'Last 180 Days' },
  { value: 365, label: 'Last 365 Days (1Y)' },
  { value: 730, label: 'Last 730 Days (2Y)' },
  { value: 1095, label: 'Last 1,095 Days (3Y)' },
  { value: -1, label: 'Custom Last N Days' },
  { value: -2, label: 'Custom Date Range' },
];

export function ForecastPage() {
  const { datasets, activeDataset, activeId, setActiveDatasetId } = useDatasetStore();
  const [horizonDays, setHorizonDays] = useState<ForecastHorizonDays>(30);
  const [customHorizonMode, setCustomHorizonMode] = useState(false);
  const [customHorizonInput, setCustomHorizonInput] = useState('45');
  const [historyWindowDays, setHistoryWindowDays] = useState<number>(0);
  const [customHistoryDays, setCustomHistoryDays] = useState<number>(45);
  const [customStartDate, setCustomStartDate] = useState<string>('');
  const [customEndDate, setCustomEndDate] = useState<string>('');
  const [metric, setMetric] = useState<'revenue' | 'quantity' | 'orders'>('revenue');
  const [selectedProduct, setSelectedProduct] = useState<string>('all');
  const [sqliteHistory, setSqliteHistory] = useState<{
    source: string;
    products: Array<{ product_id?: string; name: string; days?: number }>;
    points: DailyPoint[];
  } | null>(null);

  // Pull REAL store-wide & per-product daily history directly from SQLite (`product_daily_sales` / `sales_transactions`)
  useEffect(() => {
    let active = true;
    void fetchForecastHistoryFromSqlite({
      datasetId: activeId,
      product: selectedProduct,
      metric,
    }).then((res) => {
      if (!active) return;
      if (res.ok) {
        setSqliteHistory({
          source: res.source,
          products: res.products,
          points: res.points,
        });
      } else {
        setSqliteHistory(null);
      }
    });
    return () => {
      active = false;
    };
  }, [activeId, selectedProduct, metric]);

  // Available products in the active dataset (SQLite `product_daily_sales` OR uploaded `sales_transactions`)
  const productsWithHistory = useMemo(() => {
    if (sqliteHistory && sqliteHistory.products.length > 0) {
      return sqliteHistory.products.map((p) => ({
        name: p.name,
        distinctDays: Number(p.days || 365),
      }));
    }
    const map = new Map<string, Set<string>>();
    for (const r of activeDataset.rows) {
      if (r.product && r.date) {
        const s = map.get(r.product) || new Set<string>();
        s.add(r.date);
        map.set(r.product, s);
      }
    }
    return Array.from(map.entries())
      .map(([name, days]) => ({ name, distinctDays: days.size }))
      .sort((a, b) => b.distinctDays - a.distinctDays);
  }, [activeDataset, sqliteHistory]);

  // Build REAL historical time-series strictly from SQLite / stored records (ZERO fabricated points!)
  const historyPoints: DailyPoint[] = useMemo(() => {
    if (sqliteHistory && sqliteHistory.points.length > 0) {
      return sqliteHistory.points;
    }
    if (selectedProduct !== 'all') {
      const byDate = new Map<string, number>();
      for (const r of activeDataset.rows) {
        if (!r.date || r.product !== selectedProduct) continue;
        const val =
          metric === 'quantity' ? (r.quantity || 0) : metric === 'orders' ? 1 : (r.revenue || 0);
        byDate.set(r.date, (byDate.get(r.date) || 0) + val);
      }
      return Array.from(byDate.entries()).map(([date, value]) => ({ date, value }));
    }

    if (activeDataset.dailySeries?.length) {
      return activeDataset.dailySeries.map((d) => ({
        date: d.date,
        value: metric === 'orders' ? d.orders : d.revenue,
      }));
    }

    const byDate = new Map<string, number>();
    for (const r of activeDataset.rows) {
      if (!r.date) continue;
      const val =
        metric === 'quantity' ? (r.quantity || 0) : metric === 'orders' ? 1 : (r.revenue || 0);
      byDate.set(r.date, (byDate.get(r.date) || 0) + val);
    }
    return Array.from(byDate.entries()).map(([date, value]) => ({ date, value }));
  }, [activeDataset, selectedProduct, metric, sqliteHistory]);

  const dateBounds = useMemo(() => {
    const dates = historyPoints.map((p) => p.date).filter(Boolean).sort();
    return {
      minDate: dates[0] || '',
      maxDate: dates[dates.length - 1] || '',
    };
  }, [historyPoints]);

  useEffect(() => {
    if (historyWindowDays === -2 && dateBounds.minDate && dateBounds.maxDate) {
      if (!customStartDate || customStartDate < dateBounds.minDate || customStartDate > dateBounds.maxDate) {
        setCustomStartDate(dateBounds.minDate);
      }
      if (!customEndDate || customEndDate > dateBounds.maxDate || customEndDate < dateBounds.minDate) {
        setCustomEndDate(dateBounds.maxDate);
      }
    }
  }, [historyWindowDays, dateBounds, customStartDate, customEndDate]);

  const effectiveForecastOpts = useMemo(() => {
    if (historyWindowDays === -1) {
      return { historyWindowDays: Math.min(1095, Math.max(14, Math.round(customHistoryDays) || 30)) };
    }
    if (historyWindowDays === -2) {
      return {
        startDate: customStartDate || undefined,
        endDate: customEndDate || undefined,
      };
    }
    return { historyWindowDays: historyWindowDays > 0 ? historyWindowDays : undefined };
  }, [historyWindowDays, customHistoryDays, customStartDate, customEndDate]);

  const forecast = useMemo(
    () => generateDemandForecast(historyPoints, horizonDays, effectiveForecastOpts),
    [historyPoints, horizonDays, effectiveForecastOpts]
  );

  // Per-product forecast comparison (ONLY evaluated on real products with >= 14 days history!)
  const productComparison = useMemo(() => {
    const eligible = productsWithHistory.filter((p) => p.distinctDays >= 14).slice(0, 12);
    return eligible
      .map((p) => {
        const byDate = new Map<string, number>();
        for (const r of activeDataset.rows) {
          if (!r.date || r.product !== p.name) continue;
          const v = metric === 'quantity' ? (r.quantity || 0) : metric === 'orders' ? 1 : (r.revenue || 0);
          byDate.set(r.date, (byDate.get(r.date) || 0) + v);
        }
        const pts = Array.from(byDate.entries()).map(([date, value]) => ({ date, value }));
        const f = generateDemandForecast(pts, horizonDays, effectiveForecastOpts);
        return {
          product: p.name,
          days: p.distinctDays,
          totalPredicted: f.totalPredicted,
          avgDailyPredicted: f.avgDailyPredicted,
          recentDailyAvg: f.recentDailyAvg,
          growthPct: f.expectedGrowthPct,
          direction: f.trendDirection,
          wapePct: f.accuracy.wapePct,
          model: f.modelName.split('(')[0].trim(),
        };
      })
      .sort((a, b) => b.growthPct - a.growthPct);
  }, [activeDataset, productsWithHistory, horizonDays, effectiveForecastOpts, metric]);

  const isCurrency = metric === 'revenue';
  const fmtVal = (v: number) =>
    isCurrency ? formatINR(v) : `${Math.round(v).toLocaleString('en-IN')}${metric === 'quantity' ? ' units' : ' orders'}`;
  const fmtTick = (v: number) =>
    isCurrency ? formatINRCompact(v) : String(Math.round(v));

  const chartData = useMemo(
    () =>
      forecast.series.map((pt) => ({
        label: pt.label,
        date: pt.date,
        actual: pt.actual,
        predicted: pt.predicted,
        band80:
          pt.lower80 !== null && pt.upper80 !== null ? [pt.lower80, pt.upper80] : null,
        band95:
          pt.lower95 !== null && pt.upper95 !== null ? [pt.lower95, pt.upper95] : null,
      })),
    [forecast]
  );

  const transitionLabel = useMemo(() => {
    const t = forecast.series.find((s) => s.isTransition);
    return t?.label;
  }, [forecast]);

  const noProductDailyWarning =
    selectedProduct !== 'all' && productsWithHistory.length === 0;

  return (
    <div className="flex flex-col gap-6">
      {/* Controls Bar */}
      <section className="card-surface p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[18px] font-semibold text-on-surface">
              Statistical Demand Forecasting &amp; Backtesting
            </h2>
            <p className="text-[13px] text-text-secondary">
              Genuine time-series models (Holt-Winters / Holt / WMA) trained strictly on stored historical records — zero hardcoded predictions or random values.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1 text-[11px] font-semibold text-text-secondary">
            <Database className="h-3.5 w-3.5 text-accent" />
            {activeDataset.name}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="flex flex-col gap-1 text-[11px] font-semibold text-text-secondary">
            <span>Dataset Source</span>
            <select
              value={activeId}
              onChange={(e) => {
                setActiveDatasetId(e.target.value);
                setSelectedProduct('all');
              }}
              className="h-9 rounded-lg border border-border bg-surface px-2.5 text-[12px] text-on-surface"
            >
              {datasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.sourceKind === 'database' ? 'DB: ' : 'File: '}{d.name}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-[11px] font-semibold text-text-secondary">
            <span>Product Scope</span>
            <select
              value={selectedProduct}
              onChange={(e) => setSelectedProduct(e.target.value)}
              className="h-9 rounded-lg border border-border bg-surface px-2.5 text-[12px] text-on-surface"
            >
              <option value="all">All Store Demand (Total)</option>
              {productsWithHistory.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name} ({p.distinctDays}d)
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-[11px] font-semibold text-text-secondary">
            <span>Forecast Metric</span>
            <select
              value={metric}
              onChange={(e) => setMetric(e.target.value as typeof metric)}
              className="h-9 rounded-lg border border-border bg-surface px-2.5 text-[12px] text-on-surface"
            >
              <option value="revenue">Revenue (INR)</option>
              <option value="orders">Orders / Bills</option>
              {activeDataset.hasMetric.quantity && (
                <option value="quantity">Quantity (Units)</option>
              )}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-[11px] font-semibold text-text-secondary">
            <span>Historical Window</span>
            <select
              value={historyWindowDays}
              onChange={(e) => setHistoryWindowDays(Number(e.target.value))}
              className="h-9 rounded-lg border border-border bg-surface px-2.5 text-[12px] text-on-surface"
            >
              {HISTORY_WINDOWS.map((w) => (
                <option key={w.value} value={w.value}>{w.label}</option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-[11px] font-semibold text-text-secondary">
            <span>Forecast Horizon</span>
            <select
              value={customHorizonMode ? -1 : horizonDays}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (v === -1) {
                  setCustomHorizonMode(true);
                  const customNum = Math.min(180, Math.max(1, Math.round(Number(customHorizonInput)) || 45));
                  setHorizonDays(customNum);
                } else {
                  setCustomHorizonMode(false);
                  setHorizonDays(v as ForecastHorizonDays);
                }
              }}
              className="h-9 rounded-lg border border-border bg-surface px-2.5 text-[12px] text-on-surface"
            >
              {HORIZONS.map((h) => (
                <option key={h} value={h}>Next {h} Days</option>
              ))}
              <option value={-1}>Custom Days (1–180)</option>
            </select>
          </label>
        </div>

        {(historyWindowDays === -1 || historyWindowDays === -2 || customHorizonMode) && (
          <div className="flex flex-wrap items-end gap-3 rounded-xl border border-accent/25 bg-accent-soft/20 p-3 text-[12px]">
            {historyWindowDays === -1 && (
              <label className="flex flex-col gap-1 text-[11px] font-semibold text-text-secondary">
                <span>Custom Trailing History Days (14–1,095)</span>
                <input
                  type="number"
                  min={14}
                  max={1095}
                  value={customHistoryDays}
                  onChange={(e) =>
                    setCustomHistoryDays(Math.min(1095, Math.max(14, Number(e.target.value) || 14)))
                  }
                  className="h-8 w-36 rounded-lg border border-border bg-white px-2.5 text-[12px] font-semibold text-on-surface"
                />
              </label>
            )}

            {historyWindowDays === -2 && (
              <>
                <label className="flex flex-col gap-1 text-[11px] font-semibold text-text-secondary">
                  <span>History From Date</span>
                  <input
                    type="date"
                    value={customStartDate}
                    min={dateBounds.minDate}
                    max={customEndDate || dateBounds.maxDate}
                    onChange={(e) => setCustomStartDate(e.target.value)}
                    className="h-8 rounded-lg border border-border bg-white px-2.5 text-[12px] font-medium text-on-surface"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[11px] font-semibold text-text-secondary">
                  <span>History To Date</span>
                  <input
                    type="date"
                    value={customEndDate}
                    min={customStartDate || dateBounds.minDate}
                    max={dateBounds.maxDate}
                    onChange={(e) => setCustomEndDate(e.target.value)}
                    className="h-8 rounded-lg border border-border bg-white px-2.5 text-[12px] font-medium text-on-surface"
                  />
                </label>
              </>
            )}

            {customHorizonMode && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const parsed = Math.min(180, Math.max(1, Math.round(Number(customHorizonInput)) || 30));
                  setHorizonDays(parsed);
                  setCustomHorizonInput(String(parsed));
                }}
                className="flex items-end gap-1.5"
              >
                <label className="flex flex-col gap-1 text-[11px] font-semibold text-text-secondary">
                  <span>Custom Forecast Days (1–180)</span>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={customHorizonInput}
                    onChange={(e) => {
                      setCustomHorizonInput(e.target.value);
                      const v = Number(e.target.value);
                      if (Number.isFinite(v) && v >= 1 && v <= 180) {
                        setHorizonDays(Math.round(v));
                      }
                    }}
                    className="h-8 w-36 rounded-lg border border-border bg-white px-2.5 text-[12px] font-semibold text-on-surface"
                  />
                </label>
                <button
                  type="submit"
                  className="h-8 rounded-lg bg-primary px-3 text-[11px] font-semibold text-white"
                >
                  Apply
                </button>
              </form>
            )}
          </div>
        )}
      </section>

      {/* Honest Insufficient-Data Guard */}
      {!forecast.sufficientData ? (
        <section
          role="alert"
          className="card-surface border-warning/40 bg-warning-soft/30 p-6 space-y-2"
        >
          <p className="flex items-center gap-2 text-[15px] font-semibold text-on-warning-soft">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span>Insufficient historical data to generate a reliable forecast.</span>
          </p>
          <p className="text-[13px] text-on-surface-subtle">
            {noProductDailyWarning
              ? 'This dataset stores store-wide daily totals rather than per-product daily sales. Switch Product Scope to "All Store Demand" or upload a transaction-level dataset with date + product + quantity/revenue.'
              : forecast.methodology}
          </p>
        </section>
      ) : (
        <>
          {/* KPI Cards */}
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <article className="card-surface p-4">
              <p className="text-[11px] font-medium text-text-secondary">
                Predicted {horizonDays}-Day Total
              </p>
              <p className="mt-1 text-[22px] font-bold text-primary tabular-nums">
                {fmtVal(forecast.totalPredicted)}
              </p>
              <p className="mt-0.5 text-[11px] text-text-secondary">
                Avg {fmtVal(forecast.avgDailyPredicted)} / day
              </p>
            </article>

            <article className="card-surface p-4">
              <p className="text-[11px] font-medium text-text-secondary">
                Expected Trend vs Recent 28D Avg
              </p>
              <p className={`mt-1 flex items-center gap-1.5 text-[22px] font-bold tabular-nums ${
                forecast.expectedGrowthPct > 0 ? 'text-teal' : forecast.expectedGrowthPct < 0 ? 'text-error' : 'text-on-surface'
              }`}>
                {forecast.expectedGrowthPct >= 0 ? <TrendingUp className="h-5 w-5" /> : <TrendingDown className="h-5 w-5" />}
                <span>{forecast.expectedGrowthPct >= 0 ? '+' : ''}{forecast.expectedGrowthPct}%</span>
              </p>
              <p className="mt-0.5 text-[11px] text-text-secondary">
                Recent avg: {fmtVal(forecast.recentDailyAvg)}/day
              </p>
            </article>

            <article className="card-surface p-4">
              <p className="text-[11px] font-medium text-text-secondary">
                Backtest Error (Out-of-Sample)
              </p>
              <p className="mt-1 text-[22px] font-bold text-accent tabular-nums">
                {forecast.accuracy.evaluated ? `${forecast.accuracy.wapePct}% WAPE` : 'Not evaluated'}
              </p>
              <p className="mt-0.5 text-[11px] text-text-secondary">
                {forecast.accuracy.evaluated
                  ? `MAE: ${fmtVal(forecast.accuracy.mae)} · RMSE: ${fmtVal(forecast.accuracy.rmse)}${forecast.accuracy.mapePct !== null ? ` · MAPE: ${forecast.accuracy.mapePct}%` : ''}`
                  : 'Need more holdout data'}
              </p>
            </article>

            <article className="card-surface p-4">
              <p className="text-[11px] font-medium text-text-secondary">Data Coverage &amp; Seasonality</p>
              <p className="mt-1 text-[22px] font-bold text-on-surface tabular-nums">
                {forecast.historyDaysUsed} days
              </p>
              <p className="mt-0.5 text-[11px] text-text-secondary">
                {forecast.dateRange?.start} → {forecast.dateRange?.end} · {forecast.seasonalityDetected ? 'Weekly cycle detected' : 'No strong weekly cycle'}
              </p>
            </article>
          </section>

          {/* Hero Recharts Forecast Chart */}
          <section className="card-surface p-5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-[15px] font-semibold text-on-surface">
                  Historical vs Predicted Demand ({selectedProduct === 'all' ? 'All Products' : selectedProduct})
                </h3>
                <p className="text-[12px] text-text-secondary">
                  {forecast.modelName} · Generated {new Date(forecast.generatedAtIso).toLocaleString('en-IN')}
                </p>
              </div>
              {forecast.confidenceJustified && (
                <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-semibold text-accent">
                  80% &amp; 95% Residual Prediction Intervals
                </span>
              )}
            </div>

            <BizComposedChart
              data={chartData}
              xKey="label"
              height={320}
              referenceX={transitionLabel}
              referenceLabel="Forecast Start"
              yTickFormatter={fmtTick}
              tooltipFormatter={(val, name) => {
                if (Array.isArray(val)) {
                  return [`${fmtVal(Number(val[0]))} – ${fmtVal(Number(val[1]))}`, name];
                }
                return [fmtVal(Number(val)), name];
              }}
              series={[
                ...(forecast.confidenceJustified
                  ? [
                      { key: 'band95', label: '95% Interval', color: '#C7D2FE', renderAs: 'area' as const, fillOpacity: 0.25 },
                      { key: 'band80', label: '80% Interval', color: '#818CF8', renderAs: 'area' as const, fillOpacity: 0.22 },
                    ]
                  : []),
                { key: 'actual', label: 'Historical Actual', color: '#172554', renderAs: 'line' },
                { key: 'predicted', label: 'Predicted Demand', color: '#4F46E5', renderAs: 'line', dashed: true },
              ]}
            />
          </section>

          {/* Backtest Validation Section */}
          {forecast.accuracy.evaluated && forecast.accuracy.holdoutComparison.length > 0 && (
            <section className="card-surface p-5 space-y-3">
              <div>
                <h3 className="text-[15px] font-semibold text-on-surface">
                  Out-of-Sample Backtest Verification ({forecast.accuracy.holdoutDays} Unseen Holdout Days)
                </h3>
                <p className="text-[12px] text-text-secondary">
                  Model was trained ONLY on the first {forecast.accuracy.trainingDays} days and evaluated blindly against the trailing {forecast.accuracy.holdoutDays} days.
                </p>
              </div>
              <BizLineChart
                data={forecast.accuracy.holdoutComparison.map((h) => ({
                  name: h.date.slice(5),
                  actual: h.actual,
                  predicted: h.predicted,
                }))}
                height={230}
                yTickFormatter={fmtTick}
                tooltipFormatter={(v, name) => [fmtVal(v), name]}
                series={[
                  { key: 'actual', label: 'Actual Holdout', color: '#172554' },
                  { key: 'predicted', label: 'Blind Forecast', color: '#0F9D8A', dashed: true },
                ]}
              />
            </section>
          )}

          {/* Product-Level Forecast Comparison (when per-product daily history exists) */}
          {productComparison.length > 0 && (
            <section className="card-surface p-5 space-y-4">
              <div>
                <h3 className="text-[15px] font-semibold text-on-surface">
                  Product Demand Forecast Comparison ({horizonDays}D Horizon)
                </h3>
                <p className="text-[12px] text-text-secondary">
                  Products ranked by expected demand growth/decline vs their recent daily average.
                </p>
              </div>
              <BizBarChart
                data={productComparison.map((p) => ({
                  name: p.product.length > 16 ? `${p.product.slice(0, 14)}…` : p.product,
                  growthPct: p.growthPct,
                }))}
                height={240}
                yTickFormatter={(v) => `${v}%`}
                tooltipFormatter={(v, name) => [`${v}%`, name]}
                series={[{ key: 'growthPct', label: 'Expected Growth %', color: RECHARTS_PALETTE[1] }]}
              />
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-left text-[12px]">
                  <thead className="bg-surface-subtle border-b border-border">
                    <tr>
                      <th className="px-3 py-2">Product</th>
                      <th className="px-3 py-2">History</th>
                      <th className="px-3 py-2 text-right">Predicted {horizonDays}D</th>
                      <th className="px-3 py-2 text-right">Recent Avg/Day</th>
                      <th className="px-3 py-2 text-right">Expected Δ</th>
                      <th className="px-3 py-2 text-right">Backtest WAPE</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {productComparison.map((p) => (
                      <tr key={p.product}>
                        <td className="px-3 py-2 font-semibold">{p.product}</td>
                        <td className="px-3 py-2">{p.days}d</td>
                        <td className="px-3 py-2 text-right tabular-nums">{fmtVal(p.totalPredicted)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{fmtVal(p.recentDailyAvg)}</td>
                        <td className={`px-3 py-2 text-right font-semibold tabular-nums ${p.growthPct >= 0 ? 'text-teal' : 'text-error'}`}>
                          {p.growthPct >= 0 ? '+' : ''}{p.growthPct}%
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{p.wapePct}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Methodology & Limitations */}
          <section className="card-surface p-4 text-[12px] text-text-secondary space-y-1.5">
            <p className="font-semibold text-on-surface">
              Methodology: {forecast.modelName}
            </p>
            <p>{forecast.methodology}</p>
            {Object.keys(forecast.parameters).length > 0 && (
              <p className="font-mono text-[11px]">
                Tuned parameters: {Object.entries(forecast.parameters).map(([k, v]) => `${k}=${v}`).join(', ')}
              </p>
            )}
            <ul className="list-disc pl-5 space-y-0.5 pt-1">
              {forecast.limitations.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
