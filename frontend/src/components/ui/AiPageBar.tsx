import { useEffect, useState } from 'react';
import { ArrowRight, KeyRound, Sparkles, Square, Volume2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { LanguageCode } from '@contracts/types';
import { useAppState } from '@/context/AppStateContext';
import {
  isGeminiConfigured,
  runPageAiBrief,
  type PageAiBriefResult,
} from '@/services/geminiAgent';
import { playTtsAudio, stopActiveTts } from '@/services/sarvam';
import { FormattedAiText } from './FormattedAiText';
import { ErrorBoundary } from './ErrorBoundary';

function toPlainAiString(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (Array.isArray(val)) return val.map(toPlainAiString).filter(Boolean).join('; ');
  if (typeof val === 'object') {
    return Object.entries(val as Record<string, unknown>)
      .map(([k, v]) => {
        const inner = toPlainAiString(v);
        if (!inner) return '';
        const cleanKey = k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');
        return `${cleanKey}: ${inner}`;
      })
      .filter(Boolean)
      .join(' · ');
  }
  return String(val);
}

interface AiPageBarProps {
  moduleTitle: string;
  liveData: unknown;
  sideAgentPrompt: string;
  autoAnalyze?: boolean;
  analyzeKey?: string;
}

export function AiPageBar({
  moduleTitle,
  liveData,
  sideAgentPrompt,
  autoAnalyze = false,
  analyzeKey,
}: AiPageBarProps) {
  const { i18n } = useTranslation();
  const { triggerAiAgent } = useAppState();
  const lang = (i18n.language || 'en') as LanguageCode;

  const [brief, setBrief] = useState<PageAiBriefResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    return () => {
      stopActiveTts();
    };
  }, []);

  useEffect(() => {
    if (!autoAnalyze) return;
    let active = true;
    setLoading(true);
    void runPageAiBrief(moduleTitle, liveData, lang).then((res) => {
      if (!active) return;
      setBrief(res);
      setLoading(false);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoAnalyze, analyzeKey, lang]);

  const handleAnalyze = async () => {
    if (loading) return;
    setLoading(true);
    try {
      const res = await runPageAiBrief(moduleTitle, liveData, lang);
      setBrief(res);
    } finally {
      setLoading(false);
    }
  };

  return (
    <section
      aria-label={`Live AI Analysis for ${moduleTitle}`}
      className="rounded-xl border border-accent/25 bg-accent-soft/45 px-4 py-3 space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent text-white">
            <Sparkles className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-primary truncate">
              Bizlytics AI · {moduleTitle}
            </p>
            {!brief && (
              <p className="text-[11px] text-text-secondary">
                {loading
                  ? 'Running live Gemini AI analysis on current data...'
                  : 'Run live Gemini AI analysis on the current screen numbers'}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleAnalyze()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-accent disabled:opacity-60 transition-colors"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{loading ? 'Analyzing...' : brief ? 'Re-Analyze' : 'Analyze with AI'}</span>
          </button>

          <button
            type="button"
            onClick={() => triggerAiAgent(sideAgentPrompt)}
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-white px-3 py-1.5 text-[12px] font-semibold text-accent hover:border-accent transition-colors"
          >
            <span>Chart &amp; Chat</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {brief && (
        <ErrorBoundary compact resetKey={`${moduleTitle}:${brief.engine}:${analyzeKey || ''}`}>
          <div className="rounded-lg border border-border bg-white p-3 space-y-2 text-[12px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                  brief.engine === 'gemini' || brief.engine === 'openrouter'
                    ? 'bg-accent-soft text-on-accent-soft'
                    : 'bg-warning-soft text-on-warning-soft'
                }`}
              >
                {brief.engine === 'gemini' || brief.engine === 'openrouter'
                  ? `Live AI · ${brief.engine} · ${toPlainAiString(brief.modelUsed) || 'auto'} (Key #${brief.keyUsed || 1})${
                      brief.usedLiveInternet ? ' · Live Web + Weather' : ''
                    }`
                  : isGeminiConfigured()
                  ? 'AI Service Unavailable — Click Re-Analyze (No Fake AI Generated)'
                  : 'AI Not Configured (Add Key in Settings)'}
              </span>

              {brief.engine === 'analytics_fallback' && !isGeminiConfigured() && (
                <Link
                  to="/settings"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent hover:underline"
                >
                  <KeyRound className="h-3 w-3" />
                  <span>Add Gemini Keys →</span>
                </Link>
              )}
            </div>

            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <FormattedAiText text={toPlainAiString(brief.summary)} compact />
              </div>
              <button
                type="button"
                onClick={() => {
                  if (speaking) {
                    stopActiveTts();
                    setSpeaking(false);
                  } else {
                    setSpeaking(true);
                    void playTtsAudio(
                      toPlainAiString(brief.speak_text || brief.summary),
                      lang,
                      () => setSpeaking(false)
                    );
                  }
                }}
                aria-label={speaking ? 'Stop reading AI summary' : 'Read AI summary aloud'}
                className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                  speaking ? 'bg-teal-soft text-on-teal-soft' : 'bg-surface-subtle text-text-secondary hover:text-on-surface'
                }`}
              >
                {speaking ? <Square className="h-3.5 w-3.5" /> : <Volume2 className="h-4 w-4" />}
              </button>
            </div>
            <p className="text-[11px] text-text-secondary">
              <strong className="text-on-surface">Driver:</strong> {toPlainAiString(brief.key_driver)} ·{' '}
              <strong className="text-on-teal-soft">Next Action:</strong> {toPlainAiString(brief.recommended_action)}
            </p>
          </div>
        </ErrorBoundary>
      )}
    </section>
  );
}
