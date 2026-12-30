import type { ChartUnit, DynamicChartSpec, DynamicChartType } from '@/types/bi';

export const CHART_PALETTE = [
  '#4F46E5', // indigo
  '#0F9D8A', // teal
  '#172554', // navy
  '#D97706', // amber
  '#E11D48', // rose
  '#0284C7', // sky
  '#7C3AED', // violet
  '#64748B', // slate
  '#16A34A', // green
  '#EA580C', // orange
];

export const ALL_CHART_TYPES: Array<{ id: DynamicChartType; label: string }> = [
  { id: 'bar', label: 'Bar' },
  { id: 'horizontal_bar', label: 'Horizontal Bar' },
  { id: 'grouped_bar', label: 'Grouped Bar' },
  { id: 'stacked_bar', label: 'Stacked Bar' },
  { id: 'line', label: 'Line' },
  { id: 'area', label: 'Area' },
  { id: 'pie', label: 'Pie' },
  { id: 'donut', label: 'Donut' },
  { id: 'comparison', label: 'Comparison' },
  { id: 'multi_series', label: 'Multi-Series' },
  { id: 'radar', label: 'Radar' },
  { id: 'radial_bar', label: 'Radial Bar' },
  { id: 'treemap', label: 'Treemap' },
  { id: 'funnel', label: 'Funnel' },
  { id: 'waterfall', label: 'Waterfall' },
  { id: 'scatter', label: 'Scatter' },
  { id: 'histogram', label: 'Histogram' },
  { id: 'heatmap', label: 'Heatmap' },
];

export function formatChartValue(value: number | null | undefined, unit: ChartUnit): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  if (unit === 'INR') {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0,
    }).format(Math.round(value));
  }
  if (unit === 'pct') return `${Number(value.toFixed(1))}%`;
  if (unit === 'days') return `${Number(value.toFixed(1))}d`;
  if (unit === 'orders') return `${Math.round(value).toLocaleString('en-IN')} orders`;
  if (unit === 'units') return `${Number(value.toFixed(1)).toLocaleString('en-IN')} units`;
  return Number(value.toFixed(2)).toLocaleString('en-IN');
}

export function formatAxisTick(value: number, unit: ChartUnit): string {
  if (unit === 'INR') {
    const abs = Math.abs(value);
    if (abs >= 10_000_000) return `₹${(value / 10_000_000).toFixed(1)}Cr`;
    if (abs >= 100_000) return `₹${(value / 100_000).toFixed(1)}L`;
    if (abs >= 1_000) return `₹${Math.round(value / 1_000)}k`;
    return `₹${Math.round(value)}`;
  }
  if (unit === 'pct') return `${Math.round(value)}%`;
  if (unit === 'days') return `${Math.round(value)}d`;
  if (Math.abs(value) >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(Math.round(value * 10) / 10);
}

/**
 * Detects an explicitly requested chart type from natural language.
 */
export function detectRequestedChartType(question: string): DynamicChartType | null {
  const q = question.toLowerCase();
  if (q.includes('heatmap') || q.includes('heat map') || q.includes('matrix')) return 'heatmap';
  if (q.includes('histogram') || q.includes('frequency distribution')) return 'histogram';
  if (q.includes('scatter') || q.includes('correlation')) return 'scatter';
  if (q.includes('treemap') || q.includes('tree map')) return 'treemap';
  if (q.includes('waterfall') || q.includes('bridge chart') || q.includes('variance chart')) return 'waterfall';
  if (q.includes('funnel')) return 'funnel';
  if (q.includes('radial bar') || q.includes('radial gauge') || q.includes('radial chart') || /\bradial\b/.test(q)) return 'radial_bar';
  if (q.includes('radar') || q.includes('spider chart') || q.includes('spider graph') || q.includes('web chart') || q.includes('polar chart') || /\bspider\b/.test(q)) return 'radar';
  if (q.includes('horizontal bar') || q.includes('horizontal chart') || q.includes('horizontal graph') || /\bhbar\b/.test(q)) return 'horizontal_bar';
  if (q.includes('donut') || q.includes('doughnut') || q.includes('ring chart')) return 'donut';
  if (q.includes('pie chart') || q.includes('pie graph') || /\bpie\b/.test(q)) return 'pie';
  if (q.includes('stacked bar') || q.includes('stacked chart') || q.includes('stacked')) return 'stacked_bar';
  if (q.includes('grouped bar') || q.includes('side by side') || q.includes('side-by-side')) return 'grouped_bar';
  if (q.includes('area chart') || q.includes('area graph') || /\barea\b/.test(q)) return 'area';
  if (q.includes('multi-series') || q.includes('multi series') || q.includes('multiple lines')) return 'multi_series';
  if (q.includes('line chart') || q.includes('line graph') || /\b(line|spline|curve|trendline)\b/.test(q)) return 'line';
  if (q.includes('bar chart') || q.includes('bar graph') || q.includes('column chart') || /\b(bar|column)\b/.test(q)) return 'bar';
  return null;
}

export function userAskedForChart(question: string): boolean {
  const q = question.toLowerCase();
  return (
    detectRequestedChartType(question) !== null ||
    /\b(chart|charts|graph|graphs|plot|draw|visual|visualize|visualise|diagram|make.*graph|create.*graph|generate.*graph|build.*graph|show.*graph|make.*chart|create.*chart|generate.*chart|show me|display|trend|compare|vs|versus|contribution|breakdown|distribution|ഗ്രാഫ്|ग्राफ|चार्ट)\b/.test(q)
  );
}

/**
 * Builds histogram bins deterministically from an array of numbers.
 */
export function buildHistogramBins(values: number[], targetBins = 8): Array<{ name: string; count: number; min: number; max: number }> {
  const clean = values.filter((v) => Number.isFinite(v));
  if (clean.length === 0) return [];
  const min = Math.min(...clean);
  const max = Math.max(...clean);
  if (min === max) {
    return [{ name: String(Math.round(min)), count: clean.length, min, max }];
  }
  const binsCount = Math.max(3, Math.min(targetBins, Math.ceil(Math.sqrt(clean.length))));
  const step = (max - min) / binsCount;
  const bins = Array.from({ length: binsCount }, (_, i) => {
    const lo = min + i * step;
    const hi = i === binsCount - 1 ? max : lo + step;
    return {
      name: `${formatCompactNumber(lo)}–${formatCompactNumber(hi)}`,
      count: 0,
      min: Number(lo.toFixed(2)),
      max: Number(hi.toFixed(2)),
    };
  });
  for (const v of clean) {
    const idx = Math.min(binsCount - 1, Math.floor((v - min) / step));
    bins[idx].count += 1;
  }
  return bins;
}

function formatCompactNumber(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 100_000) return `${(v / 100_000).toFixed(1)}L`;
  if (abs >= 1_000) return `${(v / 1_000).toFixed(1)}k`;
  return String(Math.round(v));
}

