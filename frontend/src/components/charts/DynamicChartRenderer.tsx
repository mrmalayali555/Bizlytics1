import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Funnel,
  FunnelChart,
  LabelList,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  RadialBar,
  RadialBarChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  Treemap,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import { Download, ImageDown, Maximize2, Table2, X } from 'lucide-react';
import type { DynamicChartSpec, DynamicChartType } from '@/types/bi';
import {
  CHART_PALETTE,
  chartDataToCsv,
  downloadTextFile,
  formatAxisTick,
  formatChartValue,
} from '@/services/chartEngine';

interface DynamicChartRendererProps {
  spec: DynamicChartSpec;
  compact?: boolean;
  allowTypeSwitch?: boolean;
}

function getSwitchableTypes(spec: DynamicChartSpec): DynamicChartType[] {
  if (spec.chart_type === 'heatmap') return ['heatmap'];
  if (spec.chart_type === 'scatter') return ['scatter'];
  if (spec.chart_type === 'histogram') return ['histogram', 'bar', 'horizontal_bar', 'line', 'area'];
  if (spec.series.length > 1) {
    return [
      'grouped_bar',
      'stacked_bar',
      'horizontal_bar',
      'multi_series',
      'comparison',
      'line',
      'area',
      'radar',
      'pie',
      'donut',
      'waterfall',
    ];
  }
  return [
    'bar',
    'horizontal_bar',
    'line',
    'area',
    'pie',
    'donut',
    'radar',
    'radial_bar',
    'treemap',
    'funnel',
    'waterfall',
  ];
}

function HeatmapView({ spec, height }: { spec: DynamicChartSpec; height: number }) {
  const meta = spec.heatmapMeta;
  if (!meta || meta.cells.length === 0) return null;

  const values = meta.cells.map((c) => c.value);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const span = Math.max(1, maxVal - minVal);

  const colorFor = (v: number) => {
    const ratio = (v - minVal) / span;
    if (v === 0) return '#F1F5F9';
    if (ratio < 0.25) return '#C7D2FE';
    if (ratio < 0.5) return '#818CF8';
    if (ratio < 0.75) return '#4F46E5';
    return '#1E1B4B';
  };

  // Map categories to numeric coordinates for genuine Recharts ScatterChart heatmap
  const scatterData = meta.cells.map((c) => ({
    xIdx: meta.xCategories.indexOf(c.x),
    yIdx: meta.yCategories.indexOf(c.y),
    xLabel: c.x,
    yLabel: c.y,
    value: c.value,
    fill: colorFor(c.value),
  }));

  return (
    <div className="space-y-2">
      <div style={{ height }} className="w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 10, right: 20, left: 10, bottom: 10 }}>
            <XAxis
              type="number"
              dataKey="xIdx"
              domain={[-0.5, Math.max(0.5, meta.xCategories.length - 0.5)]}
              ticks={meta.xCategories.map((_, i) => i)}
              tickFormatter={(i: number) => meta.xCategories[i] || ''}
              tick={{ fontSize: 10, fill: 'var(--biz-muted, #64748B)' }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              type="number"
              dataKey="yIdx"
              domain={[-0.5, Math.max(0.5, meta.yCategories.length - 0.5)]}
              ticks={meta.yCategories.map((_, i) => i)}
              tickFormatter={(i: number) => meta.yCategories[i] || ''}
              tick={{ fontSize: 10, fill: 'var(--biz-muted, #64748B)' }}
              width={56}
              axisLine={false}
              tickLine={false}
            />
            <ZAxis range={[650, 650]} />
            <Tooltip
              cursor={false}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const d = payload[0].payload as { xLabel: string; yLabel: string; value: number };
                return (
                  <div className="rounded-lg border border-border bg-white px-3 py-2 text-[11px] shadow">
                    <p className="font-semibold text-on-surface">{d.yLabel} · {d.xLabel}</p>
                    <p className="text-text-secondary">{formatChartValue(d.value, meta.valueUnit)}</p>
                  </div>
                );
              }}
            />
            <Scatter
              data={scatterData}
              shape={(props: unknown) => {
                const p = props as { cx?: number; cy?: number; payload?: { fill?: string } };
                if (typeof p.cx !== 'number' || typeof p.cy !== 'number') return <g />;
                return (
                  <rect
                    x={p.cx - 18}
                    y={p.cy - 11}
                    width={36}
                    height={22}
                    rx={4}
                    fill={p.payload?.fill || '#E0E7FF'}
                  />
                );
              }}
            />
          </ScatterChart>
        </ResponsiveContainer>
      </div>
      <div className="flex items-center justify-between text-[11px] text-text-secondary px-1">
        <span>Range: {formatChartValue(minVal, meta.valueUnit)} – {formatChartValue(maxVal, meta.valueUnit)}</span>
        <span className="flex items-center gap-1">
          <span>Low</span>
          <span className="inline-block h-2.5 w-3 rounded bg-[#C7D2FE]" />
          <span className="inline-block h-2.5 w-3 rounded bg-[#818CF8]" />
          <span className="inline-block h-2.5 w-3 rounded bg-[#4F46E5]" />
          <span className="inline-block h-2.5 w-3 rounded bg-[#1E1B4B]" />
          <span>High</span>
        </span>
      </div>
    </div>
  );
}

