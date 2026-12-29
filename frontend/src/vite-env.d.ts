/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_SARVAM_API_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
