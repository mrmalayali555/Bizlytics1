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

  // Multipart upload -> Sarvam Speech-to-Text with buffer reuse across keys & model fallback
  if (contentType.includes('multipart/form-data')) {
    const incoming = await req.formData();
    const rawFile = incoming.get('file');
    const fileBytes = rawFile instanceof Blob ? await rawFile.arrayBuffer() : null;
    const fileType = rawFile instanceof Blob && rawFile.type ? rawFile.type : 'audio/wav';
    const fileName =
      rawFile && typeof rawFile === 'object' && 'name' in rawFile && typeof rawFile.name === 'string'
        ? rawFile.name
        : 'voice-query.wav';
    const langCode = String(incoming.get('language_code') || 'en-IN');
    const requestedModel = String(incoming.get('model') || 'saaras:v4');
    const requestedMode = incoming.get('mode') ? String(incoming.get('mode')) : '';

    if (!fileBytes || fileBytes.byteLength < 64) {
      return new Response(JSON.stringify({ error: 'Audio upload empty or too short.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    let lastErr = '';
    const modelsToTry =
      requestedModel === 'saarika:v2.5' ? ['saarika:v2.5'] : [requestedModel, 'saarika:v2.5'];

    for (const modelName of modelsToTry) {
      for (let i = 0; i < keys.length; i++) {
        try {
          const fd = new FormData();
          fd.append('file', new Blob([fileBytes], { type: fileType }), fileName);
          fd.append('model', modelName);
          if (modelName === 'saaras:v4') {
            fd.append('mode', requestedMode || 'transcribe');
          }
          fd.append('language_code', langCode);

          const res = await fetch('https://api.sarvam.ai/speech-to-text', {
            method: 'POST',
            headers: { 'api-subscription-key': keys[i] },
            body: fd,
          });
          if (res.ok) {
            const data = (await res.json()) as Record<string, unknown>;
            return new Response(JSON.stringify({ ...data, keyUsed: i + 1, modelUsed: modelName }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          lastErr = `HTTP ${res.status}: ${(await res.text()).slice(0, 140)}`;
          if (![401, 402, 403, 429].includes(res.status)) break;
        } catch (err) {
          lastErr = err instanceof Error ? err.message : 'Network error calling Sarvam STT.';
        }
      }
    }
    return new Response(JSON.stringify({ error: lastErr || 'Sarvam STT keys unavailable.' }), {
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
