/**
 * Honest Server-Side AI Proxy (Vercel Edge Runtime)
 * Supports multiple providers, request timeouts, multi-turn messages, and SSE streaming.
 * Keeps API keys strictly on the backend whenever configured.
 */
export const config = { runtime: 'edge' };

const GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
  'gemini-1.5-flash',
];

const TIMEOUT_MS = 30_000;

interface ProxyRequestBody {
  provider?: string;
  model?: string;
  system?: string;
  prompt?: string;
  messages?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  schema?: Record<string, unknown>;
  stream?: boolean;
}

function splitKeys(raw?: string): string[] {
  return (raw || '').split(',').map((k) => k.trim()).filter(Boolean);
}

function getProviderKeys(provider: string): string[] {
  const envMap: Record<string, string[]> = {
    gemini: [
      ...splitKeys(process.env.GEMINI_API_KEYS),
      ...(process.env.GEMINI_API_KEY ? [process.env.GEMINI_API_KEY.trim()] : []),
      ...splitKeys(process.env.VITE_GEMINI_API_KEYS),
      ...(process.env.VITE_GEMINI_API_KEY ? [process.env.VITE_GEMINI_API_KEY.trim()] : []),
    ],
    openai: [
      ...splitKeys(process.env.OPENAI_API_KEYS),
      ...splitKeys(process.env.OPENAI_API_KEY),
      ...splitKeys(process.env.VITE_OPENAI_API_KEYS),
      ...splitKeys(process.env.VITE_OPENAI_API_KEY),
    ],
    anthropic: [
      ...splitKeys(process.env.ANTHROPIC_API_KEYS),
      ...splitKeys(process.env.ANTHROPIC_API_KEY),
    ],
    openrouter: [
      ...splitKeys(process.env.OPENROUTER_API_KEYS),
      ...splitKeys(process.env.OPENROUTER_API_KEY),
      ...splitKeys(process.env.VITE_OPENROUTER_API_KEYS),
      ...splitKeys(process.env.VITE_OPENROUTER_API_KEY),
    ],
    groq: [...splitKeys(process.env.GROQ_API_KEYS), ...splitKeys(process.env.GROQ_API_KEY)],
    deepseek: [...splitKeys(process.env.DEEPSEEK_API_KEYS), ...splitKeys(process.env.DEEPSEEK_API_KEY)],
    mistral: [...splitKeys(process.env.MISTRAL_API_KEYS), ...splitKeys(process.env.MISTRAL_API_KEY)],
    xai: [...splitKeys(process.env.XAI_API_KEYS), ...splitKeys(process.env.XAI_API_KEY)],
    together: [...splitKeys(process.env.TOGETHER_API_KEYS), ...splitKeys(process.env.TOGETHER_API_KEY)],
    nvidia: [...splitKeys(process.env.NVIDIA_API_KEYS), ...splitKeys(process.env.NVIDIA_API_KEY)],
    zai: [...splitKeys(process.env.ZAI_API_KEYS), ...splitKeys(process.env.ZAI_API_KEY)],
  };
  return Array.from(new Set(envMap[provider] || []));
}

