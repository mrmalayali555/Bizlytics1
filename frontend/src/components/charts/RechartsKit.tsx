import { useId } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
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
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';

export const RECHARTS_PALETTE = [
  '#4F46E5', // indigo
  '#0F9D8A', // teal
  '#172554', // navy
  '#D97706', // amber
  '#E11D48', // rose
  '#0284C7', // sky
  '#7C3AED', // violet
  '#64748B', // slate
  '#16A34A', // emerald
  '#EA580C', // orange
];

export interface SeriesDefinition {
  key: string;
  label: string;
  color?: string;
  dashed?: boolean;
  yAxisId?: 'left' | 'right';
  renderAs?: 'bar' | 'line' | 'area';
  stackId?: string;
  fillOpacity?: number;
}

const TOOLTIP_STYLE = {
  backgroundColor: 'var(--biz-card, #FFFFFF)',
  border: '1px solid var(--biz-border, #E2E8F0)',
  borderRadius: '10px',
  boxShadow: '0 8px 24px rgba(15, 23, 42, 0.12)',
  fontSize: '12px',
  color: 'var(--biz-text, #1E293B)',
};

const AXIS_TICK = { fontSize: 11, fill: 'var(--biz-muted, #64748B)' };
const GRID_STROKE = 'var(--biz-grid, #E2E8F0)';

