import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, CheckCircle2, Copy, Globe, Loader2, Mic, MicOff, RotateCcw, Sparkles, Square, Volume2 } from 'lucide-react';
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
import {
  ANALYSED_WINDOW_LABEL,
  buildDeterministicFallback,
  getDynamicSuggestedQuestions,
  isGeminiConfigured,
  probeGeminiServerProxy,
  runStoreAiAgent,
} from '@/services/geminiAgent';
import { askProvider } from '@/services/aiProviderClient';
import { isSarvamConfigured, playTtsAudio, probeSarvamServerProxy, stopActiveTts, transcribeWithSarvam, translateWithSarvam } from '@/services/sarvam';
import {
  AdvisorProviderSettings,
  RecommendationPanel,
  StateBoundary,
  useAdvisorProviderSettings,
} from '@/components/ui';
import { formatINR } from '@/utils/formatters';

const SUPERMARKET_PROMPTS = [
  'Why did my sales decrease this week?',
  'Which products should I reorder?',
  'Which products should I stop purchasing?',
  'How much money is tied up in unsold stock?',
  'Which products are expiring soon?',
  'Which categories generate the highest profit?',
  'What should I do to improve sales this month?',
];

export function AdvisorPage() {
  const { t, i18n } = useTranslation();
  const providersQ = useAdvisorProviders();
  const recQ = useAdvisorRecommendations();
  const profitQ = useProfitIntelligence('30d');
  const askMut = useAskAdvisor();
  const respondMut = useRespondAdvisorAction();

  const [question, setQuestion] = useState('');
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [thread, setThread] = useState<AdvisorAskResponse[]>(() => {
    try {
      const raw = localStorage.getItem('bizlytics_advisor_page_thread_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem('bizlytics_advisor_page_thread_v1', JSON.stringify(thread.slice(-15)));
    } catch {
      // ignore
    }
  }, [thread]);
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Multi-provider AI settings (stored only in this browser).
  const remoteProviders = useMemo<AdvisorProvider[]>(() => providersQ.data?.providers ?? [], [providersQ.data]);
  const aiSettings = useAdvisorProviderSettings(remoteProviders);
  const providers = aiSettings.providers;

  // Interactive What-If Profit Simulator state (Fixed + Variable cost separation)
  const [pricePct, setPricePct] = useState(0);
  const [costPct, setCostPct] = useState(0);
  const [demandPct, setDemandPct] = useState(0);
  const [extraDiscountPct, setExtraDiscountPct] = useState(0);
  const [fixedCostInr, setFixedCostInr] = useState(245000); // Demo monthly fixed store overhead (rent, staff, chillers)

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const pendingEndRef = useRef<HTMLDivElement | null>(null);
  const lang = (i18n.language || 'en') as LanguageCode;
  const sarvamReady = isSarvamConfigured();

  const baseSales = profitQ.data?.summary.net_sales_inr || 4694834;
  const baseCogs = profitQ.data?.summary.cogs_inr || 3639560;
  const baseGrossProfit = baseSales - baseCogs;
  const baseNetOperatingProfit = baseGrossProfit - fixedCostInr;
  const baseMargin = baseSales > 0 ? Number(((baseGrossProfit / baseSales) * 100).toFixed(1)) : 0;

  const volFactor = 1 + demandPct / 100;
  const priceFactor = (1 + pricePct / 100) * (1 - extraDiscountPct / 100);
  const simSales = Math.round(baseSales * priceFactor * volFactor);
  const simCogs = Math.round(baseCogs * (1 + costPct / 100) * volFactor);
  const simProfit = simSales - simCogs;
  const simNetOperatingProfit = simProfit - fixedCostInr;
  const profitDiffInr = simNetOperatingProfit - baseNetOperatingProfit;
  const simMarginNum = simSales > 0 ? Number(((simProfit / simSales) * 100).toFixed(1)) : 0;
  const marginDiffPct = Number((simMarginNum - baseMargin).toFixed(1));

  useEffect(() => {
    if (pendingQuestion) {
      const raf = requestAnimationFrame(() => {
        pendingEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'nearest' });
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [pendingQuestion]);

  const handleAsk = async (qText: string) => {
    const clean = qText.trim();
    if (!clean || pendingQuestion || askMut.isPending) return;
    setQuestion('');
    setVoiceNote(null);
    setPendingQuestion(clean);
    await Promise.race([
      new Promise<void>((r) => requestAnimationFrame(() => r())),
      new Promise<void>((r) => setTimeout(r, 32)),
    ]);

    try {
      const res = await askMut.mutateAsync({
        question: clean,
        language: lang,
        ...aiSettings.requestFields,
      });

      const usesGemini =
        aiSettings.providerId === 'gemini' &&
        (isGeminiConfigured() || (await probeGeminiServerProxy()));
      const hasProviderKey = usesGemini || Boolean(aiSettings.apiKey.trim());

      let finalAnswer = res.answer;
      let finalEngine = res.ai_engine;
      let finalFallback = res.fallback_reason ?? null;
      let finalRecommendation = res.recommendation;
      let finalProvider = res.ai_provider ?? (aiSettings.providerId || null);
      let finalModel = res.ai_model ?? (aiSettings.model.trim() || null);

      if (hasProviderKey) {
        try {
          if (usesGemini) {
            const liveAi = await runStoreAiAgent(clean, lang);
            finalAnswer = liveAi.answer;
            finalEngine = liveAi.engine;
            finalProvider = liveAi.engine === 'gemini' ? 'gemini' : null;
            finalModel = liveAi.engine === 'gemini' ? liveAi.modelUsed || 'gemini' : null;
            finalFallback =
              liveAi.engine === 'gemini'
                ? null
                : 'Deterministic Store Analytics fallback used (Gemini key/proxy unavailable or returned fallback).';
            finalRecommendation = {
              ...res.recommendation,
              category: 'AI Business Analysis',
              title: liveAi.recommended_action,
              observed: liveAi.direct_answer || liveAi.answer,
              supporting_data:
                liveAi.supporting_numbers?.map((v, idx) => ({
                  label: `Metric ${idx + 1}`,
                  value: v,
                  source_module: 'Store Analytics',
                })) || res.recommendation.supporting_data,
              why_it_matters: liveAi.explanation || res.recommendation.why_it_matters,
              recommended_action: liveAi.recommended_action,
              route: liveAi.route || res.recommendation.route,
            };
          } else {
            const out = await askProvider({
              providerId: aiSettings.providerId,
              apiKey: aiSettings.apiKey.trim(),
              model: aiSettings.model.trim(),
              baseUrl: aiSettings.baseUrl.trim(),
              question: clean,
              language: lang,
            });
            finalAnswer = out.answer;
            finalEngine = 'analytics_fallback';
            finalFallback = null;
          }
        } catch (err) {
          const raw = err instanceof Error ? err.message : 'Provider call failed';
          finalProvider = null;
          finalModel = null;
          finalFallback = raw.toLowerCase().includes('failed to fetch')
            ? 'Browser blocked direct provider call — fell back to local analytics.'
            : raw;
        }
      } else {
        const det = buildDeterministicFallback(clean, lang);
        finalAnswer = det.answer;
        if (lang !== 'en' && (sarvamReady || (await probeSarvamServerProxy()))) {
          finalAnswer = (await translateWithSarvam(det.answer, lang, 'en')).translatedText;
        }
        finalEngine = 'analytics_fallback';
        finalProvider = null;
        finalModel = null;
        finalFallback = `Calculated offline (${ANALYSED_WINDOW_LABEL}) — no AI LLM invoked.`;
        finalRecommendation = {
          ...res.recommendation,
          category: 'Deterministic Analytics',
          title: det.recommended_action,
          observed: det.direct_answer || finalAnswer,
          supporting_data:
            det.supporting_numbers?.map((v, idx) => ({
              label: `Metric ${idx + 1}`,
              value: v,
              source_module: 'POS & Stock Ledger',
            })) || res.recommendation.supporting_data,
          why_it_matters: det.explanation || res.recommendation.why_it_matters,
          recommended_action: det.recommended_action,
          route: det.route || res.recommendation.route,
        };
      }

      setThread((prev) => [
        ...prev,
        {
          ...res,
          answer: finalAnswer,
          ai_engine: finalEngine,
          is_fallback: finalEngine !== 'gemini',
          ai_provider: finalProvider,
          ai_model: finalModel,
          fallback_reason: finalFallback,
          recommendation: finalRecommendation,
        },
      ]);
    } finally {
      setPendingQuestion(null);
    }
  };

  const handleVoice = async () => {
    if (listening) {
      mediaRecorderRef.current?.stop();
      setListening(false);
      return;
    }
    const canUseSarvamVoice = sarvamReady || (await probeSarvamServerProxy());
    if (canUseSarvamVoice && navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined') {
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

            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-surface border border-border px-2.5 py-1 text-[11px] font-medium text-text-secondary">
                {ANALYSED_WINDOW_LABEL}
              </span>
              {data && (
                <span className="rounded-full bg-surface-subtle px-2.5 py-1 text-[11px] font-semibold text-text-secondary">
                  {isGeminiConfigured() ? 'Gemini Configured' : 'Deterministic Fallback Active'}
                </span>
              )}
              {thread.length > 0 && (
                <button
                  type="button"
                  onClick={() => setThread([])}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-[11px] font-semibold text-text-secondary hover:text-error"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Clear History</span>
                </button>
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

          <AdvisorProviderSettings settings={aiSettings} />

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
                disabled={!question.trim() || askMut.isPending || Boolean(pendingQuestion)}
                className="touch-target inline-flex items-center gap-1.5 rounded-lg bg-accent px-5 py-2.5 text-[13px] font-semibold text-white hover:bg-primary disabled:opacity-50"
              >
                {askMut.isPending || pendingQuestion ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Generating...</span>
                  </>
                ) : (
                  <span>{t('advisor.askBtn')}</span>
                )}
              </button>
            </div>
          </form>

          {voiceNote && <p className="text-[12px] font-medium text-accent">{voiceNote}</p>}

          <div className="flex flex-wrap gap-2">
            {[...getDynamicSuggestedQuestions().map((q) => q.query), ...SUPERMARKET_PROMPTS]
              .filter((v, idx, arr) => arr.indexOf(v) === idx)
              .slice(0, 7)
              .map((p) => (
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

          {(thread.length > 0 || pendingQuestion) && (
            <div className="space-y-4 border-t border-border pt-4">
              {thread.map((msg) => (
                <div key={msg.query_id} className="space-y-2.5">
                  <p className="text-[12px] font-semibold text-text-secondary">Q: {msg.question}</p>
                  <div className="rounded-xl border border-border bg-surface p-3.5 space-y-2.5">
                    <p className="text-[14px] leading-relaxed text-on-surface">{msg.answer}</p>
                    <div className="flex items-center gap-1 border-t border-border/60 pt-2 text-text-secondary">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(msg.answer);
                            setCopiedId(msg.query_id);
                            setTimeout(() => setCopiedId((c) => (c === msg.query_id ? null : c)), 1800);
                          } catch {
                            // ignore
                          }
                        }}
                        aria-label="Copy response"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg hover:bg-surface-card hover:text-on-surface"
                      >
                        {copiedId === msg.query_id ? <Check className="h-3.5 w-3.5 text-teal" /> : <Copy className="h-3.5 w-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (speakingId === msg.query_id) {
                            stopActiveTts();
                            setSpeakingId(null);
                          } else {
                            setSpeakingId(msg.query_id);
                            void playTtsAudio(msg.answer, lang, () =>
                              setSpeakingId((c) => (c === msg.query_id ? null : c))
                            );
                          }
                        }}
                        aria-label={speakingId === msg.query_id ? 'Stop voice' : 'Read response aloud'}
                        className={`inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-medium ${
                          speakingId === msg.query_id
                            ? 'bg-teal-soft text-on-teal-soft'
                            : 'hover:bg-surface-card hover:text-on-surface'
                        }`}
                      >
                        {speakingId === msg.query_id ? (
                          <>
                            <Square className="h-3 w-3" />
                            <span>Stop</span>
                          </>
                        ) : (
                          <Volume2 className="h-4 w-4" />
                        )}
                      </button>
                    </div>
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
              {pendingQuestion && (
                <div className="space-y-2.5" role="status" aria-live="polite" ref={pendingEndRef}>
                  <p className="text-[12px] font-semibold text-text-secondary">Q: {pendingQuestion}</p>
                  <div className="rounded-xl border border-accent/30 bg-surface p-4 space-y-2">
                    <div className="flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin text-accent" />
                      <span className="text-[13px] font-semibold text-primary">
                        Generating reply...
                      </span>
                      <span className="inline-flex items-center gap-1 ml-0.5" aria-hidden="true">
                        <span className="h-1.5 w-1.5 rounded-full bg-accent animate-bounce" />
                        <span className="h-1.5 w-1.5 rounded-full bg-accent animate-bounce [animation-delay:150ms]" />
                        <span className="h-1.5 w-1.5 rounded-full bg-accent animate-bounce [animation-delay:300ms]" />
                      </span>
                    </div>
                    <p className="text-[12px] text-text-secondary">
                      Analysing live store data and preparing a grounded explanation...
                    </p>
                  </div>
                </div>
              )}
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

                <div>
                  <div className="mb-1 flex justify-between text-[12px] font-semibold">
                    <span>Extra Store Discount</span>
                    <span className="text-error tabular-nums">{extraDiscountPct}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={8}
                    step={0.5}
                    value={extraDiscountPct}
                    onChange={(e) => setExtraDiscountPct(Number(e.target.value))}
                    className="w-full accent-error cursor-pointer"
                  />
                </div>

                <div>
                  <label className="mb-1 flex justify-between text-[12px] font-semibold">
                    <span>Fixed Operating Overhead (Rent/Staff/Power ₹)</span>
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={10000}
                    value={fixedCostInr}
                    onChange={(e) => setFixedCostInr(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full rounded-lg border border-border bg-surface px-3 py-1.5 text-[12px] tabular-nums"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-border bg-surface p-4 space-y-3">
                <div className="grid grid-cols-2 gap-3 text-[12px]">
                  <div>
                    <p className="text-[11px] font-medium text-text-secondary">Current Net Profit (after fixed)</p>
                    <p className="mt-0.5 text-[16px] font-bold text-on-surface tabular-nums">
                      {formatINR(baseNetOperatingProfit)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-text-secondary">Scenario Net Profit</p>
                    <p className="mt-0.5 text-[16px] font-bold text-teal tabular-nums">
                      {formatINR(simNetOperatingProfit)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-text-secondary">Profit Difference</p>
                    <p className={`mt-0.5 text-[15px] font-bold tabular-nums ${profitDiffInr >= 0 ? 'text-teal' : 'text-error'}`}>
                      {profitDiffInr >= 0 ? '+' : ''}
                      {formatINR(profitDiffInr)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-text-secondary">Gross Margin (Diff)</p>
                    <p className="mt-0.5 text-[15px] font-bold text-primary tabular-nums">
                      {simMarginNum}% ({marginDiffPct >= 0 ? '+' : ''}{marginDiffPct}%)
                    </p>
                  </div>
                </div>
                <p className="border-t border-border pt-2 text-[11px] text-text-secondary">
                  <strong>Illustrative Estimate (Not a Forecast):</strong> Separates variable COGS ({formatINR(simCogs)}) &amp; discounts from fixed overhead ({formatINR(fixedCostInr)}). Assumes unit elasticity ≈ 0 unless demand slider is adjusted.
                </p>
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
