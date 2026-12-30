import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUp,
  AudioWaveform,
  Check,
  Copy,
  Database,
  Download,
  Globe,
  History,
  KeyRound,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Plus,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { LanguageCode } from '@contracts/types';
import type { AiStreamProgress, ChatAnalysisMessage, ConversationSession } from '@/types/bi';
import { useAppState } from '@/context/AppStateContext';
import { setAppLanguage, SUPPORTED_LANGUAGES } from '@/i18n';
import { useDatasetStore } from '@/services/datasetStore';
import {
  createNewConversation,
  exportConversationMarkdown,
  loadConversations,
  runGroundedBiChat,
  saveConversations,
} from '@/services/aiEngine';
import { downloadTextFile } from '@/services/chartEngine';
import {
  isSarvamConfigured,
  playTtsAudio,
  probeSarvamServerProxy,
  SARVAM_LANG_MAP,
  stopActiveTts,
  transcribeWithSarvam,
} from '@/services/sarvam';
import { DynamicChartRenderer } from '@/components/charts/DynamicChartRenderer';
import { FormattedAiText } from '@/components/ui';
import { useTranslatedTextMap } from '@/hooks/useTranslatedCopy';

interface RightAiAgentSidebarProps {
  open: boolean;
  onClose: () => void;
}

const SUGGESTED_QUESTIONS = [
  'Compare sales from the last 7 days with the previous 7 days',
  'Compare this month\'s sales with last month\'s sales',
  'Which day had the highest revenue?',
  'Which product generates the highest revenue?',
  'Compare revenue and profit over time',
  'Create a graph showing weekday versus weekend sales',
  'Identify products with low sales but high profit margins',
  'Show daily sales for the last 30 days',
  'Display the percentage contribution of each category to total revenue',
  'Identify unusual changes in sales',
];

