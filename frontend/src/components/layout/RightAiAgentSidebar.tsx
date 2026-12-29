import { useEffect, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  ArrowUp,
  AudioLines,
  Check,
  CheckCircle2,
  Circle,
  Copy,
  Globe,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  PhoneOff,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  ThumbsDown,
  ThumbsUp,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { LanguageCode } from '@contracts/types';
import { useAppState } from '@/context/AppStateContext';
import { setAppLanguage, SUPPORTED_LANGUAGES } from '@/i18n';
import {
  isSarvamConfigured,
  playTtsAudio,
  probeSarvamServerProxy,
  SARVAM_LANG_MAP,
  stopActiveTts,
  transcribeWithSarvam,
} from '@/services/sarvam';
import {
  ANALYSED_WINDOW_LABEL,
  buildDeterministicFallback,
  getDynamicSuggestedQuestions,
  isGeminiConfigured,
  runStoreAiAgent,
  type AgentAnalysisReply,
  type AgentChartSpec,
} from '@/services/geminiAgent';
import { askProvider } from '@/services/aiProviderClient';
import { formatINR } from '@/utils/formatters';

interface RightAiAgentSidebarProps {
  open: boolean;
  onClose: () => void;
}

const LANG_GREETINGS: Record<LanguageCode, string> = {
  en: 'Hello! I am Bizlytics AI. Ask a question about sales, dead stock, or margins — or tap Live Voice to talk.',
  ml: 'നമസ്കാരം! ഞാൻ ബിസ്‌ലിറ്റിക്സ് AI ആണ്. സ്റ്റോക്ക്, ലാഭം, വിൽപ്പന എന്നിവയെക്കുറിച്ച് ചോദിക്കാം.',
  hi: 'नमस्ते! मैं बिज़लिटिक्स AI हूँ। अपनी दुकान की बिक्री, स्टॉक या मुनाफ़े के बारे में पूछें।',
  ta: 'வணக்கம்! நான் பிஸ்லிடிக்ஸ் AI. உங்கள் கடையின் விற்பனை, சரக்கு அல்லது லாபம் பற்றி கேளுங்கள்.',
  te: 'నమస్కారం! నేను బిజ్‌లిటిక్స్ AI. మీ స్టోర్ అమ్మకాలు, స్టాక్ లేదా లాభం గురించి అడగండి.',
  mr: 'नमस्कार! मी बिझलिटिक्स AI आहे. तुमच्या दुकानाची विक्री, स्टॉक किंवा नफ्याबद्दल विचारा.',
  bn: 'নমস্কার! আমি বিজলিটিক্স AI। আপনার দোকানের বিক্রি, স্টক বা লাভ সম্পর্কে জিজ্ঞাসা করুন।',
};

const CONTINUE_LABELS: Record<LanguageCode, string> = {
  en: 'Continue to Chat',
  ml: 'ചാറ്റിലേക്ക് തുടരുക',
  hi: 'चैट शुरू करें',
  ta: 'அரட்டை தொடரவும்',
  te: 'చాట్ ప్రారంభించండి',
  mr: 'चॅट सुरू करा',
  bn: 'চ্যাট শুরু করুন',
};

const QUICK_PROMPTS_BY_LANG: Record<LanguageCode, Array<{ label: string; query: string }>> = {
  en: [
    { label: 'Remove least-selling & low-margin items', query: 'I want to remove some items which are least selling and low-margin products' },
    { label: 'Sunday regulars & 2-month churn WhatsApp plan', query: 'Analyze our Sunday customers for Saturday coupons, missed Sundays for Next Saturday, and 2-month churned shoppers' },
    { label: 'What should I reorder tomorrow?', query: 'What should I reorder tomorrow?' },
    { label: 'Compare category profit graph', query: 'Compare profit by category' },
  ],
  ml: [
    { label: 'കുറച്ച് വിൽക്കുന്നതും ലാഭം കുറഞ്ഞതുമായവ നീക്കം ചെയ്യാം', query: 'I want to remove some items which are least selling and low-margin products' },
    { label: 'ഞായർ ഉപഭോക്താക്കളും വാട്സാപ്പ് കൂപ്പൺ പ്ലാനും', query: 'Analyze our Sunday customers for Saturday coupons, missed Sundays for Next Saturday, and 2-month churned shoppers' },
    { label: 'നാളെ എന്തൊക്കെ റീഓർഡർ ചെയ്യണം?', query: 'What should I reorder tomorrow?' },
    { label: 'വിഭാഗം തിരിച്ചുള്ള ലാഭം കാണിക്കുക', query: 'Compare profit by category' },
  ],
  hi: [
    { label: 'कम बिकने वाले व कम मार्जिन उत्पाद हटाएं', query: 'I want to remove some items which are least selling and low-margin products' },
    { label: 'कल क्या रीऑर्डर करूँ?', query: 'What should I reorder tomorrow?' },
    { label: 'जल्द एक्सपायर होने वाले उत्पाद', query: 'Which products are approaching expiry?' },
    { label: 'श्रेणी मुनाफ़ा ग्राफ दिखाएं', query: 'Compare profit by category' },
  ],
  ta: [
    { label: 'குறைவாக விற்கும் பொருட்களை நீக்கவும்', query: 'I want to remove some items which are least selling and low-margin products' },
    { label: 'நாளை என்ன ஆர்டர் செய்ய வேண்டும்?', query: 'What should I reorder tomorrow?' },
    { label: 'காலாவதியாகும் பொருட்கள்', query: 'Which products are approaching expiry?' },
    { label: 'பிரிவு வாரியான லாபம்', query: 'Compare profit by category' },
  ],
  te: [
    { label: 'తక్కువగా అమ్ముడయ్యే ఉత్పత్తులను తొలగించండి', query: 'I want to remove some items which are least selling and low-margin products' },
    { label: 'రేపు ఏమి రీఆర్డర్ చేయాలి?', query: 'What should I reorder tomorrow?' },
    { label: 'త్వరలో గడువు ముగిసేవి', query: 'Which products are approaching expiry?' },
    { label: 'విభాగపు లాభం గ్రాఫ్', query: 'Compare profit by category' },
  ],
  mr: [
    { label: 'कमी विक्री व कमी नफ्याच्या वस्तू काढा', query: 'I want to remove some items which are least selling and low-margin products' },
    { label: 'उद्या काय रीऑर्डर करावे?', query: 'What should I reorder tomorrow?' },
    { label: 'लवकर एक्स्पायर होणाऱ्या वस्तू', query: 'Which products are approaching expiry?' },
    { label: 'श्रेणी नफा आलेख दाखवा', query: 'Compare profit by category' },
  ],
  bn: [
    { label: 'কম বিক্রি ও কম লাভের পণ্য বাদ দিন', query: 'I want to remove some items which are least selling and low-margin products' },
    { label: 'কাল কী রিঅর্ডার করব?', query: 'What should I reorder tomorrow?' },
    { label: 'শীঘ্রই মেয়াদ শেষ হওয়া পণ্য', query: 'Which products are approaching expiry?' },
    { label: 'ক্যাটাগরি লাভ গ্রাফ দেখান', query: 'Compare profit by category' },
  ],
};

const PIE_COLORS = ['#172554', '#4F46E5', '#0F9D8A', '#B45309', '#64748B', '#B91C1C'];

function InlineAgentChart({ chart }: { chart: AgentChartSpec }) {
  const formatVal = (v: number) =>
    chart.unit === 'INR'
      ? formatINR(v)
      : chart.unit === 'pct'
      ? `${v}%`
      : `${v}`;

  return (
    <div className="rounded-xl border border-border bg-surface p-3 space-y-2">
      <div>
        <p className="text-[12px] font-semibold text-on-surface">{chart.title}</p>
        <p className="text-[11px] text-text-secondary">{chart.subtitle}</p>
      </div>
      <div className="h-44 w-full">
        <ResponsiveContainer width="100%" height="100%">
          {chart.chart_type === 'line' ? (
            <LineChart data={chart.data} margin={{ top: 8, right: 8, left: 6, bottom: 2 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#64748B' }} />
              <YAxis
                tick={{ fontSize: 10, fill: '#64748B' }}
                width={42}
                tickFormatter={(v: number) =>
                  chart.unit === 'INR' && v >= 1000 ? `₹${Math.round(v / 1000)}k` : `${v}`
                }
              />
              <Tooltip formatter={(val: unknown) => [formatVal(Number(val)), chart.y_label]} />
              <Line type="monotone" dataKey="value" stroke="#4F46E5" strokeWidth={2.5} dot={{ r: 3 }} />
            </LineChart>
          ) : chart.chart_type === 'pie' ? (
            <PieChart>
              <Pie data={chart.data} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={32} outerRadius={56}>
                {chart.data.map((_, idx) => (
                  <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                ))}
              </Pie>
              <Tooltip formatter={(val: unknown) => [formatVal(Number(val)), chart.y_label]} />
            </PieChart>
          ) : (
            <BarChart data={chart.data.slice(0, 6)} margin={{ top: 8, right: 16, left: 6, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis
                dataKey="name"
                padding={{ left: 10, right: 14 }}
                tick={{ fontSize: 9, fill: '#64748B' }}
                interval={0}
                angle={-15}
                textAnchor="end"
                height={42}
                tickFormatter={(v: string) => (v.length > 12 ? `${v.slice(0, 11)}…` : v)}
              />
              <YAxis
                tick={{ fontSize: 10, fill: '#64748B' }}
                width={40}
                tickFormatter={(v: number) =>
                  chart.unit === 'INR' && v >= 1000 ? `₹${Math.round(v / 1000)}k` : `${v}`
                }
              />
              <Tooltip formatter={(val: unknown) => [formatVal(Number(val)), chart.y_label]} />
              <Bar dataKey="value" fill="#4F46E5" radius={[4, 4, 0, 0]} maxBarSize={24} />
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}

type LiveVoicePhase = 'idle' | 'listening' | 'thinking' | 'speaking';

export function RightAiAgentSidebar({ open, onClose }: RightAiAgentSidebarProps) {
  const { i18n } = useTranslation();
  const { pendingAgentPrompt, clearPendingAgentPrompt } = useAppState();
  const lang = (i18n.language || 'en') as LanguageCode;

  const [languagePicked, setLanguagePicked] = useState<boolean>(() => {
    try {
      return localStorage.getItem('bizlytics_agent_lang_picked') === '1';
    } catch {
      return false;
    }
  });
  // Auto voice output stays OFF by default so replies never talk unexpectedly
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [fullScreen, setFullScreen] = useState(false);
  const [showPromptMenu, setShowPromptMenu] = useState(false);
  const [liveVoiceOpen, setLiveVoiceOpen] = useState(false);
  const [livePhase, setLivePhase] = useState<LiveVoicePhase>('idle');
  const [liveTranscript, setLiveTranscript] = useState<string>('');
  const [liveReplyText, setLiveReplyText] = useState<string>('');

  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<AgentAnalysisReply[]>(() => {
    try {
      const raw = localStorage.getItem('bizlytics_agent_thread_v2');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore storage failures
    }
    return [];
  });
  const [isThinking, setIsThinking] = useState(false);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [ratings, setRatings] = useState<Record<string, 'up' | 'down' | null>>({});
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recorderCancelledRef = useRef(false);
  const speechRecRef = useRef<{ stop: () => void } | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const liveVoiceRef = useRef(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const langRef = useRef<LanguageCode>(lang);

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  useEffect(() => {
    liveVoiceRef.current = liveVoiceOpen;
  }, [liveVoiceOpen]);

  useEffect(() => {
    try {
      localStorage.setItem('bizlytics_agent_thread_v2', JSON.stringify(messages.slice(-20)));
    } catch {
      // ignore storage limits
    }
    const raf = requestAnimationFrame(() => {
      chatEndRef.current?.scrollIntoView({
        behavior: pendingQuestion ? 'auto' : 'smooth',
        block: 'end',
      });
    });
    return () => cancelAnimationFrame(raf);
  }, [messages, pendingQuestion, isThinking]);

  useEffect(() => {
    if (pendingAgentPrompt && open) {
      const text = pendingAgentPrompt.prompt;
      clearPendingAgentPrompt();
      setLiveVoiceOpen(false);
      void handleSend(text, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingAgentPrompt, open]);

  useEffect(() => {
    return () => {
      stopActiveTts();
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {
        // ignore
      }
      try {
        speechRecRef.current?.stop();
      } catch {
        // ignore
      }
      streamRef.current?.getTracks().forEach((tr) => tr.stop());
    };
  }, []);

  const stopAudio = () => {
    stopActiveTts();
    setSpeakingId(null);
  };

  const speakMessage = async (text: string, msgId: string, targetLang: LanguageCode) => {
    setSpeakingId(msgId);
    await playTtsAudio(text, targetLang, () => {
      setSpeakingId((cur) => (cur === msgId ? null : cur));
    });
  };

  const markLanguagePicked = () => {
    if (!languagePicked) {
      setLanguagePicked(true);
      try {
        localStorage.setItem('bizlytics_agent_lang_picked', '1');
      } catch {
        // ignore
      }
    }
  };

  const handleSelectLanguageCard = (chosen: LanguageCode) => {
    setAppLanguage(chosen);
    stopAudio();
  };

  const handleCopy = async (msg: AgentAnalysisReply) => {
    const payload = `${msg.answer}\n\nRecommended: ${msg.recommended_action}`;
    try {
      await navigator.clipboard.writeText(payload);
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId((cur) => (cur === msg.id ? null : cur)), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleSend = async (textOverride?: string, forceVoiceOut = false) => {
    const q = (textOverride ?? input).trim();
    if (!q || isThinking) return;

    markLanguagePicked();
    setShowPromptMenu(false);
    setInput('');
    setVoiceStatus(null);
    setPendingQuestion(q);
    setIsThinking(true);
    // Let React paint the user message bubble and "Generating reply..." card on the next frame before running analytics/AI
    await Promise.race([
      new Promise<void>((r) => requestAnimationFrame(() => r())),
      new Promise<void>((r) => setTimeout(r, 32)),
    ]);

    try {
      const providerId = (localStorage.getItem('bizlytics_ai_provider') || '').trim().toLowerCase();
      const apiKey = (localStorage.getItem('bizlytics_ai_api_key') || '').trim();
      const model = (localStorage.getItem('bizlytics_ai_model') || '').trim();
      const baseUrl = (localStorage.getItem('bizlytics_ai_base_url') || '').trim();
      const useCustomProvider =
        Boolean(apiKey) && providerId !== '' && providerId !== 'gemini';

      let reply: AgentAnalysisReply;
      if (useCustomProvider) {
        const base = buildDeterministicFallback(q, langRef.current);
        let answer = base.answer;
        try {
          const out = await askProvider({
            providerId,
            apiKey,
            model,
            baseUrl,
            question: q,
            language: langRef.current,
          });
          answer = out.answer;
        } catch {
          // keep deterministic answer
        }
        reply = { ...base, answer, engine: 'analytics_fallback' };
      } else {
        reply = await runStoreAiAgent(q, langRef.current);
      }
      setPendingQuestion(null);
      setIsThinking(false);
      setMessages((prev) => [...prev, reply]);

      if (forceVoiceOut || autoSpeak) {
        void speakMessage(reply.speak_text || reply.answer, reply.id, langRef.current);
      }
      return reply;
    } catch (err) {
      const fallback: AgentAnalysisReply = {
        id: `err_${Date.now()}`,
        question: q,
        language: langRef.current,
        engine: 'analytics_fallback',
        answer:
          err instanceof Error
            ? `Sorry, I could not answer right now: ${err.message}`
            : 'Sorry, I could not answer right now. Please try again.',
        speak_text: 'Sorry, I could not answer right now.',
        recommended_action: 'Try again or rephrase your question.',
      };
      setPendingQuestion(null);
      setIsThinking(false);
      setMessages((prev) => [...prev, fallback]);
      return fallback;
    } finally {
      setPendingQuestion(null);
      setIsThinking(false);
    }
  };

  // Capture one microphone utterance via Sarvam STT (or Web Speech fallback)
  const captureSpeechTurn = async (onTranscript: (text: string) => void, onFail: (msg: string) => void) => {
    const canUseSarvamVoice = isSarvamConfigured() || (await probeSarvamServerProxy());
    if (canUseSarvamVoice && navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        streamRef.current = stream;
        const recorder = new MediaRecorder(stream);
        const chunks: BlobPart[] = [];
        recorderCancelledRef.current = false;
        mediaRecorderRef.current = recorder;
        setIsRecording(true);

        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) chunks.push(e.data);
        };
        recorder.onstop = async () => {
          stream.getTracks().forEach((tr) => tr.stop());
          streamRef.current = null;
          setIsRecording(false);
          if (recorderCancelledRef.current) {
            setVoiceStatus(null);
            return;
          }
          setVoiceStatus('Transcribing voice...');
          const stt = await transcribeWithSarvam(new Blob(chunks, { type: 'audio/webm' }), langRef.current);
          setVoiceStatus(null);
          if (stt?.transcript) {
            onTranscript(stt.transcript);
          } else {
            onFail('Could not hear clearly — tap mic again or type your question.');
          }
        };
        recorder.start();
        return;
      } catch {
        setIsRecording(false);
      }
    }

    // Browser Web Speech fallback
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        start: () => void;
        stop: () => void;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        start: () => void;
        stop: () => void;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
      };
    };
    const Rec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Rec) {
      onFail('Mic unavailable here — type below or tap a quick prompt.');
      return;
    }

    const r = new Rec();
    speechRecRef.current = r;
    r.lang = SARVAM_LANG_MAP[langRef.current] || 'en-IN';
    setIsRecording(true);
    r.onresult = (ev) => {
      speechRecRef.current = null;
      const transcript = ev.results[0]?.[0]?.transcript || '';
      setIsRecording(false);
      if (transcript) {
        onTranscript(transcript);
      } else {
        onFail('No speech detected — tap mic to try again.');
      }
    };
    r.onerror = () => {
      speechRecRef.current = null;
      setIsRecording(false);
      onFail('Tap the orb to try again, or use a sample question below.');
    };
    r.onend = () => {
      speechRecRef.current = null;
      setIsRecording(false);
    };
    try {
      r.start();
    } catch {
      speechRecRef.current = null;
      setIsRecording(false);
      onFail('Mic unavailable — tap a sample question below or type.');
    }
  };

  // Standard Mic Dictation button inside bottom pill (records & sends text/chart WITHOUT forced TTS unless user enables voice)
  const handleDictationClick = async () => {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      return;
    }
    setVoiceStatus(`Recording in ${lang.toUpperCase()}... tap mic again to send`);
    await captureSpeechTurn(
      (transcript) => {
        void handleSend(transcript, autoSpeak);
      },
      (err) => {
        setVoiceStatus(err);
      }
    );
  };

  // Live Multilingual Voice Chat turn
  const runLiveVoiceTurn = async () => {
    if (!liveVoiceRef.current) return;
    stopAudio();
    setLivePhase('listening');
    setVoiceStatus(null);

    await captureSpeechTurn(
      async (transcript) => {
        if (!liveVoiceRef.current) return;
        setLiveTranscript(transcript);
        setLivePhase('thinking');
        const reply = await handleSend(transcript, false);
        if (!liveVoiceRef.current) return;

        if (reply) {
          const spoken = reply.speak_text || reply.answer;
          setLiveReplyText(spoken);
          setLivePhase('speaking');
          await playTtsAudio(spoken, langRef.current, () => {
            if (!liveVoiceRef.current) return;
            setLivePhase('idle');
          });
        } else {
          setLivePhase('idle');
        }
      },
      (err) => {
        setLivePhase('idle');
        setVoiceStatus(err);
      }
    );
  };

  const openLiveVoiceMode = () => {
    markLanguagePicked();
    setShowPromptMenu(false);
    liveVoiceRef.current = true;
    setLiveVoiceOpen(true);
    setLiveTranscript('');
    setLiveReplyText(LANG_GREETINGS[lang]);
    setLivePhase('idle');
    void runLiveVoiceTurn();
  };

  const stopActiveRecorder = () => {
    recorderCancelledRef.current = true;
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    } catch {
      // ignore
    }
    try {
      speechRecRef.current?.stop();
    } catch {
      // ignore
    }
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    setIsRecording(false);
  };

  const closeLiveVoiceMode = () => {
    liveVoiceRef.current = false;
    setLiveVoiceOpen(false);
    setLivePhase('idle');
    setVoiceStatus(null);
    stopActiveRecorder();
    stopAudio();
  };

  if (!open) return null;

  const quickPrompts =
    lang === 'en' ? getDynamicSuggestedQuestions() : QUICK_PROMPTS_BY_LANG[lang] || QUICK_PROMPTS_BY_LANG.en;
  const activeLangMeta = SUPPORTED_LANGUAGES.find((l) => l.code === lang) || SUPPORTED_LANGUAGES[0];

  return (
    <aside
      aria-label="Bizlytics AI Business Agent"
      className={
        fullScreen
          ? 'fixed inset-0 z-50 flex w-full flex-col bg-surface-card shadow-2xl lg:inset-4 lg:rounded-2xl lg:border lg:border-border'
          : 'fixed inset-y-0 right-0 z-50 flex w-full max-w-[400px] flex-col border-l border-border bg-surface-card shadow-xl lg:sticky lg:top-0 lg:h-screen lg:w-[350px] lg:shadow-none xl:w-[375px]'
      }
    >
      {/* Sticky Header */}
      <header className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-border bg-surface-card px-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-primary-soft text-accent">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-[14px] font-semibold text-on-surface">Bizlytics AI Agent</h2>
            <p className="truncate text-[11px] font-medium text-text-secondary">
              {liveVoiceOpen
                ? 'Live Voice Mode · Multi-Language'
                : isGeminiConfigured()
                ? 'Gemini Ready · Sarvam Voice'
                : 'Analytics Fallback Mode'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => setMessages([])}
              title="Clear conversation history"
              aria-label="Clear conversation history"
              className="inline-flex h-8 w-8 items-center justify-center rounded-sm border border-border bg-surface-subtle text-text-secondary hover:text-error"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setFullScreen((v) => !v)}
            title={fullScreen ? 'Exit full-screen chat' : 'Open full-screen chat'}
            aria-label={fullScreen ? 'Exit full-screen chat' : 'Open full-screen chat'}
            className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-sm border border-border bg-surface-subtle text-on-surface-subtle hover:border-border-strong"
          >
            {fullScreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => {
              setLiveVoiceOpen(false);
              setLanguagePicked((prev) => !prev);
            }}
            title="Select preferred language"
            aria-label="Select preferred language"
            className={`inline-flex h-8 items-center gap-1 rounded-sm border px-2 text-[11px] font-semibold transition ${
              !languagePicked
                ? 'border-accent bg-accent-soft text-on-accent-soft'
                : 'border-border bg-surface-subtle text-on-surface-subtle hover:border-border-strong'
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            <span className="uppercase">{lang}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (autoSpeak) stopAudio();
              setAutoSpeak((v) => !v);
            }}
            aria-label={autoSpeak ? 'Mute auto voice output' : 'Enable auto voice output'}
            aria-pressed={autoSpeak}
            title={autoSpeak ? 'Auto Voice: ON' : 'Auto Voice: OFF (click response speaker anytime)'}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-sm border transition ${
              autoSpeak
                ? 'border-teal/30 bg-teal-soft text-on-teal-soft'
                : 'border-border bg-surface-subtle text-text-secondary hover:text-on-surface'
            }`}
          >
            {autoSpeak ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => {
              closeLiveVoiceMode();
              onClose();
            }}
            aria-label="Close AI Agent panel"
            className="inline-flex h-8 w-8 items-center justify-center rounded-sm border border-border bg-surface-card text-on-surface-subtle hover:bg-surface-subtle"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Date Range + Grounding Status Strip */}
      <div className="flex items-center justify-between gap-2 border-b border-border bg-surface px-4 py-1.5 text-[10px] font-medium text-text-secondary">
        <span className="truncate">Window: {ANALYSED_WINDOW_LABEL}</span>
        <span className="shrink-0 font-semibold text-primary">
          {isGeminiConfigured() ? 'AI + Analytics' : 'Deterministic'}
        </span>
      </div>

      {/* Main Workspace */}
      {liveVoiceOpen ? (
        /* Live Multilingual Voice Chat Mode */
        <div className="flex flex-1 flex-col justify-between overflow-y-auto bg-surface p-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-1 text-[11px] font-semibold text-on-accent-soft">
                <AudioLines className="h-3.5 w-3.5" />
                Live Multilingual Voice
              </span>
              <span className="text-[11px] font-medium text-text-secondary">
                {activeLangMeta.nativeLabel}
              </span>
            </div>

            {/* Quick Language Switch Pills during Live Call */}
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Live voice language switcher">
              {SUPPORTED_LANGUAGES.map((l) => (
                <button
                  key={l.code}
                  type="button"
                  onClick={() => setAppLanguage(l.code)}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                    lang === l.code
                      ? 'bg-primary text-white'
                      : 'border border-border bg-white text-on-surface-subtle hover:border-accent'
                  }`}
                >
                  {l.nativeLabel}
                </button>
              ))}
            </div>
          </div>

          {/* Central Live Voice Orb */}
          <div className="my-6 flex flex-col items-center text-center space-y-4">
            <button
              type="button"
              onClick={() => {
                if (livePhase === 'listening') {
                  if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
                    mediaRecorderRef.current.stop();
                  } else {
                    stopActiveRecorder();
                    setLivePhase('idle');
                  }
                } else if (livePhase === 'speaking') {
                  stopAudio();
                  setLivePhase('idle');
                } else if (livePhase === 'idle') {
                  void runLiveVoiceTurn();
                }
              }}
              aria-label={
                livePhase === 'listening'
                  ? 'Stop recording and send'
                  : livePhase === 'speaking'
                  ? 'Stop speaking'
                  : 'Tap to speak live'
              }
              className={`relative flex h-28 w-28 items-center justify-center rounded-full shadow-lg transition-all ${
                livePhase === 'listening'
                  ? 'bg-error text-white scale-105 ring-8 ring-error/20 animate-pulse'
                  : livePhase === 'thinking'
                  ? 'bg-primary text-white ring-8 ring-accent/20 animate-pulse'
                  : livePhase === 'speaking'
                  ? 'bg-teal text-white ring-8 ring-teal/20'
                  : 'bg-accent text-white hover:bg-primary ring-4 ring-accent/15'
              }`}
            >
              {livePhase === 'listening' ? (
                <MicOff className="h-9 w-9" />
              ) : livePhase === 'speaking' ? (
                <Volume2 className="h-9 w-9" />
              ) : (
                <AudioLines className="h-9 w-9" />
              )}
            </button>

            <div className="space-y-1 max-w-[280px]">
              <p className="text-[14px] font-bold text-primary">
                {livePhase === 'listening'
                  ? `Listening in ${activeLangMeta.label}...`
                  : livePhase === 'thinking'
                  ? 'Analyzing store data...'
                  : livePhase === 'speaking'
                  ? `Speaking in ${activeLangMeta.label}...`
                  : `Tap orb to speak (${activeLangMeta.nativeLabel})`}
              </p>
              {liveTranscript && (
                <p className="rounded-lg bg-white border border-border px-3 py-1.5 text-[12px] text-on-surface">
                  “{liveTranscript}”
                </p>
              )}
              {liveReplyText && (
                <p className="text-[12px] leading-relaxed text-text-secondary line-clamp-4">
                  {liveReplyText}
                </p>
              )}
              {voiceStatus && <p className="text-[11px] font-medium text-warning">{voiceStatus}</p>}
            </div>

            {(livePhase === 'idle' || livePhase === 'listening') && (
              <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                {quickPrompts.slice(0, 2).map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={async () => {
                      stopActiveRecorder();
                      setLiveTranscript(p.label);
                      setLivePhase('thinking');
                      const reply = await handleSend(p.query, false);
                      if (reply && liveVoiceRef.current) {
                        const spoken = reply.speak_text || reply.answer;
                        setLiveReplyText(spoken);
                        setLivePhase('speaking');
                        await playTtsAudio(spoken, langRef.current, () => {
                          if (liveVoiceRef.current) setLivePhase('idle');
                        });
                      } else {
                        setLivePhase('idle');
                      }
                    }}
                    className="rounded-full border border-border bg-white px-3 py-1 text-[11px] font-medium text-on-surface hover:border-accent"
                  >
                    Try: {p.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-center gap-3 pb-2">
            <button
              type="button"
              onClick={closeLiveVoiceMode}
              className="inline-flex items-center gap-2 rounded-full bg-error px-5 py-2.5 text-[13px] font-semibold text-white shadow-sm hover:opacity-95"
            >
              <PhoneOff className="h-4 w-4" />
              <span>End Voice Chat</span>
            </button>
          </div>
        </div>
      ) : !languagePicked ? (
        /* Step 1 · Compact 2-Column Language Setup so ALL options fit cleanly without scrolling */
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 bg-surface-card">
          <section className="space-y-1">
            <span className="inline-flex items-center rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-semibold text-on-accent-soft">
              Step 1 · Voice &amp; Language Setup
            </span>
            <h3 className="text-[19px] font-bold leading-snug tracking-tight text-on-surface">
              Which language do you prefer?
            </h3>
            <p className="text-[11px] text-text-secondary">
              ഏത് ഭാഷയാണ് നിങ്ങൾക്ക് ഇഷ്ടം? · आप कौन सी भाषा चाहते हैं?
            </p>
          </section>

          <section aria-label="Language options" className="grid grid-cols-2 gap-2">
            {SUPPORTED_LANGUAGES.map((l, idx) => {
              const selected = lang === l.code;
              const isLastOdd = idx === SUPPORTED_LANGUAGES.length - 1 && SUPPORTED_LANGUAGES.length % 2 === 1;
              return (
                <div
                  key={l.code}
                  role="button"
                  tabIndex={0}
                  aria-pressed={selected}
                  onClick={() => handleSelectLanguageCard(l.code)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSelectLanguageCard(l.code);
                    }
                  }}
                  className={`cursor-pointer rounded-md px-3 py-2 text-left flex flex-col justify-between gap-1.5 transition-colors ${
                    isLastOdd ? 'col-span-2' : ''
                  } ${
                    selected
                      ? 'border-2 border-accent bg-accent-soft'
                      : 'border border-border bg-surface-card hover:border-border-strong'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className={`text-[14px] font-semibold leading-tight ${
                        selected ? 'text-on-accent-soft' : 'text-on-surface'
                      }`}
                    >
                      {l.nativeLabel}
                    </span>
                    {selected ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-accent" />
                    ) : (
                      <Circle className="h-4 w-4 shrink-0 text-border-strong" />
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className={`text-[11px] font-medium ${
                        selected ? 'text-on-accent-soft' : 'text-text-secondary'
                      }`}
                    >
                      {l.label}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectLanguageCard(l.code);
                        const previewId = `preview-${l.code}`;
                        if (speakingId === previewId) {
                          stopAudio();
                        } else {
                          void speakMessage(LANG_GREETINGS[l.code], previewId, l.code);
                        }
                      }}
                      aria-label={`Preview ${l.label} voice`}
                      title={`Preview ${l.label} voice`}
                      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-teal-soft text-on-teal-soft hover:opacity-90"
                    >
                      {speakingId === `preview-${l.code}` ? (
                        <Square className="h-2.5 w-2.5" />
                      ) : (
                        <Volume2 className="h-3 w-3" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </section>
        </div>
      ) : (
        /* Active Chat Thread with ChatGPT-style bottom action icons */
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 bg-surface">
          {messages.length === 0 && !pendingQuestion ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-border bg-white p-4 space-y-2.5">
                <p className="text-[13px] leading-relaxed text-on-surface">
                  {LANG_GREETINGS[lang] || LANG_GREETINGS.en}
                </p>
                <div className="flex items-center gap-1 pt-0.5 text-text-secondary">
                  <button
                    type="button"
                    onClick={() =>
                      speakingId === 'greeting'
                        ? stopAudio()
                        : void speakMessage(LANG_GREETINGS[lang] || LANG_GREETINGS.en, 'greeting', lang)
                    }
                    aria-label={speakingId === 'greeting' ? 'Stop greeting voice' : 'Listen to greeting'}
                    className={`inline-flex h-7 w-7 items-center justify-center rounded-lg transition ${
                      speakingId === 'greeting'
                        ? 'bg-teal-soft text-on-teal-soft'
                        : 'hover:bg-surface-subtle hover:text-on-surface'
                    }`}
                  >
                    {speakingId === 'greeting' ? <Square className="h-3.5 w-3.5" /> : <Volume2 className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <p className="px-1 text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
                  Suggested questions
                </p>
                {quickPrompts.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => void handleSend(p.query)}
                    className="w-full rounded-xl border border-border bg-white px-3.5 py-2.5 text-left text-[12px] font-medium text-on-surface hover:border-accent hover:bg-accent-soft/30 transition"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div key={msg.id} className="space-y-2.5">
                {/* User Query Bubble */}
                <div className="ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-primary px-3.5 py-2.5 text-[13px] font-medium text-white">
                  {msg.question}
                </div>

                {/* Assistant Response + Chart + ChatGPT Bottom Action Bar */}
                <div className="rounded-2xl border border-border bg-white p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        msg.engine === 'gemini'
                          ? 'bg-accent-soft text-on-accent-soft'
                          : 'bg-warning-soft text-on-warning-soft'
                      }`}
                    >
                      {msg.engine === 'gemini'
                        ? `Live AI · ${msg.modelUsed || 'gemini'} (Key #${msg.keyUsed || 1})`
                        : 'Store Analytics Fallback'}
                    </span>
                  </div>

                  <p className="text-[13px] font-medium leading-relaxed text-on-surface">
                    {msg.direct_answer || msg.answer}
                  </p>

                  {msg.supporting_numbers && msg.supporting_numbers.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {msg.supporting_numbers.map((num, idx) => (
                        <span
                          key={idx}
                          className="rounded-md border border-border bg-surface px-2 py-0.5 text-[10px] font-semibold text-primary tabular-nums"
                        >
                          {num}
                        </span>
                      ))}
                    </div>
                  )}

                  {msg.relevant_entities && msg.relevant_entities.length > 0 && (
                    <p className="text-[11px] text-text-secondary">
                      <strong className="text-on-surface">Products/Depts:</strong> {msg.relevant_entities.join(', ')}
                    </p>
                  )}

                  {msg.explanation && (
                    <p className="text-[12px] leading-relaxed text-on-surface-subtle">
                      <strong className="text-on-surface">Explanation:</strong> {msg.explanation}
                    </p>
                  )}

                  {msg.data_limitations && (
                    <p className="rounded bg-surface px-2.5 py-1.5 text-[10px] text-text-secondary">
                      <strong>Data Limits:</strong> {msg.data_limitations}
                    </p>
                  )}

                  {msg.chart && <InlineAgentChart chart={msg.chart} />}

                  {msg.rows && msg.rows.length > 0 && (
                    <div className="space-y-1.5 border-t border-border pt-2">
                      {msg.rows.slice(0, 5).map((r, i) => (
                        <div
                          key={i}
                          className="flex items-center justify-between gap-2 rounded-lg bg-surface px-2.5 py-1.5 text-[11px]"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-on-surface">{r.product}</p>
                            <p className="text-text-secondary">
                              {r.metric_primary} · {r.metric_secondary}
                            </p>
                          </div>
                          <span className="shrink-0 rounded bg-warning-soft px-2 py-0.5 font-semibold text-on-warning-soft">
                            {r.action}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {msg.recommended_action && (
                    <div className="flex items-center justify-between gap-2 rounded-xl bg-teal-soft/50 px-3 py-2 text-[12px]">
                      <span className="font-semibold text-on-teal-soft">{msg.recommended_action}</span>
                      {msg.route && (
                        <Link
                          to={msg.route}
                          onClick={() => {
                            if (window.innerWidth < 1024) onClose();
                          }}
                          className="inline-flex shrink-0 items-center gap-1 font-semibold text-accent hover:underline"
                        >
                          <span>Open</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      )}
                    </div>
                  )}

                  {/* ChatGPT-style Bottom Response Icons: Copy, Thumbs Up, Thumbs Down, Speaker */}
                  <div className="flex items-center gap-1 border-t border-border/70 pt-2 text-text-secondary">
                    <button
                      type="button"
                      onClick={() => void handleCopy(msg)}
                      aria-label="Copy response"
                      title="Copy"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg hover:bg-surface-subtle hover:text-on-surface transition"
                    >
                      {copiedId === msg.id ? <Check className="h-4 w-4 text-teal" /> : <Copy className="h-4 w-4" />}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setRatings((r) => ({ ...r, [msg.id]: r[msg.id] === 'up' ? null : 'up' }))
                      }
                      aria-label="Good response"
                      title="Helpful"
                      className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition ${
                        ratings[msg.id] === 'up'
                          ? 'bg-accent-soft text-accent'
                          : 'hover:bg-surface-subtle hover:text-on-surface'
                      }`}
                    >
                      <ThumbsUp className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setRatings((r) => ({ ...r, [msg.id]: r[msg.id] === 'down' ? null : 'down' }))
                      }
                      aria-label="Bad response"
                      title="Not helpful"
                      className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition ${
                        ratings[msg.id] === 'down'
                          ? 'bg-error-soft text-error'
                          : 'hover:bg-surface-subtle hover:text-on-surface'
                      }`}
                    >
                      <ThumbsDown className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        speakingId === msg.id
                          ? stopAudio()
                          : void speakMessage(msg.speak_text || msg.answer, msg.id, lang)
                      }
                      aria-label={speakingId === msg.id ? 'Stop speaking response' : 'Read response aloud'}
                      title={speakingId === msg.id ? 'Stop voice' : 'Listen in ' + activeLangMeta.label}
                      className={`inline-flex h-8 items-center gap-1 rounded-lg px-2 transition ${
                        speakingId === msg.id
                          ? 'bg-teal-soft text-on-teal-soft font-semibold'
                          : 'hover:bg-surface-subtle hover:text-on-surface'
                      }`}
                    >
                      {speakingId === msg.id ? (
                        <>
                          <Square className="h-3.5 w-3.5" />
                          <span className="text-[11px]">Stop</span>
                        </>
                      ) : (
                        <Volume2 className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}

          {(isThinking || pendingQuestion) && (
            <div className="space-y-2.5" role="status" aria-live="polite">
              {pendingQuestion && (
                <div className="ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-primary px-3.5 py-2.5 text-[13px] font-medium text-white shadow-sm">
                  {pendingQuestion}
                </div>
              )}
              <div className="rounded-2xl border border-accent/30 bg-white p-4 space-y-2.5 shadow-sm">
                <div className="flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin text-accent" />
                  <span className="text-[12px] font-semibold text-primary">
                    Generating reply...
                  </span>
                  <span className="inline-flex items-center gap-0.5 ml-0.5" aria-hidden="true">
                    <span className="h-1.5 w-1.5 rounded-full bg-accent animate-bounce" />
                    <span className="h-1.5 w-1.5 rounded-full bg-accent animate-bounce [animation-delay:150ms]" />
                    <span className="h-1.5 w-1.5 rounded-full bg-accent animate-bounce [animation-delay:300ms]" />
                  </span>
                </div>
                <p className="text-[11px] text-text-secondary">
                  Analysing live store sales, stock, and profit figures...
                </p>
              </div>
            </div>
          )}
          <div ref={chatEndRef} />
        </div>
      )}

      {/* Sticky Bottom Footer Stack (Always visible without scrolling!) */}
      {!liveVoiceOpen && (
        <footer className="relative shrink-0 border-t border-border bg-surface-card px-4 pt-2.5 pb-3.5 space-y-2">
          {!languagePicked && (
            <button
              type="button"
              onClick={markLanguagePicked}
              className="touch-target flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-[13px] font-semibold text-white hover:bg-accent transition-colors shadow-sm"
            >
              <span>{CONTINUE_LABELS[lang] || 'Continue to Chat'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
          {/* Quick Prompts Drawer triggered by + button */}
          {showPromptMenu && (
            <div className="rounded-xl border border-border bg-surface-card p-2.5 shadow-lg space-y-1.5">
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-semibold text-text-secondary">Quick Actions</span>
                <button
                  type="button"
                  onClick={() => {
                    setShowPromptMenu(false);
                    setLanguagePicked(false);
                  }}
                  className="text-[11px] font-semibold text-accent hover:underline"
                >
                  Change Language ({lang.toUpperCase()})
                </button>
              </div>
              {quickPrompts.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => void handleSend(p.query)}
                  className="w-full rounded-lg px-2.5 py-2 text-left text-[12px] font-medium text-on-surface hover:bg-surface-subtle transition"
                >
                  {p.label}
                </button>
              ))}
            </div>
          )}

          {voiceStatus && (
            <p className="px-2 text-[11px] font-medium text-accent">{voiceStatus}</p>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
            className="flex items-center gap-1.5 rounded-full border border-border bg-surface-subtle pl-1.5 pr-1.5 py-1.5 focus-within:border-accent transition-colors"
          >
            <button
              type="button"
              onClick={() => setShowPromptMenu((s) => !s)}
              aria-label="Open quick questions"
              aria-expanded={showPromptMenu}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-on-surface-subtle hover:bg-surface-card transition-colors"
            >
              <Plus className={`h-[18px] w-[18px] transition-transform ${showPromptMenu ? 'rotate-45' : ''}`} />
            </button>

            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={isRecording ? `Listening in ${lang.toUpperCase()}...` : 'Ask Bizlytics AI...'}
              className="min-w-0 flex-1 bg-transparent border-0 px-1 py-1 text-[13px] text-on-surface placeholder:text-on-surface-subtle focus:outline-none"
            />

            <button
              type="button"
              onClick={() => void handleDictationClick()}
              aria-label={isRecording ? 'Stop voice recording' : 'Record voice question'}
              title={isRecording ? 'Tap to stop & ask' : 'Record voice question'}
              className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors ${
                isRecording
                  ? 'bg-error text-white animate-pulse'
                  : 'text-on-surface-subtle hover:bg-surface-card'
              }`}
            >
              {isRecording ? <MicOff className="h-[18px] w-[18px]" /> : <Mic className="h-[18px] w-[18px]" />}
            </button>

            {input.trim().length > 0 ? (
              <button
                type="submit"
                disabled={isThinking}
                aria-label="Send message"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-white shadow-sm hover:opacity-95 disabled:opacity-50 transition-opacity"
              >
                <ArrowUp className="h-[18px] w-[18px]" />
              </button>
            ) : (
              <button
                type="button"
                onClick={openLiveVoiceMode}
                aria-label="Start Live Voice Chat"
                title="Live Multilingual Voice Chat"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-white shadow-sm hover:opacity-95 transition-opacity"
              >
                <AudioLines className="h-[18px] w-[18px]" />
              </button>
            )}
          </form>
        </footer>
      )}
    </aside>
  );
}
