import { useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertCircle, PackageSearch } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ForecastHorizon } from '@contracts/types';
import { useDemandForecast, useProductForecast } from '@/api/hooks';
import { ChartWrapper, RecommendationPanel, StatCard, StateBoundary } from '@/components/ui';
import { formatINR, formatINRCompact } from '@/utils/formatters';

export function ForecastPage() {
  const { t } = useTranslation();
  const [horizon, setHorizon] = useState<ForecastHorizon>('7d');
  const [category, setCategory] = useState<string>('all');
  const [selectedProduct, setSelectedProduct] = useState<string>('PRD-001');

  const forecastQ = useDemandForecast(horizon, category);
  const prodQ = useProductForecast(selectedProduct, horizon);

  const data = forecastQ.data;
  const prod = prodQ.data;
  const isEmpty = !forecastQ.isLoading && !forecastQ.isError && (!data || data.series.length === 0);

  const chartData =
    data?.series.map((pt) => ({
      ...pt,
      confidenceBand:
        pt.lower_bound_inr !== null && pt.upper_bound_inr !== null
          ? [pt.lower_bound_inr, pt.upper_bound_inr]
          : null,
    })) || [];

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 sm:text-2xl">{t('forecast.title')}</h1>
          <p className="text-sm text-slate-600">{t('forecast.subtitle')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
            {(['7d', '30d'] as ForecastHorizon[]).map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setHorizon(h)}
                className={`touch-target rounded-md px-3 py-1.5 text-xs font-bold ${
                  horizon === h ? 'bg-brand-600 text-white' : 'text-slate-600'
                }`}
              >
                Next {h === '7d' ? '7 Days' : '30 Days'}
              </button>
            ))}
          </div>

          <select
            aria-label="Category filter"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="touch-target rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
          >
            <option value="all">All Categories</option>
            {data?.category_forecasts.map((c) => (
              <option key={c.category} value={c.category}>
                {c.category}
              </option>
            ))}
          </select>
        </div>
      </header>

      <StateBoundary
        isLoading={forecastQ.isLoading}
        isError={forecastQ.isError}
        isEmpty={isEmpty}
        dataQuality={data?.data_quality}
        onRetry={() => void forecastQ.refetch()}
      >
        {data && (
          <>
            <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatCard
                label={`Predicted Sales (${horizon})`}
                value={formatINRCompact(data.total_forecast_inr)}
                helperText={category === 'all' ? 'All store categories' : category}
              />
              <StatCard
                label="Backtest Error (MAPE)"
                value={`${data.accuracy.mape_pct}%`}
                helperText={`MAE ±${formatINR(data.accuracy.mae_inr)}/day`}
              />
              <StatCard
                label="Confidence Interval"
                value={`${data.accuracy.confidence_level_pct}%`}
                helperText={data.accuracy.confidence_label}
              />
              <StatCard
                label="Training History"
                value={`${data.accuracy.history_days_used} days`}
                helperText="Actual POS ledger"
              />
            </section>

            {/* Actual vs Predicted with Confidence Band */}
            <ChartWrapper
              title="Actual Historical Sales vs Predicted Demand"
              subtitle="Solid dark line = Actual POS sales · Dashed emerald line = Predicted sales · Shaded area = Uncertainty range"
            >
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fontSize: 10 }} minTickGap={16} />
                    <YAxis
                      tick={{ fontSize: 10 }}
                      width={50}
                      tickFormatter={(v: number) => `₹${Math.round(v / 1000)}k`}
                    />
                    <Tooltip
                      formatter={(val: unknown, name: string) => {
                        if (Array.isArray(val)) {
                          return [
                            `${formatINR(Number(val[0]))} – ${formatINR(Number(val[1]))}`,
                            `${data.accuracy.confidence_level_pct}% Range`,
                          ];
                        }
                        return [formatINR(Number(val)), name];
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Area
                      type="monotone"
                      dataKey="confidenceBand"
                      stroke="none"
                      fill="#99f6e4"
                      fillOpacity={0.5}
                      name="Uncertainty Band"
                    />
                    <Line
                      type="monotone"
                      dataKey="actual_inr"
                      stroke="#0f172a"
                      strokeWidth={2.5}
                      dot={{ r: 2.5 }}
                      name="Actual Sales"
                      connectNulls={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="predicted_inr"
                      stroke="#0f766e"
                      strokeWidth={2.5}
                      strokeDasharray="5 5"
                      dot={{ r: 2.5 }}
                      name="Predicted Sales"
                      connectNulls={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </ChartWrapper>

            {/* Category Forecasts & Day-of-Week Pattern */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <ChartWrapper
                title="Category-Level 7-Day Demand Forecast"
                subtitle="Expected rupee demand across the 8 supermarket categories"
              >
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={data.category_forecasts}
                      layout="vertical"
                      margin={{ top: 4, right: 12, left: 8, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis
                        type="number"
                        tick={{ fontSize: 10 }}
                        tickFormatter={(v: number) => `₹${(v / 100000).toFixed(1)}L`}
                      />
                      <YAxis dataKey="category" type="category" width={128} tick={{ fontSize: 10 }} />
                      <Tooltip formatter={(val: unknown) => [formatINR(Number(val)), '7-Day Forecast']} />
                      <Bar dataKey="forecast_total_inr" fill="#0f766e" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </ChartWrapper>

              <ChartWrapper
                title="Day-of-Week Shopping Pattern"
                subtitle="Average daily sales showing Fri–Sun supermarket peak"
              >
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.weekday_pattern} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="weekday" tick={{ fontSize: 11 }} />
                      <YAxis
                        tick={{ fontSize: 10 }}
                        width={48}
                        tickFormatter={(v: number) => `₹${Math.round(v / 1000)}k`}
                      />
                      <Tooltip formatter={(val: unknown) => [formatINR(Number(val)), 'Avg Daily Sales']} />
                      <Bar dataKey="avg_sales_inr" fill="#0284c7" radius={[6, 6, 0, 0]} name="Avg Sales" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </ChartWrapper>
            </div>

            {/* Product-Level Demand Forecast Drill-Down */}
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <PackageSearch className="h-5 w-5 text-brand-600" />
                  <div>
                    <h2 className="text-base font-bold text-slate-900">Product-Level Demand Forecast</h2>
                    <p className="text-xs text-slate-600">Select any of the 90 supermarket SKUs</p>
                  </div>
                </div>
                <select
                  aria-label="Choose product"
                  value={selectedProduct}
                  onChange={(e) => setSelectedProduct(e.target.value)}
                  className="touch-target max-w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-900"
                >
                  {data.product_options.map((p) => (
                    <option key={p.product_id} value={p.product_id}>
                      {p.name} ({p.category})
                    </option>
                  ))}
                </select>
              </div>

              {prod && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <StatCard label="Current Stock" value={`${prod.current_stock} ${prod.unit}`} />
                    <StatCard label="Days of Cover" value={`${prod.days_of_cover} days`} />
                    <StatCard label="Reorder Point" value={`${prod.reorder_point} ${prod.unit}`} />
                    <StatCard
                      label="Suggested Order"
                      value={
                        prod.suggested_purchase_qty > 0
                          ? `${prod.suggested_purchase_qty} ${prod.unit}`
                          : 'Healthy'
                      }
                      tone={prod.suggested_purchase_qty > 0 ? 'warn' : 'good'}
                    />
                  </div>

                  <div className="h-52 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart
                        data={prod.series.map((s) => ({
                          ...s,
                          unitBand:
                            s.lower_bound_units !== null && s.upper_bound_units !== null
                              ? [s.lower_bound_units, s.upper_bound_units]
                              : null,
                        }))}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="label" tick={{ fontSize: 10 }} minTickGap={14} />
                        <YAxis tick={{ fontSize: 10 }} width={36} />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Area
                          type="monotone"
                          dataKey="unitBand"
                          stroke="none"
                          fill="#fde68a"
                          fillOpacity={0.55}
                          name="Unit Range"
                        />
                        <Line
                          type="monotone"
                          dataKey="actual_units"
                          stroke="#0f172a"
                          strokeWidth={2}
                          name={`Actual (${prod.unit})`}
                          connectNulls={false}
                        />
                        <Line
                          type="monotone"
                          dataKey="predicted_units"
                          stroke="#d97706"
                          strokeWidth={2.5}
                          strokeDasharray="5 5"
                          name={`Forecast (${prod.unit})`}
                          connectNulls={false}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}
            </section>

            {/* Model Accuracy & Limitations Disclosure */}
            <section className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700 space-y-1.5">
              <p className="flex items-center gap-1.5 font-bold text-slate-900">
                <AlertCircle className="h-4 w-4 text-brand-700" />
                Forecasting Model &amp; Honest Limitations ({data.accuracy.model_name})
              </p>
              <ul className="list-disc pl-5 space-y-1">
                {data.accuracy.limitations.map((lim, i) => (
                  <li key={i}>{lim}</li>
                ))}
              </ul>
            </section>

            <RecommendationPanel recommendation={prod?.top_recommendation || data.top_recommendation} />
          </>
        )}
      </StateBoundary>
    </div>
  );
}
