import type { LanguageCode } from '@contracts/types';

const SARVAM_LANG_MAP: Record<LanguageCode, string> = {
  en: 'en-IN',
  ml: 'ml-IN',
  hi: 'hi-IN',
  ta: 'ta-IN',
  te: 'te-IN',
  mr: 'mr-IN',
  bn: 'bn-IN',
};

const CACHE_KEY = 'bizlytics_sarvam_tx_cache_v2';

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
    if (keys.length > 250) {
      delete current[keys[0]];
    }
    current[key] = val;
    localStorage.setItem(CACHE_KEY, JSON.stringify(current));
  } catch {
    // ignore storage quota errors
  }
}

export function isSarvamConfigured(): boolean {
  const key = import.meta.env.VITE_SARVAM_API_KEY as string | undefined;
  return Boolean(key && key.trim().length > 0);
}

/**
 * Translates dynamic prose via Sarvam AI (mayura:v1) with localStorage caching
 * so repeated views render with zero lag.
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

  const apiKey = import.meta.env.VITE_SARVAM_API_KEY as string | undefined;
  if (!apiKey || !apiKey.trim()) {
    return { translatedText: text, usedSarvam: false };
  }

  try {
    const response = await fetch('https://api.sarvam.ai/translate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'api-subscription-key': apiKey.trim(),
      },
      body: JSON.stringify({
        input: text.slice(0, 950),
        source_language_code: SARVAM_LANG_MAP[sourceLang] ?? 'en-IN',
        target_language_code: SARVAM_LANG_MAP[targetLang] ?? 'ml-IN',
        model: 'mayura:v1',
        mode: 'modern-colloquial',
        numerals_format: 'international',
      }),
    });

    if (!response.ok) return { translatedText: text, usedSarvam: false };
    const data = (await response.json()) as { translated_text?: string };
    if (data.translated_text) {
      setCache(cacheKey, data.translated_text);
      return { translatedText: data.translated_text, usedSarvam: true };
    }
    return { translatedText: text, usedSarvam: false };
  } catch {
    return { translatedText: text, usedSarvam: false };
  }
}

export async function transcribeWithSarvam(
  audioBlob: Blob,
  language: LanguageCode
): Promise<{ transcript: string; usedSarvam: boolean } | null> {
  const apiKey = import.meta.env.VITE_SARVAM_API_KEY as string | undefined;
  if (!apiKey || !apiKey.trim()) return null;

  try {
    const formData = new FormData();
    formData.append('file', audioBlob, 'voice-query.webm');
    formData.append('model', 'saaras:v4');
    formData.append('mode', 'transcribe');
    formData.append('language_code', SARVAM_LANG_MAP[language] ?? 'en-IN');

    const response = await fetch('https://api.sarvam.ai/speech-to-text', {
      method: 'POST',
      headers: { 'api-subscription-key': apiKey.trim() },
      body: formData,
    });

    if (!response.ok) return null;
    const data = (await response.json()) as { transcript?: string };
    return data.transcript ? { transcript: data.transcript, usedSarvam: true } : null;
  } catch {
    return null;
  }
}
