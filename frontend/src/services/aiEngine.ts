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

export function readActiveAiConfig(): ActiveAiConfig {
  try {
    const provider = (localStorage.getItem('bizlytics_ai_provider') || 'gemini').trim().toLowerCase();
    const genericKey = (localStorage.getItem('bizlytics_ai_api_key') || '').trim();
    const geminiMulti = (localStorage.getItem('bizlytics_gemini_keys') || '').trim();
    const geminiSingle = (localStorage.getItem('bizlytics_gemini_key') || '').trim();
    const metaEnv = typeof import.meta !== 'undefined' ? (import.meta as { env?: Record<string, string | undefined> }).env : undefined;
    const envGemini = (
      metaEnv?.VITE_GEMINI_API_KEYS ||
      metaEnv?.VITE_GEMINI_API_KEY ||
      metaEnv?.VITE_GEMINI_API_KEY_2 ||
      ''
    ).trim();
    const model = (localStorage.getItem('bizlytics_ai_model') || '').trim();
    const baseUrl = (localStorage.getItem('bizlytics_ai_base_url') || '').trim();

    let apiKey = genericKey;
    if (provider === 'gemini' && !apiKey) {
      apiKey = geminiMulti || geminiSingle || envGemini;
    }

    const isLocalCustom =
      provider === 'custom' &&
      /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)/i.test(baseUrl);

    return {
      provider,
      apiKey,
      model,
      baseUrl,
      hasClientKey: Boolean(apiKey || isLocalCustom),
    };
  } catch {
    return { provider: 'gemini', apiKey: '', model: '', baseUrl: '', hasClientKey: false };
  }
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
 * Calls a genuinely configured AI model (either via server-side `/api/ai` proxy or direct client key).
 * NEVER silently fabricates a fake AI answer!
 */
export async function callRealAiModel(input: {
  system: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  jsonMode?: boolean;
  onToken?: (delta: string) => void;
}): Promise<LlmCallResult | LlmCallError> {
  const cfg = readActiveAiConfig();

  // Path 1: Client-configured direct API key (or local Ollama/LM Studio)
  if (cfg.hasClientKey) {
    if (cfg.provider === 'gemini') {
      const keys = cfg.apiKey.split(',').map((k) => k.trim()).filter(Boolean);
      const models = cfg.model
        ? [cfg.model, ...REAL_GEMINI_MODELS.filter((m) => m !== cfg.model)]
        : REAL_GEMINI_MODELS;

      let lastErr = 'Gemini API request failed.';
      for (const key of keys) {
        for (const model of models) {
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
                lastErr = `Gemini ${model} returned HTTP ${res.status}.`;
                continue;
              }
              const full = await consumeGeminiSse(res.body, input.onToken);
              if (full) return { ok: true, text: full, provider: 'gemini', model };
              lastErr = `Gemini ${model} returned empty stream.`;
              continue;
            }

            const res = await fetchWithTimeout(
              `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
              { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }
            );
            if (!res.ok) {
              const txt = await res.text().catch(() => '');
              lastErr = `Gemini ${model} HTTP ${res.status}${txt ? `: ${txt.slice(0, 140)}` : ''}`;
              continue;
            }
            const json = (await res.json()) as {
              candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
            };
            const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
            if (text) return { ok: true, text, provider: 'gemini', model };
            lastErr = `Gemini ${model} returned an empty response.`;
          } catch (err) {
            lastErr = err instanceof Error ? err.message : 'Gemini request failed or timed out.';
          }
        }
      }
      return { ok: false, unavailable: false, message: lastErr };
    }

    if (cfg.provider === 'anthropic') {
      const model = cfg.model || 'claude-3-5-haiku-latest';
      try {
        const res = await fetchWithTimeout('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'x-api-key': cfg.apiKey,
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
          return { ok: false, unavailable: false, message: `Anthropic API HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 160)}` };
        }
        const data = (await res.json()) as { content?: Array<{ type?: string; text?: string }> };
        const text = (data.content || []).filter((c) => c.type === 'text').map((c) => c.text || '').join('').trim();
        if (!text) return { ok: false, unavailable: false, message: 'Anthropic returned an empty response.' };
        input.onToken?.(text);
        return { ok: true, text, provider: 'anthropic', model };
      } catch (err) {
        return { ok: false, unavailable: false, message: err instanceof Error ? err.message : 'Anthropic request failed.' };
      }
    }

    // OpenAI-compatible (including custom/local Ollama/LM Studio)
    const spec = PROVIDER_ENDPOINTS[cfg.provider];
    const baseUrl = (cfg.baseUrl || spec?.baseUrl || '').replace(/\/+$/, '');
    const model = cfg.model || spec?.defaultModel || '';
    if (!baseUrl || !model) {
      return { ok: false, unavailable: true, message: 'Configure both Base URL and Model name for the custom AI provider.' };
    }
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
      if (cfg.provider === 'openrouter') headers['X-Title'] = 'Bizlytics';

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
        return { ok: false, unavailable: false, message: `${cfg.provider} HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 160)}` };
      }
      if (useStream && res.body) {
        const full = await consumeOpenAiSse(res.body, input.onToken!);
        if (full) return { ok: true, text: full, provider: cfg.provider, model };
        return { ok: false, unavailable: false, message: `${cfg.provider} returned an empty stream.` };
      }
      const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const text = (data.choices?.[0]?.message?.content || '').trim();
      if (!text) return { ok: false, unavailable: false, message: `${cfg.provider} returned an empty response.` };
      return { ok: true, text, provider: cfg.provider, model };
    } catch (err) {
      return {
        ok: false,
        unavailable: false,
        message: err instanceof Error ? err.message : `${cfg.provider} request timed out or was blocked by CORS.`,
      };
    }
  }

  // Path 2: Secure server-side `/api/ai` Edge proxy (production hosting)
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
      if (res.status === 503) {
        return {
          ok: false,
          unavailable: true,
          message: 'AI service is not configured yet. Add an API key in Settings or configure server-side environment variables (GEMINI_API_KEYS / OPENAI_API_KEY / etc.).',
        };
      }
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        return { ok: false, unavailable: false, message: errBody.error || `AI server proxy returned HTTP ${res.status}.` };
      }
      if (useStream && res.body && res.headers.get('content-type')?.includes('text/event-stream')) {
        const provider = res.headers.get('X-AI-Provider') || 'server-ai';
        const model = res.headers.get('X-AI-Model') || 'default';
        const full = provider === 'gemini'
          ? await consumeGeminiSse(res.body, input.onToken!)
          : await consumeOpenAiSse(res.body, input.onToken!);
        if (full) return { ok: true, text: full, provider, model };
      }
      const data = (await res.json()) as { text?: string; provider?: string; modelUsed?: string };
      if (data.text) {
        input.onToken?.(data.text);
        return { ok: true, text: data.text, provider: data.provider || 'server-ai', model: data.modelUsed || 'default' };
      }
      return { ok: false, unavailable: false, message: 'Server AI proxy returned an empty response.' };
    } catch (err) {
      return { ok: false, unavailable: false, message: err instanceof Error ? err.message : 'Unable to reach AI server proxy.' };
    }
  }

  return {
    ok: false,
    unavailable: true,
    message: 'No AI model is connected. Add an API key in Settings (Gemini, OpenAI, Anthropic, Groq, OpenRouter, or a local Ollama endpoint).',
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
  'time_series', 'weekday_vs_weekend', 'category_breakdown', 'customer_patterns',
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

  // Phase 1b: If the deterministic parser fell back to dataset_overview AND a live AI model is configured,
  // ask the LLM to classify the user's question into a safe validated AnalyticalQueryPlan (NO raw SQL!).
  if (baselinePlan.operation === 'dataset_overview') {
    const cfg = readActiveAiConfig();
    if (cfg.hasClientKey) {
      onProgress?.({ stage: 'planning', message: 'Planning query with AI model...' });
      const planRes = await callRealAiModel({
        jsonMode: true,
        system: `Convert the user's business analytics question into a JSON AnalyticalQueryPlan.
