import type {
  AiStreamProgress,
  AnalyticalQueryPlan,
  BiQueryResult,
  ChatAnalysisMessage,
  ConversationContextState,
  ConversationSession,
  DynamicChartSpec,
  StoredDataset,
} from '@/types/bi';
import type { LanguageCode } from '@contracts/types';
import {
  executeAnalyticalQuery,
  parseNaturalLanguageQuery,
  runAdvisorAudit,
} from './biQueryEngine';
import { validateChartSpec } from './chartEngine';
import { getDatasetById } from './datasetStore';
import { hasTargetLanguageScript } from '@/hooks/useTranslatedCopy';
import { translateWithSarvam } from './sarvam';

const LANG_NAMES: Record<LanguageCode, string> = {
  en: 'English',
  ml: 'Malayalam (മലയാളം script)',
  hi: 'Hindi (हिन्दी / Devanagari script)',
  ta: 'Tamil (தமிழ் script)',
  te: 'Telugu (తెలుగు script)',
  mr: 'Marathi (मराठी script)',
  bn: 'Bengali (বাংলা script)',
};

const REAL_GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
  'gemini-1.5-flash',
];

const PROVIDER_ENDPOINTS: Record<string, { baseUrl: string; defaultModel: string }> = {
  openai: { baseUrl: 'https://api.openai.com/v1', defaultModel: 'gpt-4o-mini' },
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1', defaultModel: 'openai/gpt-4o-mini' },
  groq: { baseUrl: 'https://api.groq.com/openai/v1', defaultModel: 'llama-3.1-8b-instant' },
  deepseek: { baseUrl: 'https://api.deepseek.com/v1', defaultModel: 'deepseek-chat' },
  mistral: { baseUrl: 'https://api.mistral.ai/v1', defaultModel: 'mistral-small-latest' },
  xai: { baseUrl: 'https://api.x.ai/v1', defaultModel: 'grok-3-mini' },
  together: { baseUrl: 'https://api.together.xyz/v1', defaultModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo' },
  nvidia: { baseUrl: 'https://integrate.api.nvidia.com/v1', defaultModel: 'meta/llama-3.1-8b-instruct' },
  zai: { baseUrl: 'https://api.z.ai/api/paas/v4', defaultModel: 'glm-4.5-flash' },
};

const REQUEST_TIMEOUT_MS = 28_000;

export interface ActiveAiConfig {
  provider: string;
  apiKey: string;
  model: string;
  baseUrl: string;
  hasClientKey: boolean;
}

interface ProviderCandidate {
  provider: string;
  keys: string[];
  model: string;
  baseUrl: string;
  isLocalCustom?: boolean;
}

function splitCleanKeys(raw?: string): string[] {
  return (raw || '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
}

export function getOpenRouterKeys(): string[] {
  try {
    const provider = (localStorage.getItem('bizlytics_ai_provider') || '').trim().toLowerCase();
    const genericKey = provider === 'openrouter' ? localStorage.getItem('bizlytics_ai_api_key') || '' : '';
    const rtKeys = localStorage.getItem('bizlytics_openrouter_keys') || '';
    const rtSingle = localStorage.getItem('bizlytics_openrouter_key') || '';
    const metaEnv = typeof import.meta !== 'undefined' ? (import.meta as { env?: Record<string, string | undefined> }).env : undefined;
    const envMulti = metaEnv?.VITE_OPENROUTER_API_KEYS || '';
    const envSingle = metaEnv?.VITE_OPENROUTER_API_KEY || '';
    return Array.from(
      new Set([
        ...splitCleanKeys(genericKey),
        ...splitCleanKeys(rtKeys),
        ...splitCleanKeys(rtSingle),
        ...splitCleanKeys(envMulti),
        ...splitCleanKeys(envSingle),
      ])
    );
  } catch {
    return [];
  }
}

export function getGeminiBackupKeys(): string[] {
  try {
    const provider = (localStorage.getItem('bizlytics_ai_provider') || '').trim().toLowerCase();
    const genericKey = provider === 'gemini' ? localStorage.getItem('bizlytics_ai_api_key') || '' : '';
    const rtMulti = localStorage.getItem('bizlytics_gemini_keys') || '';
    const rtSingle = localStorage.getItem('bizlytics_gemini_key') || '';
    const metaEnv = typeof import.meta !== 'undefined' ? (import.meta as { env?: Record<string, string | undefined> }).env : undefined;
    return Array.from(
      new Set([
        ...splitCleanKeys(genericKey),
        ...splitCleanKeys(rtMulti),
        ...splitCleanKeys(rtSingle),
        ...splitCleanKeys(metaEnv?.VITE_GEMINI_API_KEYS),
        ...splitCleanKeys(metaEnv?.VITE_GEMINI_API_KEY),
        ...splitCleanKeys(metaEnv?.VITE_GEMINI_API_KEY_2),
      ])
    );
  } catch {
    return [];
  }
}

export function readActiveAiConfig(): ActiveAiConfig {
  try {
    const metaEnv = typeof import.meta !== 'undefined' ? (import.meta as { env?: Record<string, string | undefined> }).env : undefined;
    let provider = (localStorage.getItem('bizlytics_ai_provider') || '').trim().toLowerCase();
    const genericKey = (localStorage.getItem('bizlytics_ai_api_key') || '').trim();
    const model = (localStorage.getItem('bizlytics_ai_model') || '').trim();
    const baseUrl = (localStorage.getItem('bizlytics_ai_base_url') || '').trim();
    const geminiKeys = getGeminiBackupKeys();
    const openRouterKeys = getOpenRouterKeys();

    if (!provider) {
      provider = openRouterKeys.length > 0 && geminiKeys.length === 0 ? 'openrouter' : 'gemini';
    }

    let apiKey = genericKey;
    if (provider === 'gemini' && !apiKey) {
      apiKey = geminiKeys.join(',');
    } else if (provider === 'openrouter' && !apiKey) {
      apiKey = openRouterKeys.join(',');
    }

    const activeModel =
      model ||
      (provider === 'openrouter'
        ? (localStorage.getItem('bizlytics_openrouter_model') || metaEnv?.VITE_OPENROUTER_MODEL || 'openai/gpt-4o-mini').trim()
        : '');

    const isLocalCustom =
      provider === 'custom' &&
      /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)/i.test(baseUrl);

    return {
      provider,
      apiKey,
      model: activeModel,
      baseUrl,
      hasClientKey: Boolean(apiKey || isLocalCustom || geminiKeys.length > 0 || openRouterKeys.length > 0),
    };
  } catch {
    return { provider: 'gemini', apiKey: '', model: '', baseUrl: '', hasClientKey: false };
  }
}

function buildFailoverCandidates(): ProviderCandidate[] {
  const cfg = readActiveAiConfig();
  const candidates: ProviderCandidate[] = [];
  const seen = new Set<string>();

  const pushCandidate = (cand: ProviderCandidate) => {
    if (!cand.isLocalCustom && cand.keys.length === 0) return;
    if (seen.has(cand.provider)) return;
    seen.add(cand.provider);
    candidates.push(cand);
  };

  // 1. Primary user-selected provider first (supports comma-separated keys!)
  const primaryKeys = splitCleanKeys(cfg.apiKey);
  const isLocalCustom =
    cfg.provider === 'custom' &&
    /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)/i.test(cfg.baseUrl);
  pushCandidate({
    provider: cfg.provider,
    keys: primaryKeys,
    model: cfg.model,
    baseUrl: cfg.baseUrl,
    isLocalCustom,
  });

  // 2. Automatic OpenRouter failover (with openai/gpt-4o-mini default)
  const metaEnv = typeof import.meta !== 'undefined' ? (import.meta as { env?: Record<string, string | undefined> }).env : undefined;
  let orModel = metaEnv?.VITE_OPENROUTER_MODEL || 'openai/gpt-4o-mini';
  try {
    orModel = localStorage.getItem('bizlytics_openrouter_model') || orModel;
  } catch {
    // ignore storage errors
  }
  pushCandidate({
    provider: 'openrouter',
    keys: getOpenRouterKeys(),
    model: orModel.trim() || 'openai/gpt-4o-mini',
    baseUrl: PROVIDER_ENDPOINTS.openrouter.baseUrl,
  });

  // 3. Automatic Gemini failover across all configured Gemini keys
  pushCandidate({
    provider: 'gemini',
    keys: getGeminiBackupKeys(),
    model: '',
    baseUrl: '',
  });

  // 4. Optional additional saved backup keys (openai, groq, anthropic, etc.)
  for (const pid of ['openai', 'groq', 'anthropic', 'deepseek', 'mistral', 'xai', 'together', 'nvidia', 'zai']) {
    try {
      const k = splitCleanKeys(localStorage.getItem(`bizlytics_${pid}_keys`) || '');
      if (k.length > 0) {
        pushCandidate({
          provider: pid,
          keys: k,
          model: PROVIDER_ENDPOINTS[pid]?.defaultModel || '',
          baseUrl: PROVIDER_ENDPOINTS[pid]?.baseUrl || '',
        });
      }
    } catch {
      // ignore
    }
  }

  return candidates;
}

