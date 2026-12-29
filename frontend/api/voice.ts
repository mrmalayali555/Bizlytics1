export const config = { runtime: 'edge' };

function getServerSarvamKeys(): string[] {
  return [
    ...(process.env.SARVAM_API_KEYS || '').split(','),
    process.env.SARVAM_API_KEY || '',
    process.env.VITE_SARVAM_API_KEYS || '',
    process.env.VITE_SARVAM_API_KEY || '',
  ]
    .map((k) => k.trim())
    .filter(Boolean);
}

export default async function handler(req: Request): Promise<Response> {
  const keys = getServerSarvamKeys();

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
      JSON.stringify({ error: 'No server-side SARVAM_API_KEYS configured on host.' }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const contentType = req.headers.get('content-type') || '';

  // Multipart upload -> Sarvam Speech-to-Text (saaras:v4) with automatic multi-key failover
  if (contentType.includes('multipart/form-data')) {
    const incoming = await req.formData();
    for (let i = 0; i < keys.length; i++) {
      try {
        const fd = new FormData();
        incoming.forEach((value, key) => {
          fd.append(key, value);
        });
        const res = await fetch('https://api.sarvam.ai/speech-to-text', {
          method: 'POST',
          headers: { 'api-subscription-key': keys[i] },
          body: fd,
        });
        if (res.ok) {
          const data = (await res.json()) as Record<string, unknown>;
          return new Response(JSON.stringify({ ...data, keyUsed: i + 1 }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (![401, 402, 403, 429].includes(res.status)) break;
      } catch {
        // try next key
      }
    }
    return new Response(JSON.stringify({ error: 'Sarvam STT keys unavailable.' }), {
      status: 502,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const { action, payload } = (await req.json()) as {
    action: 'tts' | 'translate';
    payload: Record<string, unknown>;
  };

  if (action !== 'tts' && action !== 'translate') {
    return new Response(JSON.stringify({ error: 'Invalid voice action.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const url =
    action === 'translate'
      ? 'https://api.sarvam.ai/translate'
      : 'https://api.sarvam.ai/text-to-speech';

  for (let i = 0; i < keys.length; i++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'api-subscription-key': keys[i],
        },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = (await res.json()) as Record<string, unknown>;
        return new Response(JSON.stringify({ ...data, keyUsed: i + 1 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (![401, 402, 403, 429].includes(res.status)) break;
    } catch {
      // try next key
    }
  }

  return new Response(JSON.stringify({ error: 'Sarvam keys unavailable.' }), {
    status: 502,
    headers: { 'Content-Type': 'application/json' },
  });
}
