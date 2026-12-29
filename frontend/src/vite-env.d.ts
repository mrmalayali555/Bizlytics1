/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_SARVAM_API_KEY?: string;
  readonly VITE_SARVAM_API_KEY_2?: string;
  readonly VITE_SARVAM_API_KEYS?: string;
  readonly VITE_GEMINI_API_KEY?: string;
  readonly VITE_GEMINI_API_KEY_2?: string;
  readonly VITE_GEMINI_API_KEYS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
