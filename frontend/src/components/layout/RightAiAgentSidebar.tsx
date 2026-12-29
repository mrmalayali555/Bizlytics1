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
  Globe,
  Mic,
  MicOff,
  Send,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { LanguageCode } from '@contracts/types';
import { setAppLanguage, SUPPORTED_LANGUAGES } from '@/i18n';
import {
  getSarvamKeyCount,
  isSarvamConfigured,
  SARVAM_LANG_MAP,
  synthesizeWithSarvam,
  transcribeWithSarvam,
} from '@/services/sarvam';
import {
  isGeminiConfigured,
  runStoreAiAgent,
  type AgentAnalysisReply,
  type AgentChartSpec,
} from '@/services/geminiAgent';
import { formatINR } from '@/utils/formatters';

interface RightAiAgentSidebarProps {
  open: boolean;
  onClose: () => void;
}

const LANG_GREETINGS: Record<LanguageCode, string> = {
  en: 'Hello! I am Bizlytics AI. Tap the mic or ask a question about your store sales, stock, or profit.',
  ml: 'നമസ്കാരം! ഞാൻ ബിസ്‌ലിറ്റിക്സ് AI ആണ്. സ്റ്റോക്ക്, ലാഭം, വിൽപ്പന എന്നിവയെക്കുറിച്ച് ചോദിക്കാൻ മൈക്ക് അമർത്തുക.',
  hi: 'नमस्ते! मैं बिज़लिटिक्स AI हूँ। अपनी दुकान की बिक्री, स्टॉक या मुनाफ़े के बारे में पूछने के लिए माइक दबाएं।',
  ta: 'வணக்கம்! நான் பிஸ்லிடிக்ஸ் AI. உங்கள் கடையின் விற்பனை, சரக்கு அல்லது லாபம் பற்றி கேட்க மைக்கை அழுத்தவும்.',
  te: 'నమస్కారం! నేను బిజ్‌లిటిక్స్ AI. మీ స్టోర్ అమ్మకాలు, స్టాక్ లేదా లాభం గురించి అడగడానికి మైక్ నొక్కండి.',
  mr: 'नमस्कार! मी बिझलिटिक्स AI आहे. तुमच्या दुकानाची विक्री, स्टॉक किंवा नफ्याबद्दल विचारण्यासाठी माइक दाबा.',
  bn: 'নমস্কার! আমি বিজলিটিক্স AI। আপনার দোকানের বিক্রি, স্টক বা লাভ সম্পর্কে জানতে মাইকে চাপ দিন।',
};

