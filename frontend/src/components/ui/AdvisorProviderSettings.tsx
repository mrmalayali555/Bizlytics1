import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, KeyRound } from 'lucide-react';
import type { AdvisorProvider } from '@contracts/types';
import { fetchProviderModels } from '@/services/aiProviderClient';

export const CUSTOM_PROVIDER: AdvisorProvider = {
  id: 'custom',
  label: 'Custom (OpenAI-compatible)',
  default_model: '',
  key_url: '',
  notes:
    'Use your own API — any OpenAI-compatible endpoint (Ollama, LM Studio, LiteLLM, vLLM, your own gateway).',
  server_key_configured: false,
};

const STORAGE_KEYS = {
  provider: 'bizlytics_ai_provider',
  key: 'bizlytics_ai_api_key',
  model: 'bizlytics_ai_model',
  baseUrl: 'bizlytics_ai_base_url',
} as const;

function readStored(key: string): string {
  try {
    return localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

export interface AdvisorProviderSettingsState {
  providers: AdvisorProvider[];
  providerId: string;
  model: string;
  apiKey: string;
  baseUrl: string;
  showKey: boolean;
  activeProvider: AdvisorProvider | null;
  isCustom: boolean;
  selectProvider: (id: string) => void;
  setModel: (v: string) => void;
  setApiKey: (v: string) => void;
  setBaseUrl: (v: string) => void;
  toggleShowKey: () => void;
  /** Provider fields for POST /advisor/ask. */
  requestFields: {
    provider: string;
    api_key?: string;
    model?: string;
    base_url?: string;
  };
}

export function useAdvisorProviderSettings(remoteProviders: AdvisorProvider[]): AdvisorProviderSettingsState {
  const providers = useMemo(() => {
    const list = remoteProviders.length > 0 ? remoteProviders : [CUSTOM_PROVIDER];
    return list.some((p) => p.id === CUSTOM_PROVIDER.id) ? list : [...list, CUSTOM_PROVIDER];
  }, [remoteProviders]);

  const [providerId, setProviderId] = useState(() => readStored(STORAGE_KEYS.provider));
  const [apiKey, setApiKey] = useState(() => readStored(STORAGE_KEYS.key));
  const [model, setModel] = useState(() => readStored(STORAGE_KEYS.model));
  const [baseUrl, setBaseUrl] = useState(() => readStored(STORAGE_KEYS.baseUrl));
  const [showKey, setShowKey] = useState(false);

  useEffect(() => {
    if (!providerId && providers.length > 0) {
      const preferred = providers.find((p) => p.server_key_configured) ?? providers[0];
      setProviderId(preferred.id);
    }
  }, [providerId, providers]);

  useEffect(() => {
    try {
      if (providerId) localStorage.setItem(STORAGE_KEYS.provider, providerId);
      if (apiKey) localStorage.setItem(STORAGE_KEYS.key, apiKey);
      else localStorage.removeItem(STORAGE_KEYS.key);
      if (model) localStorage.setItem(STORAGE_KEYS.model, model);
      else localStorage.removeItem(STORAGE_KEYS.model);
      if (baseUrl) localStorage.setItem(STORAGE_KEYS.baseUrl, baseUrl);
      else localStorage.removeItem(STORAGE_KEYS.baseUrl);
      // Keep Gemini & OpenRouter backup stores in sync for automatic cross-provider failover.
      if (providerId === 'gemini') {
        if (apiKey.trim()) localStorage.setItem('bizlytics_gemini_key', apiKey.trim());
        else localStorage.removeItem('bizlytics_gemini_key');
      }
      if (providerId === 'openrouter') {
        if (apiKey.trim()) localStorage.setItem('bizlytics_openrouter_keys', apiKey.trim());
        else localStorage.removeItem('bizlytics_openrouter_keys');
        if (model.trim()) localStorage.setItem('bizlytics_openrouter_model', model.trim());
      }
    } catch {
      // ignore storage failures
    }
  }, [providerId, apiKey, model, baseUrl]);

  const activeProvider = providers.find((p) => p.id === providerId) ?? null;
  const isCustom = activeProvider?.id === CUSTOM_PROVIDER.id;

  const selectProvider = (nextId: string) => {
    setProviderId(nextId);
    const next = providers.find((p) => p.id === nextId);
    setModel(next?.default_model ?? '');
  };

  return {
    providers,
    providerId,
    model,
    apiKey,
    baseUrl,
    showKey,
    activeProvider,
    isCustom,
    selectProvider,
    setModel,
    setApiKey,
    setBaseUrl,
    toggleShowKey: () => setShowKey((v) => !v),
    requestFields: {
      provider: providerId || activeProvider?.id || 'gemini',
      api_key: apiKey.trim() || undefined,
      model: model.trim() || undefined,
      base_url: isCustom ? baseUrl.trim() || undefined : undefined,
    },
  };
}

export function AdvisorProviderSettings({ settings }: { settings: AdvisorProviderSettingsState }) {
  const {
    providers,
    providerId,
    model,
    apiKey,
    baseUrl,
    showKey,
    activeProvider,
    isCustom,
    selectProvider,
    setModel,
    setApiKey,
    setBaseUrl,
    toggleShowKey,
  } = settings;
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const handleSave = () => {
    setSavedMsg('API settings saved in this browser.');
    window.setTimeout(() => setSavedMsg(null), 2000);
  };

  useEffect(() => {
    if (!apiKey.trim()) {
      setAvailableModels([]);
      return;
    }
    let cancelled = false;
    setModelsLoading(true);
    const timer = window.setTimeout(() => {
      fetchProviderModels({ providerId, apiKey, baseUrl })
        .then((models) => {
          if (cancelled) return;
          setAvailableModels(models);
          if (models.length > 0 && !model) setModel(models[0]);
        })
        .finally(() => {
          if (!cancelled) setModelsLoading(false);
        });
    }, 600);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [providerId, apiKey, baseUrl]);

  return (
    <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-surface p-3.5 sm:grid-cols-12">
      <label className="flex flex-col gap-1 sm:col-span-4">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-text-secondary">AI Provider</span>
        <select
          aria-label="AI provider"
          value={providerId}
          onChange={(e) => selectProvider(e.target.value)}
          className="h-9 rounded-lg border border-border bg-surface-card px-2.5 text-[13px] font-medium text-on-surface"
        >
          {providers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
              {p.server_key_configured ? ' · server key' : ''}
            </option>
          ))}
        </select>
      </label>

      {isCustom && (
        <label className="flex flex-col gap-1 sm:col-span-4">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-text-secondary">Base URL</span>
          <input
            type="url"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="http://localhost:11434/v1"
            className="h-9 rounded-lg border border-border bg-surface-card px-2.5 text-[13px] text-on-surface placeholder:text-text-secondary"
          />
        </label>
      )}

      <label className={`flex flex-col gap-1 ${isCustom ? 'sm:col-span-4' : 'sm:col-span-3'}`}>
        <span className="text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
          Model {modelsLoading && <span className="font-normal normal-case">· loading…</span>}
        </span>
        {availableModels.length > 0 ? (
          <select
            aria-label="Model"
            value={availableModels.includes(model) ? model : availableModels[0]}
            onChange={(e) => setModel(e.target.value)}
            className="h-9 rounded-lg border border-border bg-surface-card px-2.5 text-[13px] font-medium text-on-surface"
          >
            {availableModels.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        ) : (
          <input
            type="text"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder={isCustom ? 'e.g. llama3.1, qwen2.5, gpt-4o-mini' : activeProvider?.default_model ?? 'default model'}
            className="h-9 rounded-lg border border-border bg-surface-card px-2.5 text-[13px] text-on-surface placeholder:text-text-secondary"
          />
        )}
      </label>

      <label className={`flex flex-col gap-1 ${isCustom ? 'sm:col-span-12' : 'sm:col-span-5'}`}>
        <span className="text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
          API Key(s){' '}
          {activeProvider?.server_key_configured && (
            <span className="font-normal normal-case text-success">· server key configured</span>
          )}
          {isCustom && <span className="font-normal normal-case">· optional for local endpoints</span>}
        </span>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <KeyRound className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-secondary" />
            <input
              type={showKey ? 'text' : 'password'}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={
                activeProvider?.server_key_configured
                  ? 'Optional — server key will be used'
                  : `Paste ${activeProvider?.label ?? 'provider'} key(s), comma-separated`
              }
              className="h-9 w-full rounded-lg border border-border bg-surface-card pl-8 pr-2 text-[13px] text-on-surface placeholder:text-text-secondary"
            />
          </div>
          <button
            type="button"
            onClick={toggleShowKey}
            className="h-9 rounded-lg border border-border bg-surface-card px-2.5 text-[12px] font-semibold text-on-surface-subtle hover:border-accent"
          >
            {showKey ? 'Hide' : 'Show'}
          </button>
        </div>
      </label>

      {activeProvider && (activeProvider.notes || activeProvider.key_url) && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-text-secondary sm:col-span-12">
          <span>{activeProvider.notes}</span>
          {activeProvider.key_url && (
            <a
              href={activeProvider.key_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-accent hover:underline"
            >
              Get an API key <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 sm:col-span-12">
        <button
          type="button"
          onClick={handleSave}
          className="rounded-lg bg-primary px-4 py-2 text-[12px] font-semibold text-white hover:bg-accent"
        >
          Save API Settings
        </button>
        <span className="text-[11px] text-text-secondary">
          Automatic failover active: tries comma-separated keys &amp; switches between OpenRouter / Gemini / backup keys if one fails.
        </span>
        {savedMsg && <span className="text-[12px] font-medium text-teal">{savedMsg}</span>}
      </div>
    </div>
  );
}
