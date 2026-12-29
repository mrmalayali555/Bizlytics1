import { useRef, useState } from 'react';
import { Bot, CheckCircle2, Globe, Mic, MicOff, Send, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ActionDecision, AdvisorAskResponse, LanguageCode } from '@contracts/types';
import {
  useAdvisorRecommendations,
  useAskAdvisor,
  useRespondAdvisorAction,
} from '@/api/hooks';
import { setAppLanguage, SUPPORTED_LANGUAGES } from '@/i18n';
import { isSarvamConfigured, transcribeWithSarvam, translateWithSarvam } from '@/services/sarvam';
import { RecommendationPanel, StateBoundary } from '@/components/ui';
import { formatShortDate } from '@/utils/formatters';

const SUPERMARKET_PROMPTS = [
  'What should I reorder tomorrow?',
  'Which products are approaching expiry?',
  'Why did my profit decrease?',
  'Which products are not selling?',
  'Which products have the highest profit margins?',
  'How can I reduce inventory costs?',
];

export function AdvisorPage() {
  const { t, i18n } = useTranslation();
  const recQ = useAdvisorRecommendations();
  const askMut = useAskAdvisor();
  const respondMut = useRespondAdvisorAction();

  const [question, setQuestion] = useState('');
  const [thread, setThread] = useState<AdvisorAskResponse[]>([]);
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);

  const lang = (i18n.language || 'en') as LanguageCode;
  const sarvamReady = isSarvamConfigured();

  const handleAsk = async (qText: string) => {
    const clean = qText.trim();
    if (!clean) return;
    setQuestion('');
    setVoiceNote(null);

    const res = await askMut.mutateAsync({ question: clean, language: lang });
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
        setVoiceNote('Listening via Sarvam Saaras voice AI... tap Voice again to stop.');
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
      setQuestion(SUPERMARKET_PROMPTS[0]);
      setVoiceNote('Microphone unavailable in browser — filled sample supermarket prompt.');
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
    setToastMsg(`Decision "${rec.status}" saved for "${rec.title}".`);
  };

  const data = recQ.data;
  const isEmpty = !recQ.isLoading && !recQ.isError && (!data || data.recommendations.length === 0);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 sm:text-2xl">{t('advisor.title')}</h1>
          <p className="text-sm text-slate-600">{t('advisor.subtitle')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {data && (
            <span
              className={`rounded-full px-3 py-1 text-xs font-bold ${
                data.ai_engine === 'gemini'
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-slate-200 text-slate-800'
              }`}
            >
              {data.ai_engine === 'gemini'
                ? 'Gemini AI Grounded in Python Analytics'
                : 'Deterministic Analytics Mode (Gemini fallback)'}
            </span>
          )}
          <div className="relative flex items-center">
            <Globe className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-500" />
            <select
              aria-label="Advisor language"
              value={lang}
              onChange={(e) => setAppLanguage(e.target.value as LanguageCode)}
              className="touch-target rounded-lg border border-slate-300 bg-white pl-7 pr-2.5 py-1.5 text-xs font-semibold"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.nativeLabel}
                </option>
              ))}
            </select>
          </div>
        </div>
      </header>

      {toastMsg && (
        <div role="status" className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-900">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            {toastMsg}
          </span>
          <button type="button" onClick={() => setToastMsg(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}

      <StateBoundary
        isLoading={recQ.isLoading}
        isError={recQ.isError}
        isEmpty={isEmpty}
        dataQuality={data?.data_quality}
        onRetry={() => void recQ.refetch()}
      >
        {/* Natural-Language Ask Box */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
          <div className="flex flex-wrap gap-2">
            {SUPERMARKET_PROMPTS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => void handleAsk(p)}
                className="touch-target rounded-lg border border-brand-200 bg-brand-50/70 px-3 py-1.5 text-xs font-semibold text-brand-900 hover:bg-brand-100"
              >
                {p}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAsk(question);
            }}
            className="flex flex-wrap gap-2"
          >
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={t('advisor.placeholder')}
              className="touch-target min-w-[200px] flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
            />
            <button
              type="button"
              onClick={() => void handleVoice()}
              aria-label={t('advisor.voiceBtn')}
              className={`touch-target inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-bold ${
                listening ? 'bg-rose-600 text-white' : 'border border-slate-300 bg-white text-slate-800'
              }`}
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              <span>{t('advisor.voiceBtn')}</span>
            </button>
            <button
              type="submit"
              disabled={!question.trim() || askMut.isPending}
              className="touch-target inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              <span>{t('advisor.askBtn')}</span>
            </button>
          </form>
          {voiceNote && <p className="text-xs font-semibold text-brand-700">{voiceNote}</p>}

          {thread.length > 0 && (
            <div className="space-y-4 pt-2 border-t border-slate-100">
              {thread.map((msg) => (
                <div key={msg.query_id} className="space-y-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-500">
                    <Bot className="h-4 w-4 text-brand-600" />
                    <span>Q: {msg.question}</span>
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-sm leading-relaxed text-slate-900">
                    {msg.answer}
                  </div>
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

        {/* All Structured 5-Part Recommendations */}
        {data && (
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-brand-600" />
              <h2 className="text-base font-extrabold text-slate-900">
                Actionable Recommendations (Calculated from POS &amp; Batch Ledger)
              </h2>
            </div>
            <div className="space-y-4">
              {data.recommendations.map((rec) => (
                <RecommendationPanel
                  key={rec.action_id}
                  recommendation={rec}
                  showDecisionControls
                  isSubmitting={respondMut.isPending}
                  onRespond={(payload) => void handleDecision(payload)}
                />
              ))}
            </div>
          </section>
        )}

        {/* Decision Log */}
        {data && data.decision_log.length > 0 && (
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-2.5">
            <h2 className="text-base font-bold text-slate-900">Store Decision Log</h2>
            {data.decision_log.map((d) => (
              <div key={d.decision_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs">
                <div>
                  <span className="font-bold text-slate-900">{d.title}</span>
                  {d.note && <p className="text-slate-600">{d.note}</p>}
                </div>
                <div className="text-right">
                  <span className="rounded-full bg-white border border-slate-200 px-2 py-0.5 font-bold uppercase text-slate-700">
                    {d.status}
                  </span>
                  <p className="mt-0.5 text-[11px] text-slate-500">{formatShortDate(d.recorded_at_ist)}</p>
                </div>
              </div>
            ))}
          </section>
        )}
      </StateBoundary>
    </div>
  );
}
