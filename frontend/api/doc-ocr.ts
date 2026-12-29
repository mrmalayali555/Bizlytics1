export const config = { runtime: 'edge' };

const DOC_AI_BASE = 'https://api.sarvam.ai/doc-ai/v1';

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

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export default async function handler(req: Request): Promise<Response> {
  const keys = getServerSarvamKeys();

  if (req.method === 'GET') {
    const url = new URL(req.url);
    const jobId = url.searchParams.get('jobId');
    const keyIdx = Math.max(0, Number(url.searchParams.get('keyIdx') || '0'));

    if (!jobId) {
      return new Response(
        JSON.stringify({ configured: keys.length > 0, keyCount: keys.length }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (keys.length === 0) {
      return new Response(JSON.stringify({ error: 'No SARVAM_API_KEYS configured.' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const key = keys[Math.min(keyIdx, keys.length - 1)];
    const statusRes = await fetch(`${DOC_AI_BASE}/job/${encodeURIComponent(jobId)}/status`, {
      headers: { 'api-subscription-key': key },
    });
    if (!statusRes.ok) {
      return new Response(
        JSON.stringify({ error: `Status check HTTP ${statusRes.status}` }),
        { status: 502, headers: { 'Content-Type': 'application/json' } }
      );
    }
    const statusJson = (await statusRes.json()) as { status?: string; usage?: Record<string, unknown> };
    if (statusJson.status === 'completed' || statusJson.status === 'partially_completed') {
      const dlMetaRes = await fetch(`${DOC_AI_BASE}/job/${encodeURIComponent(jobId)}/download-url`, {
        headers: { 'api-subscription-key': key },
      });
      if (dlMetaRes.ok) {
        const dlMeta = (await dlMetaRes.json()) as { url?: string; headers?: Record<string, string> };
        if (dlMeta.url) {
          const zipRes = await fetch(dlMeta.url, { headers: dlMeta.headers || {} });
          if (zipRes.ok) {
            const buf = new Uint8Array(await zipRes.arrayBuffer());
            return new Response(
              JSON.stringify({
                status: statusJson.status,
                usage: statusJson.usage || null,
                zipBase64: uint8ToBase64(buf),
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
        }
      }
    }
    return new Response(JSON.stringify(statusJson), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405 });
  }

  if (keys.length === 0) {
    return new Response(JSON.stringify({ error: 'No SARVAM_API_KEYS configured.' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const incoming = await req.formData();
  for (let i = 0; i < keys.length; i++) {
    try {
      const fd = new FormData();
      incoming.forEach((value, key) => {
        fd.append(key, value);
      });
      const res = await fetch(`${DOC_AI_BASE}/job/digitise`, {
        method: 'POST',
        headers: { 'api-subscription-key': keys[i] },
        body: fd,
      });
      if (res.ok) {
        const data = (await res.json()) as { job_id?: string };
        return new Response(JSON.stringify({ ...data, keyIdx: i }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (![401, 402, 403, 429].includes(res.status)) {
        const errTxt = await res.text();
        return new Response(JSON.stringify({ error: errTxt || `HTTP ${res.status}` }), {
          status: res.status,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    } catch {
      // try next key
    }
  }

  return new Response(JSON.stringify({ error: 'Sarvam Doc AI keys unavailable.' }), {
    status: 502,
    headers: { 'Content-Type': 'application/json' },
  });
}
