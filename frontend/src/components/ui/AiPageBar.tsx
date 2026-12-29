import { useEffect, useState } from 'react';
import { ArrowRight, Sparkles, Square, Volume2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { LanguageCode } from '@contracts/types';
import { useAppState } from '@/context/AppStateContext';
import { runPageAiBrief, type PageAiBriefResult } from '@/services/geminiAgent';
import { playTtsAudio, stopActiveTts } from '@/services/sarvam';

interface AiPageBarProps {
  moduleTitle: string;
  liveData: unknown;
  sideAgentPrompt: string;
}

export function AiPageBar({ moduleTitle, liveData, sideAgentPrompt }: AiPageBarProps) {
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
                Run live Gemini AI analysis on the current screen numbers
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
            <span>{loading ? 'Analyzing live data...' : brief ? 'Re-Analyze' : 'Analyze with AI'}</span>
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
        <div className="rounded-lg border border-border bg-white p-3 space-y-1.5 text-[12px]">
          <div className="flex items-start justify-between gap-2">
            <p className="leading-relaxed text-on-surface">{brief.summary}</p>
            <button
              type="button"
              onClick={() => {
                if (speaking) {
                  stopActiveTts();
                  setSpeaking(false);
                } else {
                  setSpeaking(true);
                  void playTtsAudio(brief.speak_text || brief.summary, lang, () => setSpeaking(false));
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
            <strong className="text-on-surface">Driver:</strong> {brief.key_driver} ·{' '}
            <strong className="text-on-teal-soft">Next Action:</strong> {brief.recommended_action}
          </p>
        </div>
      )}
    </section>
  );
}
