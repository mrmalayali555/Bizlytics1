import type { LanguageCode } from '@contracts/types';

export const SARVAM_LANG_MAP: Record<LanguageCode, string> = {
  en: 'en-IN',
  ml: 'ml-IN',
  hi: 'hi-IN',
  ta: 'ta-IN',
  te: 'te-IN',
  mr: 'mr-IN',
  bn: 'bn-IN',
};

const CACHE_KEY = 'bizlytics_sarvam_tx_cache_v3';

export function getSarvamKeys(): string[] {
  let runtime = '';
  try {
    runtime = localStorage.getItem('bizlytics_sarvam_keys') || '';
  } catch {
    // ignore storage errors
  }
  const multi = (import.meta.env.VITE_SARVAM_API_KEYS as string | undefined) || '';
  const single1 = (import.meta.env.VITE_SARVAM_API_KEY as string | undefined) || '';
  const single2 = (import.meta.env.VITE_SARVAM_API_KEY_2 as string | undefined) || '';
  const merged = [...runtime.split(','), ...multi.split(','), single1, single2]
    .map((k) => k.trim())
    .filter(Boolean);
  return Array.from(new Set(merged));
}

let serverSarvamProxyCount = 0;
let sarvamProbePromise: Promise<boolean> | null = null;

/**
 * Checks once in production whether Vercel `/api/voice` has server-side `SARVAM_API_KEYS`
 * configured, without exposing any secret key values to the browser.
 */
export async function probeSarvamServerProxy(): Promise<boolean> {
  if (getSarvamKeys().length > 0) return true;
  if (!import.meta.env.PROD) return false;
  if (serverSarvamProxyCount > 0) return true;
  if (!sarvamProbePromise) {
    sarvamProbePromise = fetch('/api/voice', { method: 'GET' })
      .then(async (r) => {
        if (!r.ok) return false;
        const d = (await r.json()) as { configured?: boolean; keyCount?: number };
        serverSarvamProxyCount = d.configured ? Math.max(1, Number(d.keyCount || 1)) : 0;
        return serverSarvamProxyCount > 0;
      })
      .catch(() => false);
  }
  return sarvamProbePromise;
}

if (typeof window !== 'undefined' && import.meta.env.PROD) {
  void probeSarvamServerProxy();
}

export function isSarvamConfigured(): boolean {
  return getSarvamKeys().length > 0 || serverSarvamProxyCount > 0;
}

export function getSarvamKeyCount(): number {
  return getSarvamKeys().length || serverSarvamProxyCount;
}

function getCache(): Record<string, string> {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function setCache(key: string, val: string) {
  try {
    const current = getCache();
    const keys = Object.keys(current);
    if (keys.length > 300) delete current[keys[0]];
    current[key] = val;
    localStorage.setItem(CACHE_KEY, JSON.stringify(current));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Executes a Sarvam API request with automatic multi-key failover if a key runs out
 * of credits or hits rate limits (401/402/403/429).
 */
async function fetchSarvamWithFailover(
  url: string,
  buildInit: (apiKey: string) => RequestInit
): Promise<{ response: Response; keyIndex: number } | null> {
  const keys = getSarvamKeys();
  if (keys.length === 0) return null;

  for (let i = 0; i < keys.length; i++) {
    try {
      const response = await fetch(url, buildInit(keys[i]));
      if (response.ok) {
        return { response, keyIndex: i };
      }
      // Credit exhaustion, invalid/expired key, or rate limit -> try next key
      if ([401, 402, 403, 429].includes(response.status) && i < keys.length - 1) {
        continue;
      }
      return { response, keyIndex: i };
    } catch {
      if (i < keys.length - 1) continue;
      return null;
    }
  }
  return null;
}

/**
 * Translate text via Sarvam AI (mayura:v1) with localStorage caching and multi-key failover.
 */
export async function translateWithSarvam(
  text: string,
  targetLang: LanguageCode,
  sourceLang: LanguageCode = 'en'
): Promise<{ translatedText: string; usedSarvam: boolean }> {
  if (!text || targetLang === sourceLang) {
    return { translatedText: text, usedSarvam: false };
  }

  const cacheKey = `${sourceLang}->${targetLang}:${text}`;
  const cached = getCache()[cacheKey];
  if (cached) {
    return { translatedText: cached, usedSarvam: true };
  }

  const attempt = await fetchSarvamWithFailover('https://api.sarvam.ai/translate', (key) => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'api-subscription-key': key,
    },
    body: JSON.stringify({
      input: text.slice(0, 950),
      source_language_code: SARVAM_LANG_MAP[sourceLang] ?? 'en-IN',
      target_language_code: SARVAM_LANG_MAP[targetLang] ?? 'ml-IN',
      model: 'mayura:v1',
      mode: 'modern-colloquial',
      numerals_format: 'international',
    }),
  }));

  if (!attempt || !attempt.response.ok) {
    // Try server-side Vercel proxy when client key is unavailable (production only)
    if (import.meta.env.PROD) {
      try {
        const pr = await fetch('/api/voice', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'translate',
            payload: {
              input: text.slice(0, 950),
              source_language_code: SARVAM_LANG_MAP[sourceLang] ?? 'en-IN',
              target_language_code: SARVAM_LANG_MAP[targetLang] ?? 'ml-IN',
              model: 'mayura:v1',
              mode: 'modern-colloquial',
              numerals_format: 'international',
            },
          }),
        });
        if (pr.ok) {
          const d = (await pr.json()) as { translated_text?: string };
          if (d.translated_text) {
            setCache(cacheKey, d.translated_text);
            return { translatedText: d.translated_text, usedSarvam: true };
          }
        }
      } catch {
        // fall through
      }
    }
    return { translatedText: text, usedSarvam: false };
  }

  try {
    const data = (await attempt.response.json()) as { translated_text?: string };
    if (data.translated_text) {
      setCache(cacheKey, data.translated_text);
      return { translatedText: data.translated_text, usedSarvam: true };
    }
  } catch {
    // ignore parse failure
  }
  return { translatedText: text, usedSarvam: false };
}

