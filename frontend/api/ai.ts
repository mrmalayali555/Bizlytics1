export const config = { runtime: 'edge' };

const MODELS = [
  'gemini-3-flash-preview',
  'gemini-flash-lite-latest',
  'gemini-3.1-flash-lite',
  'gemini-2.5-pro',
];

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 7500): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function getServerGeminiKeys(): string[] {
  return [
    ...(process.env.GEMINI_API_KEYS || '').split(','),
    process.env.GEMINI_API_KEY || '',
    process.env.VITE_GEMINI_API_KEYS || '',
    process.env.VITE_GEMINI_API_KEY || '',
  ]
    .map((k) => k.trim())
    .filter(Boolean);
}

export default async function handler(req: Request): Promise<Response> {
  const keys = getServerGeminiKeys();

  if (req.method === 'GET') {
    return new Response(
      JSON.stringify({ configured: keys.length > 0, keyCount: keys.length }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405 });
  }

  if (keys.length === 0) {
    return new Response(
      JSON.stringify({ error: 'No server-side GEMINI_API_KEYS configured on host.' }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const { prompt, schema } = (await req.json()) as {
    prompt?: string;
    schema?: Record<string, unknown>;
  };

  const generateBody = JSON.stringify({
    contents: [{ parts: [{ text: String(prompt || '') }] }],
    ...(schema ? { generationConfig: { responseMimeType: 'application/json', responseSchema: schema } } : {}),
  });

  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    for (const model of MODELS) {
      try {
        const res = await fetchWithTimeout(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
            key
          )}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: generateBody,
          },
          7500
        );
        if (!res.ok) continue;
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) {
          return new Response(
            JSON.stringify({ text, modelUsed: model, keyUsed: i + 1 }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
      } catch {
        // try next model/key
      }
    }
  }

  return new Response(JSON.stringify({ error: 'All Gemini keys failed.' }), {
    status: 502,
    headers: { 'Content-Type': 'application/json' },
  });
}
