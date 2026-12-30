import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Database,
  Download,
  Filter,
  KeyRound,
  Loader2,
  Sparkles,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { AdvisorProvider, LanguageCode } from '@contracts/types';
import type { DataBackedRecommendation, DynamicChartSpec } from '@/types/bi';
import { useAdvisorProviders } from '@/api/hooks';
import { useDatasetStore } from '@/services/datasetStore';
import { executeAnalyticalQuery, runAdvisorAudit } from '@/services/biQueryEngine';
import { generateAdvisorNarrative, runGroundedBiChat } from '@/services/aiEngine';
import { downloadTextFile } from '@/services/chartEngine';
import {
  AdvisorProviderSettings,
  FormattedAiText,
  useAdvisorProviderSettings,
} from '@/components/ui';
import { DynamicChartRenderer } from '@/components/charts/DynamicChartRenderer';
import { useTranslatedTextMap } from '@/hooks/useTranslatedCopy';
import { formatINR } from '@/utils/formatters';

export function AdvisorPage() {
  const { i18n } = useTranslation();
  const lang = (i18n.language || 'en') as LanguageCode;
  const providersQ = useAdvisorProviders();
  const { datasets, activeDataset, activeId, setActiveDatasetId } = useDatasetStore();

  const remoteProviders = useMemo<AdvisorProvider[]>(
    () => providersQ.data?.providers ?? [],
    [providersQ.data]
  );
  const aiSettings = useAdvisorProviderSettings(remoteProviders);

  // Advisor Filters (preset + custom range / custom trailing N days)
  const [periodPreset, setPeriodPreset] = useState<'7d' | '30d' | '90d' | '365d' | '730d' | '1095d' | 'all' | 'custom'>('30d');
  const [customFilterType, setCustomFilterType] = useState<'range' | 'days'>('range');
  const [customDays, setCustomDays] = useState<number>(45);
  const [customStartDate, setCustomStartDate] = useState<string>('');
  const [customEndDate, setCustomEndDate] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [areaFilter, setAreaFilter] = useState<string>('all');

  const dsDateBounds = useMemo(() => {
    const seriesDates = activeDataset.dailySeries?.map((d) => d.date).filter(Boolean).sort() || [];
    if (seriesDates.length > 0) {
      return { minDate: seriesDates[0], maxDate: seriesDates[seriesDates.length - 1] };
    }
    const dr = activeDataset.intelligence?.dateRange;
    return { minDate: dr?.start || '', maxDate: dr?.end || '' };
  }, [activeDataset]);

  useEffect(() => {
    if (periodPreset === 'custom' && dsDateBounds.minDate && dsDateBounds.maxDate) {
      if (!customStartDate || customStartDate < dsDateBounds.minDate || customStartDate > dsDateBounds.maxDate) {
        setCustomStartDate(dsDateBounds.minDate);
      }
      if (!customEndDate || customEndDate > dsDateBounds.maxDate || customEndDate < dsDateBounds.minDate) {
        setCustomEndDate(dsDateBounds.maxDate);
      }
    }
  }, [periodPreset, dsDateBounds, customStartDate, customEndDate]);

  const customRangeResolved = useMemo(() => {
    if (periodPreset !== 'custom') return undefined;
    if (customFilterType === 'days') {
      const series = activeDataset.dailySeries || [];
      if (series.length > 0) {
        const sliced = series.slice(-Math.min(series.length, Math.max(1, Math.round(customDays) || 1)));
        return { start: sliced[0].date, end: sliced[sliced.length - 1].date };
      }
      return undefined;
    }
    if (customStartDate || customEndDate) {
      return {
        start: customStartDate || dsDateBounds.minDate,
        end: customEndDate || dsDateBounds.maxDate,
      };
    }
    return undefined;
  }, [periodPreset, customFilterType, customDays, customStartDate, customEndDate, activeDataset.dailySeries, dsDateBounds]);

  const activePeriodText =
    periodPreset === 'custom'
      ? customFilterType === 'days'
        ? `Custom ${customDays}D`
        : customRangeResolved
        ? `${customRangeResolved.start} – ${customRangeResolved.end}`
        : 'Custom Range'
      : periodPreset === 'all'
      ? 'All Records'
      : periodPreset.toUpperCase();

  // Executive AI Briefing state (honest — NEVER fabricates AI text)
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefResult, setBriefResult] = useState<{
    status: 'live_ai' | 'ai_unavailable' | 'ai_error';
    text?: string;
    provider?: string;
    model?: string;
    error?: string;
  } | null>(null);

  // Ask-a-question state
  const [customQuestion, setCustomQuestion] = useState('');
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [qaHistory, setQaHistory] = useState<Array<{
    id: string;
    q: string;
    aiStatus: string;
    provider?: string;
    model?: string;
    aiAnswer?: string;
    error?: string;
    summary: string;
    period: string;
    source: string;
    charts?: DynamicChartSpec[];
  }>>([]);

  // What-If Simulator (grounded directly in selected dataset totals — user enters overhead)
  const [pricePct, setPricePct] = useState(0);
  const [costPct, setCostPct] = useState(0);
  const [demandPct, setDemandPct] = useState(0);
  const [extraDiscountPct, setExtraDiscountPct] = useState(0);
  const [fixedCostInr, setFixedCostInr] = useState(0);

  const availableCategories = useMemo(() => {
    const set = new Set<string>();
    activeDataset.productCatalog?.forEach((p) => set.add(p.category));
    activeDataset.rows.forEach((r) => {
      if (r.category) set.add(r.category);
    });
    return Array.from(set).sort();
  }, [activeDataset]);

  const recommendations: DataBackedRecommendation[] = useMemo(
    () =>
      runAdvisorAudit(activeDataset, {
        periodPreset,
        customDays: periodPreset === 'custom' && customFilterType === 'days' ? customDays : undefined,
        startDate: periodPreset === 'custom' ? customRangeResolved?.start : undefined,
        endDate: periodPreset === 'custom' ? customRangeResolved?.end : undefined,
        category: categoryFilter,
        area: areaFilter,
      }),
    [activeDataset, periodPreset, customFilterType, customDays, customRangeResolved, categoryFilter, areaFilter]
  );

  const advisorUiTexts = useMemo(
    () => [
      'AI Business Advisor & Consultant',
      'Every recommendation is derived from actual dataset calculations — never generic predefined tips.',
      'Generate AI Consultant Briefing',
      'Generating AI Briefing...',
      'Ask',
      'Generating...',
      'Generating reply...',
      'Analysing live store data and preparing a grounded explanation...',
      'Ask Advisor a specific question or request a chart...',
      'Data-Backed Recommendations',
      'What-If Profit Simulator',
      'Observed Evidence',
      'Reasoning',
      'Recommended Action',
      'Impact',
      'Source',
      'Limitations',
      'AI Unavailable · Verified Calculation',
      ...recommendations.flatMap((r) => [r.title, r.observedEvidence, r.reasoning, r.recommendedAction]),
    ],
    [recommendations]
  );
  const txAdv = useTranslatedTextMap(advisorUiTexts, lang);
  const trA = (text: string) => txAdv[text] || text;

  // Real dynamic charts derived from active dataset
  const trendChart = useMemo(() => {
    if (!activeDataset.hasMetric.date || !activeDataset.hasMetric.revenue) return null;
    const res = executeAnalyticalQuery(
      {
        operation: 'time_series',
        metric: 'revenue',
        secondaryMetric: activeDataset.hasMetric.profit ? 'profit' : undefined,
        periodPreset:
          periodPreset === 'all' || periodPreset === 'custom'
            ? 'all_time'
            : (`last_${periodPreset}` as 'last_30d'),
        primaryRange: periodPreset === 'custom' ? customRangeResolved : undefined,
        granularity:
          periodPreset === '365d' ||
          periodPreset === '730d' ||
          periodPreset === '1095d' ||
          periodPreset === 'all' ||
          (periodPreset === 'custom' && customDays > 60)
            ? 'monthly'
            : 'daily',
        requestedChartType: activeDataset.hasMetric.profit ? 'multi_series' : 'line',
        wantsChart: true,
      },
      activeDataset
    );
    return res.chart || null;
  }, [activeDataset, periodPreset, customRangeResolved, customDays]);

  const categoryChart = useMemo(() => {
    if (!activeDataset.hasMetric.category) return null;
    const res = executeAnalyticalQuery(
      {
        operation: 'category_breakdown',
        metric: 'revenue',
        requestedChartType: activeDataset.hasMetric.profit ? 'grouped_bar' : 'bar',
        wantsChart: true,
      },
      activeDataset
    );
    return res.chart || null;
  }, [activeDataset]);

  // Simulator numbers derived from real active dataset
  const baseMetrics = useMemo(() => {
    let rev = 0;
    let cost = 0;
    if (activeDataset.dailySeries?.length) {
      let slice = activeDataset.dailySeries;
      if (periodPreset === 'custom') {
        if (customFilterType === 'days') {
          slice = activeDataset.dailySeries.slice(-Math.min(activeDataset.dailySeries.length, Math.max(1, Math.round(customDays) || 1)));
        } else if (customRangeResolved) {
          slice = activeDataset.dailySeries.filter(
            (d) =>
              (!customRangeResolved.start || d.date >= customRangeResolved.start) &&
              (!customRangeResolved.end || d.date <= customRangeResolved.end)
          );
        }
      } else {
        const days =
          periodPreset === '7d'
            ? 7
            : periodPreset === '90d'
            ? 90
            : periodPreset === '365d'
            ? 365
            : periodPreset === '730d'
            ? 730
            : periodPreset === '1095d'
            ? 1095
            : periodPreset === 'all'
            ? activeDataset.dailySeries.length
            : 30;
        slice = activeDataset.dailySeries.slice(-days);
      }
      rev = slice.reduce((s, d) => s + d.revenue, 0);
      cost = slice.reduce((s, d) => s + d.cost, 0);
    } else {
      rev = activeDataset.rows.reduce((s, r) => s + (r.revenue || 0), 0);
      cost = activeDataset.rows.reduce((s, r) => s + (r.cost || 0), 0);
    }
    return { rev, cost, hasCost: cost > 0 };
  }, [activeDataset, periodPreset, customFilterType, customDays, customRangeResolved]);

  const volFactor = 1 + demandPct / 100;
  const priceFactor = (1 + pricePct / 100) * (1 - extraDiscountPct / 100);
  const simSales = Math.round(baseMetrics.rev * priceFactor * volFactor);
  const simCogs = Math.round(baseMetrics.cost * (1 + costPct / 100) * volFactor);
  const baseNet = baseMetrics.rev - baseMetrics.cost - fixedCostInr;
  const simNet = simSales - simCogs - fixedCostInr;
  const profitDiff = simNet - baseNet;
  const simMargin = simSales > 0 && baseMetrics.hasCost ? Number((((simSales - simCogs) / simSales) * 100).toFixed(1)) : 0;

  const handleGenerateBrief = async () => {
    setBriefLoading(true);
    try {
      const out = await generateAdvisorNarrative({
        dataset: activeDataset,
        language: lang,
        focusQuestion: areaFilter !== 'all' ? `Focus deeply on ${areaFilter}.` : undefined,
      });
      if (out.ok) {
        setBriefResult({ status: 'live_ai', text: out.text, provider: out.provider, model: out.model });
      } else {
        setBriefResult({
          status: out.unavailable ? 'ai_unavailable' : 'ai_error',
          error: out.error,
        });
      }
    } finally {
      setBriefLoading(false);
    }
  };

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = customQuestion.trim();
    if (!q || asking) return;
    setCustomQuestion('');
    setPendingQuestion(q);
    setAsking(true);
    await Promise.race([
      new Promise<void>((r) => requestAnimationFrame(() => r())),
      new Promise<void>((r) => setTimeout(r, 32)),
    ]);
    try {
      const { message } = await runGroundedBiChat({
        question: q,
        dataset: activeDataset,
        language: lang,
        history: [],
        context: { datasetId: activeDataset.id },
      });
      setQaHistory((prev) => [
        {
          id: message.id,
          q,
          aiStatus: message.aiStatus,
          provider: message.provider,
          model: message.model,
          aiAnswer: message.aiAnswer,
          error: message.errorMessage,
          summary: message.verifiedResult?.summaryText || '',
          period: message.dataPeriod,
          source: message.dataSource,
          charts: message.charts,
        },
        ...prev,
      ]);
    } finally {
      setPendingQuestion(null);
      setAsking(false);
    }
  };

  const handleExportAdvisorReport = () => {
    const lines = [
      `# Bizlytics AI Business Advisor Report`,
      `- **Dataset:** ${activeDataset.name}`,
      `- **Period Filter:** ${activePeriodText}`,
      `- **Category Filter:** ${categoryFilter}`,
      `- **Generated:** ${new Date().toISOString()}`,
      '',
    ];
    if (briefResult?.status === 'live_ai' && briefResult.text) {
      lines.push(`## Executive AI Summary (${briefResult.provider} · ${briefResult.model})`, '', briefResult.text, '');
    }
    lines.push('## Data-Backed Recommendations', '');
    recommendations.forEach((r, i) => {
      lines.push(`### ${i + 1}. [${r.priority.toUpperCase()}] ${r.title}`);
      lines.push(`- **Area:** ${r.area}`);
      lines.push(`- **Data Source:** ${r.dataSource}`);
      lines.push(`- **Data Period:** ${r.dataPeriod}`);
      lines.push(`- **Evidence:** ${r.observedEvidence}`);
      lines.push(`- **Reasoning:** ${r.reasoning}`);
      lines.push(`- **Action:** ${r.recommendedAction}`);
      lines.push(`- **Estimated Impact:** ${r.estimatedImpact}`);
      lines.push(`- **Limitations:** ${r.limitations}`, '');
    });
    downloadTextFile(`bizlytics-advisor-${periodPreset}.md`, lines.join('\n'), 'text/markdown;charset=utf-8');
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Top Dataset + Filter Bar */}
      <section className="card-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[18px] font-semibold text-on-surface flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-accent" />
              <span>{trA('AI Business Advisor & Consultant')}</span>
            </h2>
            <p className="text-[13px] text-text-secondary">
              {trA('Every recommendation is derived from actual dataset calculations — never generic predefined tips.')}
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportAdvisorReport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-2 text-[12px] font-semibold text-on-surface hover:border-accent"
          >
            <Download className="h-4 w-4" />
            <span>Export Report (.md)</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex flex-col gap-1 text-[11px] font-semibold text-text-secondary">
            <span className="flex items-center gap-1"><Database className="h-3.5 w-3.5" /> Dataset Source</span>
            <select
              value={activeId}
              onChange={(e) => {
                setActiveDatasetId(e.target.value);
                setCategoryFilter('all');
                setBriefResult(null);
              }}
              className="h-9 rounded-lg border border-border bg-surface px-2.5 text-[12px] font-medium text-on-surface"
            >
              {datasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.sourceKind === 'database' ? 'DB: ' : 'File: '}{d.name}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-[11px] font-semibold text-text-secondary">
            <span className="flex items-center gap-1"><Filter className="h-3.5 w-3.5" /> Analysis Period</span>
            <select
              value={periodPreset}
              onChange={(e) => setPeriodPreset(e.target.value as typeof periodPreset)}
              className="h-9 rounded-lg border border-border bg-surface px-2.5 text-[12px] font-medium text-on-surface"
            >
              <option value="7d">Latest 7 Days</option>
              <option value="30d">Latest 30 Days</option>
              <option value="90d">Latest 90 Days</option>
              <option value="365d">Full Year (365D)</option>
              <option value="730d">Full 2 Years (730D)</option>
              <option value="1095d">Full 3 Years (1,095D)</option>
              <option value="all">All Records</option>
              <option value="custom">Custom Dates / N Days</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 text-[11px] font-semibold text-text-secondary">
            <span>Category Filter</span>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-9 rounded-lg border border-border bg-surface px-2.5 text-[12px] font-medium text-on-surface"
            >
              <option value="all">All Categories</option>
              {availableCategories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-[11px] font-semibold text-text-secondary">
            <span>Focus Area</span>
            <select
              value={areaFilter}
              onChange={(e) => setAreaFilter(e.target.value)}
              className="h-9 rounded-lg border border-border bg-surface px-2.5 text-[12px] font-medium text-on-surface"
            >
              <option value="all">All Areas</option>
              <option value="Sales Recovery">Sales Recovery</option>
              <option value="Products">Products</option>
              <option value="Promotions">Promotions</option>
              <option value="Pricing & Margins">Pricing &amp; Margins</option>
              <option value="Bundling">Bundling</option>
              <option value="Inventory">Inventory</option>
            </select>
          </label>
        </div>

        {periodPreset === 'custom' && (
          <div className="flex flex-wrap items-end gap-3 rounded-xl border border-accent/25 bg-accent-soft/20 p-3 text-[12px]">
            <div className="inline-flex rounded-lg border border-border bg-white p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setCustomFilterType('range')}
                className={`rounded-md px-2.5 py-1 ${customFilterType === 'range' ? 'bg-primary text-white' : 'text-text-secondary'}`}
              >
                Date Range
              </button>
              <button
                type="button"
                onClick={() => setCustomFilterType('days')}
                className={`rounded-md px-2.5 py-1 ${customFilterType === 'days' ? 'bg-primary text-white' : 'text-text-secondary'}`}
              >
                Last N Days
              </button>
            </div>

            {customFilterType === 'range' ? (
              <>
                <label className="flex flex-col gap-1 text-[11px] font-semibold text-text-secondary">
                  <span>From Date</span>
                  <input
                    type="date"
                    value={customStartDate}
                    min={dsDateBounds.minDate}
                    max={customEndDate || dsDateBounds.maxDate}
                    onChange={(e) => setCustomStartDate(e.target.value)}
                    className="h-8 rounded-lg border border-border bg-white px-2.5 text-[12px] text-on-surface"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[11px] font-semibold text-text-secondary">
                  <span>To Date</span>
                  <input
                    type="date"
                    value={customEndDate}
                    min={customStartDate || dsDateBounds.minDate}
                    max={dsDateBounds.maxDate}
                    onChange={(e) => setCustomEndDate(e.target.value)}
                    className="h-8 rounded-lg border border-border bg-white px-2.5 text-[12px] text-on-surface"
                  />
                </label>
              </>
            ) : (
              <label className="flex flex-col gap-1 text-[11px] font-semibold text-text-secondary">
                <span>Custom Trailing Days (1–1,095)</span>
                <input
                  type="number"
                  min={1}
                  max={1095}
                  value={customDays}
                  onChange={(e) => setCustomDays(Math.min(1095, Math.max(1, Number(e.target.value) || 1)))}
                  className="h-8 w-32 rounded-lg border border-border bg-white px-2.5 text-[12px] font-semibold text-on-surface"
                />
              </label>
            )}
          </div>
        )}

        <AdvisorProviderSettings settings={aiSettings} />

        {/* Generate Executive AI Narrative + Ask a Question */}
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={briefLoading}
            onClick={() => void handleGenerateBrief()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-[13px] font-semibold text-white hover:bg-accent disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" />
            <span>{briefLoading ? trA('Generating AI Briefing...') : trA('Generate AI Consultant Briefing')}</span>
          </button>

          <form onSubmit={(e) => void handleAsk(e)} className="flex flex-1 min-w-[260px] gap-2">
            <input
              type="text"
              value={customQuestion}
              onChange={(e) => setCustomQuestion(e.target.value)}
              placeholder={trA('Ask Advisor a specific question or request a chart...')}
              className="flex-1 rounded-lg border border-border bg-surface px-3 py-2 text-[13px] focus:border-accent focus:outline-none"
            />
            <button
              type="submit"
              disabled={!customQuestion.trim() || asking}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-[13px] font-semibold text-white hover:bg-primary disabled:opacity-50"
            >
              {asking ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>{trA('Generating...')}</span>
                </>
              ) : (
                <span>{trA('Ask')}</span>
              )}
            </button>
          </form>
        </div>

        {/* Executive AI Briefing Result (HONEST) */}
        {briefResult && (
          <div
            className={`rounded-xl border p-4 text-[13px] space-y-1.5 ${
              briefResult.status === 'live_ai'
                ? 'border-success/30 bg-success-soft/40 text-on-surface'
                : 'border-warning/40 bg-warning-soft/50 text-on-warning-soft'
            }`}
          >
            {briefResult.status === 'live_ai' ? (
              <>
                <p className="text-[11px] font-bold uppercase text-on-success-soft">
                  Live AI Consultant Briefing · {briefResult.provider} ({briefResult.model})
                </p>
                <FormattedAiText text={briefResult.text || ''} />
              </>
            ) : (
              <div className="space-y-1">
                <p className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>AI service unavailable: {briefResult.error}</span>
                </p>
                <p className="text-[12px]">
                  No fabricated AI summary was generated. Review the verified data-backed recommendations computed deterministically below, or{' '}
                  <Link to="/settings" className="inline-flex items-center gap-0.5 font-semibold underline">
                    <KeyRound className="h-3 w-3" /> configure an AI API key
                  </Link>.
                </p>
              </div>
            )}
          </div>
        )}

        {/* Advisor Q&A Results */}
        {(pendingQuestion || qaHistory.length > 0) && (
          <div className="space-y-3 border-t border-border pt-4">
            {pendingQuestion && (
              <div className="rounded-xl border border-accent/30 bg-surface p-4 space-y-2" role="status" aria-live="polite">
                <p className="text-[13px] font-semibold text-on-surface">Q: {pendingQuestion}</p>
                <div className="flex items-center gap-2 text-[12px] font-semibold text-accent">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>{trA('Generating reply...')}</span>
                </div>
                <p className="text-[11px] text-text-secondary">
                  {trA('Analysing live store data and preparing a grounded explanation...')}
                </p>
              </div>
            )}
            {qaHistory.map((item) => (
              <div key={item.id} className="rounded-xl border border-border bg-surface p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[13px] font-semibold text-on-surface">Q: {item.q}</p>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                    item.aiStatus === 'live_ai' ? 'bg-success-soft text-on-success-soft' : 'bg-warning-soft text-on-warning-soft'
                  }`}>
                    {item.aiStatus === 'live_ai' ? `Live AI · ${item.provider}` : trA('AI Unavailable · Verified Calculation')}
                  </span>
                </div>
                {item.error && (
                  <p className="text-[11px] text-on-warning-soft bg-warning-soft/50 rounded px-2.5 py-1.5">
                    <strong>AI Error:</strong> {item.error}
                  </p>
                )}
                {item.aiAnswer && <FormattedAiText text={item.aiAnswer} />}
                <p className="text-[12px] text-text-secondary">
                  <strong>Verified Calculation ({item.source} · {item.period}):</strong> {item.summary}
                </p>
                {item.charts?.map((c) => (
                  <DynamicChartRenderer key={c.id} spec={c} />
                ))}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Dynamic Charts from Selected Dataset */}
      {(trendChart || categoryChart) && (
        <section className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          {trendChart && <DynamicChartRenderer spec={trendChart} />}
          {categoryChart && <DynamicChartRenderer spec={categoryChart} />}
        </section>
      )}

      {/* Main 2-Column Workspace: Data-Backed Recommendations + What-If Simulator */}
      <section className="grid grid-cols-1 gap-5 xl:grid-cols-12 items-start">
        <div className="xl:col-span-7 flex flex-col gap-4">
          <h3 className="text-[15px] font-semibold text-on-surface">
            {trA('Data-Backed Recommendations')} ({recommendations.length})
          </h3>

          {recommendations.length === 0 ? (
            <div className="card-surface p-6 text-center text-[13px] text-text-secondary">
              No recommendations matched the selected filters. Try broadening the category or focus area.
            </div>
          ) : (
            recommendations.map((rec) => (
              <article key={rec.id} className="card-surface p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                        rec.priority === 'critical'
                          ? 'bg-error-soft text-on-error-soft'
                          : rec.priority === 'high'
                          ? 'bg-warning-soft text-on-warning-soft'
                          : 'bg-accent-soft text-on-accent-soft'
                      }`}
                    >
                      {rec.priority}
                    </span>
                    <span className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-[11px] font-medium text-text-secondary">
                      {rec.area}
                    </span>
                  </div>
                  <span className="text-[11px] text-text-secondary">{rec.dataPeriod}</span>
                </div>

                <h4 className="text-[15px] font-semibold text-on-surface">{trA(rec.title)}</h4>
                <p className="text-[13px] text-on-surface-subtle leading-relaxed">
                  <strong>{trA('Observed Evidence')}:</strong> {trA(rec.observedEvidence)}
                </p>
                <p className="text-[13px] text-on-surface-subtle leading-relaxed">
                  <strong>{trA('Reasoning')}:</strong> {trA(rec.reasoning)}
                </p>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {rec.supportingMetrics.map((m, idx) => (
                    <div key={idx} className="rounded-lg border border-border bg-surface px-2.5 py-1.5">
                      <p className="text-[10px] text-text-secondary truncate">{m.label}</p>
                      <p className="text-[12px] font-bold text-primary tabular-nums truncate">{m.value}</p>
                    </div>
                  ))}
                </div>

                <div className="rounded-lg border border-teal/30 bg-teal-soft/40 px-3 py-2 text-[12px] text-on-teal-soft">
                  <strong>{trA('Recommended Action')}:</strong> {trA(rec.recommendedAction)}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-text-secondary border-t border-border/60 pt-2">
                  <span><strong>{trA('Impact')}:</strong> {rec.estimatedImpact}</span>
                  <span><strong>{trA('Source')}:</strong> {rec.dataSource}</span>
                </div>
                <p className="text-[10px] text-text-secondary">
                  <strong>{trA('Limitations')}:</strong> {rec.limitations}
                </p>
              </article>
            ))
          )}
        </div>

        {/* What-If Profit Simulator */}
        <div className="xl:col-span-5 flex flex-col gap-4">
          <article className="card-surface p-5 space-y-4">
            <header>
              <h3 className="text-[15px] font-semibold text-on-surface">{trA('What-If Profit Simulator')}</h3>
              <p className="text-[12px] text-text-secondary">
                Grounded in {activeDataset.name} ({activePeriodText})
              </p>
            </header>

            {!baseMetrics.hasCost ? (
              <div className="rounded-lg border border-warning/40 bg-warning-soft/50 p-3 text-[12px] text-on-warning-soft">
                Cost/COGS column is not available in the selected dataset. Import a dataset with cost or profit fields to simulate margins accurately.
              </div>
            ) : (
              <>
                <div className="space-y-3.5 text-[12px]">
                  <label className="block">
                    <div className="flex justify-between font-semibold mb-1">
                      <span>Selling Price Change</span>
                      <span className="text-accent tabular-nums">{pricePct > 0 ? '+' : ''}{pricePct}%</span>
                    </div>
                    <input type="range" min={-5} max={10} value={pricePct} onChange={(e) => setPricePct(Number(e.target.value))} className="w-full accent-accent" />
                  </label>
                  <label className="block">
                    <div className="flex justify-between font-semibold mb-1">
                      <span>Supplier Cost Change</span>
                      <span className="text-warning tabular-nums">{costPct > 0 ? '+' : ''}{costPct}%</span>
                    </div>
                    <input type="range" min={-5} max={10} value={costPct} onChange={(e) => setCostPct(Number(e.target.value))} className="w-full accent-primary" />
                  </label>
                  <label className="block">
                    <div className="flex justify-between font-semibold mb-1">
                      <span>Demand Volume Change</span>
                      <span className="text-teal tabular-nums">{demandPct > 0 ? '+' : ''}{demandPct}%</span>
                    </div>
                    <input type="range" min={-15} max={20} value={demandPct} onChange={(e) => setDemandPct(Number(e.target.value))} className="w-full accent-teal" />
                  </label>
                  <label className="block">
                    <div className="flex justify-between font-semibold mb-1">
                      <span>Extra Discount</span>
                      <span className="text-error tabular-nums">{extraDiscountPct}%</span>
                    </div>
                    <input type="range" min={0} max={8} step={0.5} value={extraDiscountPct} onChange={(e) => setExtraDiscountPct(Number(e.target.value))} className="w-full accent-error" />
                  </label>
                  <label className="block">
                    <span className="font-semibold block mb-1">Optional Fixed Overhead (₹, user-entered)</span>
                    <input
                      type="number"
                      min={0}
                      step={10000}
                      value={fixedCostInr}
                      onChange={(e) => setFixedCostInr(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full rounded-lg border border-border bg-surface px-3 py-1.5 tabular-nums"
                    />
                  </label>
                </div>

                <div className="rounded-xl border border-border bg-surface p-4 grid grid-cols-2 gap-3 text-[12px]">
                  <div>
                    <p className="text-[11px] text-text-secondary">Base Net Operating</p>
                    <p className="text-[16px] font-bold text-on-surface tabular-nums">{formatINR(baseNet)}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-text-secondary">Scenario Net Operating</p>
                    <p className="text-[16px] font-bold text-teal tabular-nums">{formatINR(simNet)}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-text-secondary">Net Difference</p>
                    <p className={`text-[15px] font-bold tabular-nums ${profitDiff >= 0 ? 'text-teal' : 'text-error'}`}>
                      {profitDiff >= 0 ? '+' : ''}{formatINR(profitDiff)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-text-secondary">Scenario Gross Margin</p>
                    <p className="text-[15px] font-bold text-primary tabular-nums">{simMargin}%</p>
                  </div>
                </div>
                <p className="text-[11px] text-text-secondary">
                  Illustrative scenario model separating variable COGS ({formatINR(simCogs)}) from fixed overhead ({formatINR(fixedCostInr)}).
                </p>
              </>
            )}
          </article>
        </div>
      </section>
    </div>
  );
}