export interface SarvamSttResult {
  transcript: string;
  usedSarvam: boolean;
  keyUsed: number;
  error?: string;
}

/**
 * Strips Markdown formatting, tables, URLs, and code fences so TTS speaks cleanly.
 */
export function cleanTextForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\|[^\n]*\|/g, ' ')
    .replace(/^\s*[-*#>+]+\s*/gm, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`~#]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 480);
}

function writeAsciiString(view: DataView, offset: number, str: string) {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

/**
 * Converts recorded browser audio (WebM/Opus/MP4/Ogg) into 16 kHz mono 16-bit PCM WAV
 * so Sarvam REST Speech-to-Text works consistently across browsers and operating systems.
 */
export async function convertAudioBlobToWav16k(
  blob: Blob
): Promise<{ wavBlob: Blob; durationSec: number; peakRms: number } | null> {
  if (typeof window === 'undefined' || blob.size === 0) return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  const ctx = new AudioCtx();
  try {
    const arrayBuf = await blob.arrayBuffer();
    const audioBuf = await ctx.decodeAudioData(arrayBuf.slice(0));
    const numChannels = audioBuf.numberOfChannels || 1;
    const srcRate = audioBuf.sampleRate || 48000;
    const srcLen = audioBuf.length;
    const durationSec = audioBuf.duration || srcLen / srcRate;

    // Mix all channels to mono float32
    const mono = new Float32Array(srcLen);
    for (let ch = 0; ch < numChannels; ch++) {
      const data = audioBuf.getChannelData(ch);
      for (let i = 0; i < srcLen; i++) {
        mono[i] += data[i] / numChannels;
      }
    }

    // Measure peak RMS energy across frames (~50ms frames)
    const frameSize = Math.max(1, Math.floor(srcRate * 0.05));
    let peakRms = 0;
    for (let start = 0; start < mono.length; start += frameSize) {
      let sq = 0;
      const end = Math.min(mono.length, start + frameSize);
      for (let i = start; i < end; i++) {
        sq += mono[i] * mono[i];
      }
      const rms = Math.sqrt(sq / Math.max(1, end - start));
      if (rms > peakRms) peakRms = rms;
    }

    // Linearly resample to 16 kHz for crisp compact WAV upload
    const targetRate = 16000;
    const outLen = Math.max(1, Math.floor((srcLen * targetRate) / srcRate));
    const resampled = new Float32Array(outLen);
    const ratio = srcRate / targetRate;
    for (let i = 0; i < outLen; i++) {
      const pos = i * ratio;
      const i0 = Math.floor(pos);
      const i1 = Math.min(srcLen - 1, i0 + 1);
      const frac = pos - i0;
      resampled[i] = mono[i0] * (1 - frac) + mono[i1] * frac;
    }

    // Encode 16-bit PCM RIFF/WAVE header (44 bytes) + samples
    const dataBytes = outLen * 2;
    const wavBuf = new ArrayBuffer(44 + dataBytes);
    const view = new DataView(wavBuf);
    writeAsciiString(view, 0, 'RIFF');
    view.setUint32(4, 36 + dataBytes, true);
    writeAsciiString(view, 8, 'WAVE');
    writeAsciiString(view, 12, 'fmt ');
    view.setUint32(16, 16, true); // PCM chunk size
    view.setUint16(20, 1, true); // PCM format
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, targetRate, true);
    view.setUint32(28, targetRate * 2, true); // byte rate
    view.setUint16(32, 2, true); // block align
    view.setUint16(34, 16, true); // bits per sample
    writeAsciiString(view, 36, 'data');
    view.setUint32(40, dataBytes, true);

    let offset = 44;
    for (let i = 0; i < outLen; i++) {
      const clamped = Math.max(-1, Math.min(1, resampled[i]));
      view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
      offset += 2;
    }

    return {
      wavBlob: new Blob([wavBuf], { type: 'audio/wav' }),
      durationSec,
      peakRms,
    };
  } catch {
    return null;
  } finally {
    try {
      await ctx.close();
    } catch {
      // ignore close failures
    }
  }
}

/**
 * Voice-to-Text via Sarvam AI (16kHz PCM WAV -> saaras:v4 with saarika:v2.5 + proxy failover).
 */
export async function transcribeWithSarvam(
  audioBlob: Blob,
  language: LanguageCode
): Promise<SarvamSttResult | null> {
  if (!audioBlob || audioBlob.size < 64) {
    return {
      transcript: '',
      usedSarvam: false,
      keyUsed: 0,
      error: 'No audio captured from microphone.',
    };
  }

  let uploadBlob = audioBlob;
  let filename = audioBlob.type.includes('mp4')
    ? 'voice-query.mp4'
    : audioBlob.type.includes('ogg')
    ? 'voice-query.ogg'
    : 'voice-query.webm';

  const wavRes = await convertAudioBlobToWav16k(audioBlob);
  if (wavRes) {
    if (wavRes.durationSec < 0.25) {
      return {
        transcript: '',
        usedSarvam: false,
        keyUsed: 0,
        error: 'Recording was too short. Hold/speak for at least 1 second.',
      };
    }
    if (wavRes.peakRms < 0.002) {
      return {
        transcript: '',
        usedSarvam: false,
        keyUsed: 0,
        error: 'No speech sound detected — check your microphone input or unmute.',
      };
    }
    uploadBlob = wavRes.wavBlob;
    filename = 'voice-query.wav';
  }

  const buildFd = (model: 'saaras:v4' | 'saarika:v2.5') => {
    const formData = new FormData();
    formData.append('file', uploadBlob, filename);
    formData.append('model', model);
    if (model === 'saaras:v4') {
      formData.append('mode', 'transcribe');
    }
    formData.append('language_code', SARVAM_LANG_MAP[language] ?? 'en-IN');
    return formData;
  };

  let lastError = '';
  const models: Array<'saaras:v4' | 'saarika:v2.5'> = ['saaras:v4', 'saarika:v2.5'];

  for (const model of models) {
    const attempt = await fetchSarvamWithFailover('https://api.sarvam.ai/speech-to-text', (key) => ({
      method: 'POST',
      headers: { 'api-subscription-key': key },
      body: buildFd(model),
    }));

    if (attempt?.response.ok) {
      try {
        const data = (await attempt.response.json()) as { transcript?: string };
        const txt = (data.transcript || '').trim();
        if (txt) {
          return { transcript: txt, usedSarvam: true, keyUsed: attempt.keyIndex + 1 };
        }
        lastError = 'Sarvam returned an empty transcript (audio unclear).';
      } catch {
        lastError = 'Failed to parse Sarvam STT response.';
      }
      continue;
    }

    if (attempt && !attempt.response.ok) {
      try {
        lastError = `Sarvam STT HTTP ${attempt.response.status}: ${(await attempt.response.text()).slice(0, 120)}`;
      } catch {
        lastError = `Sarvam STT HTTP ${attempt.response.status}`;
      }
      // Retry next model only if parameter/model rejection; otherwise break to proxy
      if (![400, 404, 422].includes(attempt.response.status)) break;
    }
  }

  // Server-side Vercel Edge proxy fallback (/api/voice) in production or proxy-enabled environments
  if (import.meta.env.PROD) {
    for (const model of models) {
      try {
        const pr = await fetch('/api/voice', { method: 'POST', body: buildFd(model) });
        if (pr.ok) {
          const d = (await pr.json()) as { transcript?: string; keyUsed?: number };
          const txt = (d.transcript || '').trim();
          if (txt) {
            return { transcript: txt, usedSarvam: true, keyUsed: d.keyUsed || 1 };
          }
          lastError = 'Sarvam returned an empty transcript (audio unclear).';
        } else {
          lastError = `Voice proxy HTTP ${pr.status}`;
          if (![400, 404, 422].includes(pr.status)) break;
        }
      } catch {
        lastError = 'Network error reaching Sarvam voice proxy.';
      }
    }
  }

  return {
    transcript: '',
    usedSarvam: false,
    keyUsed: 0,
    error: lastError || 'Could not transcribe audio.',
  };
}

/**
 * Text-to-Voice via Sarvam AI (bulbul:v3) with automatic multi-key failover.
 * Returns a playable audio data URL (WAV) or null if unavailable.
 */
export async function synthesizeWithSarvam(
  text: string,
  language: LanguageCode
): Promise<{ audioUrl: string; usedSarvam: boolean; keyUsed: number } | null> {
  const cleanText = cleanTextForSpeech(text);
  if (!cleanText) return null;

  const attempt = await fetchSarvamWithFailover('https://api.sarvam.ai/text-to-speech', (key) => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'api-subscription-key': key,
    },
    body: JSON.stringify({
      text: cleanText,
      language_code: SARVAM_LANG_MAP[language] ?? 'en-IN',
      speaker: 'priya',
      model: 'bulbul:v3',
    }),
  }));

  if (!attempt || !attempt.response.ok) {
    if (import.meta.env.PROD) {
      try {
        const pr = await fetch('/api/voice', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'tts',
            payload: {
              text: cleanText,
              language_code: SARVAM_LANG_MAP[language] ?? 'en-IN',
              speaker: 'priya',
              model: 'bulbul:v3',
            },
          }),
        });
        if (pr.ok) {
          const d = (await pr.json()) as { audios?: string[]; keyUsed?: number };
          const b64 = d.audios?.[0];
          if (b64) {
            return { audioUrl: `data:audio/wav;base64,${b64}`, usedSarvam: true, keyUsed: d.keyUsed || 1 };
          }
        }
      } catch {
        // fall through
      }
    }
    return null;
  }
  try {
    const data = (await attempt.response.json()) as { audios?: string[] };
    const b64 = data.audios?.[0];
    if (b64) {
      return {
        audioUrl: `data:audio/wav;base64,${b64}`,
        usedSarvam: true,
        keyUsed: attempt.keyIndex + 1,
      };
    }
  } catch {
    // ignore
  }
  return null;
}