Return ONLY valid JSON with optional fields:
- operation: one of ["sales_comparison","product_ranking","product_detail","product_compare","time_series","weekday_vs_weekend","category_breakdown","customer_patterns","inventory_health","anomaly_detection","distribution","scatter_analysis","heatmap_analysis","dataset_overview","advisor_audit","high_margin_low_sales","declining_products","busiest_periods","highest_revenue_day","average_daily_revenue","total_profit"]
- metric: one of ["revenue","profit","orders","quantity","margin_pct","avg_order_value"]
- weekdays: optional string[] e.g. ["Monday"] or ["Monday","Tuesday"]
- years: optional number[] e.g. [2025, 2026]
- granularity: optional "daily" | "weekly" | "monthly" | "weekday"
- requestedChartType: optional one of ["bar","horizontal_bar","grouped_bar","stacked_bar","line","area","pie","donut","comparison","multi_series","radar","radial_bar","treemap","funnel","waterfall","scatter","histogram","heatmap"]
- wantsChart: boolean (true if the user asks for any graph/chart/plot/visual)`,
        messages: [{ role: 'user', content: question }],
      });
      if (planRes.ok) {
        const parsed = parseJsonObject<Partial<AnalyticalQueryPlan>>(planRes.text);
        if (parsed) {
          const validated = validateQueryPlan(parsed, baselinePlan);
          baselinePlan = {
            ...validated,
            wantsChart: Boolean(baselinePlan.wantsChart || validated.wantsChart),
            requestedChartType: baselinePlan.requestedChartType ?? validated.requestedChartType,
          };
        }
      }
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
7. If a requested metric is in unavailableMetrics, state plainly that only that specific metric is unavailable while still answering everything verified in VERIFIED_ANALYTICS_JSON.
8. Keep the explanation concise, clear, and actionable (1 direct answer + 2–4 concise observations). Do NOT use raw JSON in your reply.`;

  const userPayload = `User Question: ${question}

Data Source: ${verified.dataSource}
Data Period: ${verified.dataPeriod}

VERIFIED_ANALYTICS_JSON:
${JSON.stringify({
    operation: verified.operation,
    summary: verified.summaryText,
    facts: verified.facts,
    table: verified.table ? { columns: verified.table.columns, rows: verified.table.rows.slice(0, 15) } : undefined,
    chart: verified.chart ? { type: verified.chart.chart_type, title: verified.chart.title, subtitle: verified.chart.subtitle } : undefined,
    additionalCharts: verified.secondaryCharts?.map((sc) => ({ type: sc.chart_type, title: sc.title, subtitle: sc.subtitle })),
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
