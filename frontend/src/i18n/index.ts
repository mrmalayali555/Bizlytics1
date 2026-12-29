import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './locales/en.json';
import ml from './locales/ml.json';
import hi from './locales/hi.json';
import ta from './locales/ta.json';
import te from './locales/te.json';
import mr from './locales/mr.json';
import bn from './locales/bn.json';
import type { LanguageCode } from '@contracts/types';

export const SUPPORTED_LANGUAGES: Array<{
  code: LanguageCode;
  label: string;
  nativeLabel: string;
}> = [
  { code: 'en', label: 'English', nativeLabel: 'English' },
  { code: 'ml', label: 'Malayalam', nativeLabel: 'മലയാളം' },
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी' },
  { code: 'ta', label: 'Tamil', nativeLabel: 'தமிழ்' },
  { code: 'te', label: 'Telugu', nativeLabel: 'తెలుగు' },
  { code: 'mr', label: 'Marathi', nativeLabel: 'मराठी' },
  { code: 'bn', label: 'Bengali', nativeLabel: 'বাংলা' },
];

const savedLang = (() => {
  try {
    return localStorage.getItem('bizlytics_lang') || 'en';
  } catch {
    return 'en';
  }
})();

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    ml: { translation: ml },
    hi: { translation: hi },
    ta: { translation: ta },
    te: { translation: te },
    mr: { translation: mr },
    bn: { translation: bn },
  },
  lng: savedLang,
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});

export function setAppLanguage(lang: LanguageCode) {
  try {
    localStorage.setItem('bizlytics_lang', lang);
  } catch {
    // ignore
  }
  void i18n.changeLanguage(lang);
}

export default i18n;
