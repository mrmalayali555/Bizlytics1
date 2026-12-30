import { buildStoreAnalyticsContext } from './geminiAgent';

export interface ProviderCallInput {
  providerId: string;
  apiKey: string;
  model?: string;
  baseUrl?: string;
  question: string;
  language: string;
}

const PROVIDER_DEFAULTS: Record<string, { baseUrl: string; model: string }> = {
  openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini' },
  zai: { baseUrl: 'https://api.z.ai/api/paas/v4', model: 'glm-4.5-flash' },
  nvidia: { baseUrl: 'https://integrate.api.nvidia.com/v1', model: 'meta/llama-3.1-8b-instruct' },
  anthropic: { baseUrl: 'https://api.anthropic.com/v1', model: 'claude-3-5-haiku-latest' },
  groq: { baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.1-8b-instant' },
  deepseek: { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  mistral: { baseUrl: 'https://api.mistral.ai/v1', model: 'mistral-small-latest' },
  xai: { baseUrl: 'https://api.x.ai/v1', model: 'grok-3-mini' },
  together: { baseUrl: 'https://api.together.xyz/v1', model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo' },
};

function systemPrompt(): string {
  return (
    'You are Bizlytics, a practical AI business advisor for a Kerala supermarket. ' +
    'Answer ONLY using the supplied store analytics JSON. Never invent numbers, products, or trends. ' +
    'Use Indian rupee formatting (₹) and keep the answer concise (3-5 sentences), specific and actionable. ' +
    'If the question is in an Indian language or the requested language is not English, reply in that language. ' +
    'Return STRICT JSON with exactly two keys: ' +
    '{"answer": "<your grounded answer>", "recommended_action": "<one short action>"}. ' +
    'Do not wrap the JSON in markdown fences.'
  );
}

function parseAnswer(text: string): string {
  const cleaned = text.trim();
  if (cleaned.startsWith('```')) {
    const stripped = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
    try {
      const data = JSON.parse(stripped);
      if (data && typeof data.answer === 'string') return data.answer.trim();
    } catch {
      /* fall through */
    }
  }
  try {
    const data = JSON.parse(cleaned);
    if (data && typeof data.answer === 'string') return data.answer.trim();
  } catch {
    /* fall through */
  }
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (match) {
    try {
      const data = JSON.parse(match[0]);
      if (data && typeof data.answer === 'string') return data.answer.trim();
    } catch {
      /* fall through */
    }
  }
  return cleaned;
}

export async function fetchProviderModels(input: {
  providerId: string;
  apiKey: string;
  baseUrl?: string;
}): Promise<string[]> {
  const defaults = PROVIDER_DEFAULTS[input.providerId] || { baseUrl: input.baseUrl || '', model: '' };
  const baseUrl = (input.baseUrl || defaults.baseUrl || '').trim().replace(/\/+$/, '');
  if (!baseUrl) return [];

  const apiKey = (input.apiKey || '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean)[0] || '';
  try {
    if (input.providerId === 'gemini') {
      const url = apiKey
        ? `${baseUrl}/models?key=${encodeURIComponent(apiKey)}`
        : `${baseUrl}/models`;
      const res = await fetch(url);
      if (!res.ok) return [];
      const data = (await res.json()) as { models?: Array<{ name?: string }> };
      return (data.models || [])
        .map((m) => (m.name || '').replace(/^models\//, ''))
        .filter(Boolean);
    }

    if (input.providerId === 'anthropic') {
      if (!apiKey) return [];
      const res = await fetch(`${baseUrl}/models`, {
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
      });
      if (!res.ok) return [];
      const data = (await res.json()) as {
        data?: Array<{ id?: string; name?: string }>;
        models?: Array<{ id?: string; name?: string }>;
      };
      const list = data.data || data.models || [];
      return list.map((m) => m.id || m.name || '').filter(Boolean);
    }

    if (!apiKey) return [];
    const res = await fetch(`${baseUrl}/models`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      data?: Array<{ id?: string }>;
      models?: Array<{ id?: string; name?: string }>;
    };
    const list = data.data || data.models || [];
    return list.map((m) => m.id || (m as { name?: string }).name || '').filter(Boolean);
  } catch {
    return [];
  }
}

export async function askProvider(input: ProviderCallInput): Promise<{ answer: string }> {
  const defaults = PROVIDER_DEFAULTS[input.providerId] || {
    baseUrl: input.baseUrl || '',
    model: input.model || '',
  };
  const baseUrl = (input.baseUrl || defaults.baseUrl || '').trim().replace(/\/+$/, '');
  const model = (input.model || defaults.model || '').trim();
  const keys = input.apiKey
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
  if (!baseUrl) throw new Error('Enter a base URL for the custom provider');
  if (!model) throw new Error('Enter a model name for the selected provider');
  if (keys.length === 0) throw new Error('Enter an API key for the selected provider');

  const ctx = buildStoreAnalyticsContext();
  const sys = systemPrompt();
  const user = `Requested language code: ${input.language}\nQuestion: ${input.question}\n\nStore analytics JSON:\n${JSON.stringify(ctx)}`;

  let lastErr = 'Provider call failed.';
  for (const apiKey of keys) {
    try {
      let text = '';
      if (input.providerId === 'anthropic') {
        const res = await fetch(`${baseUrl}/messages`, {
          method: 'POST',
          headers: {
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model,
            max_tokens: 900,
            temperature: 0.25,
            system: sys,
            messages: [{ role: 'user', content: user }],
          }),
        });
        if (!res.ok) {
          lastErr = `Anthropic API error ${res.status}: ${(await res.text()).slice(0, 300)}`;
          continue;
        }
        const data = (await res.json()) as { content?: Array<{ type?: string; text?: string }> };
        text = (data.content || [])
          .filter((b) => b && b.type === 'text')
          .map((b) => b.text || '')
          .join('')
          .trim();
      } else {
        const headers: Record<string, string> = {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        };
        if (input.providerId === 'openrouter') {
          headers['HTTP-Referer'] = typeof window !== 'undefined' ? window.location.origin : '';
          headers['X-Title'] = 'Bizlytics';
        }
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 28_000);
        let res: Response;
        try {
          res = await fetch(`${baseUrl}/chat/completions`, {
            method: 'POST',
            headers,
            signal: controller.signal,
            body: JSON.stringify({
              model,
              messages: [
                { role: 'system', content: sys },
                { role: 'user', content: user },
              ],
              temperature: 0.25,
              max_tokens: 900,
            }),
          });
        } finally {
          clearTimeout(timer);
        }
        if (!res.ok) {
          lastErr = `${input.providerId} API error ${res.status}: ${(await res.text()).slice(0, 300)}`;
          continue;
        }
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
        };
        const content = data.choices?.[0]?.message?.content;
        if (Array.isArray(content)) {
          text = content.map((p) => (typeof p === 'string' ? p : p?.text || '')).join('').trim();
        } else {
          text = (content || '').trim();
        }
      }

      if (text) return { answer: parseAnswer(text) };
      lastErr = 'Provider returned an empty response';
    } catch (err) {
      lastErr = err instanceof Error ? err.message : `${input.providerId} request failed`;
    }
  }
  throw new Error(lastErr);
}