function TreemapTile(props: {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  name?: string;
  fill?: string;
  depth?: number;
}) {
  if (props.depth !== 1 || !props.width || !props.height || props.width < 4 || props.height < 4) {
    return <g />;
  }
  return (
    <g>
      <rect
        x={props.x}
        y={props.y}
        width={props.width}
        height={props.height}
        rx={4}
        fill={props.fill || CHART_PALETTE[0]}
        stroke="#FFFFFF"
        strokeWidth={2}
      />
      {props.width > 58 && props.height > 24 && (
        <text
          x={(props.x || 0) + 8}
          y={(props.y || 0) + 18}
          fill="#FFFFFF"
          fontSize={11}
          fontWeight={600}
        >
          {String(props.name || '').slice(0, Math.floor((props.width - 14) / 6.5))}
        </text>
      )}
    </g>
  );
}

function ChartBody({
  spec,
  chartType,
  height,
}: {
  spec: DynamicChartSpec;
  chartType: DynamicChartType;
  height: number;
}) {
  if (chartType === 'heatmap') {
    return <HeatmapView spec={spec} height={height} />;
  }

  const primarySeries = spec.series[0];
  const needsRightAxis = spec.series.some((s) => s.yAxisId === 'right');

  const commonTooltip = (
    <Tooltip
      contentStyle={{
        backgroundColor: '#FFFFFF',
        border: '1px solid #E2E8F0',
        borderRadius: '10px',
        fontSize: '12px',
      }}
      formatter={(val: unknown, name: unknown) => {
        const seriesMeta = spec.series.find((s) => s.label === name || s.key === name);
        return [formatChartValue(Number(val), seriesMeta?.unit || spec.unit), String(name)];
      }}
    />
  );

  if (chartType === 'pie' || chartType === 'donut') {
    const isDonut = chartType === 'donut';
    // Multi-series: render side-by-side Pie/Donut charts so NO series is silently dropped!
    if (spec.series.length > 1) {
      const visibleSeries = spec.series.slice(0, 3);
      return (
        <div
          className={`grid w-full gap-3 ${
            visibleSeries.length === 2 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 sm:grid-cols-3'
          }`}
        >
          {visibleSeries.map((s, sIdx) => (
            <div key={s.key} className="space-y-1">
              <p className="text-center text-[11px] font-semibold text-on-surface-subtle">
                {s.label}
              </p>
              <div style={{ height: Math.max(170, height - 24) }} className="w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={spec.data}
                      dataKey={s.key}
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={isDonut ? '48%' : 0}
                      outerRadius="76%"
                      paddingAngle={isDonut ? 2 : 0}
                    >
                      {spec.data.map((_, idx) => (
                        <Cell
                          key={idx}
                          fill={CHART_PALETTE[(idx + sIdx * 2) % CHART_PALETTE.length]}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        border: '1px solid #E2E8F0',
                        borderRadius: '10px',
                        fontSize: '12px',
                      }}
                      formatter={(val: unknown) => [
                        formatChartValue(Number(val), s.unit || spec.unit),
                        s.label,
                      ]}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
          ))}
        </div>
      );
    }

    const key = primarySeries?.key || 'value';
    return (
      <div style={{ height }} className="w-full">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={spec.data}
              dataKey={key}
              nameKey="name"
              cx="50%"
              cy="48%"
              innerRadius={isDonut ? '48%' : 0}
              outerRadius="78%"
              paddingAngle={isDonut ? 2 : 0}
            >
              {spec.data.map((_, idx) => (
                <Cell key={idx} fill={CHART_PALETTE[idx % CHART_PALETTE.length]} />
              ))}
            </Pie>
            {commonTooltip}
            <Legend wrapperStyle={{ fontSize: '11px' }} />
          </PieChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (chartType === 'radar') {
    return (
      <div style={{ height }} className="w-full">
        <ResponsiveContainer width="100%" height="100%">
          <RadarChart data={spec.data} cx="50%" cy="50%" outerRadius="72%">
            <PolarGrid stroke="#CBD5E1" />
            <PolarAngleAxis dataKey="name" tick={{ fontSize: 10, fill: '#64748B' }} />
            <PolarRadiusAxis
              tick={{ fontSize: 9, fill: '#64748B' }}
              tickFormatter={(v: number) => formatAxisTick(v, spec.unit)}
            />
            {commonTooltip}
            {spec.series.length > 1 && <Legend wrapperStyle={{ fontSize: '11px' }} />}
            {spec.series.map((s, idx) => {
              const color = s.color || CHART_PALETTE[idx % CHART_PALETTE.length];
              return (
                <Radar
                  key={s.key}
                  name={s.label}
                  dataKey={s.key}
                  stroke={color}
                  fill={color}
                  fillOpacity={0.22}
                  strokeWidth={2}
                />
              );
            })}
          </RadarChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (chartType === 'radial_bar') {
    const key = primarySeries?.key || 'value';
    const radialData = spec.data
      .slice(0, 10)
      .map((d, idx) => ({
        name: String(d.name ?? `Item ${idx + 1}`),
        value: Math.max(0, Number(d[key] ?? 0) || 0),
        fill: CHART_PALETTE[idx % CHART_PALETTE.length],
      }))
      .sort((a, b) => a.value - b.value);

    return (
      <div style={{ height }} className="w-full">
        <ResponsiveContainer width="100%" height="100%">
          <RadialBarChart
            cx="42%"
            cy="50%"
            innerRadius="18%"
            outerRadius="92%"
            barSize={14}
            data={radialData}
            startAngle={180}
            endAngle={-180}
          >
            <RadialBar background={{ fill: '#F1F5F9' }} dataKey="value" cornerRadius={6} />
            <Tooltip
              contentStyle={{
                backgroundColor: '#FFFFFF',
                border: '1px solid #E2E8F0',
                borderRadius: '10px',
                fontSize: '12px',
              }}
              formatter={(val: unknown) => [
                formatChartValue(Number(val), primarySeries?.unit || spec.unit),
                primarySeries?.label || 'Value',
              ]}
            />
            <Legend
              iconSize={9}
              layout="vertical"
              verticalAlign="middle"
              align="right"
              wrapperStyle={{ fontSize: '11px', maxWidth: '40%' }}
            />
          </RadialBarChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (chartType === 'treemap') {
    const key = primarySeries?.key || 'value';
    const treeData = spec.data
      .map((d, idx) => ({
        name: String(d.name ?? `Item ${idx + 1}`),
        size: Math.max(0, Number(d[key] ?? 0) || 0),
        fill: CHART_PALETTE[idx % CHART_PALETTE.length],
      }))
      .filter((d) => d.size > 0);

    return (
      <div style={{ height }} className="w-full">
        <ResponsiveContainer width="100%" height="100%">
          <Treemap
            data={treeData}
            dataKey="size"
            nameKey="name"
            stroke="#FFFFFF"
            content={<TreemapTile />}
          >
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const d = payload[0].payload as { name: string; size: number };
                return (
                  <div className="rounded-lg border border-border bg-white px-3 py-2 text-[11px] shadow">
                    <p className="font-semibold text-on-surface">{d.name}</p>
                    <p className="text-text-secondary">
                      {formatChartValue(d.size, primarySeries?.unit || spec.unit)}
                    </p>
                  </div>
                );
              }}
            />
          </Treemap>
        </ResponsiveContainer>
      </div>
    );
  }

  if (chartType === 'funnel') {
    const key = primarySeries?.key || 'value';
    const funnelData = spec.data
      .map((d, idx) => ({
        name: String(d.name ?? `Stage ${idx + 1}`),
        value: Math.max(0, Number(d[key] ?? 0) || 0),
        fill: CHART_PALETTE[idx % CHART_PALETTE.length],
      }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 10);

    return (
      <div style={{ height }} className="w-full">
        <ResponsiveContainer width="100%" height="100%">
          <FunnelChart>
            <Tooltip
              contentStyle={{
                backgroundColor: '#FFFFFF',
                border: '1px solid #E2E8F0',
                borderRadius: '10px',
                fontSize: '12px',
              }}
              formatter={(val: unknown) => [
                formatChartValue(Number(val), primarySeries?.unit || spec.unit),
                primarySeries?.label || 'Value',
              ]}
            />
            <Funnel dataKey="value" data={funnelData} isAnimationActive>
              <LabelList position="right" fill="#334155" stroke="none" dataKey="name" fontSize={11} />
            </Funnel>
          </FunnelChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (chartType === 'waterfall') {
    const key = primarySeries?.key || 'value';
    let running = 0;
    const wfData = spec.data.map((d, idx) => {
      const raw = Number(d[key] ?? 0) || 0;
      const isFirst = idx === 0;
      const delta = isFirst ? raw : raw - running;
      const base = isFirst ? 0 : Math.min(running, raw);
      const heightVal = Math.abs(isFirst ? raw : delta);
      running = raw;
      return {
        name: String(d.name ?? `P${idx + 1}`),
        base,
        deltaHeight: heightVal,
        actual: raw,
        delta,
        fill: isFirst ? CHART_PALETTE[0] : delta >= 0 ? '#0F9D8A' : '#E11D48',
      };
    });

    return (
      <div style={{ height }} className="w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={wfData} margin={{ top: 10, right: 16, left: 6, bottom: 18 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
            <XAxis
              dataKey="name"
              tick={{ fontSize: 10, fill: '#64748B' }}
              interval={wfData.length > 12 ? 'preserveStartEnd' : 0}
              angle={wfData.length > 5 ? -20 : 0}
              textAnchor={wfData.length > 5 ? 'end' : 'middle'}
              height={wfData.length > 5 ? 48 : 28}
            />
            <YAxis
              tick={{ fontSize: 10, fill: '#64748B' }}
              width={48}
              tickFormatter={(v: number) => formatAxisTick(v, spec.unit)}
            />
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const row = payload[0].payload as { name: string; actual: number; delta: number };
                return (
                  <div className="rounded-lg border border-border bg-white px-3 py-2 text-[11px] shadow space-y-0.5">
                    <p className="font-semibold text-on-surface">{row.name}</p>
                    <p className="text-text-secondary">
                      Value: {formatChartValue(row.actual, primarySeries?.unit || spec.unit)}
                    </p>
                    <p className={row.delta >= 0 ? 'text-teal font-semibold' : 'text-error font-semibold'}>
                      Step Change: {row.delta >= 0 ? '+' : ''}
                      {formatChartValue(row.delta, primarySeries?.unit || spec.unit)}
                    </p>
                  </div>
                );
              }}
            />
            <Bar dataKey="base" stackId="wf" fill="transparent" isAnimationActive={false} />
            <Bar dataKey="deltaHeight" stackId="wf" radius={[4, 4, 4, 4]} maxBarSize={36}>
              {wfData.map((entry, idx) => (
                <Cell key={idx} fill={entry.fill} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (chartType === 'horizontal_bar') {
    return (
      <div style={{ height: Math.max(height, Math.min(460, spec.data.length * 28 + 60)) }} className="w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={spec.data} layout="vertical" margin={{ top: 8, right: 20, left: 8, bottom: 8 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
            <XAxis
              type="number"
              tick={{ fontSize: 10, fill: '#64748B' }}
              tickFormatter={(v: number) => formatAxisTick(v, spec.unit)}
            />
            <YAxis
              type="category"
              dataKey="name"
              width={108}
              tick={{ fontSize: 10, fill: '#64748B' }}
            />
            {commonTooltip}
            {spec.series.length > 1 && <Legend wrapperStyle={{ fontSize: '11px' }} />}
            {spec.series.map((s, idx) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                name={s.label}
                fill={s.color || CHART_PALETTE[idx % CHART_PALETTE.length]}
                radius={[0, 4, 4, 0]}
                maxBarSize={24}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (chartType === 'scatter' && spec.scatterKeys) {
    const { xKey, yKey, xLabel, yLabel, nameKey } = spec.scatterKeys;
    return (
      <div style={{ height }} className="w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 10, right: 16, left: 6, bottom: 16 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
            <XAxis
              type="number"
              dataKey={xKey}
              name={xLabel}
              tick={{ fontSize: 10, fill: '#64748B' }}
              label={{ value: xLabel, position: 'insideBottom', offset: -8, fontSize: 11, fill: '#64748B' }}
            />
            <YAxis
              type="number"
              dataKey={yKey}
              name={yLabel}
              tick={{ fontSize: 10, fill: '#64748B' }}
              width={48}
              label={{ value: yLabel, angle: -90, position: 'insideLeft', fontSize: 11, fill: '#64748B' }}
            />
            <ZAxis range={[60, 120]} />
            <Tooltip
              cursor={{ strokeDasharray: '3 3' }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const row = payload[0].payload as Record<string, unknown>;
                return (
                  <div className="rounded-lg border border-border bg-white px-3 py-2 text-[11px] shadow">
                    {nameKey && row[nameKey] ? (
                      <p className="font-semibold text-on-surface mb-1">{String(row[nameKey])}</p>
                    ) : null}
                    <p className="text-text-secondary">{xLabel}: {Number(row[xKey]).toLocaleString('en-IN')}</p>
                    <p className="text-text-secondary">{yLabel}: {Number(row[yKey]).toLocaleString('en-IN')}</p>
                  </div>
                );
              }}
            />
            <Scatter name={spec.title} data={spec.data} fill={primarySeries?.color || CHART_PALETTE[0]} />
          </ScatterChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (chartType === 'line') {
    return (
      <div style={{ height }} className="w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={spec.data} margin={{ top: 10, right: 16, left: 6, bottom: 12 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
            <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#64748B' }} />
            <YAxis
              yAxisId="left"
              tick={{ fontSize: 10, fill: '#64748B' }}
              width={48}
              tickFormatter={(v: number) => formatAxisTick(v, spec.unit)}
            />
            {needsRightAxis && (
              <YAxis
                yAxisId="right"
                orientation="right"
                tick={{ fontSize: 10, fill: '#64748B' }}
                width={42}
              />
            )}
            {commonTooltip}
            {spec.series.length > 1 && <Legend wrapperStyle={{ fontSize: '11px' }} />}
            {spec.series.map((s, idx) => (
              <Line
                key={s.key}
                yAxisId={s.yAxisId || 'left'}
                type="monotone"
                dataKey={s.key}
                name={s.label}
                stroke={s.color || CHART_PALETTE[idx % CHART_PALETTE.length]}
                strokeWidth={2.5}
                dot={spec.data.length <= 24 ? { r: 3 } : false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (chartType === 'area') {
    return (
      <div style={{ height }} className="w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={spec.data} margin={{ top: 10, right: 16, left: 6, bottom: 12 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
            <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#64748B' }} />
            <YAxis
              tick={{ fontSize: 10, fill: '#64748B' }}
              width={48}
              tickFormatter={(v: number) => formatAxisTick(v, spec.unit)}
            />
            {commonTooltip}
            {spec.series.length > 1 && <Legend wrapperStyle={{ fontSize: '11px' }} />}
            {spec.series.map((s, idx) => {
              const color = s.color || CHART_PALETTE[idx % CHART_PALETTE.length];
              return (
                <Area
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.label}
                  stroke={color}
                  fill={color}
                  fillOpacity={0.18}
                  strokeWidth={2}
                />
              );
            })}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (chartType === 'comparison' || chartType === 'multi_series') {
    return (
      <div style={{ height }} className="w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={spec.data} margin={{ top: 10, right: 16, left: 6, bottom: 12 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
            <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#64748B' }} />
            <YAxis
              yAxisId="left"
              tick={{ fontSize: 10, fill: '#64748B' }}
              width={48}
              tickFormatter={(v: number) => formatAxisTick(v, spec.unit)}
            />
            {needsRightAxis && (
              <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 10, fill: '#64748B' }} width={42} />
            )}
            {commonTooltip}
            <Legend wrapperStyle={{ fontSize: '11px' }} />
            {spec.series.map((s, idx) => {
              const color = s.color || CHART_PALETTE[idx % CHART_PALETTE.length];
              const kind = s.renderAs || (idx === 0 ? 'bar' : 'line');
              if (kind === 'area') {
                return (
                  <Area
                    key={s.key}
                    yAxisId={s.yAxisId || 'left'}
                    type="monotone"
                    dataKey={s.key}
                    name={s.label}
                    stroke={color}
                    fill={color}
                    fillOpacity={0.18}
                  />
                );
              }
              if (kind === 'line') {
                return (
                  <Line
                    key={s.key}
                    yAxisId={s.yAxisId || 'left'}
                    type="monotone"
                    dataKey={s.key}
                    name={s.label}
                    stroke={color}
                    strokeWidth={2.5}
                    dot={{ r: 3 }}
                  />
                );
              }
              return (
                <Bar
                  key={s.key}
                  yAxisId={s.yAxisId || 'left'}
                  dataKey={s.key}
                  name={s.label}
                  fill={color}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={32}
                />
              );
            })}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    );
  }

  // bar | grouped_bar | stacked_bar | histogram
  const isStacked = chartType === 'stacked_bar';
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={spec.data} margin={{ top: 10, right: 16, left: 6, bottom: 18 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
          <XAxis
            dataKey="name"
            tick={{ fontSize: 10, fill: '#64748B' }}
            interval={spec.data.length > 12 ? 'preserveStartEnd' : 0}
            angle={spec.data.length > 5 ? -20 : 0}
            textAnchor={spec.data.length > 5 ? 'end' : 'middle'}
            height={spec.data.length > 5 ? 48 : 28}
          />
          <YAxis
            tick={{ fontSize: 10, fill: '#64748B' }}
            width={48}
            tickFormatter={(v: number) => formatAxisTick(v, spec.unit)}
          />
          {commonTooltip}
          {spec.series.length > 1 && <Legend wrapperStyle={{ fontSize: '11px' }} />}
          {spec.series.map((s, idx) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.label}
              stackId={isStacked ? 'stack' : undefined}
              fill={s.color || CHART_PALETTE[idx % CHART_PALETTE.length]}
              radius={isStacked && idx < spec.series.length - 1 ? [0, 0, 0, 0] : [4, 4, 0, 0]}
              maxBarSize={chartType === 'histogram' ? 60 : 34}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function DynamicChartRenderer({
  spec,
  compact = false,
  allowTypeSwitch = true,
}: DynamicChartRendererProps) {
  const [activeType, setActiveType] = useState<DynamicChartType>(spec.chart_type);
  const [showTable, setShowTable] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const chartBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setActiveType(spec.chart_type);
  }, [spec.id, spec.chart_type]);

  const switchable = useMemo(() => getSwitchableTypes(spec), [spec]);

  const handleExportCsv = () => {
    const csv = chartDataToCsv(spec);
    if (!csv) return;
    const safeName = spec.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);
    downloadTextFile(`${safeName || 'chart-data'}.csv`, csv, 'text/csv;charset=utf-8');
  };

  const handleDownloadSvg = () => {
    const svg = chartBoxRef.current?.querySelector('svg');
    if (!svg) return;
    const serializer = new XMLSerializer();
    const source = serializer.serializeToString(svg);
    const safeName = spec.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);
    downloadTextFile(`${safeName || 'chart'}.svg`, source, 'image/svg+xml;charset=utf-8');
  };

  const renderContent = (height: number) => (
    <>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-on-surface">{spec.title}</p>
          {spec.subtitle && <p className="text-[11px] text-text-secondary">{spec.subtitle}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {allowTypeSwitch && switchable.length > 1 && (
            <select
              aria-label="Chart type"
              value={activeType}
              onChange={(e) => {
                setShowTable(false);
                setActiveType(e.target.value as DynamicChartType);
              }}
              className="h-7 rounded border border-border bg-white px-1.5 text-[11px] font-medium text-on-surface"
            >
              {switchable.map((tp) => (
                <option key={tp} value={tp}>
                  {tp.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => setShowTable((v) => !v)}
            title="Toggle data table"
            className={`inline-flex h-7 w-7 items-center justify-center rounded border ${
              showTable ? 'border-accent bg-accent-soft text-accent' : 'border-border bg-white text-text-secondary hover:text-on-surface'
            }`}
          >
            <Table2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            title="Export chart data (CSV)"
            className="inline-flex h-7 w-7 items-center justify-center rounded border border-border bg-white text-text-secondary hover:text-on-surface"
          >
            <Download className="h-3.5 w-3.5" />
          </button>
          {activeType !== 'heatmap' && (
            <button
              type="button"
              onClick={handleDownloadSvg}
              title="Download chart image (SVG)"
              className="inline-flex h-7 w-7 items-center justify-center rounded border border-border bg-white text-text-secondary hover:text-on-surface"
            >
              <ImageDown className="h-3.5 w-3.5" />
            </button>
          )}
          {!expanded && (
            <button
              type="button"
              onClick={() => setExpanded(true)}
              title="Expand chart"
              className="inline-flex h-7 w-7 items-center justify-center rounded border border-border bg-white text-text-secondary hover:text-on-surface"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {showTable && spec.data.length > 0 ? (
        <div className="max-h-64 overflow-auto rounded-lg border border-border bg-white">
          <table className="w-full border-collapse text-left text-[11px]">
            <thead className="sticky top-0 bg-surface-subtle border-b border-border">
              <tr>
                {Object.keys(spec.data[0]).map((k) => (
                  <th key={k} className="px-2.5 py-1.5 font-semibold text-on-surface-subtle whitespace-nowrap">
                    {k}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {spec.data.map((row, rIdx) => (
                <tr key={rIdx}>
                  {Object.keys(spec.data[0]).map((k) => (
                    <td key={k} className="px-2.5 py-1.5 tabular-nums whitespace-nowrap text-on-surface">
                      {row[k] === null || row[k] === undefined ? '—' : String(row[k])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div ref={chartBoxRef}>
          <ChartBody spec={spec} chartType={activeType} height={height} />
        </div>
      )}

      {spec.insight && (
        <p className="rounded-lg bg-accent-soft/40 px-2.5 py-1.5 text-[11px] text-on-surface">
          <strong>Key Observation:</strong> {spec.insight}
        </p>
      )}

      {(spec.dataSourceLabel || spec.dataPeriodLabel) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-1.5 text-[10px] text-text-secondary">
          {spec.dataSourceLabel && <span>Source: {spec.dataSourceLabel}</span>}
          {spec.dataPeriodLabel && <span>Period: {spec.dataPeriodLabel}</span>}
        </div>
      )}
    </>
  );

  return (
    <>
      <div className="rounded-xl border border-border bg-surface p-3 space-y-2.5">
        {renderContent(compact ? 210 : 280)}
      </div>

      {expanded && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
          onClick={() => setExpanded(false)}
        >
          <div
            className="relative w-full max-w-5xl rounded-2xl border border-border bg-white p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setExpanded(false)}
              aria-label="Close expanded chart"
              className="absolute right-4 top-4 inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-surface text-text-secondary hover:text-on-surface"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="pr-10 space-y-3">{renderContent(440)}</div>
          </div>
        </div>
      )}
    </>
  );
}
