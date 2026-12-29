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

/**
 * Voice-to-Text via Sarvam AI (saaras:v4) with automatic multi-key failover.
 */
export async function transcribeWithSarvam(
  audioBlob: Blob,
  language: LanguageCode
): Promise<{ transcript: string; usedSarvam: boolean; keyUsed: number } | null> {
  const attempt = await fetchSarvamWithFailover('https://api.sarvam.ai/speech-to-text', (key) => {
    const formData = new FormData();
    formData.append('file', audioBlob, 'voice-query.webm');
    formData.append('model', 'saaras:v4');
    formData.append('mode', 'transcribe');
    formData.append('language_code', SARVAM_LANG_MAP[language] ?? 'en-IN');
    return {
      method: 'POST',
      headers: { 'api-subscription-key': key },
      body: formData,
    };
  });

  if (!attempt || !attempt.response.ok) {
    if (import.meta.env.PROD) {
      try {
        const formData = new FormData();
        formData.append('file', audioBlob, 'voice-query.webm');
        formData.append('model', 'saaras:v4');
        formData.append('mode', 'transcribe');
        formData.append('language_code', SARVAM_LANG_MAP[language] ?? 'en-IN');
        const pr = await fetch('/api/voice', { method: 'POST', body: formData });
        if (pr.ok) {
          const d = (await pr.json()) as { transcript?: string; keyUsed?: number };
          if (d.transcript) {
            return { transcript: d.transcript, usedSarvam: true, keyUsed: d.keyUsed || 1 };
          }
        }
      } catch {
        // fall through
      }
    }
    return null;
  }
  try {
    const data = (await attempt.response.json()) as { transcript?: string };
    if (data.transcript) {
      return { transcript: data.transcript, usedSarvam: true, keyUsed: attempt.keyIndex + 1 };
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Text-to-Voice via Sarvam AI (bulbul:v3) with automatic multi-key failover.
 * Returns a playable audio data URL (WAV) or null if unavailable.
 */
export async function synthesizeWithSarvam(
  text: string,
  language: LanguageCode
): Promise<{ audioUrl: string; usedSarvam: boolean; keyUsed: number } | null> {
  const cleanText = text.replace(/[*_`#]/g, '').trim().slice(0, 480);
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

  const sarvamRes = await synthesizeWithSarvam(text, language);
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
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = SARVAM_LANG_MAP[language] || 'en-IN';
    utter.onend = () => {
      if (myToken === ttsPlaybackToken) onDone?.();
    };
    utter.onerror = () => {
      if (myToken === ttsPlaybackToken) onDone?.();
    };
    window.speechSynthesis.speak(utter);
    return true;
  }

  onDone?.();
  return false;
}