export function RightAiAgentSidebar({ open, onClose }: RightAiAgentSidebarProps) {
  const { i18n } = useTranslation();
  const { pendingAgentPrompt, clearPendingAgentPrompt } = useAppState();
  const { datasets, activeDataset, activeId, setActiveDatasetId } = useDatasetStore();
  const lang = (i18n.language || 'en') as LanguageCode;

  const [fullScreen, setFullScreen] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [compareDatasetId, setCompareDatasetId] = useState<string>('');
  const [input, setInput] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [progress, setProgress] = useState<AiStreamProgress | null>(null);
  const [streamingText, setStreamingText] = useState<string>('');
  const [isRecording, setIsRecording] = useState(false);
  const [voiceNote, setVoiceStatus] = useState<string | null>(null);
  const [offerBrowserMicFallback, setOfferBrowserMicFallback] = useState(false);
  const [autoSpeakReplies, setAutoSpeakReplies] = useState(false);
  const [voiceModeOpen, setVoiceModeOpen] = useState(false);
  const [voicePhase, setVoicePhase] = useState<
    'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking'
  >('idle');
  const [voiceAutoContinue, setVoiceAutoContinue] = useState(true);
  const [voiceLevel, setVoiceLevel] = useState(0);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [sessions, setSessions] = useState<ConversationSession[]>(() => {
    const loaded = loadConversations();
    if (loaded.length > 0) return loaded;
    return [createNewConversation(activeId, 'Business Analysis')];
  });
  const [currentSessionId, setCurrentSessionId] = useState<string>(() => {
    const loaded = loadConversations();
    return loaded[0]?.id || sessions[0]?.id;
  });

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const activeStreamRef = useRef<MediaStream | null>(null);
  const vadTimerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const speechRecRef = useRef<{ stop?: () => void; abort?: () => void } | null>(null);
  const voiceModeOpenRef = useRef(false);
  const voiceAutoContinueRef = useRef(true);
  const autoSpeakRepliesRef = useRef(false);
  const langRef = useRef(lang);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    voiceModeOpenRef.current = voiceModeOpen;
  }, [voiceModeOpen]);
  useEffect(() => {
    voiceAutoContinueRef.current = voiceAutoContinue;
  }, [voiceAutoContinue]);
  useEffect(() => {
    autoSpeakRepliesRef.current = autoSpeakReplies;
  }, [autoSpeakReplies]);
  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  const cleanupVoiceCapture = () => {
    if (vadTimerRef.current !== null) {
      window.clearInterval(vadTimerRef.current);
      vadTimerRef.current = null;
    }
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    } catch {
      // ignore stop failures
    }
    mediaRecorderRef.current = null;
    if (activeStreamRef.current) {
      activeStreamRef.current.getTracks().forEach((tr) => tr.stop());
      activeStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      try {
        void audioCtxRef.current.close();
      } catch {
        // ignore close failures
      }
      audioCtxRef.current = null;
    }
    if (speechRecRef.current) {
      try {
        speechRecRef.current.abort?.();
        speechRecRef.current.stop?.();
      } catch {
        // ignore
      }
      speechRecRef.current = null;
    }
    setVoiceLevel(0);
    setIsRecording(false);
  };

  const currentSession = useMemo(
    () => sessions.find((s) => s.id === currentSessionId) || sessions[0],
    [sessions, currentSessionId]
  );

  useEffect(() => {
    saveConversations(sessions);
  }, [sessions]);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      chatEndRef.current?.scrollIntoView({
        behavior: isBusy ? 'auto' : 'smooth',
        block: 'end',
      });
    });
    return () => cancelAnimationFrame(raf);
  }, [currentSession?.messages.length, isBusy, streamingText]);

  useEffect(() => {
    if (pendingAgentPrompt && open) {
      const text = pendingAgentPrompt.prompt;
      clearPendingAgentPrompt();
      void handleSend(text);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingAgentPrompt, open]);

  useEffect(() => {
    return () => {
      voiceModeOpenRef.current = false;
      cleanupVoiceCapture();
      stopActiveTts();
    };
  }, []);

  const handleNewChat = () => {
    const fresh = createNewConversation(activeId, 'New Analysis');
    setSessions((prev) => [fresh, ...prev]);
    setCurrentSessionId(fresh.id);
    setShowHistory(false);
  };

  const handleDeleteChat = (id: string) => {
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== id);
      if (next.length === 0) {
        const fresh = createNewConversation(activeId, 'New Analysis');
        setCurrentSessionId(fresh.id);
        return [fresh];
      }
      if (currentSessionId === id) setCurrentSessionId(next[0].id);
      return next;
    });
  };

  const handleExportReport = () => {
    if (!currentSession || currentSession.messages.length === 0) return;
    const md = exportConversationMarkdown(currentSession);
    const slug = currentSession.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32);
    downloadTextFile(`bizlytics-${slug || 'analysis'}.md`, md, 'text/markdown;charset=utf-8');
  };

  const handleSend = async (textOverride?: string, speakOverride?: boolean) => {
    const q = (textOverride ?? input).trim();
    if (!q || isBusy || !currentSession) return;

    const shouldSpeak = speakOverride ?? (autoSpeakRepliesRef.current || voiceModeOpenRef.current);
    setInput('');
    setVoiceStatus(null);
    setOfferBrowserMicFallback(false);
    setIsBusy(true);
    setStreamingText('');
    setProgress({ stage: 'planning', message: 'Understanding question...' });
    if (voiceModeOpenRef.current) setVoicePhase('thinking');

    const userMsg: ChatAnalysisMessage = {
      id: `usr_${Date.now()}`,
      role: 'user',
      timestampIso: new Date().toISOString(),
      question: q,
      aiStatus: 'deterministic_only',
      dataSource: activeDataset.name,
      dataPeriod: activeDataset.intelligence.dateRange
        ? `${activeDataset.intelligence.dateRange.start} to ${activeDataset.intelligence.dateRange.end}`
        : `${activeDataset.rowCount} rows`,
    };

    const sessionId = currentSession.id;
    const prevMessages = currentSession.messages;
    const prevContext = currentSession.context.datasetId === activeDataset.id
      ? currentSession.context
      : { datasetId: activeDataset.id };

    setSessions((prev) =>
      prev.map((s) =>
        s.id === sessionId
          ? {
              ...s,
              title: s.messages.length === 0 ? q.slice(0, 42) : s.title,
              datasetId: activeDataset.id,
              updatedAtIso: new Date().toISOString(),
              messages: [...s.messages, userMsg],
            }
          : s
      )
    );

    // Yield one frame so the sent user bubble + status card paint immediately before querying
    await Promise.race([
      new Promise<void>((r) => requestAnimationFrame(() => r())),
      new Promise<void>((r) => setTimeout(r, 32)),
    ]);

    try {
      const { message, nextContext } = await runGroundedBiChat({
        question: q,
        dataset: activeDataset,
        compareDatasetId: compareDatasetId || undefined,
        language: lang,
        history: prevMessages,
        context: prevContext,
        onProgress: (p) => setProgress(p),
        onStreamToken: (acc) => setStreamingText(acc),
      });

      setSessions((prev) =>
        prev.map((s) =>
          s.id === sessionId
            ? {
                ...s,
                updatedAtIso: new Date().toISOString(),
                context: nextContext,
                messages: [...s.messages, message],
              }
            : s
        )
      );

      if (shouldSpeak) {
        const spokenText = (message.aiAnswer || message.verifiedResult?.summaryText || '').trim();
        if (spokenText) {
          setSpeakingId(message.id);
          if (voiceModeOpenRef.current) setVoicePhase('speaking');
          void playTtsAudio(spokenText, langRef.current, () => {
            setSpeakingId((c) => (c === message.id ? null : c));
            if (voiceModeOpenRef.current) {
              if (voiceAutoContinueRef.current) {
                setTimeout(() => {
                  if (voiceModeOpenRef.current) {
                    void startVoiceCapture({ continuous: true });
                  }
                }, 320);
              } else {
                setVoicePhase('idle');
              }
            }
          });
        } else if (voiceModeOpenRef.current) {
          setVoicePhase('idle');
        }
      }
    } catch (err) {
      const errMsg: ChatAnalysisMessage = {
        id: `err_${Date.now()}`,
        role: 'assistant',
        timestampIso: new Date().toISOString(),
        question: q,
        aiStatus: 'ai_error',
        errorMessage: err instanceof Error ? err.message : 'Unexpected analysis error.',
        dataSource: activeDataset.name,
        dataPeriod: userMsg.dataPeriod,
      };
      setSessions((prev) =>
        prev.map((s) =>
          s.id === sessionId ? { ...s, messages: [...s.messages, errMsg] } : s
        )
      );
      if (voiceModeOpenRef.current) setVoicePhase('idle');
    } finally {
      setIsBusy(false);
      setStreamingText('');
      setProgress(null);
    }
  };

  type BrowserSpeechRecCtor = new () => {
    lang: string;
    interimResults: boolean;
    continuous: boolean;
    start: () => void;
    stop: () => void;
    abort: () => void;
    onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
    onerror: (ev: { error?: string }) => void;
    onend: () => void;
  };

  const getBrowserSpeechCtor = (): BrowserSpeechRecCtor | undefined => {
    const w = window as unknown as {
      SpeechRecognition?: BrowserSpeechRecCtor;
      webkitSpeechRecognition?: BrowserSpeechRecCtor;
    };
    return w.SpeechRecognition || w.webkitSpeechRecognition;
  };

  const startBrowserSpeechRecognition = (fromVoiceMode = false) => {
    const Rec = getBrowserSpeechCtor();
    if (!Rec) {
      setVoiceStatus('Voice input unavailable in this browser. Type your question below.');
      if (fromVoiceMode) setVoicePhase('idle');
      return;
    }
    cleanupVoiceCapture();
    const r = new Rec();
    speechRecRef.current = r;
    r.lang = SARVAM_LANG_MAP[langRef.current] || 'en-IN';
    r.interimResults = false;
    r.continuous = false;
    setIsRecording(true);
    setOfferBrowserMicFallback(false);
    if (fromVoiceMode) setVoicePhase('listening');
    setVoiceStatus(`Browser mic listening (${langRef.current.toUpperCase()})... Speak clearly`);

    r.onresult = (e) => {
      const txt = (e.results[0]?.[0]?.transcript || '').trim();
      setIsRecording(false);
      setVoiceStatus(null);
      speechRecRef.current = null;
      if (txt) {
        void handleSend(txt, fromVoiceMode || autoSpeakRepliesRef.current);
      } else {
        setVoiceStatus('No speech captured. Tap mic and try again.');
        if (fromVoiceMode) setVoicePhase('idle');
      }
    };
    r.onerror = (ev) => {
      setIsRecording(false);
      speechRecRef.current = null;
      const errCode = ev?.error || 'unknown';
      setVoiceStatus(
        errCode === 'not-allowed'
          ? 'Microphone permission denied in browser.'
          : `Browser voice input paused (${errCode}). Tap mic or type below.`
      );
      if (fromVoiceMode) setVoicePhase('idle');
    };
    r.onend = () => {
      setIsRecording(false);
      speechRecRef.current = null;
    };
    r.start();
  };

  const startVoiceCapture = async (opts?: { continuous?: boolean }) => {
    const fromVoiceMode = Boolean(opts?.continuous || voiceModeOpenRef.current);
    stopActiveTts();
    setSpeakingId(null);
    setOfferBrowserMicFallback(false);

    if (isRecording) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      } else {
        cleanupVoiceCapture();
        if (fromVoiceMode) setVoicePhase('idle');
      }
      return;
    }

    const canSarvam = isSarvamConfigured() || (await probeSarvamServerProxy());
    if (canSarvam && navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        activeStreamRef.current = stream;

        const preferredMimes = [
          'audio/webm;codecs=opus',
          'audio/webm',
          'audio/mp4',
          'audio/ogg;codecs=opus',
        ];
        const mime =
          typeof MediaRecorder.isTypeSupported === 'function'
            ? preferredMimes.find((m) => MediaRecorder.isTypeSupported(m))
            : undefined;
        const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
        const chunks: BlobPart[] = [];
        mediaRecorderRef.current = rec;

        // Real-time volume meter + auto silence stop in Voice Mode
        let speechDetected = false;
        let lastSpeechAt = Date.now();
        try {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (AudioCtx) {
            const ctx = new AudioCtx();
            audioCtxRef.current = ctx;
            const src = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 512;
            src.connect(analyser);
            const buf = new Float32Array(analyser.fftSize);
            vadTimerRef.current = window.setInterval(() => {
              analyser.getFloatTimeDomainData(buf);
              let sq = 0;
              for (let i = 0; i < buf.length; i++) sq += buf[i] * buf[i];
              const rms = Math.sqrt(sq / buf.length);
              setVoiceLevel(Math.min(1, rms * 8));
              const now = Date.now();
              if (rms > 0.018) {
                speechDetected = true;
                lastSpeechAt = now;
              }
              if (
                fromVoiceMode &&
                voiceModeOpenRef.current &&
                speechDetected &&
                now - lastSpeechAt > 1650 &&
                rec.state === 'recording'
              ) {
                rec.stop();
              }
            }, 90);
          }
        } catch {
          // VAD meter optional; recording still proceeds manually
        }

        setIsRecording(true);
        if (fromVoiceMode) setVoicePhase('listening');
        setVoiceStatus(
          fromVoiceMode
            ? `Listening in ${langRef.current.toUpperCase()}... Speak now (auto-sends on pause)`
            : `Recording in ${langRef.current.toUpperCase()}... Tap mic to send`
        );

        rec.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) chunks.push(ev.data);
        };
        rec.onstop = async () => {
          const activeMime = rec.mimeType || mime || 'audio/webm';
          cleanupVoiceCapture();
          if (fromVoiceMode && !voiceModeOpenRef.current) {
            setVoicePhase('idle');
            return;
          }
          setIsRecording(false);
          if (fromVoiceMode) setVoicePhase('transcribing');
          setVoiceStatus('Transcribing speech...');

          const stt = await transcribeWithSarvam(new Blob(chunks, { type: activeMime }), langRef.current);
          if (stt?.transcript) {
            setVoiceStatus(null);
            void handleSend(stt.transcript, fromVoiceMode || autoSpeakRepliesRef.current);
            return;
          }

          if (fromVoiceMode) setVoicePhase('idle');
          const hasBrowserFallback = Boolean(getBrowserSpeechCtor());
          setOfferBrowserMicFallback(hasBrowserFallback);
          setVoiceStatus(
            stt?.error
              ? `${stt.error}${hasBrowserFallback ? ' — Tap "Browser Mic" to dictate directly.' : ''}`
              : 'Could not transcribe audio. Try Browser Mic or type below.'
          );
        };

        rec.start(250);
        return;
      } catch {
        cleanupVoiceCapture();
        if (getBrowserSpeechCtor()) {
          startBrowserSpeechRecognition(fromVoiceMode);
          return;
        }
        if (fromVoiceMode) setVoicePhase('idle');
        setVoiceStatus('Microphone permission denied.');
        return;
      }
    }

    startBrowserSpeechRecognition(fromVoiceMode);
  };

  const handleVoiceInput = async () => {
    await startVoiceCapture({ continuous: false });
  };

  const toggleVoiceMode = () => {
    if (voiceModeOpen) {
      voiceModeOpenRef.current = false;
      setVoiceModeOpen(false);
      setVoicePhase('idle');
      setVoiceStatus(null);
      cleanupVoiceCapture();
      stopActiveTts();
      setSpeakingId(null);
      return;
    }
    voiceModeOpenRef.current = true;
    setVoiceModeOpen(true);
    setAutoSpeakReplies(true);
    autoSpeakRepliesRef.current = true;
    void startVoiceCapture({ continuous: true });
  };

  const handleCopy = async (msg: ChatAnalysisMessage) => {
    const text = [
      msg.aiAnswer || '',
      msg.verifiedResult?.summaryText || '',
      msg.errorMessage ? `AI Error: ${msg.errorMessage}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId((c) => (c === msg.id ? null : c)), 1800);
    } catch {
      // ignore
    }
  };

  const sidebarTexts = useMemo(
    () => [
      'AI Business Analyst',
      'Data-grounded queries · Dynamic charts',
      'Try asking',
      'Verified Calculation Engine',
      'Generating reply...',
      'Analysing dataset...',
      'AI Unavailable · Verified Data Only',
      'AI Error · Verified Data Only',
      'AI service unavailable:',
      'Configure AI provider in Settings / Advisor →',
      'Not in dataset:',
      'Notes:',
      'Ask a question or request a chart...',
      ...SUGGESTED_QUESTIONS.slice(0, 7),
    ],
    []
  );
  const txSide = useTranslatedTextMap(sidebarTexts, lang);
  const trS = (text: string) => txSide[text] || text;

  if (!open) return null;

  return (
    <aside
      aria-label="Bizlytics AI Business Analyst"
      className={
        fullScreen
          ? 'fixed inset-0 z-50 flex w-full flex-col bg-surface-card shadow-2xl lg:inset-4 lg:rounded-2xl lg:border lg:border-border'
          : 'fixed inset-y-0 right-0 z-50 flex w-full max-w-[440px] flex-col border-l border-border bg-surface-card shadow-xl lg:sticky lg:top-0 lg:h-screen lg:w-[390px] lg:shadow-none xl:w-[420px]'
      }
    >
      {/* Header */}
      <header className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-border bg-surface-card px-4">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-primary-soft text-accent">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-[14px] font-semibold text-on-surface">{trS('AI Business Analyst')}</h2>
            <p className="truncate text-[11px] font-medium text-text-secondary">
              {trS('Data-grounded queries · Dynamic charts')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              const next = !autoSpeakReplies;
              setAutoSpeakReplies(next);
              if (!next) {
                stopActiveTts();
                setSpeakingId(null);
              }
            }}
            aria-pressed={autoSpeakReplies}
            title={autoSpeakReplies ? 'Auto-speak replies ON (tap to mute)' : 'Auto-speak AI replies in voice'}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border ${
              autoSpeakReplies
                ? 'border-teal bg-teal-soft text-on-teal-soft'
                : 'border-border bg-surface text-on-surface-subtle hover:border-accent'
            }`}
          >
            {autoSpeakReplies ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={handleNewChat}
            title="New conversation"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-surface text-on-surface-subtle hover:border-accent"
          >
            <Plus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            title="Conversation history"
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border ${
              showHistory ? 'border-accent bg-accent-soft text-accent' : 'border-border bg-surface text-on-surface-subtle'
            }`}
          >
            <History className="h-4 w-4" />
          </button>
          {currentSession?.messages.length > 0 && (
            <button
              type="button"
              onClick={handleExportReport}
              title="Download analysis report (.md)"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-surface text-on-surface-subtle hover:border-accent"
            >
              <Download className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setFullScreen((v) => !v)}
            title={fullScreen ? 'Exit full screen' : 'Expand full screen'}
            className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-surface text-on-surface-subtle hover:border-accent"
          >
            {fullScreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI Analyst"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-surface text-on-surface-subtle hover:bg-surface-subtle"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Active Dataset Source Selector */}
      <div className="shrink-0 border-b border-border bg-surface px-3.5 py-2 space-y-1.5">
        <div className="flex items-center gap-2">
          <Database className="h-3.5 w-3.5 shrink-0 text-accent" />
          <select
            aria-label="Active dataset for analysis"
            value={activeId}
            onChange={(e) => setActiveDatasetId(e.target.value)}
            className="min-w-0 flex-1 rounded-md border border-border bg-white px-2 py-1 text-[11px] font-semibold text-on-surface"
          >
            {datasets.map((d) => (
              <option key={d.id} value={d.id}>
                {d.sourceKind === 'database' ? 'DB: ' : `File (${d.format.toUpperCase()}): `}
                {d.name} ({d.rowCount} rows)
              </option>
            ))}
          </select>
          <div className="relative flex items-center shrink-0">
            <Globe className="pointer-events-none absolute left-1.5 h-3 w-3 text-text-secondary" />
            <select
              aria-label="Response language"
              value={lang}
              onChange={(e) => setAppLanguage(e.target.value as LanguageCode)}
              className="rounded-md border border-border bg-white pl-5 pr-1 py-1 text-[11px] font-medium"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.code.toUpperCase()}
                </option>
              ))}
            </select>
          </div>
        </div>

        {datasets.length > 1 && (
          <div className="flex items-center gap-2 text-[10px]">
            <span className="text-text-secondary shrink-0">Compare with:</span>
            <select
              aria-label="Optional comparison dataset"
              value={compareDatasetId}
              onChange={(e) => setCompareDatasetId(e.target.value)}
              className="min-w-0 flex-1 rounded border border-border bg-white px-1.5 py-0.5 text-[10px]"
            >
              <option value="">None (single dataset)</option>
              {datasets
                .filter((d) => d.id !== activeId)
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
            </select>
          </div>
        )}
      </div>

      {/* History Drawer */}
      {showHistory ? (
        <div className="flex-1 overflow-y-auto bg-surface p-3 space-y-2">
          <div className="flex items-center justify-between px-1">
            <p className="text-[12px] font-semibold text-on-surface">Saved Conversations ({sessions.length})</p>
            <button
              type="button"
              onClick={handleNewChat}
              className="text-[11px] font-semibold text-accent hover:underline"
            >
              + New Chat
            </button>
          </div>
          {sessions.map((s) => (
            <div
              key={s.id}
              className={`flex items-center justify-between gap-2 rounded-xl border p-3 cursor-pointer ${
                s.id === currentSession?.id ? 'border-accent bg-accent-soft/40' : 'border-border bg-white hover:border-border-strong'
              }`}
              onClick={() => {
                setCurrentSessionId(s.id);
                setShowHistory(false);
              }}
            >
              <div className="min-w-0">
                <p className="truncate text-[12px] font-semibold text-on-surface">{s.title}</p>
                <p className="text-[10px] text-text-secondary">
                  {s.messages.filter((m) => m.role === 'user').length} question(s) ·{' '}
                  {new Date(s.updatedAtIso).toLocaleDateString('en-IN')}
                </p>
              </div>
              <button
                type="button"
                aria-label="Delete conversation"
                onClick={(e) => {
                  e.stopPropagation();
                  handleDeleteChat(s.id);
                }}
                className="rounded p-1 text-text-secondary hover:bg-error-soft hover:text-error"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      ) : (
        /* Messages Stream */
        <div className="flex-1 overflow-y-auto bg-surface px-3.5 py-3 space-y-4">
          {!currentSession || currentSession.messages.length === 0 ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-border bg-white p-3.5 space-y-1.5">
                <p className="text-[13px] font-semibold text-on-surface">
                  Ask anything about {activeDataset.name}
                </p>
                <p className="text-[11px] leading-relaxed text-text-secondary">
                  Every calculation is executed deterministically on actual records ({activeDataset.rowCount.toLocaleString('en-IN')} rows). Follow-up questions preserve context, and charts render dynamically from query results.
                </p>
              </div>

              <div className="space-y-1.5">
                <p className="px-1 text-[10px] font-semibold uppercase tracking-wide text-text-secondary">
                  {trS('Try asking')}
                </p>
                {SUGGESTED_QUESTIONS.slice(0, 7).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void handleSend(q)}
                    className="w-full rounded-lg border border-border bg-white px-3 py-2 text-left text-[12px] font-medium text-on-surface hover:border-accent hover:bg-accent-soft/20 transition"
                  >
                    {trS(q)}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            currentSession.messages.map((msg) =>
              msg.role === 'user' ? (
                <div
                  key={msg.id}
                  className="ml-auto max-w-[88%] rounded-2xl rounded-br-sm bg-primary px-3.5 py-2 text-[13px] font-medium text-white"
                >
                  {msg.question}
                </div>
              ) : (
                <div key={msg.id} className="rounded-2xl border border-border bg-white p-3.5 space-y-3">
                  {/* Honest Status Badge */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        msg.aiStatus === 'live_ai'
                          ? 'bg-success-soft text-on-success-soft'
                          : 'bg-warning-soft text-on-warning-soft'
                      }`}
                    >
                      {msg.aiStatus === 'live_ai'
                        ? `Live AI · ${msg.provider} (${msg.model})`
                        : msg.aiStatus === 'ai_unavailable'
                        ? trS('AI Unavailable · Verified Data Only')
                        : trS('AI Error · Verified Data Only')}
                    </span>
                    <span className="text-[10px] text-text-secondary truncate max-w-[180px]" title={msg.dataPeriod}>
                      {msg.dataPeriod}
                    </span>
                  </div>

                  {/* Honest AI Error Banner */}
                  {msg.errorMessage && (
                    <div className="rounded-lg border border-warning/40 bg-warning-soft/50 px-3 py-2 text-[11px] text-on-warning-soft space-y-1">
                      <div className="flex items-start gap-1.5">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          <strong>{trS('AI service unavailable:')}</strong> {msg.errorMessage}
                        </span>
                      </div>
                      {msg.aiStatus === 'ai_unavailable' && (
                        <Link to="/settings" className="inline-flex items-center gap-1 font-semibold underline">
                          <KeyRound className="h-3 w-3" />
                          <span>{trS('Configure AI provider in Settings / Advisor →')}</span>
                        </Link>
                      )}
                    </div>
                  )}

                  {/* Real AI Explanation (ONLY shown when live AI actually responded!) */}
                  {msg.aiStatus === 'live_ai' && msg.aiAnswer && (
                    <FormattedAiText text={msg.aiAnswer} />
                  )}

                  {/* Verified Deterministic Calculation Block */}
                  {msg.verifiedResult && (
                    <div className="rounded-xl border border-border bg-surface/70 p-3 space-y-2.5">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-text-secondary">
                        {trS('Verified Calculation Engine')} · {msg.dataSource}
                      </p>
                      <p className="text-[12px] leading-relaxed text-on-surface">
                        {msg.verifiedResult.summaryText}
                      </p>

                      {msg.verifiedResult.facts.length > 0 && (
                        <div className="grid grid-cols-2 gap-1.5">
                          {msg.verifiedResult.facts.map((f, i) => (
                            <div key={i} className="rounded-lg border border-border bg-white px-2.5 py-1.5">
                              <p className="text-[10px] text-text-secondary truncate">{f.label}</p>
                              <p className="text-[12px] font-bold text-primary tabular-nums truncate">
                                {f.value}
                                {f.delta ? <span className="ml-1 text-[10px] font-semibold text-teal">{f.delta}</span> : null}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}

                      {msg.verifiedResult.table && msg.verifiedResult.table.rows.length > 0 && (
                        <div className="max-h-48 overflow-auto rounded-lg border border-border bg-white">
                          <table className="w-full border-collapse text-left text-[11px]">
                            <thead className="sticky top-0 bg-surface-subtle border-b border-border">
                              <tr>
                                {msg.verifiedResult.table.columns.map((c) => (
                                  <th key={c} className="px-2 py-1 font-semibold text-on-surface-subtle whitespace-nowrap">
                                    {c}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                              {msg.verifiedResult.table.rows.map((row, ri) => (
                                <tr key={ri}>
                                  {row.map((cell, ci) => (
                                    <td key={ci} className="px-2 py-1 tabular-nums whitespace-nowrap text-on-surface">
                                      {String(cell)}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}

                      {msg.verifiedResult.unavailableMetrics.length > 0 && (
                        <p className="text-[10px] text-text-secondary">
                          <strong>{trS('Not in dataset:')}</strong> {msg.verifiedResult.unavailableMetrics.join(', ')}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Dynamic Charts */}
                  {msg.charts?.map((chart) => (
                    <DynamicChartRenderer key={chart.id} spec={chart} compact />
                  ))}

                  {/* Limitations */}
                  {msg.limitations && msg.limitations.length > 0 && (
                    <p className="text-[10px] text-text-secondary leading-snug">
                      <strong>{trS('Notes:')}</strong> {msg.limitations.join(' ')}
                    </p>
                  )}

                  {/* Actions */}
                  <div className="flex items-center gap-1 border-t border-border/60 pt-1.5 text-text-secondary">
                    <button
                      type="button"
                      onClick={() => void handleCopy(msg)}
                      title="Copy result"
                      className="inline-flex h-7 w-7 items-center justify-center rounded hover:bg-surface-subtle hover:text-on-surface"
                    >
                      {copiedId === msg.id ? <Check className="h-3.5 w-3.5 text-teal" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const spoken = msg.aiAnswer || msg.verifiedResult?.summaryText || '';
                        if (!spoken) return;
                        if (speakingId === msg.id) {
                          stopActiveTts();
                          setSpeakingId(null);
                        } else {
                          setSpeakingId(msg.id);
                          void playTtsAudio(spoken.slice(0, 450), lang, () =>
                            setSpeakingId((c) => (c === msg.id ? null : c))
                          );
                        }
                      }}
                      title={speakingId === msg.id ? 'Stop speaking' : 'Read aloud'}
                      className="inline-flex h-7 w-7 items-center justify-center rounded hover:bg-surface-subtle hover:text-on-surface"
                    >
                      {speakingId === msg.id ? <Square className="h-3.5 w-3.5 text-teal" /> : <Volume2 className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
              )
            )
          )}

          {isBusy && (
            <div className="rounded-2xl border border-accent/30 bg-white p-3.5 space-y-2 shadow-sm" role="status" aria-live="polite">
              <div className="flex items-center gap-2 text-[12px] font-semibold text-accent">
                <Sparkles className="h-3.5 w-3.5 animate-spin" />
                <span>{trS('Generating reply...')}</span>
                <span className="text-[10px] font-medium text-text-secondary truncate">
                  {progress?.message ? `· ${progress.message}` : `· ${trS('Analysing dataset...')}`}
                </span>
              </div>
              {streamingText ? (
                <FormattedAiText text={streamingText} compact />
              ) : (
                <div className="space-y-1.5">
                  <div className="h-2.5 w-3/4 animate-pulse rounded bg-surface-subtle" />
                  <div className="h-2.5 w-1/2 animate-pulse rounded bg-surface-subtle" />
                </div>
              )}
            </div>
          )}
          <div ref={chatEndRef} />
        </div>
      )}

      {/* Composer + Live Two-Way Voice Mode */}
      <footer className="shrink-0 border-t border-border bg-surface-card p-3 space-y-2">
        {voiceModeOpen && (
          <div
            role="region"
            aria-label="Live Voice Conversation Mode"
            className="rounded-xl border border-accent/30 bg-accent-soft/45 p-3 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-white">
                  <AudioWaveform className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0">
                  <p className="text-[12px] font-bold text-primary truncate">
                    Voice Mode · {SUPPORTED_LANGUAGES.find((l) => l.code === lang)?.nativeLabel || lang.toUpperCase()}
                  </p>
                  <p className="text-[10px] font-medium text-text-secondary truncate">
                    {voicePhase === 'listening'
                      ? 'Listening... speak naturally (auto-sends on pause)'
                      : voicePhase === 'transcribing'
                      ? 'Converting speech to text...'
                      : voicePhase === 'thinking'
                      ? 'Analyzing 2Y store data & preparing spoken reply...'
                      : voicePhase === 'speaking'
                      ? 'Speaking AI answer aloud...'
                      : 'Ready — tap Start Speaking to ask next question'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={toggleVoiceMode}
                aria-label="Exit Voice Mode"
                className="rounded-lg border border-border bg-white px-2 py-1 text-[10px] font-semibold text-text-secondary hover:text-error"
              >
                End
              </button>
            </div>

            {/* Live Equalizer Bar */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1 h-5">
                {[0.4, 0.75, 1, 0.65, 0.45].map((mult, idx) => {
                  const pct =
                    voicePhase === 'listening'
                      ? Math.max(20, Math.round(20 + voiceLevel * 80 * mult))
                      : voicePhase === 'speaking'
                      ? 65
                      : 20;
                  return (
                    <span
                      key={idx}
                      className={`w-1 rounded-full transition-all duration-100 ${
                        voicePhase === 'listening'
                          ? 'bg-accent'
                          : voicePhase === 'speaking'
                          ? 'bg-teal animate-pulse'
                          : 'bg-border-strong'
                      }`}
                      style={{ height: `${pct}%` }}
                    />
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <label className="inline-flex items-center gap-1 text-[10px] font-semibold text-text-secondary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={voiceAutoContinue}
                    onChange={(e) => setVoiceAutoContinue(e.target.checked)}
                    className="h-3 w-3 rounded accent-accent"
                  />
                  <span>Hands-free loop</span>
                </label>

                {voicePhase === 'listening' ? (
                  <button
                    type="button"
                    onClick={() => void startVoiceCapture({ continuous: true })}
                    className="rounded-lg bg-primary px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-accent"
                  >
                    Send Voice Now
                  </button>
                ) : voicePhase === 'speaking' ? (
                  <button
                    type="button"
                    onClick={() => {
                      stopActiveTts();
                      setSpeakingId(null);
                      void startVoiceCapture({ continuous: true });
                    }}
                    className="rounded-lg bg-error px-2.5 py-1 text-[10px] font-semibold text-white"
                  >
                    Interrupt &amp; Speak
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void startVoiceCapture({ continuous: true })}
                    className="rounded-lg bg-accent px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-primary disabled:opacity-50"
                  >
                    Tap to Speak
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {voiceNote && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <p className="text-[11px] font-medium text-accent">{voiceNote}</p>
            {offerBrowserMicFallback && (
              <button
                type="button"
                onClick={() => startBrowserSpeechRecognition(voiceModeOpen)}
                className="shrink-0 rounded-md border border-accent/40 bg-accent-soft px-2 py-0.5 text-[10px] font-semibold text-accent hover:bg-accent hover:text-white"
              >
                Use Browser Mic
              </button>
            )}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSend();
          }}
          className="flex items-center gap-1.5 rounded-full border border-border bg-surface-subtle px-2 py-1 focus-within:border-accent"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={trS('Ask a question or request a chart...')}
            className="min-w-0 flex-1 bg-transparent px-2 py-1.5 text-[13px] text-on-surface placeholder:text-text-secondary focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void handleVoiceInput()}
            aria-label={isRecording ? 'Stop recording' : 'Voice dictation'}
            title={isRecording ? 'Stop & transcribe' : 'Dictate question'}
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
              isRecording && !voiceModeOpen ? 'bg-error text-white animate-pulse' : 'text-text-secondary hover:bg-white'
            }`}
          >
            {isRecording && !voiceModeOpen ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={toggleVoiceMode}
            aria-pressed={voiceModeOpen}
            aria-label={voiceModeOpen ? 'Exit Voice Mode' : 'Start Voice Mode'}
            title={voiceModeOpen ? 'Exit two-way Voice Mode' : 'Voice Mode (talk & hear AI voice replies)'}
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition ${
              voiceModeOpen
                ? 'bg-teal text-white ring-2 ring-teal/30'
                : 'bg-accent/15 text-accent hover:bg-accent hover:text-white'
            }`}
          >
            <AudioWaveform className="h-4 w-4" />
          </button>
          <button
            type="submit"
            disabled={!input.trim() || isBusy}
            aria-label="Send question"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-white hover:bg-primary disabled:opacity-40"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
        </form>
      </footer>
    </aside>
  );
}