// ---------------------------------------------------------------------------
// 1. BizLineChart
// ---------------------------------------------------------------------------
export function BizLineChart({
  data,
  xKey = 'name',
  series,
  height = 260,
  yTickFormatter,
  tooltipFormatter,
  showLegend = true,
  referenceX,
  referenceLabel,
}: {
  data: Array<Record<string, unknown>>;
  xKey?: string;
  series: SeriesDefinition[];
  height?: number;
  yTickFormatter?: (v: number) => string;
  tooltipFormatter?: (v: number, name: string) => [string, string];
  showLegend?: boolean;
  referenceX?: string;
  referenceLabel?: string;
}) {
  const hasRight = series.some((s) => s.yAxisId === 'right');
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 10, right: 16, left: 4, bottom: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
          <XAxis dataKey={xKey} tick={AXIS_TICK} minTickGap={16} />
          <YAxis yAxisId="left" tick={AXIS_TICK} width={52} tickFormatter={yTickFormatter} />
          {hasRight && <YAxis yAxisId="right" orientation="right" tick={AXIS_TICK} width={44} />}
          <Tooltip contentStyle={TOOLTIP_STYLE} formatter={tooltipFormatter as never} />
          {showLegend && series.length > 1 && <Legend wrapperStyle={{ fontSize: '11px' }} />}
          {referenceX && (
            <ReferenceLine
              x={referenceX}
              yAxisId="left"
              stroke="#94A3B8"
              strokeDasharray="4 4"
              label={referenceLabel ? { value: referenceLabel, position: 'top', fontSize: 10, fill: '#64748B' } : undefined}
            />
          )}
          {series.map((s, idx) => (
            <Line
              key={s.key}
              yAxisId={s.yAxisId || 'left'}
              type="monotone"
              dataKey={s.key}
              name={s.label}
              stroke={s.color || RECHARTS_PALETTE[idx % RECHARTS_PALETTE.length]}
              strokeWidth={2.5}
              strokeDasharray={s.dashed ? '6 4' : undefined}
              dot={data.length <= 24 ? { r: 3 } : false}
              activeDot={{ r: 5 }}
              connectNulls={false}
              isAnimationActive
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. BizAreaChart (with smooth SVG linear gradients)
// ---------------------------------------------------------------------------
export function BizAreaChart({
  data,
  xKey = 'name',
  series,
  height = 260,
  yTickFormatter,
  tooltipFormatter,
  showLegend = true,
  stacked = false,
}: {
  data: Array<Record<string, unknown>>;
  xKey?: string;
  series: SeriesDefinition[];
  height?: number;
  yTickFormatter?: (v: number) => string;
  tooltipFormatter?: (v: number, name: string) => [string, string];
  showLegend?: boolean;
  stacked?: boolean;
}) {
  const uid = useId().replace(/:/g, '');
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 10, right: 16, left: 4, bottom: 8 }}>
          <defs>
            {series.map((s, idx) => {
              const color = s.color || RECHARTS_PALETTE[idx % RECHARTS_PALETTE.length];
              return (
                <linearGradient key={s.key} id={`grad-${uid}-${idx}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={color} stopOpacity={0.32} />
                  <stop offset="95%" stopColor={color} stopOpacity={0.02} />
                </linearGradient>
              );
            })}
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
          <XAxis dataKey={xKey} tick={AXIS_TICK} minTickGap={16} />
          <YAxis tick={AXIS_TICK} width={52} tickFormatter={yTickFormatter} />
          <Tooltip contentStyle={TOOLTIP_STYLE} formatter={tooltipFormatter as never} />
          {showLegend && series.length > 1 && <Legend wrapperStyle={{ fontSize: '11px' }} />}
          {series.map((s, idx) => {
            const color = s.color || RECHARTS_PALETTE[idx % RECHARTS_PALETTE.length];
            return (
              <Area
                key={s.key}
                type="monotone"
                dataKey={s.key}
                name={s.label}
                stackId={stacked ? 'area-stack' : s.stackId}
                stroke={color}
                strokeWidth={2.2}
                fill={`url(#grad-${uid}-${idx})`}
                isAnimationActive
              />
            );
          })}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. BizBarChart (rounded corners, single / grouped / stacked)
// ---------------------------------------------------------------------------
export function BizBarChart({
  data,
  xKey = 'name',
  series,
  height = 260,
  stacked = false,
  yTickFormatter,
  tooltipFormatter,
  showLegend = true,
  maxBarSize = 36,
}: {
  data: Array<Record<string, unknown>>;
  xKey?: string;
  series: SeriesDefinition[];
  height?: number;
  stacked?: boolean;
  yTickFormatter?: (v: number) => string;
  tooltipFormatter?: (v: number, name: string) => [string, string];
  showLegend?: boolean;
  maxBarSize?: number;
}) {
  const rotate = data.length > 6;
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 16, left: 4, bottom: rotate ? 28 : 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
          <XAxis
            dataKey={xKey}
            tick={AXIS_TICK}
            interval={data.length > 14 ? 'preserveStartEnd' : 0}
            angle={rotate ? -20 : 0}
            textAnchor={rotate ? 'end' : 'middle'}
            height={rotate ? 48 : 28}
          />
          <YAxis tick={AXIS_TICK} width={52} tickFormatter={yTickFormatter} />
          <Tooltip contentStyle={TOOLTIP_STYLE} formatter={tooltipFormatter as never} />
          {showLegend && series.length > 1 && <Legend wrapperStyle={{ fontSize: '11px' }} />}
          {series.map((s, idx) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.label}
              stackId={stacked ? 'bar-stack' : s.stackId}
              fill={s.color || RECHARTS_PALETTE[idx % RECHARTS_PALETTE.length]}
              radius={stacked && idx < series.length - 1 ? [0, 0, 0, 0] : [6, 6, 0, 0]}
              maxBarSize={maxBarSize}
              isAnimationActive
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. BizComposedChart (bars + lines + areas + confidence bands + transition)
// ---------------------------------------------------------------------------
export function BizComposedChart({
  data,
  xKey = 'name',
  series,
  height = 280,
  yTickFormatter,
  tooltipFormatter,
  showLegend = true,
  referenceX,
  referenceLabel,
}: {
  data: Array<Record<string, unknown>>;
  xKey?: string;
  series: SeriesDefinition[];
  height?: number;
  yTickFormatter?: (v: number) => string;
  tooltipFormatter?: (v: unknown, name: string) => [string, string];
  showLegend?: boolean;
  referenceX?: string;
  referenceLabel?: string;
}) {
  const hasRight = series.some((s) => s.yAxisId === 'right');
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 14, right: 16, left: 4, bottom: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
          <XAxis dataKey={xKey} tick={AXIS_TICK} minTickGap={16} />
          <YAxis yAxisId="left" tick={AXIS_TICK} width={54} tickFormatter={yTickFormatter} />
          {hasRight && <YAxis yAxisId="right" orientation="right" tick={AXIS_TICK} width={44} />}
          <Tooltip contentStyle={TOOLTIP_STYLE} formatter={tooltipFormatter as never} />
          {showLegend && <Legend wrapperStyle={{ fontSize: '11px' }} />}
          {referenceX && (
            <ReferenceLine
              x={referenceX}
              yAxisId="left"
              stroke="#64748B"
              strokeDasharray="4 4"
              strokeWidth={1.5}
              label={referenceLabel ? { value: referenceLabel, position: 'top', fontSize: 10, fill: '#64748B' } : undefined}
            />
          )}
          {series.map((s, idx) => {
            const color = s.color || RECHARTS_PALETTE[idx % RECHARTS_PALETTE.length];
            const kind = s.renderAs || (idx === 0 ? 'bar' : 'line');
            if (kind === 'area') {
              return (
                <Area
                  key={s.key}
                  yAxisId={s.yAxisId || 'left'}
                  type="monotone"
                  dataKey={s.key}
                  name={s.label}
                  stroke="none"
                  fill={color}
                  fillOpacity={s.fillOpacity ?? 0.2}
                  isAnimationActive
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
                  strokeDasharray={s.dashed ? '6 4' : undefined}
                  dot={data.length <= 28 ? { r: 2.5 } : false}
                  connectNulls={false}
                  isAnimationActive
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
                radius={[5, 5, 0, 0]}
                maxBarSize={32}
                isAnimationActive
              />
            );
          })}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 5. BizPieChart (Pie & Donut)
// ---------------------------------------------------------------------------
export function BizPieChart({
  data,
  dataKey = 'value',
  nameKey = 'name',
  donut = true,
  height = 240,
  tooltipFormatter,
  showLegend = true,
}: {
  data: Array<Record<string, unknown>>;
  dataKey?: string;
  nameKey?: string;
  donut?: boolean;
  height?: number;
  tooltipFormatter?: (v: number, name: string) => [string, string];
  showLegend?: boolean;
}) {
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            dataKey={dataKey}
            nameKey={nameKey}
            cx="50%"
            cy="48%"
            innerRadius={donut ? '50%' : 0}
            outerRadius="78%"
            paddingAngle={donut ? 2 : 0}
            isAnimationActive
          >
            {data.map((_, idx) => (
              <Cell key={idx} fill={RECHARTS_PALETTE[idx % RECHARTS_PALETTE.length]} />
            ))}
          </Pie>
          <Tooltip contentStyle={TOOLTIP_STYLE} formatter={tooltipFormatter as never} />
          {showLegend && <Legend wrapperStyle={{ fontSize: '11px' }} />}
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 6. BizRadarChart (multi-pillar business health & comparison)
// ---------------------------------------------------------------------------
export function BizRadarChart({
  data,
  angleKey = 'metric',
  series,
  height = 260,
  domain = [0, 100],
}: {
  data: Array<Record<string, unknown>>;
  angleKey?: string;
  series: SeriesDefinition[];
  height?: number;
  domain?: [number, number];
}) {
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <RadarChart data={data} cx="50%" cy="50%" outerRadius="74%">
          <PolarGrid stroke={GRID_STROKE} />
          <PolarAngleAxis dataKey={angleKey} tick={AXIS_TICK} />
          <PolarRadiusAxis domain={domain} tick={{ fontSize: 10, fill: '#94A3B8' }} />
          <Tooltip contentStyle={TOOLTIP_STYLE} />
          {series.length > 1 && <Legend wrapperStyle={{ fontSize: '11px' }} />}
          {series.map((s, idx) => {
            const color = s.color || RECHARTS_PALETTE[idx % RECHARTS_PALETTE.length];
            return (
              <Radar
                key={s.key}
                name={s.label}
                dataKey={s.key}
                stroke={color}
                fill={color}
                fillOpacity={0.22}
                strokeWidth={2}
                isAnimationActive
              />
            );
          })}
        </RadarChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 7. BizScatterChart (correlations & quadrant plots)
// ---------------------------------------------------------------------------
export function BizScatterChart({
  data,
  xKey,
  yKey,
  xLabel,
  yLabel,
  nameKey = 'name',
  color = RECHARTS_PALETTE[0],
  height = 260,
}: {
  data: Array<Record<string, unknown>>;
  xKey: string;
  yKey: string;
  xLabel: string;
  yLabel: string;
  nameKey?: string;
  color?: string;
  height?: number;
}) {
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ScatterChart margin={{ top: 10, right: 16, left: 6, bottom: 18 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} />
          <XAxis
            type="number"
            dataKey={xKey}
            name={xLabel}
            tick={AXIS_TICK}
            label={{ value: xLabel, position: 'insideBottom', offset: -10, fontSize: 11, fill: '#64748B' }}
          />
          <YAxis
            type="number"
            dataKey={yKey}
            name={yLabel}
            tick={AXIS_TICK}
            width={50}
            label={{ value: yLabel, angle: -90, position: 'insideLeft', fontSize: 11, fill: '#64748B' }}
          />
          <ZAxis range={[60, 120]} />
          <Tooltip
            cursor={{ strokeDasharray: '3 3' }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const row = payload[0].payload as Record<string, unknown>;
              return (
                <div style={TOOLTIP_STYLE} className="px-3 py-2">
                  {row[nameKey] ? <p className="font-semibold mb-1">{String(row[nameKey])}</p> : null}
                  <p>{xLabel}: {Number(row[xKey]).toLocaleString('en-IN')}</p>
                  <p>{yLabel}: {Number(row[yKey]).toLocaleString('en-IN')}</p>
                </div>
              );
            }}
          />
          <Scatter data={data} fill={color} isAnimationActive />
        </ScatterChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 8. BizRadialBarChart (goal/target progress gauges)
// ---------------------------------------------------------------------------
export function BizRadialBarChart({
  data,
  dataKey = 'value',
  nameKey = 'name',
  height = 200,
  centerValue,
  centerLabel,
}: {
  data: Array<Record<string, unknown>>;
  dataKey?: string;
  nameKey?: string;
  height?: number;
  centerValue?: string;
  centerLabel?: string;
}) {
  return (
    <div style={{ height }} className="relative w-full">
      <ResponsiveContainer width="100%" height="100%">
        <RadialBarChart
          cx="50%"
          cy="55%"
          innerRadius="62%"
          outerRadius="92%"
          barSize={14}
          data={data}
          startAngle={210}
          endAngle={-30}
        >
          <PolarAngleAxis type="number" domain={[0, 100]} angleAxisId={0} tick={false} />
          <RadialBar dataKey={dataKey} cornerRadius={8} background={{ fill: 'var(--biz-grid, #E2E8F0)' }} isAnimationActive />
          <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v: unknown) => [`${Number(v).toFixed(1)}%`, nameKey]} />
        </RadialBarChart>
      </ResponsiveContainer>
      {centerValue && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center pt-2 text-center">
          <span className="text-[22px] font-bold tabular-nums">{centerValue}</span>
          {centerLabel && <span className="text-[11px] text-text-secondary">{centerLabel}</span>}
        </div>
      )}
    </div>
  );
}