let activeTtsAudio: HTMLAudioElement | null = null;
let ttsPlaybackToken = 0;

/**
 * Stops any in-flight Sarvam WAV or browser Web Speech TTS playback.
 */
export function stopActiveTts(): void {
  ttsPlaybackToken += 1;
  if (activeTtsAudio) {
    activeTtsAudio.pause();
    activeTtsAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

/**
 * Plays text aloud using Sarvam AI TTS (bulbul:v3) with Web Speech fallback.
 * Uses a monotonic token so stopping or switching speakers cancels stale audio cleanly.
 */
export async function playTtsAudio(
  text: string,
  language: LanguageCode,
  onDone?: () => void
): Promise<boolean> {
  stopActiveTts();
  const myToken = ttsPlaybackToken;

  const cleanSpeech = cleanTextForSpeech(text);
  if (!cleanSpeech) {
    onDone?.();
    return false;
  }

  const sarvamRes = await synthesizeWithSarvam(cleanSpeech, language);
  if (myToken !== ttsPlaybackToken) {
    return false;
  }

  if (sarvamRes?.audioUrl) {
    const audio = new Audio(sarvamRes.audioUrl);
    activeTtsAudio = audio;
    audio.onended = () => {
      if (activeTtsAudio === audio) activeTtsAudio = null;
      if (myToken === ttsPlaybackToken) onDone?.();
    };
    audio.onerror = () => {
      if (activeTtsAudio === audio) activeTtsAudio = null;
      if (myToken === ttsPlaybackToken) onDone?.();
    };
    try {
      await audio.play();
      return true;
    } catch {
      if (activeTtsAudio === audio) activeTtsAudio = null;
    }
  }

  if (myToken !== ttsPlaybackToken) {
    return false;
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    const utter = new SpeechSynthesisUtterance(cleanSpeech);
    utter.lang = SARVAM_LANG_MAP[language] || 'en-IN';
    let finished = false;
    const finishOnce = () => {
      if (finished) return;
      finished = true;
      if (myToken === ttsPlaybackToken) onDone?.();
    };
    utter.onend = finishOnce;
    utter.onerror = finishOnce;
    window.speechSynthesis.speak(utter);
    return true;
  }

  onDone?.();
  return false;
}