async function fetchWithTimeout(url: string, init: RequestInit, ms = REQUEST_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

interface LlmCallResult {
  ok: true;
  text: string;
  provider: string;
  model: string;
}
interface LlmCallError {
  ok: false;
  unavailable: boolean;
  message: string;
}

/**
 * Calls configured AI models with automatic multi-key and multi-provider failover:
 * tries selected provider keys first, then automatically fails over to OpenRouter / Gemini / backup keys
 * and server `/api/ai` proxy before reporting unavailability.
 */
export async function callRealAiModel(input: {
  system: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  jsonMode?: boolean;
  onToken?: (delta: string) => void;
}): Promise<LlmCallResult | LlmCallError> {
  const cfg = readActiveAiConfig();
  const candidates = buildFailoverCandidates();
  const errors: string[] = [];

  for (const cand of candidates) {
    if (cand.provider === 'gemini') {
      const models = cand.model
        ? [cand.model, ...REAL_GEMINI_MODELS.filter((m) => m !== cand.model)]
        : REAL_GEMINI_MODELS;

      for (const key of cand.keys) {
        for (const model of models) {
          let emittedTokens = false;
          try {
            const payload = {
              contents: input.messages.map((m) => ({
                role: m.role === 'assistant' ? 'model' : 'user',
                parts: [{ text: m.content }],
              })),
              systemInstruction: { parts: [{ text: input.system }] },
              generationConfig: {
                temperature: 0.2,
                ...(input.jsonMode ? { responseMimeType: 'application/json' } : {}),
              },
            };

            if (input.onToken && !input.jsonMode) {
              const res = await fetchWithTimeout(
                `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${encodeURIComponent(key)}`,
                { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }
              );
              if (!res.ok || !res.body) {
                errors.push(`Gemini ${model} HTTP ${res.status}`);
                continue;
              }
              const full = await consumeGeminiSse(res.body, (chunk) => {
                emittedTokens = true;
                input.onToken?.(chunk);
              });
              if (full) return { ok: true, text: full, provider: 'gemini', model };
              errors.push(`Gemini ${model} empty stream`);
              continue;
            }

            const res = await fetchWithTimeout(
              `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
              { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }
            );
            if (!res.ok) {
              const txt = await res.text().catch(() => '');
              errors.push(`Gemini ${model} HTTP ${res.status}${txt ? `: ${txt.slice(0, 90)}` : ''}`);
              continue;
            }
            const json = (await res.json()) as {
              candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
            };
            const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
            if (text) return { ok: true, text, provider: 'gemini', model };
            errors.push(`Gemini ${model} empty response`);
          } catch (err) {
            if (emittedTokens) break;
            errors.push(err instanceof Error ? err.message : 'Gemini timeout');
          }
        }
      }
      continue;
    }

    if (cand.provider === 'anthropic') {
      const model = cand.model || 'claude-3-5-haiku-latest';
      for (const key of cand.keys) {
        try {
          const res = await fetchWithTimeout('https://api.anthropic.com/v1/messages', {
            method: 'POST',
            headers: {
              'x-api-key': key,
              'anthropic-version': '2023-06-01',
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              model,
              max_tokens: 1024,
              temperature: 0.2,
              system: input.system,
              messages: input.messages,
            }),
          });
          if (!res.ok) {
            errors.push(`Anthropic HTTP ${res.status}`);
            continue;
          }
          const data = (await res.json()) as { content?: Array<{ type?: string; text?: string }> };
          const text = (data.content || []).filter((c) => c.type === 'text').map((c) => c.text || '').join('').trim();
          if (text) {
            input.onToken?.(text);
            return { ok: true, text, provider: 'anthropic', model };
          }
          errors.push('Anthropic empty response');
        } catch (err) {
          errors.push(err instanceof Error ? err.message : 'Anthropic failed');
        }
      }
      continue;
    }

    // OpenAI-compatible (OpenRouter, OpenAI, Groq, DeepSeek, Custom/Ollama) with multi-key failover
    const spec = PROVIDER_ENDPOINTS[cand.provider];
    const baseUrl = (cand.baseUrl || spec?.baseUrl || '').replace(/\/+$/, '');
    const primaryModel = cand.model || spec?.defaultModel || '';
    if (!baseUrl || !primaryModel) {
      errors.push(`${cand.provider} missing Base URL or Model`);
      continue;
    }
    const modelsToTry =
      spec?.defaultModel && primaryModel !== spec.defaultModel
        ? [primaryModel, spec.defaultModel]
        : [primaryModel];
    const keySlots = cand.isLocalCustom && cand.keys.length === 0 ? [''] : cand.keys;

    for (const key of keySlots) {
      for (const model of modelsToTry) {
        let emittedTokens = false;
        try {
          const headers: Record<string, string> = { 'Content-Type': 'application/json' };
          if (key) headers.Authorization = `Bearer ${key}`;
          if (cand.provider === 'openrouter') {
            headers['X-Title'] = 'Bizlytics';
            if (typeof window !== 'undefined' && window.location.origin) {
              headers['HTTP-Referer'] = window.location.origin;
            }
          }

          const useStream = Boolean(input.onToken && !input.jsonMode);
          const res = await fetchWithTimeout(`${baseUrl}/chat/completions`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              model,
              temperature: 0.2,
              stream: useStream,
              messages: [{ role: 'system', content: input.system }, ...input.messages],
            }),
          });
          if (!res.ok) {
            const txt = await res.text().catch(() => '');
            errors.push(`${cand.provider} (${model}) HTTP ${res.status}${txt ? `: ${txt.slice(0, 90)}` : ''}`);
            // Key/quota/auth error -> advance to next key cleanly
            if ([401, 402, 403, 429].includes(res.status)) break;
            continue;
          }
          if (useStream && res.body) {
            const full = await consumeOpenAiSse(res.body, (chunk) => {
              emittedTokens = true;
              input.onToken?.(chunk);
            });
            if (full) return { ok: true, text: full, provider: cand.provider, model };
            errors.push(`${cand.provider} (${model}) empty stream`);
            continue;
          }
          const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
          const text = (data.choices?.[0]?.message?.content || '').trim();
          if (text) return { ok: true, text, provider: cand.provider, model };
          errors.push(`${cand.provider} (${model}) empty response`);
        } catch (err) {
          if (emittedTokens) break;
          errors.push(err instanceof Error ? err.message : `${cand.provider} request failed`);
        }
      }
    }
  }

  // Fallback Path: Secure server-side `/api/ai` Edge proxy (automatically fails over across server keys too!)
  const isProd = Boolean(typeof import.meta !== 'undefined' && (import.meta as { env?: { PROD?: boolean } }).env?.PROD);
  if (isProd) {
    try {
      const useStream = Boolean(input.onToken && !input.jsonMode);
      const res = await fetchWithTimeout('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: cfg.provider !== 'custom' ? cfg.provider : undefined,
          model: cfg.model || undefined,
          system: input.system,
          messages: input.messages,
          stream: useStream,
        }),
      });
      if (res.status === 503 && errors.length === 0) {
        return {
          ok: false,
          unavailable: true,
          message: 'AI service is not configured yet. Add Gemini or OpenRouter API keys in Settings / AI Advisor.',
        };
      }
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        errors.push(errBody.error || `AI server proxy returned HTTP ${res.status}.`);
      } else if (useStream && res.body && res.headers.get('content-type')?.includes('text/event-stream')) {
        const provider = res.headers.get('X-AI-Provider') || 'server-ai';
        const model = res.headers.get('X-AI-Model') || 'default';
        const full = provider === 'gemini'
          ? await consumeGeminiSse(res.body, input.onToken!)
          : await consumeOpenAiSse(res.body, input.onToken!);
        if (full) return { ok: true, text: full, provider, model };
      } else {
        const data = (await res.json()) as { text?: string; provider?: string; modelUsed?: string };
        if (data.text) {
          input.onToken?.(data.text);
          return { ok: true, text: data.text, provider: data.provider || 'server-ai', model: data.modelUsed || 'default' };
        }
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'Unable to reach AI server proxy.');
    }
  }

  if (errors.length === 0) {
    return {
      ok: false,
      unavailable: true,
      message: 'No AI model is connected. Add an API key in Settings or AI Advisor (OpenRouter, Gemini, OpenAI, Groq, or custom local endpoint).',
    };
  }

  return {
    ok: false,
    unavailable: false,
    message: `All configured AI providers failed (${errors.slice(-2).join(' · ')})`,
  };
}

async function consumeGeminiSse(body: ReadableStream<Uint8Array>, onToken: (d: string) => void): Promise<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let full = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const raw = line.slice(5).trim();
      if (!raw || raw === '[DONE]') continue;
      try {
        const parsed = JSON.parse(raw) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
        const chunk = parsed.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
        if (chunk) {
          full += chunk;
          onToken(chunk);
        }
      } catch {
        // ignore partial JSON chunk
      }
    }
  }
  return full.trim();
}

async function consumeOpenAiSse(body: ReadableStream<Uint8Array>, onToken: (d: string) => void): Promise<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let full = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const raw = line.slice(5).trim();
      if (!raw || raw === '[DONE]') continue;
      try {
        const parsed = JSON.parse(raw) as { choices?: Array<{ delta?: { content?: string } }> };
        const chunk = parsed.choices?.[0]?.delta?.content || '';
        if (chunk) {
          full += chunk;
          onToken(chunk);
        }
      } catch {
        // ignore
      }
    }
  }
  return full.trim();
}

function parseJsonObject<T>(raw: string): T | null {
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

const VALID_OPERATIONS = new Set<AnalyticalQueryPlan['operation']>([
  'sales_comparison', 'product_ranking', 'product_detail', 'product_compare',
  'time_series', 'weekday_series', 'weekday_vs_weekend', 'category_breakdown', 'customer_patterns',
  'inventory_health', 'anomaly_detection', 'distribution', 'scatter_analysis',
  'heatmap_analysis', 'dataset_overview', 'dataset_compare', 'advisor_audit',
  'high_margin_low_sales', 'declining_products', 'busiest_periods',
  'highest_revenue_day', 'average_daily_revenue', 'total_profit',
]);

function validateQueryPlan(raw: unknown, fallback: AnalyticalQueryPlan): AnalyticalQueryPlan {
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Partial<AnalyticalQueryPlan>;
  if (!obj.operation || !VALID_OPERATIONS.has(obj.operation)) return fallback;
  return {
    ...fallback,
    ...obj,
    operation: obj.operation,
    metric: ['revenue', 'profit', 'orders', 'quantity', 'margin_pct', 'avg_order_value'].includes(obj.metric || '')
      ? (obj.metric as AnalyticalQueryPlan['metric'])
      : fallback.metric,
  };
}

// ---------------------------------------------------------------------------
// Two-Phase Grounded BI Analyst Pipeline
// ---------------------------------------------------------------------------

async function resolvePlanWithAi(
  question: string,
  ds: StoredDataset,
  fallback: AnalyticalQueryPlan
): Promise<AnalyticalQueryPlan> {
  const bounds = ds.intelligence?.dateRange ||
    (ds.dailySeries?.length
      ? { start: ds.dailySeries[0]!.date, end: ds.dailySeries[ds.dailySeries.length - 1]!.date }
      : null);
  if (!bounds) return fallback;

  const plannerSystem = `You convert ANY business/date question (in any language, typo, or date format) into an exact JSON AnalyticalQueryPlan.
Return ONLY one valid JSON object matching:
{
  "operation": "time_series" | "weekday_series" | "sales_comparison" | "highest_revenue_day" | "average_daily_revenue" | "total_profit" | "category_breakdown" | "product_ranking" | "product_detail" | "weekday_vs_weekend" | "busiest_periods" | "anomaly_detection" | "inventory_health" | "customer_patterns" | "advisor_audit" | "dataset_overview",
  "metric": "revenue" | "profit" | "orders" | "quantity" | "margin_pct" | "avg_order_value",
  "primaryRange": { "start": "YYYY-MM-DD", "end": "YYYY-MM-DD", "label": "optional label" },
  "comparisonRange": { "start": "YYYY-MM-DD", "end": "YYYY-MM-DD", "label": "optional label" },
  "weekdays": ["Monday"],
  "limit": 5,
  "granularity": "daily" | "monthly",
  "wantsChart": true
}
RULES:
1. COMPLETE DAILY COVERAGE: Every single calendar day from "${bounds.start}" to "${bounds.end}" has recorded sales, profit, and orders.
2. Convert ANY date, day, month, week, festival, or Indian date format (e.g. DD-MM-YY, 25 Dec, yesterday, today, last 5 Mondays, Feb 2026) relative to dataset end date "${bounds.end}" into exact YYYY-MM-DD bounds.
3. For a single date X, set operation="time_series", primaryRange={start:X,end:X}, granularity="daily", wantsChart=true.
4. For a date range A to B, set operation="time_series", primaryRange={start:A,end:B}, wantsChart=true.
5. For single weekday N times (e.g. last 5 Mondays in any language), set operation="weekday_series", weekdays=["Monday"], limit=N, wantsChart=true.`;

  try {
    const res = await callRealAiModel({
      jsonMode: true,
      system: plannerSystem,
      messages: [
        {
          role: 'user',
          content: `Dataset "${ds.name}" dateRange=${bounds.start}..${bounds.end}. Top products: ${(ds.productCatalog || []).slice(0, 10).map((p) => p.name).join(', ')}. Question: ${question}`,
        },
      ],
    });
    if (!res.ok) return fallback;
    const parsed = parseJsonObject<AnalyticalQueryPlan>(res.text);
    return parsed ? validateQueryPlan(parsed, fallback) : fallback;
  } catch {
    return fallback;
  }
}

export async function runGroundedBiChat(input: {
  question: string;
  dataset: StoredDataset;
  compareDatasetId?: string;
  language: LanguageCode;
  history: ChatAnalysisMessage[];
  context: ConversationContextState;
  onProgress?: (p: AiStreamProgress) => void;
  onStreamToken?: (accumulated: string) => void;
}): Promise<{ message: ChatAnalysisMessage; nextContext: ConversationContextState }> {
  const { question, dataset, compareDatasetId, language, history, context, onProgress, onStreamToken } = input;
  const nowIso = new Date().toISOString();

  // Phase 1: Deterministic intent baseline (handles follow-ups & guarantees safe fallback plan)
  onProgress?.({ stage: 'planning', message: 'Understanding question and conversation context...' });
  let baselinePlan = parseNaturalLanguageQuery(question, dataset, context);
  const compareDs = compareDatasetId ? getDatasetById(compareDatasetId) : null;
  if (compareDs && compareDs.id !== dataset.id && /\b(compare.*dataset|compare.*database|vs uploaded|vs database|combined)\b/i.test(question)) {
    baselinePlan.operation = 'dataset_compare';
    baselinePlan.compareDatasetId = compareDs.id;
  }

  // Phase 1.5: If regex defaulted to generic dataset_overview on a specific question, ask AI planner to extract exact dates/weekdays/intent!
  const isSimpleGreeting = /^(hi|hello|hey|help|overview|summary|status)\??$/i.test(question.trim());
  if (baselinePlan.operation === 'dataset_overview' && !isSimpleGreeting && question.trim().length >= 5) {
    onProgress?.({ stage: 'planning', message: 'Resolving exact dates and analytical scope...' });
    const aiPlan = await resolvePlanWithAi(question, dataset, baselinePlan);
    if (aiPlan.operation !== 'dataset_overview') {
      baselinePlan = {
        ...aiPlan,
        wantsChart: Boolean(baselinePlan.wantsChart || aiPlan.wantsChart),
        requestedChartType: baselinePlan.requestedChartType ?? aiPlan.requestedChartType,
      };
    }
  }

  // Phase 2: Execute deterministic analytical query engine over REAL records
  onProgress?.({ stage: 'querying', message: `Executing validated query on ${dataset.name}...` });
  const verified: BiQueryResult = executeAnalyticalQuery(baselinePlan, dataset, compareDs);

  onProgress?.({ stage: 'charting', message: 'Preparing visualizations from verified records...' });
  const charts: DynamicChartSpec[] = [];
  if (verified.chart) {
    const valid = validateChartSpec(verified.chart);
    if (valid) charts.push(valid);
  }
  if (verified.secondaryCharts) {
    verified.secondaryCharts.forEach((sc) => {
      const valid = validateChartSpec(sc);
      if (valid) charts.push(valid);
    });
  }

  const nextContext: ConversationContextState = {
    datasetId: dataset.id,
    lastPlan: verified.resolvedPlan,
    lastDateRange: verified.resolvedPlan.primaryRange,
    lastComparisonRange: verified.resolvedPlan.comparisonRange,
    lastWeekdays: verified.resolvedPlan.weekdays,
    lastProducts: verified.resolvedPlan.products,
    lastCategories: verified.resolvedPlan.categories,
    lastMetric: verified.resolvedPlan.metric,
    lastChartType: verified.resolvedPlan.requestedChartType,
  };

  // Phase 3: Call REAL connected AI model ONLY to interpret & explain VERIFIED calculated results
  onProgress?.({ stage: 'explaining', message: 'Asking connected AI model to explain verified results...' });

  const recentHistory: Array<{ role: 'user' | 'assistant'; content: string }> = history
    .slice(-6)
    .flatMap((m): Array<{ role: 'user' | 'assistant'; content: string }> =>
      m.role === 'user'
        ? [{ role: 'user', content: m.question }]
        : m.aiAnswer
        ? [{ role: 'assistant', content: m.aiAnswer.slice(0, 600) }]
        : []
    );

  const systemPrompt = `You are Bizlytics, a senior business intelligence analyst.
CRITICAL GROUNDING RULES:
1. MANDATORY OUTPUT LANGUAGE: Write your ENTIRE response strictly in ${LANG_NAMES[language] || 'English'}${language !== 'en' ? ` — native script required, EVEN IF the user question is written in English! Never respond in English` : ''}.
2. The active business dataset IS ALREADY LOADED and verified calculations are inside VERIFIED_ANALYTICS_JSON below. NEVER claim the user has no dataset or ask them to upload one when VERIFIED_ANALYTICS_JSON contains facts, tables, or a chart.
3. Use ONLY the verified numbers provided inside VERIFIED_ANALYTICS_JSON below. NEVER invent, alter, estimate, or hallucinate any missing metric, date, or product.
4. When "chart" is present in VERIFIED_ANALYTICS_JSON, the Bizlytics UI AUTOMATICALLY renders that interactive Recharts visualization right below your reply. Supported chart types include bar, horizontal_bar, grouped_bar, stacked_bar, line, area, pie, donut, comparison, multi_series, radar, radial_bar, treemap, funnel, waterfall, scatter, histogram, and heatmap. Describe and interpret the chart concisely — NEVER say you cannot create graphs or charts.
5. Clearly mention the data source and data period analysed.
6. Distinguish clearly between Revenue, Profit, Margin %, Orders, Quantity, and Stock.
7. If a requested metric is in unavailableMetrics, state plainly that only that specific metric is unavailable while still answering everything verified in VERIFIED_ANALYTICS_JSON. NEVER claim daily, weekday, or date-range data is missing when success is true or when the requested date falls inside dateCoverage (minDate to maxDate).
8. Keep the explanation concise, clear, and actionable (1 direct answer + 2–4 concise observations). Do NOT use raw JSON or markdown image tags in your reply.`;

  const fullCoverage = dataset.dailySeries?.length
    ? {
        minDate: dataset.dailySeries[0]!.date,
        maxDate: dataset.dailySeries[dataset.dailySeries.length - 1]!.date,
        totalRecordedDays: dataset.dailySeries.length,
        completeDailyRecords: true,
      }
    : dataset.intelligence?.dateRange
    ? {
        minDate: dataset.intelligence.dateRange.start,
        maxDate: dataset.intelligence.dateRange.end,
        totalRecordedDays: dataset.rowCount,
      }
    : undefined;

  const userPayload = `User Question: ${question}

Data Source: ${verified.dataSource}
Data Period: ${verified.dataPeriod}

VERIFIED_ANALYTICS_JSON:
${JSON.stringify({
    operation: verified.operation,
    success: verified.success,
    summary: verified.summaryText,
    facts: verified.facts,
    table: verified.table ? { columns: verified.table.columns, rows: verified.table.rows.slice(0, 45) } : undefined,
    chart: verified.chart ? { type: verified.chart.chart_type, title: verified.chart.title, subtitle: verified.chart.subtitle } : undefined,
    additionalCharts: verified.secondaryCharts?.map((sc) => ({ type: sc.chart_type, title: sc.title, subtitle: sc.subtitle })),
    dateCoverage: fullCoverage,
    recentDailyRecords:
      verified.operation === 'dataset_overview' && dataset.dailySeries?.length
        ? dataset.dailySeries.slice(-14).map((d) => ({
            date: d.date,
            weekday: d.weekday,
            revenue_inr: d.revenue,
            profit_inr: d.profit,
            orders: d.orders,
          }))
        : undefined,
    availableMetrics: verified.availableMetrics,
    unavailableMetrics: verified.unavailableMetrics,
    limitations: verified.limitations,
    datasetStats: {
      rowCount: dataset.rowCount,
      qualityScore: dataset.intelligence.qualityScore,
      trends: dataset.intelligence.trends,
      topCorrelations: dataset.intelligence.correlations.slice(0, 3),
    },
  })}`;

  let streamed = '';
  const llmRes = await callRealAiModel({
    system: systemPrompt,
    messages: [...recentHistory, { role: 'user', content: userPayload }],
    onToken: (delta) => {
      streamed += delta;
      onProgress?.({ stage: 'streaming', message: 'Streaming AI explanation...' });
      onStreamToken?.(streamed);
    },
  });

  if (llmRes.ok) {
    let finalAiText = llmRes.text;
    let finalSummary = verified.summaryText;
    let finalLimitations = verified.limitations;

    if (language !== 'en') {
      const needAiTx = !hasTargetLanguageScript(finalAiText, language);
      const needSumTx = Boolean(finalSummary && !hasTargetLanguageScript(finalSummary, language));
      const limJoined = finalLimitations?.join(' ');
      const needLimTx = Boolean(limJoined && !hasTargetLanguageScript(limJoined, language));
      if (needAiTx || needSumTx || needLimTx) {
        const [txAi, txSum, txLim] = await Promise.all([
          needAiTx ? translateWithSarvam(finalAiText, language, 'en') : Promise.resolve(null),
          needSumTx ? translateWithSarvam(finalSummary, language, 'en') : Promise.resolve(null),
          needLimTx && limJoined ? translateWithSarvam(limJoined, language, 'en') : Promise.resolve(null),
        ]);
        if (txAi?.translatedText) finalAiText = txAi.translatedText;
        if (txSum?.translatedText) finalSummary = txSum.translatedText;
        if (txLim?.translatedText) finalLimitations = [txLim.translatedText];
      }
    }

    onProgress?.({ stage: 'done', message: `Answered by ${llmRes.provider} (${llmRes.model})` });
    return {
      message: {
        id: `msg_${Date.now()}`,
        role: 'assistant',
        timestampIso: nowIso,
        question,
        aiStatus: 'live_ai',
        provider: llmRes.provider,
        model: llmRes.model,
        aiAnswer: finalAiText,
        verifiedResult: { ...verified, summaryText: finalSummary, limitations: finalLimitations },
        charts: charts.length ? charts : undefined,
        dataSource: verified.dataSource,
        dataPeriod: verified.dataPeriod,
        limitations: finalLimitations,
      },
      nextContext,
    };
  }

  // Honest AI Error / Unavailability — NEVER fake an AI answer!
  let errText = llmRes.message;
  let fbSummary = verified.summaryText;
  let fbLimitations = verified.limitations;
  if (language !== 'en') {
    const needErr = Boolean(errText && !hasTargetLanguageScript(errText, language));
    const needSum = Boolean(fbSummary && !hasTargetLanguageScript(fbSummary, language));
    const limJoined = fbLimitations?.join(' ');
    const needLim = Boolean(limJoined && !hasTargetLanguageScript(limJoined, language));
    if (needErr || needSum || needLim) {
      const [txErr, txSum, txLim] = await Promise.all([
        needErr ? translateWithSarvam(errText, language, 'en') : Promise.resolve(null),
        needSum ? translateWithSarvam(fbSummary, language, 'en') : Promise.resolve(null),
        needLim && limJoined ? translateWithSarvam(limJoined, language, 'en') : Promise.resolve(null),
      ]);
      if (txErr?.translatedText) errText = txErr.translatedText;
      if (txSum?.translatedText) fbSummary = txSum.translatedText;
      if (txLim?.translatedText) fbLimitations = [txLim.translatedText];
    }
  }

  onProgress?.({ stage: 'error', message: errText });
  return {
    message: {
      id: `msg_${Date.now()}`,
      role: 'assistant',
      timestampIso: nowIso,
      question,
      aiStatus: llmRes.unavailable ? 'ai_unavailable' : 'ai_error',
      errorMessage: errText,
      verifiedResult: { ...verified, summaryText: fbSummary, limitations: fbLimitations },
      charts: charts.length ? charts : undefined,
      dataSource: verified.dataSource,
      dataPeriod: verified.dataPeriod,
      limitations: fbLimitations,
    },
    nextContext,
  };
}

/**
 * Generates an optional AI Consultant narrative over REAL Advisor Audit findings.
 * Never fabricates recommendations if the AI model is unavailable.
 */
export async function generateAdvisorNarrative(input: {
  dataset: StoredDataset;
  language: LanguageCode;
  focusQuestion?: string;
}): Promise<
  | { ok: true; text: string; provider: string; model: string }
  | { ok: false; unavailable: boolean; error: string }
> {
  const recs = runAdvisorAudit(input.dataset);
  const res = await callRealAiModel({
    system: `You are Bizlytics Senior Business Consultant. Write a crisp executive briefing strictly in ${LANG_NAMES[input.language] || 'English'}${input.language !== 'en' ? ' (native script required EVEN IF input is English)' : ''} citing ONLY the verified findings in the JSON below. Highlight top priorities, reasoning, and any data limitations.`,
    messages: [
      {
        role: 'user',
        content: `${input.focusQuestion ? `Focus Question: ${input.focusQuestion}\n\n` : ''}Verified Business Audit (${input.dataset.name}):\n${JSON.stringify({
          summary: input.dataset.intelligence.summary,
          trends: input.dataset.intelligence.trends,
          correlations: input.dataset.intelligence.correlations.slice(0, 3),
          anomalies: input.dataset.intelligence.anomalies.slice(0, 3),
          recommendations: recs,
        })}`,
      },
    ],
  });
  if (res.ok) {
    let finalText = res.text;
    if (input.language !== 'en' && !hasTargetLanguageScript(finalText, input.language)) {
      const tx = await translateWithSarvam(finalText, input.language, 'en');
      if (tx.translatedText) finalText = tx.translatedText;
    }
    return { ok: true, text: finalText, provider: res.provider, model: res.model };
  }
  let errOut = res.message;
  if (input.language !== 'en' && !hasTargetLanguageScript(errOut, input.language)) {
    const tx = await translateWithSarvam(errOut, input.language, 'en');
    if (tx.translatedText) errOut = tx.translatedText;
  }
  return { ok: false, unavailable: res.unavailable, error: errOut };
}

/**
 * Conversation History Storage Helper (supports multiple named sessions)
 */
const CONV_STORAGE_KEY = 'bizlytics_bi_conversations_v3';

export function loadConversations(): ConversationSession[] {
  try {
    const raw = localStorage.getItem(CONV_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ConversationSession[]) : [];
  } catch {
    return [];
  }
}

export function saveConversations(sessions: ConversationSession[]): void {
  try {
    localStorage.setItem(CONV_STORAGE_KEY, JSON.stringify(sessions.slice(0, 25)));
  } catch {
    // ignore storage quota
  }
}

export function createNewConversation(datasetId: string, title = 'New Analysis'): ConversationSession {
  const now = new Date().toISOString();
  return {
    id: `conv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title,
    datasetId,
    createdAtIso: now,
    updatedAtIso: now,
    context: { datasetId },
    messages: [],
  };
}

export function exportConversationMarkdown(session: ConversationSession): string {
  const lines: string[] = [
    `# Bizlytics Analysis Report — ${session.title}`,
    `Generated: ${new Date().toISOString()}`,
    '',
  ];
  for (const m of session.messages) {
    lines.push(`## Q: ${m.question}`);
    lines.push(`- **Source:** ${m.dataSource}`);
    lines.push(`- **Period:** ${m.dataPeriod}`);
    lines.push(`- **AI Status:** ${m.aiStatus}${m.provider ? ` (${m.provider} · ${m.model})` : ''}`);
    if (m.aiAnswer) lines.push('', m.aiAnswer);
    if (m.errorMessage) lines.push('', `> **AI Service Notice:** ${m.errorMessage}`);
    if (m.verifiedResult) {
      lines.push('', `### Verified Calculation Summary`, m.verifiedResult.summaryText);
      if (m.verifiedResult.facts.length > 0) {
        lines.push('', '| Metric | Value |', '| --- | --- |');
        m.verifiedResult.facts.forEach((f) => lines.push(`| ${f.label} | ${f.value} |`));
      }
    }
    lines.push('', '---', '');
  }
  return lines.join('\n');
}

// Keep unused parseJsonObject / validateQueryPlan helpers exported for optional LLM-first planning
export { parseJsonObject, validateQueryPlan };
