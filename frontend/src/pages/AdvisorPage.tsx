import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, ExternalLink, Globe, KeyRound, Mic, MicOff, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ActionDecision, AdvisorAskResponse, AdvisorProvider, LanguageCode } from '@contracts/types';
import {
  useAdvisorProviders,
  useAdvisorRecommendations,
  useAskAdvisor,
  useProfitIntelligence,
  useRespondAdvisorAction,
} from '@/api/hooks';
import { setAppLanguage, SUPPORTED_LANGUAGES } from '@/i18n';
import { isSarvamConfigured, transcribeWithSarvam, translateWithSarvam } from '@/services/sarvam';
import { RecommendationPanel, StateBoundary } from '@/components/ui';
import { formatINR } from '@/utils/formatters';

const SUPERMARKET_PROMPTS = [
  'Why did my profit decrease?',
  'What should I reorder tomorrow?',
  'Which products are approaching expiry?',
  'Which products are not selling?',
  'Which products have the highest profit margins?',
];

export function AdvisorPage() {
  const { t, i18n } = useTranslation();
  const providersQ = useAdvisorProviders();
  const recQ = useAdvisorRecommendations();
  const profitQ = useProfitIntelligence('30d');
  const askMut = useAskAdvisor();
  const respondMut = useRespondAdvisorAction();

  const [question, setQuestion] = useState('');
  const [thread, setThread] = useState<AdvisorAskResponse[]>([]);
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Multi-provider AI settings (stored only in this browser).
  const providers = useMemo<AdvisorProvider[]>(() => providersQ.data?.providers ?? [], [providersQ.data]);
  const [providerId, setProviderId] = useState<string>(() => {
    try {
      return localStorage.getItem('bizlytics_ai_provider') || '';
    } catch {
      return '';
    }
  });
  const [apiKey, setApiKey] = useState<string>(() => {
    try {
      return localStorage.getItem('bizlytics_ai_api_key') || '';
    } catch {
      return '';
    }
  });
  const [model, setModel] = useState<string>(() => {
    try {
      return localStorage.getItem('bizlytics_ai_model') || '';
    } catch {
      return '';
    }
  });
  const [showKey, setShowKey] = useState(false);

  useEffect(() => {
    if (!providerId && providers.length > 0) {
      const preferred = providers.find((p) => p.server_key_configured) ?? providers[0];
      setProviderId(preferred.id);
    }
  }, [providerId, providers]);

  useEffect(() => {
    try {
      if (providerId) localStorage.setItem('bizlytics_ai_provider', providerId);
      if (apiKey) localStorage.setItem('bizlytics_ai_api_key', apiKey);
      else localStorage.removeItem('bizlytics_ai_api_key');
      if (model) localStorage.setItem('bizlytics_ai_model', model);
      else localStorage.removeItem('bizlytics_ai_model');
    } catch {
      // ignore storage failures
    }
  }, [providerId, apiKey, model]);

  const activeProvider = providers.find((p) => p.id === providerId) ?? null;

  const handleProviderChange = (nextId: string) => {
    setProviderId(nextId);
    const next = providers.find((p) => p.id === nextId);
    setModel(next?.default_model ?? '');
  };

  // Interactive What-If Profit Simulator state
  const [pricePct, setPricePct] = useState(0);
  const [costPct, setCostPct] = useState(0);
  const [demandPct, setDemandPct] = useState(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const lang = (i18n.language || 'en') as LanguageCode;
  const sarvamReady = isSarvamConfigured();

  const baseSales = profitQ.data?.summary.net_sales_inr || 4694834;
  const baseCogs = profitQ.data?.summary.cogs_inr || 3639560;
  const simSales = Math.round(baseSales * (1 + pricePct / 100) * (1 + demandPct / 100));
  const simCogs = Math.round(baseCogs * (1 + costPct / 100) * (1 + demandPct / 100));
  const simProfit = simSales - simCogs;
  const simMargin = simSales > 0 ? ((simProfit / simSales) * 100).toFixed(1) : '0.0';

  const handleAsk = async (qText: string) => {
    const clean = qText.trim();
    if (!clean) return;
    setQuestion('');
    setVoiceNote(null);

    const res = await askMut.mutateAsync({
      question: clean,
      language: lang,
      provider: providerId || undefined,
      api_key: apiKey.trim() || undefined,
      model: model.trim() || undefined,
    });
    let answerText = res.answer;
    if (lang !== 'en' && sarvamReady) {
      const tx = await translateWithSarvam(res.answer, lang, 'en');
      answerText = tx.translatedText;
    }
    setThread((prev) => [...prev, { ...res, answer: answerText }]);
  };

  const handleVoice = async () => {
    if (listening) {
      mediaRecorderRef.current?.stop();
      setListening(false);
      return;
    }
    if (sarvamReady && navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const rec = new MediaRecorder(stream);
        const chunks: BlobPart[] = [];
        mediaRecorderRef.current = rec;
        setListening(true);
        setVoiceNote('Recording via Sarvam Saaras voice AI... tap Voice again to stop.');
        rec.ondataavailable = (ev) => {
          if (ev.data.size > 0) chunks.push(ev.data);
        };
        rec.onstop = async () => {
          stream.getTracks().forEach((tr) => tr.stop());
          const stt = await transcribeWithSarvam(new Blob(chunks, { type: 'audio/webm' }), lang);
          if (stt?.transcript) setQuestion(stt.transcript);
          setVoiceNote(stt?.transcript ? 'Captured via Sarvam Voice STT' : 'Stopped recording.');
          setListening(false);
        };
        rec.start();
        return;
      } catch {
        setListening(false);
      }
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => { lang: string; start: () => void; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onerror: () => void; onend: () => void };
      webkitSpeechRecognition?: new () => { lang: string; start: () => void; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onerror: () => void; onend: () => void };
    };
    const Rec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Rec) {
      setQuestion(SUPERMARKET_PROMPTS[1]);
      setVoiceNote('Browser mic unavailable here — filled sample supermarket question.');
      return;
    }
    const r = new Rec();
    r.lang = `${lang}-IN`;
    setListening(true);
    r.onresult = (e) => {
      setQuestion(e.results[0]?.[0]?.transcript || '');
      setListening(false);
    };
    r.onerror = () => setListening(false);
    r.onend = () => setListening(false);
    r.start();
  };

  const handleDecision = async (payload: { actionId: string; decision: ActionDecision; note?: string }) => {
    const rec = await respondMut.mutateAsync({
      actionId: payload.actionId,
      body: { decision: payload.decision, note: payload.note },
    });
    setToastMsg(`Decision "${rec.status}" recorded for "${rec.title}".`);
  };

  const data = recQ.data;
  const isEmpty = !recQ.isLoading && !recQ.isError && (!data || data.recommendations.length === 0);

  return (
    <StateBoundary
      isLoading={recQ.isLoading}
      isError={recQ.isError}
      isEmpty={isEmpty}
      dataQuality={data?.data_quality}
      onRetry={() => void recQ.refetch()}
    >
      <div className="flex flex-col gap-6">
        {toastMsg && (
          <div role="status" className="flex items-center justify-between rounded-xl border border-success/30 bg-success-soft px-4 py-2.5 text-[13px] font-medium text-on-success-soft">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-success" />
              {toastMsg}
            </span>
            <button type="button" onClick={() => setToastMsg(null)} className="text-xs font-semibold underline">
              Dismiss
            </button>
          </div>
        )}

        {/* Top Ask Bizlytics Card (matching Stitch 9._ai_business_advisor) */}
        <section className="card-surface p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-accent" />
              <h2 className="text-[15px] font-semibold text-on-surface">Ask Bizlytics about your business...</h2>
            </div>

            <div className="flex items-center gap-2">
              {data && (
                <span className="rounded-full bg-surface-subtle px-2.5 py-1 text-[11px] font-semibold text-text-secondary">
                  {data.ai_engine === 'gemini' ? 'AI + Python Analytics' : 'Deterministic Analytics Mode'}
                </span>
              )}
              <div className="relative flex items-center">
                <Globe className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-text-secondary" />
                <select
                  aria-label="Advisor language"
                  value={lang}
                  onChange={(e) => setAppLanguage(e.target.value as LanguageCode)}
                  className="h-8 rounded-lg border border-border bg-surface pl-7 pr-2 text-[12px] font-medium"
                >
                  {SUPPORTED_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.nativeLabel}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Multi-provider AI controls */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-surface p-3.5 sm:grid-cols-12">
            <label className="flex flex-col gap-1 sm:col-span-4">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-text-secondary">AI Provider</span>
              <select
                aria-label="AI provider"
                value={providerId}
                onChange={(e) => handleProviderChange(e.target.value)}
                className="h-9 rounded-lg border border-border bg-surface-card px-2.5 text-[13px] font-medium text-on-surface"
              >
                {providers.length === 0 && <option value="gemini">Google Gemini</option>}
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                    {p.server_key_configured ? ' · server key' : ''}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 sm:col-span-3">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-text-secondary">Model</span>
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder={activeProvider?.default_model ?? 'default model'}
                className="h-9 rounded-lg border border-border bg-surface-card px-2.5 text-[13px] text-on-surface placeholder:text-text-secondary"
              />
            </label>

            <label className="flex flex-col gap-1 sm:col-span-5">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
                API Key{' '}
                {activeProvider?.server_key_configured && (
                  <span className="font-normal normal-case text-success">· server key configured</span>
                )}
              </span>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <KeyRound className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-secondary" />
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={
                      activeProvider?.server_key_configured
                        ? 'Optional — server key will be used'
                        : `Paste your ${activeProvider?.label ?? 'provider'} key`
                    }
                    className="h-9 w-full rounded-lg border border-border bg-surface-card pl-8 pr-2 text-[13px] text-on-surface placeholder:text-text-secondary"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  className="h-9 rounded-lg border border-border bg-surface-card px-2.5 text-[12px] font-semibold text-on-surface-subtle hover:border-accent"
                >
                  {showKey ? 'Hide' : 'Show'}
                </button>
              </div>
            </label>

            {activeProvider && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-text-secondary sm:col-span-12">
                <span>{activeProvider.notes}</span>
                <a
                  href={activeProvider.key_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-accent hover:underline"
                >
                  Get an API key <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAsk(question);
            }}
            className="flex flex-col sm:flex-row gap-2.5"
          >
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={t('advisor.placeholder')}
              className="flex-1 rounded-lg border border-border bg-surface px-4 py-2.5 text-[14px] text-on-surface placeholder:text-text-secondary focus:border-accent focus:outline-none"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void handleVoice()}
                className={`touch-target inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2.5 text-[13px] font-semibold ${
                  listening
                    ? 'bg-error text-white'
                    : 'border border-border bg-white text-on-surface hover:bg-surface-subtle'
                }`}
              >
                {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                <span>{t('advisor.voiceBtn')}</span>
              </button>
              <button
                type="submit"
                disabled={!question.trim() || askMut.isPending}
                className="touch-target rounded-lg bg-accent px-5 py-2.5 text-[13px] font-semibold text-white hover:bg-primary disabled:opacity-50"
              >
                {askMut.isPending ? 'Thinking...' : t('advisor.askBtn')}
              </button>
            </div>
          </form>

          {voiceNote && <p className="text-[12px] font-medium text-accent">{voiceNote}</p>}

          <div className="flex flex-wrap gap-2">
            {SUPERMARKET_PROMPTS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => void handleAsk(p)}
                className="rounded-full border border-border bg-surface px-3 py-1.5 text-[12px] font-medium text-on-surface hover:border-accent"
              >
                {p}
              </button>
            ))}
          </div>

          {thread.length > 0 && (
            <div className="space-y-4 border-t border-border pt-4">
              {thread.map((msg) => (
                <div key={msg.query_id} className="space-y-2.5">
                  <p className="text-[12px] font-semibold text-text-secondary">Q: {msg.question}</p>
                  <div className="rounded-xl border border-border bg-surface p-3.5 text-[14px] leading-relaxed text-on-surface">
                    {msg.answer}
                  </div>
                  <p className="text-[11px] text-text-secondary">
                    {msg.ai_provider
                      ? `Answered via ${providers.find((p) => p.id === msg.ai_provider)?.label ?? msg.ai_provider}${
                          msg.ai_model ? ` · ${msg.ai_model}` : ''
                        }`
                      : 'Answered by the built-in deterministic analytics engine'}
                    {msg.fallback_reason ? ` — ${msg.fallback_reason}` : ''}
                  </p>
                  <RecommendationPanel
                    recommendation={msg.recommendation}
                    showDecisionControls
                    isSubmitting={respondMut.isPending}
                    onRespond={(payload) => void handleDecision(payload)}
                  />
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 2-Column Workspace: Analyst Findings (7 cols) + What-If Profit Simulator (5 cols) */}
        <section className="grid grid-cols-1 gap-5 xl:grid-cols-12 items-start">
          <div className="xl:col-span-7 flex flex-col gap-4">
            <h2 className="text-[15px] font-semibold text-on-surface">Analyst Findings &amp; Action Plan</h2>
            {data?.recommendations.map((rec) => (
              <RecommendationPanel
                key={rec.action_id}
                recommendation={rec}
                showDecisionControls
                isSubmitting={respondMut.isPending}
                onRespond={(payload) => void handleDecision(payload)}
              />
            ))}
          </div>

          {/* Interactive What-If Profit Simulator */}
          <div className="xl:col-span-5 flex flex-col gap-4">
            <article className="card-surface p-5 space-y-5">
              <header>
                <h2 className="text-[15px] font-semibold text-on-surface">What-If Profit Simulator</h2>
                <p className="text-[12px] text-text-secondary">
                  Test selling price, supplier cost, and demand changes against your 30-day store numbers
                </p>
              </header>

              <div className="space-y-4">
                <div>
                  <div className="mb-1 flex justify-between text-[12px] font-semibold">
                    <span>Selling Price Adjustment</span>
                    <span className="text-accent tabular-nums">
                      {pricePct > 0 ? '+' : ''}
                      {pricePct}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-5}
                    max={10}
                    value={pricePct}
                    onChange={(e) => setPricePct(Number(e.target.value))}
                    className="w-full accent-accent cursor-pointer"
                  />
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-[12px] font-semibold">
                    <span>Supplier Purchase Cost Change</span>
                    <span className="text-warning tabular-nums">
                      {costPct > 0 ? '+' : ''}
                      {costPct}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-5}
                    max={10}
                    value={costPct}
                    onChange={(e) => setCostPct(Number(e.target.value))}
                    className="w-full accent-primary cursor-pointer"
                  />
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-[12px] font-semibold">
                    <span>Expected Customer Demand</span>
                    <span className="text-on-teal-soft tabular-nums">
                      {demandPct > 0 ? '+' : ''}
                      {demandPct}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-15}
                    max={20}
                    value={demandPct}
                    onChange={(e) => setDemandPct(Number(e.target.value))}
                    className="w-full accent-teal cursor-pointer"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-border bg-surface p-4 space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-[11px] font-medium text-text-secondary">Projected 30D Revenue</p>
                    <p className="mt-0.5 text-[20px] font-bold text-primary tabular-nums">
                      {formatINR(simSales)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-text-secondary">Projected Gross Profit</p>
                    <p className="mt-0.5 text-[20px] font-bold text-teal tabular-nums">
                      {formatINR(simProfit)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-between border-t border-border pt-2.5 text-[12px]">
                  <span className="text-text-secondary">Estimated Gross Margin</span>
                  <span className="font-bold text-on-surface tabular-nums">{simMargin}%</span>
                </div>
              </div>
            </article>

            {data && data.decision_log.length > 0 && (
              <article className="card-surface p-5 space-y-3">
                <h3 className="text-[15px] font-semibold text-on-surface">Store Decision Log</h3>
                <div className="space-y-2">
                  {data.decision_log.map((d) => (
                    <div
                      key={d.decision_id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-[12px]"
                    >
                      <span className="font-medium text-on-surface truncate">{d.title}</span>
                      <span className="shrink-0 rounded-full bg-white border border-border px-2 py-0.5 font-semibold uppercase text-text-secondary">
                        {d.status}
                      </span>
                    </div>
                  ))}
                </div>
              </article>
            )}
          </div>
        </section>
      </div>
    </StateBoundary>
  );
}
