import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { LanguageCode } from '@contracts/types';
import { isSarvamConfigured, translateWithSarvam } from '@/services/sarvam';

/**
 * Translates dynamic backend prose to the active UI language via Sarvam AI
 * when configured, using localStorage caching for minimal latency.
 * Falls back immediately to original text when in English or unconfigured.
 */
export function useSmartText(text: string | undefined | null): string {
  const { i18n } = useTranslation();
  const lang = (i18n.language || 'en') as LanguageCode;
  const [output, setOutput] = useState(text || '');

  useEffect(() => {
    const raw = text || '';
    setOutput(raw);
    if (!raw || lang === 'en' || !isSarvamConfigured()) {
      return;
    }

    let cancelled = false;
    void translateWithSarvam(raw, lang, 'en').then((res) => {
      if (!cancelled && res.translatedText) {
        setOutput(res.translatedText);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [text, lang]);

  return output;
}