const QUICK_PROMPTS_BY_LANG: Record<LanguageCode, Array<{ label: string; query: string }>> = {
  en: [
    { label: 'Remove least-selling & low-margin items', query: 'I want to remove some items which are least selling and low-margin products' },
    { label: 'What should I reorder tomorrow?', query: 'What should I reorder tomorrow?' },
    { label: 'Show expiring items & chart', query: 'Which products are approaching expiry?' },
    { label: 'Compare category profit graph', query: 'Compare profit by category' },
  ],
  ml: [
    { label: 'കുറച്ച് വിൽക്കുന്നതും ലാഭം കുറഞ്ഞതുമായവ നീക്കം ചെയ്യാം', query: 'I want to remove some items which are least selling and low-margin products' },
    { label: 'നാളെ എന്തൊക്കെ റീഓർഡർ ചെയ്യണം?', query: 'What should I reorder tomorrow?' },
    { label: 'കാലാവധി തീരുന്നവയും ഗ്രാഫും കാണിക്കുക', query: 'Which products are approaching expiry?' },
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
    <div className="rounded-xl border border-border bg-white p-3 space-y-2">
      <div>
        <p className="text-[12px] font-semibold text-on-surface">{chart.title}</p>
        <p className="text-[11px] text-text-secondary">{chart.subtitle}</p>
      </div>
      <div className="h-44 w-full">
        <ResponsiveContainer width="100%" height="100%">
          {chart.chart_type === 'line' ? (
            <LineChart data={chart.data} margin={{ top: 6, right: 6, left: 0, bottom: 0 }}>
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
            <BarChart data={chart.data} margin={{ top: 8, right: 10, left: 16, bottom: 6 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis
                dataKey="name"
                tick={{ fontSize: 9, fill: '#64748B' }}
                interval={0}
                angle={-15}
                textAnchor="end"
                height={42}
                tickFormatter={(v: string) => (v.length > 13 ? `${v.slice(0, 12)}…` : v)}
              />
              <YAxis
                tick={{ fontSize: 10, fill: '#64748B' }}
                width={42}
                tickFormatter={(v: number) =>
                  chart.unit === 'INR' && v >= 1000 ? `₹${Math.round(v / 1000)}k` : `${v}`
                }
              />
              <Tooltip formatter={(val: unknown) => [formatVal(Number(val)), chart.y_label]} />
              <Bar dataKey="value" fill="#4F46E5" radius={[4, 4, 0, 0]} />
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export function RightAiAgentSidebar({ open, onClose }: RightAiAgentSidebarProps) {
  const { i18n } = useTranslation();
  const lang = (i18n.language || 'en') as LanguageCode;

  const [languagePicked, setLanguagePicked] = useState<boolean>(() => {
    try {
      return localStorage.getItem('bizlytics_agent_lang_picked') === '1';
    } catch {
      return false;
    }
  });
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<AgentAnalysisReply[]>([]);
  const [isThinking, setIsThinking] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isThinking]);

  const stopAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingId(null);
  };

  const speakText = async (text: string, msgId: string, targetLang: LanguageCode) => {
    stopAudio();
    setSpeakingId(msgId);

    const sarvamRes = await synthesizeWithSarvam(text, targetLang);
    if (sarvamRes?.audioUrl) {
      const audio = new Audio(sarvamRes.audioUrl);
      audioRef.current = audio;
      audio.onended = () => setSpeakingId(null);
      audio.onerror = () => setSpeakingId(null);
      try {
        await audio.play();
        return;
      } catch {
        setSpeakingId(null);
      }
    }

    // Fallback: browser Web Speech API TTS
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = SARVAM_LANG_MAP[targetLang] || 'en-IN';
      utter.onend = () => setSpeakingId(null);
      utter.onerror = () => setSpeakingId(null);
      window.speechSynthesis.speak(utter);
      return;
    }

    setSpeakingId(null);
  };

  const handleSelectPreferredLanguage = (chosen: LanguageCode) => {
    setAppLanguage(chosen);
    setLanguagePicked(true);
    try {
      localStorage.setItem('bizlytics_agent_lang_picked', '1');
    } catch {
      // ignore
    }
    const greeting = LANG_GREETINGS[chosen] || LANG_GREETINGS.en;
    if (autoSpeak) {
      void speakText(greeting, 'greeting', chosen);
    }
  };

  const handleSend = async (textOverride?: string) => {
    const q = (textOverride ?? input).trim();
    if (!q || isThinking) return;
    setInput('');
    setVoiceStatus(null);
    setIsThinking(true);

    try {
      const reply = await runStoreAiAgent(q, lang);
      setMessages((prev) => [...prev, reply]);
      if (autoSpeak) {
        void speakText(reply.speak_text || reply.answer, reply.id, lang);
      }
    } finally {
      setIsThinking(false);
    }
  };

  const handleVoiceInput = async () => {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      return;
    }

    if (isSarvamConfigured() && navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const recorder = new MediaRecorder(stream);
        const chunks: BlobPart[] = [];
        mediaRecorderRef.current = recorder;
        setIsRecording(true);
        setVoiceStatus('Listening via Sarvam Voice... tap mic again to send');

        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) chunks.push(e.data);
        };
        recorder.onstop = async () => {
          stream.getTracks().forEach((tr) => tr.stop());
          setVoiceStatus('Transcribing voice...');
          const stt = await transcribeWithSarvam(new Blob(chunks, { type: 'audio/webm' }), lang);
          if (stt?.transcript) {
            setVoiceStatus(null);
            await handleSend(stt.transcript);
          } else {
            setVoiceStatus('Could not transcribe audio — try typing or tapping a question below.');
          }
          setIsRecording(false);
        };
        recorder.start();
        return;
      } catch {
        setIsRecording(false);
      }
    }

    // Browser Web Speech fallback
    const w = window as unknown as {
      SpeechRecognition?: new () => { lang: string; start: () => void; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onerror: () => void; onend: () => void };
      webkitSpeechRecognition?: new () => { lang: string; start: () => void; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onerror: () => void; onend: () => void };
    };
    const Rec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Rec) {
      const sample = QUICK_PROMPTS_BY_LANG[lang][0].query;
      setInput(sample);
      setVoiceStatus('Mic permission unavailable here — filled sample prompt.');
      return;
    }
    const r = new Rec();
    r.lang = SARVAM_LANG_MAP[lang] || 'en-IN';
    setIsRecording(true);
    setVoiceStatus('Listening...');
    r.onresult = (ev) => {
      const transcript = ev.results[0]?.[0]?.transcript || '';
      setVoiceStatus(null);
      setIsRecording(false);
      if (transcript) void handleSend(transcript);
    };
    r.onerror = () => {
      setIsRecording(false);
      setVoiceStatus('Voice capture failed — please tap a prompt or type.');
    };
    r.onend = () => setIsRecording(false);
    r.start();
  };

  if (!open) return null;

  const quickPrompts = QUICK_PROMPTS_BY_LANG[lang] || QUICK_PROMPTS_BY_LANG.en;

  return (
    <aside
      aria-label="Bizlytics AI Business Agent"
      className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[400px] flex-col border-l border-border bg-surface-card shadow-xl lg:sticky lg:top-0 lg:h-screen lg:w-[350px] lg:shadow-none xl:w-[375px]"
    >
      {/* Agent Header */}
      <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-border px-4">
        <div className="flex items-center gap-2 min-w-0">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
            <Sparkles className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-[14px] font-bold text-primary">Bizlytics AI Agent</h2>
            <p className="truncate text-[11px] text-text-secondary">
              {isGeminiConfigured() ? 'Gemini 3' : 'Analytics'} ·{' '}
              {isSarvamConfigured() ? `Sarvam Voice (${getSarvamKeyCount()} keys)` : 'Web Voice'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setLanguagePicked(false)}
            title="Change preferred language"
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-surface px-2 text-[11px] font-semibold text-on-surface hover:bg-surface-subtle"
          >
            <Globe className="h-3.5 w-3.5 text-accent" />
            <span className="uppercase">{lang}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (autoSpeak) stopAudio();
              setAutoSpeak((v) => !v);
            }}
            aria-label={autoSpeak ? 'Mute auto voice reply' : 'Enable auto voice reply'}
            title={autoSpeak ? 'Auto-Speak ON' : 'Auto-Speak OFF'}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border ${
              autoSpeak
                ? 'border-teal/30 bg-teal-soft text-on-teal-soft'
                : 'border-border bg-surface text-text-secondary'
            }`}
          >
            {autoSpeak ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI Agent panel"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border text-text-secondary hover:bg-surface-subtle hover:text-on-surface"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Body: Step 1 Language Onboarding OR Active Chat */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-surface">
        {!languagePicked ? (
          <div className="card-surface p-4 space-y-4">
            <div className="space-y-1">
              <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-semibold text-on-accent-soft">
                Step 1 · Voice &amp; Language Setup
              </span>
              <h3 className="text-[15px] font-bold text-primary">
                Which language do you prefer?
              </h3>
              <p className="text-[12px] text-text-secondary leading-relaxed">
                ഏത് ഭാഷയാണ് നിങ്ങൾക്ക് ഇഷ്ടം? · आप कौन सी भाषा चाहते हैं? · Pick your language to speak &amp; hear answers aloud.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2">
              {SUPPORTED_LANGUAGES.map((l) => (
                <button
                  key={l.code}
                  type="button"
                  onClick={() => handleSelectPreferredLanguage(l.code)}
                  className={`touch-target flex items-center justify-between rounded-xl border p-3 text-left transition ${
                    lang === l.code
                      ? 'border-accent bg-accent-soft text-primary'
                      : 'border-border bg-white hover:border-accent/60'
                  }`}
                >
                  <div>
                    <p className="text-[14px] font-bold text-on-surface">{l.nativeLabel}</p>
                    <p className="text-[11px] text-text-secondary">{l.label}</p>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-teal-soft px-2.5 py-1 text-[11px] font-semibold text-on-teal-soft">
                    <Volume2 className="h-3.5 w-3.5" />
                    Select
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {/* Welcome Card + Quick Action Prompts */}
            <div className="card-surface p-3.5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <p className="text-[13px] leading-relaxed text-on-surface">
                  {LANG_GREETINGS[lang] || LANG_GREETINGS.en}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    speakingId === 'greeting'
                      ? stopAudio()
                      : void speakText(LANG_GREETINGS[lang] || LANG_GREETINGS.en, 'greeting', lang)
                  }
                  aria-label="Listen to greeting"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-soft text-on-teal-soft"
                >
                  {speakingId === 'greeting' ? <Square className="h-3.5 w-3.5" /> : <Volume2 className="h-4 w-4" />}
                </button>
              </div>

              <div className="flex flex-col gap-1.5">
                {quickPrompts.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => void handleSend(p.query)}
                    className="rounded-lg border border-border bg-surface px-3 py-2 text-left text-[12px] font-medium text-on-surface hover:border-accent hover:bg-accent-soft/40 transition"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Conversation History + Inline Charts */}
            {messages.map((msg) => (
              <div key={msg.id} className="space-y-2.5">
                <div className="ml-auto max-w-[88%] rounded-xl rounded-tr-sm bg-primary px-3.5 py-2.5 text-[13px] font-medium text-white">
                  {msg.question}
                </div>

                <div className="card-surface p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-semibold text-on-accent-soft uppercase">
                      {msg.engine === 'gemini' ? 'Gemini Analysis' : 'Store Analytics'}
                    </span>

                    <button
                      type="button"
                      onClick={() =>
                        speakingId === msg.id
                          ? stopAudio()
                          : void speakText(msg.speak_text || msg.answer, msg.id, lang)
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-teal-soft px-2.5 py-1 text-[11px] font-semibold text-on-teal-soft"
                    >
                      {speakingId === msg.id ? (
                        <>
                          <Square className="h-3 w-3" />
                          <span>Stop</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="h-3.5 w-3.5" />
                          <span>Listen</span>
                        </>
                      )}
                    </button>
                  </div>

                  <p className="text-[13px] leading-relaxed text-on-surface">{msg.answer}</p>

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

                  <div className="flex items-center justify-between gap-2 border-t border-border pt-2 text-[12px]">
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
                </div>
              </div>
            ))}

            {isThinking && (
              <div className="card-surface p-4 space-y-2">
                <div className="h-3 w-32 animate-pulse rounded bg-surface-subtle" />
                <div className="h-16 w-full animate-pulse rounded bg-surface-subtle" />
              </div>
            )}
            <div ref={chatEndRef} />
          </>
        )}
      </div>

      {/* Voice + Text Composer */}
      <div className="shrink-0 border-t border-border bg-surface-card p-3 space-y-2">
        {voiceStatus && <p className="text-[11px] font-medium text-accent">{voiceStatus}</p>}

        <button
          type="button"
          onClick={() => void handleVoiceInput()}
          className={`touch-target flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-semibold transition ${
            isRecording
              ? 'bg-error text-white animate-pulse'
              : 'bg-primary text-white hover:bg-accent'
          }`}
        >
          {isRecording ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          <span>{isRecording ? 'Tap to Stop & Send Voice' : 'Tap to Speak (Sarvam Voice AI)'}</span>
        </button>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSend();
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about sales, low-margin items, graphs..."
            className="min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 py-2 text-[13px] text-on-surface placeholder:text-text-secondary focus:border-accent focus:outline-none"
          />
          <button
            type="submit"
            disabled={!input.trim() || isThinking}
            aria-label="Send question"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent text-white hover:bg-primary disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </aside>
  );
}