const OPENAI_ENDPOINTS: Record<string, { url: string; model: string }> = {
  openai: { url: 'https://api.openai.com/v1/chat/completions', model: 'gpt-4o-mini' },
  openrouter: { url: 'https://openrouter.ai/api/v1/chat/completions', model: 'openai/gpt-4o-mini' },
  groq: { url: 'https://api.groq.com/openai/v1/chat/completions', model: 'llama-3.1-8b-instant' },
  deepseek: { url: 'https://api.deepseek.com/v1/chat/completions', model: 'deepseek-chat' },
  mistral: { url: 'https://api.mistral.ai/v1/chat/completions', model: 'mistral-small-latest' },
  xai: { url: 'https://api.x.ai/v1/chat/completions', model: 'grok-3-mini' },
  together: { url: 'https://api.together.xyz/v1/chat/completions', model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo' },
  nvidia: { url: 'https://integrate.api.nvidia.com/v1/chat/completions', model: 'meta/llama-3.1-8b-instruct' },
  zai: { url: 'https://api.z.ai/api/paas/v4/chat/completions', model: 'glm-4.5-flash' },
};

async function fetchWithTimeout(url: string, init: RequestInit, ms = TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'GET') {
    const providerStatus = [
      'gemini', 'openai', 'anthropic', 'openrouter', 'groq',
      'deepseek', 'mistral', 'xai', 'together', 'nvidia', 'zai',
    ].map((id) => ({ id, configured: getProviderKeys(id).length > 0, keyCount: getProviderKeys(id).length }));

    const geminiKeys = getProviderKeys('gemini');
    const anyConfigured = providerStatus.some((p) => p.configured);
    return new Response(
      JSON.stringify({
        configured: anyConfigured,
        keyCount: geminiKeys.length || (anyConfigured ? 1 : 0),
        providers: providerStatus,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  let body: ProxyRequestBody;
  try {
    body = (await req.json()) as ProxyRequestBody;
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON request body', code: 'BAD_REQUEST' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const requestedProvider = (body.provider || '').toLowerCase();
  const baseOrder = [
    'gemini', 'openrouter', 'openai', 'anthropic', 'groq',
    'deepseek', 'mistral', 'xai', 'together', 'nvidia', 'zai',
  ];
  const orderedProviders = requestedProvider
    ? [requestedProvider, ...baseOrder.filter((p) => p !== requestedProvider)]
    : baseOrder;

  const configuredProviders = orderedProviders.filter((p) => getProviderKeys(p).length > 0);
  if (configuredProviders.length === 0) {
    return new Response(
      JSON.stringify({
        code: 'NOT_CONFIGURED',
        error: 'No server-side AI API key configured on this host.',
      }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const messages = body.messages?.length
    ? body.messages
    : [{ role: 'user' as const, content: String(body.prompt || '') }];
  const systemText = body.system || messages.find((m) => m.role === 'system')?.content || '';
  const nonSystemMessages = messages.filter((m) => m.role !== 'system');

  let overallLastError = 'All configured AI providers failed.';

  for (const activeProvider of configuredProviders) {
    const keys = getProviderKeys(activeProvider);
    const preferredModel = activeProvider === requestedProvider ? body.model : undefined;

    // --- Gemini ---
    if (activeProvider === 'gemini') {
      const models = preferredModel
        ? [preferredModel, ...GEMINI_MODELS.filter((m) => m !== preferredModel)]
        : GEMINI_MODELS;
      const contents = nonSystemMessages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));

      const payload: Record<string, unknown> = {
        contents,
        ...(systemText ? { systemInstruction: { parts: [{ text: systemText }] } } : {}),
        generationConfig: {
          temperature: 0.2,
          ...(body.schema ? { responseMimeType: 'application/json', responseSchema: body.schema } : {}),
        },
      };

      for (let i = 0; i < keys.length; i++) {
        for (const model of models) {
          try {
            if (body.stream && !body.schema) {
              const res = await fetchWithTimeout(
                `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${encodeURIComponent(keys[i])}`,
                { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }
              );
              if (!res.ok || !res.body) {
                overallLastError = `Gemini ${model} HTTP ${res.status}`;
                continue;
              }
              return new Response(res.body, {
                status: 200,
                headers: {
                  'Content-Type': 'text/event-stream',
                  'Cache-Control': 'no-cache',
                  'X-AI-Provider': 'gemini',
                  'X-AI-Model': model,
                },
              });
            }

            const res = await fetchWithTimeout(
              `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(keys[i])}`,
              { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }
            );
            if (!res.ok) {
              const txt = await res.text();
              overallLastError = `Gemini ${model} HTTP ${res.status}: ${txt.slice(0, 140)}`;
              continue;
            }
            const json = (await res.json()) as {
              candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
            };
            const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
            if (text) {
              return new Response(
                JSON.stringify({ text, provider: 'gemini', modelUsed: model, keyUsed: i + 1 }),
                { status: 200, headers: { 'Content-Type': 'application/json' } }
              );
            }
          } catch (err) {
            overallLastError = err instanceof Error ? err.message : 'Gemini request timed out';
          }
        }
      }
      continue;
    }

    // --- Anthropic ---
    if (activeProvider === 'anthropic') {
      const model = preferredModel || 'claude-3-5-haiku-latest';
      for (let i = 0; i < keys.length; i++) {
        try {
          const res = await fetchWithTimeout('https://api.anthropic.com/v1/messages', {
            method: 'POST',
            headers: {
              'x-api-key': keys[i],
              'anthropic-version': '2023-06-01',
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              model,
              max_tokens: 1024,
              temperature: 0.2,
              ...(systemText ? { system: systemText } : {}),
              messages: nonSystemMessages.map((m) => ({ role: m.role, content: m.content })),
            }),
          });
          if (!res.ok) {
            overallLastError = `Anthropic HTTP ${res.status}: ${(await res.text()).slice(0, 140)}`;
            continue;
          }
          const data = (await res.json()) as { content?: Array<{ type?: string; text?: string }> };
          const text = (data.content || []).filter((c) => c.type === 'text').map((c) => c.text || '').join('').trim();
          if (text) {
            return new Response(JSON.stringify({ text, provider: 'anthropic', modelUsed: model, keyUsed: i + 1 }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
        } catch (err) {
          overallLastError = err instanceof Error ? err.message : 'Anthropic request failed';
        }
      }
      continue;
    }

    // --- OpenAI-compatible (OpenRouter, OpenAI, Groq, DeepSeek, etc.) with multi-key failover ---
    const spec = OPENAI_ENDPOINTS[activeProvider];
    if (!spec) continue;
    const modelsToTry = preferredModel && preferredModel !== spec.model ? [preferredModel, spec.model] : [spec.model];

    for (let i = 0; i < keys.length; i++) {
      for (const model of modelsToTry) {
        try {
          const res = await fetchWithTimeout(spec.url, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${keys[i]}`,
              'Content-Type': 'application/json',
              ...(activeProvider === 'openrouter'
                ? { 'X-Title': 'Bizlytics', 'HTTP-Referer': 'https://bizlytics1.vercel.app' }
                : {}),
            },
            body: JSON.stringify({
              model,
              temperature: 0.2,
              stream: Boolean(body.stream),
              messages: [
                ...(systemText ? [{ role: 'system', content: systemText }] : []),
                ...nonSystemMessages,
              ],
            }),
          });
          if (!res.ok) {
            overallLastError = `${activeProvider} (${model}) HTTP ${res.status}: ${(await res.text()).slice(0, 140)}`;
            if (![400, 404, 422].includes(res.status)) break; // key-level error -> move to next key
            continue;
          }
          if (body.stream && res.body) {
            return new Response(res.body, {
              status: 200,
              headers: {
                'Content-Type': 'text/event-stream',
                'Cache-Control': 'no-cache',
                'X-AI-Provider': activeProvider,
                'X-AI-Model': model,
              },
            });
          }
          const data = (await res.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const text = (data.choices?.[0]?.message?.content || '').trim();
          if (text) {
            return new Response(
              JSON.stringify({ text, provider: activeProvider, modelUsed: model, keyUsed: i + 1 }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
        } catch (err) {
          overallLastError = err instanceof Error ? err.message : `${activeProvider} request failed`;
        }
      }
    }
  }

  return new Response(JSON.stringify({ code: 'PROVIDER_ERROR', error: overallLastError }), {
    status: 502,
    headers: { 'Content-Type': 'application/json' },
  });
}