/**
 * Strict validator for AI- or query-generated chart specs so malformed payloads never crash UI.
 */
export function validateChartSpec(raw: unknown): DynamicChartSpec | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<DynamicChartSpec>;
  if (!obj.title || typeof obj.title !== 'string') return null;

  const validTypes: DynamicChartType[] = [
    'line', 'bar', 'horizontal_bar', 'grouped_bar', 'stacked_bar', 'pie', 'donut',
    'area', 'scatter', 'histogram', 'heatmap', 'comparison', 'multi_series',
    'radar', 'radial_bar', 'treemap', 'funnel', 'waterfall',
  ];
  const chartType: DynamicChartType =
    obj.chart_type && validTypes.includes(obj.chart_type) ? obj.chart_type : 'bar';

  if (chartType === 'heatmap') {
    if (!obj.heatmapMeta || !Array.isArray(obj.heatmapMeta.cells) || obj.heatmapMeta.cells.length === 0) {
      return null;
    }
    return {
      id: obj.id || `cht_${Date.now()}`,
      chart_type: 'heatmap',
      title: obj.title,
      subtitle: obj.subtitle || '',
      unit: obj.unit || 'INR',
      data: Array.isArray(obj.data) ? obj.data : [],
      series: Array.isArray(obj.series) ? obj.series : [],
      heatmapMeta: obj.heatmapMeta,
      insight: obj.insight,
      dataSourceLabel: obj.dataSourceLabel,
      dataPeriodLabel: obj.dataPeriodLabel,
    };
  }

  if (!Array.isArray(obj.data) || obj.data.length === 0) return null;

  const series =
    Array.isArray(obj.series) && obj.series.length > 0
      ? obj.series.map((s, idx) => ({
          ...s,
          color: s.color || CHART_PALETTE[idx % CHART_PALETTE.length],
        }))
      : inferSeriesFromData(obj.data, obj.unit || 'number');

  if (series.length === 0 && chartType !== 'scatter') return null;

  return {
    id: obj.id || `cht_${Date.now()}`,
    chart_type: chartType,
    title: obj.title,
    subtitle: obj.subtitle || '',
    x_label: obj.x_label,
    y_label: obj.y_label,
    y_right_label: obj.y_right_label,
    unit: obj.unit || 'number',
    data: obj.data,
    series,
    scatterKeys: obj.scatterKeys,
    insight: obj.insight,
    dataSourceLabel: obj.dataSourceLabel,
    dataPeriodLabel: obj.dataPeriodLabel,
  };
}

function inferSeriesFromData(
  data: Array<Record<string, string | number | null>>,
  unit: ChartUnit
): DynamicChartSpec['series'] {
  const first = data[0];
  if (!first) return [];
  const skip = new Set(['name', 'label', 'date', 'category', 'x']);
  return Object.entries(first)
    .filter(([k, v]) => !skip.has(k) && typeof v === 'number')
    .map(([k], idx) => ({
      key: k,
      label: k.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      color: CHART_PALETTE[idx % CHART_PALETTE.length],
      unit,
    }));
}

export function chartDataToCsv(spec: DynamicChartSpec): string {
  if (spec.chart_type === 'heatmap' && spec.heatmapMeta) {
    const lines = ['Row,Column,Value'];
    spec.heatmapMeta.cells.forEach((c) => {
      lines.push(`"${c.y.replace(/"/g, '""')}","${c.x.replace(/"/g, '""')}",${c.value}`);
    });
    return lines.join('\n');
  }
  if (!spec.data || spec.data.length === 0) return '';
  const keys = Array.from(new Set(spec.data.flatMap((r) => Object.keys(r))));
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [
    keys.map(esc).join(','),
    ...spec.data.map((row) => keys.map((k) => esc(row[k])).join(',')),
  ].join('\n');
}

export function downloadTextFile(filename: string, content: string, mime = 'text/csv;charset=utf-8'): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
