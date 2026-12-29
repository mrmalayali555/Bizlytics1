import { useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { ForecastHorizon } from '@contracts/types';
import { useDemandForecast, useInventoryOverview, useProductForecast } from '@/api/hooks';
import {
  AiPageBar,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  ChartWrapper,
  StatCard,
  StateBoundary,
  type ChartConfig,
} from '@/components/ui';
import { formatINR, formatINRCompact } from '@/utils/formatters';

const forecastConfig: ChartConfig = {
  actual_inr: { label: 'Historical Actuals', color: '#172554' },
  predicted_inr: { label: 'Predicted Sales', color: '#4F46E5' },
  confidenceBand: { label: 'Confidence Band', color: '#EEF2FF' },
};

const productConfig: ChartConfig = {
  actual_units: { label: 'Actual', color: '#172554' },
  predicted_units: { label: 'Forecast', color: '#0F9D8A' },
  band: { label: 'Unit Band', color: '#E6F7F4' },
};

const weekdayConfig: ChartConfig = {
  avg_sales_inr: { label: 'Avg Sales', color: '#4F46E5' },
};

export function ForecastPage() {
  const [horizon, setHorizon] = useState<ForecastHorizon>('30d');
  const [category, setCategory] = useState<string>('all');
  const [selectedProduct, setSelectedProduct] = useState<string>('PRD-001');

  const forecast7Q = useDemandForecast('7d', category);
  const forecastActiveQ = useDemandForecast(horizon, category);
  const prodQ = useProductForecast(selectedProduct, horizon);
  const invQ = useInventoryOverview({ filter: 'stockout_risk', page: 1, limit: 20 });

  const data = forecastActiveQ.data;
  const f7 = forecast7Q.data;
  const prod = prodQ.data;
  const stockoutItems = invQ.data?.items || [];

  const isEmpty = !forecastActiveQ.isLoading && !forecastActiveQ.isError && (!data || data.series.length === 0);

  const chartData =
    data?.series.map((pt) => ({
      ...pt,
      confidenceBand:
        pt.lower_bound_inr !== null && pt.upper_bound_inr !== null
          ? [pt.lower_bound_inr, pt.upper_bound_inr]
          : null,
    })) || [];

  const todayLabel = data?.series.find((s) => s.actual_inr !== null && s.predicted_inr === null)
    ? data.series.filter((s) => s.actual_inr !== null).slice(-1)[0]?.label
    : undefined;

  return (
    <StateBoundary
      isLoading={forecastActiveQ.isLoading}
      isError={forecastActiveQ.isError}
      isEmpty={isEmpty}
      dataQuality={data?.data_quality}
      onRetry={() => void forecastActiveQ.refetch()}
    >
      {data && (
        <div className="flex flex-col gap-6">
          <AiPageBar
            moduleTitle={`Demand Forecast (${horizon.toUpperCase()} · ${category})`}
            liveData={{
              horizon,
              category,
              total_forecast_inr: data.total_forecast_inr,
              accuracy: data.accuracy,
              weekday_pattern: data.weekday_pattern,
            }}
            sideAgentPrompt="Analyze next 7-day demand forecast and weekend peak traffic with a chart"
          />

          {/* Top 4 KPIs (matching Stitch 8._forecasting) */}
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Indicative Next 7-Day Forecast"
              value={formatINR(f7?.total_forecast_inr || data.total_forecast_inr)}
              helperText={`Heuristic weekday model · ${data.accuracy.history_days_used}d POS basis`}
            />
            <StatCard
              label={`Indicative ${horizon === '30d' ? 'Next 30-Day' : 'Selected'} Scenario`}
              value={formatINR(data.total_forecast_inr)}
              helperText="Spread range only — not validated out-of-sample accuracy"
            />
            <StatCard
              label="Expected Product Demand"
              value={prod ? `${prod.suggested_purchase_qty || Math.round(prod.reorder_point)} ${prod.unit}` : '—'}
              valueTone="accent"
              helperText={prod ? `${prod.name} (${horizon})` : 'Select product below'}
            />
            <StatCard
              label="Products at Risk of Stockout"
              value={`${stockoutItems.length} SKUs`}
              valueTone="error"
              helperText="Days of cover ≤ supplier lead time"
            />
          </section>

          {/* Hero Chart: Historical Sales vs Predicted Sales */}
          <ChartWrapper
            title="Historical Sales vs Predicted Sales"
            subtitle="Solid navy line shows actual POS billing; dashed indigo line and shaded band show forecast range"
            rightSlot={
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Category filter"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="rounded-lg border border-border bg-surface px-3 py-1.5 text-[12px] font-medium text-on-surface"
                >
                  <option value="all">All Store Products</option>
                  {data.category_forecasts.map((c) => (
                    <option key={c.category} value={c.category}>
                      {c.category}
                    </option>
                  ))}
                </select>
                <div className="inline-flex rounded-lg border border-border bg-surface p-0.5">
                  {(['7d', '30d'] as ForecastHorizon[]).map((h) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() => setHorizon(h)}
                      className={`rounded-md px-3 py-1 text-[12px] font-semibold ${
                        horizon === h ? 'bg-surface-card text-on-surface shadow-sm' : 'text-text-secondary'
                      }`}
                    >
                      Next {h === '7d' ? '7 Days' : '30 Days'}
                    </button>
                  ))}
                </div>
              </div>
            }
            footerSlot={
              <div className="flex flex-wrap items-center gap-5">
                <span className="inline-flex items-center gap-1.5 font-medium text-on-surface">
                  <span className="h-0.5 w-4 bg-primary inline-block" />
                  Historical Actuals
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium text-accent">
                  <span className="h-0.5 w-4 border-t-2 border-dashed border-accent inline-block" />
                  Predicted Sales
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium text-text-secondary">
                  <span className="h-3 w-3 rounded-full bg-accent-soft border border-accent/30 inline-block" />
                  Illustrative Model Spread Band (± heuristic bounds)
                </span>
              </div>
            }
          >
            <ChartContainer config={forecastConfig} className="h-72 w-full">
              <ComposedChart data={chartData} margin={{ top: 12, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} minTickGap={18} />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  width={52}
                  tickFormatter={(v: number) => `₹${Math.round(v / 1000)}k`}
                />
                <ChartTooltip
                  content={({ active, payload, label }) => (
                    <ChartTooltipContent
                      active={active}
                      payload={payload as never[]}
                      label={label}
                      labelFormatter={(value) => value}
                      formatter={(val, name) => {
                        if (Array.isArray(val)) {
                          return [
                            `${formatINR(Number(val[0]))} – ${formatINR(Number(val[1]))}`,
                            'Heuristic Spread Band',
                          ];
                        }
                        if (name === 'actual_inr' || name === 'predicted_inr') return formatINR(Number(val));
                        return formatINRCompact(Number(val));
                      }}
                    />
                  )}
                />
                {todayLabel && (
                  <ReferenceLine
                    x={todayLabel}
                    stroke="#CBD5E1"
                    strokeWidth={1.5}
                    label={{ value: 'Today', position: 'top', fontSize: 11, fill: '#64748B' }}
                  />
                )}
                <Area
                  type="monotone"
                  dataKey="confidenceBand"
                  stroke="none"
                  fill="#EEF2FF"
                  fillOpacity={0.9}
                />
                <Line
                  type="monotone"
                  dataKey="actual_inr"
                  stroke="#172554"
                  strokeWidth={2.5}
                  dot={{ r: 2.5, fill: '#172554' }}
                  connectNulls={false}
                />
                <Line
                  type="monotone"
                  dataKey="predicted_inr"
                  stroke="#4F46E5"
                  strokeWidth={2.5}
                  strokeDasharray="6 4"
                  dot={{ r: 2.5, fill: '#4F46E5' }}
                  connectNulls={false}
                />
              </ComposedChart>
            </ChartContainer>
          </ChartWrapper>

          {/* Row 2: Product-Level Forecast Drill-down + Day-of-Week Pattern */}
          <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            <div className="xl:col-span-7">
              <ChartWrapper
                title="Product-Level Demand Forecast"
                subtitle="Unit forecast across individual Kerala supermarket SKUs"
                rightSlot={
                  <select
                    aria-label="Choose product"
                    value={selectedProduct}
                    onChange={(e) => setSelectedProduct(e.target.value)}
                    className="max-w-xs rounded-lg border border-border bg-surface px-3 py-1.5 text-[12px] font-semibold text-on-surface"
                  >
                    {data.product_options.map((p) => (
                      <option key={p.product_id} value={p.product_id}>
                        {p.name} ({p.category})
                      </option>
                    ))}
                  </select>
                }
              >
                {prod && (
                  <ChartContainer config={productConfig} className="h-52 w-full">
                    <ComposedChart
                      data={prod.series.map((s) => ({
                        ...s,
                        band:
                          s.lower_bound_units !== null && s.upper_bound_units !== null
                            ? [s.lower_bound_units, s.upper_bound_units]
                            : null,
                      }))}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748B' }} minTickGap={14} />
                      <YAxis tick={{ fontSize: 10, fill: '#64748B' }} width={34} />
                      <ChartTooltip
                        content={({ active, payload, label }) => (
                          <ChartTooltipContent
                            active={active}
                            payload={payload as never[]}
                            label={label}
                            labelFormatter={(value) => value}
                            formatter={(val, name) => {
                              if (Array.isArray(val)) {
                                return [`${val[0]} – ${val[1]} ${prod.unit}`, 'Unit Band'];
                              }
                              if (name === 'actual_units') return [`${val} ${prod.unit}`, `Actual (${prod.unit})`];
                              if (name === 'predicted_units') return [`${val} ${prod.unit}`, `Forecast (${prod.unit})`];
                              return String(val);
                            }}
                          />
                        )}
                      />
                      <Area type="monotone" dataKey="band" stroke="none" fill="#E6F7F4" />
                      <Line type="monotone" dataKey="actual_units" stroke="#172554" strokeWidth={2} connectNulls={false} />
                      <Line type="monotone" dataKey="predicted_units" stroke="#0F9D8A" strokeWidth={2.5} strokeDasharray="5 4" connectNulls={false} />
                    </ComposedChart>
                  </ChartContainer>
                )}
              </ChartWrapper>
            </div>

            <div className="xl:col-span-5">
              <ChartWrapper
                title="Day-of-Week Traffic Pattern"
                subtitle="Fri–Sun supermarket demand uplift"
              >
                <ChartContainer config={weekdayConfig} className="h-52 w-full">
                  <BarChart data={data.weekday_pattern} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="weekday" tick={{ fontSize: 11, fill: '#64748B' }} />
                    <YAxis tick={{ fontSize: 10, fill: '#64748B' }} width={46} tickFormatter={(v: number) => `₹${Math.round(v / 1000)}k`} />
                    <ChartTooltip
                      content={({ active, payload, label }) => (
                        <ChartTooltipContent
                          active={active}
                          payload={payload as never[]}
                          label={label}
                          formatter={(val) => formatINRCompact(Number(val))}
                        />
                      )}
                    />
                    <Bar dataKey="avg_sales_inr" fill="#4F46E5" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ChartContainer>
              </ChartWrapper>
            </div>
          </section>

          {/* Products at Risk of Stockout Table */}
          <section className="card-surface overflow-hidden">
            <div className="flex items-center justify-between border-b border-border p-4">
              <h3 className="text-[15px] font-semibold text-on-surface">Products at Risk of Stockout</h3>
              <Link to="/inventory?filter=stockout_risk" className="text-[12px] font-semibold text-accent hover:underline">
                Open Reorder Queue
              </Link>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="border-b border-border bg-surface-subtle text-[12px] text-on-surface-subtle">
                  <tr>
                    <th className="px-4 py-3">Product</th>
                    <th className="px-4 py-3 text-right">Current Stock</th>
                    <th className="px-4 py-3 text-right">Predicted 7D Demand</th>
                    <th className="px-4 py-3 text-right">Estimated Stockout</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {stockoutItems.slice(0, 6).map((item) => (
                    <tr key={item.product_id} className="hover:bg-surface">
                      <td className="px-4 py-3 font-semibold text-on-surface">{item.name}</td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {item.current_stock} {item.unit}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {Math.round(item.avg_daily_demand * 7)} {item.unit}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-error tabular-nums">
                        In {item.days_of_cover} days
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Honest Accuracy & Limitations (Section 8 integrity) */}
          <section className="rounded-xl border border-border bg-surface-card p-4 text-[12px] text-text-secondary space-y-1.5">
            <p className="flex items-center gap-1.5 font-semibold text-on-surface">
              <AlertCircle className="h-4 w-4 text-accent" />
              Forecast Methodology &amp; Validation Notice ({data.accuracy.model_name})
            </p>
            <p className="text-on-surface-subtle">
              These projections are baseline heuristic trends built from trailing weekday/seasonality weights on synthetic store history; MAPE (~{data.accuracy.mape_pct}%) and interval spreads are not independently validated out-of-sample accuracy guarantees.
            </p>
            <ul className="list-disc pl-5 space-y-0.5">
              {data.accuracy.limitations.map((l, idx) => (
                <li key={idx}>{l}</li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </StateBoundary>
  );
}
