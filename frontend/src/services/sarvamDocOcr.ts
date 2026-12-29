import type { InventoryProductItem, LanguageCode } from '@contracts/types';
import { getSarvamKeys, SARVAM_LANG_MAP } from './sarvam';

export type DocumentContentType = 'handwritten' | 'printed';

export interface OcrExtractedRow {
  id: string;
  date: string;
  product_name: string;
  matched_product_id?: string;
  qty: number;
  unit_price_inr: number;
  confidence: 'high' | 'review_needed';
}

export interface DocumentOcrResult {
  mode: 'sarvam_live' | 'demonstration_mode';
  languageCode: LanguageCode;
  contentType: DocumentContentType;
  jobId?: string;
  rawExtractedText: string;
  rows: OcrExtractedRow[];
  notice: string;
}

const DOC_AI_BASE = 'https://api.sarvam.ai/doc-ai/v1';

export const OCR_LANGUAGE_OPTIONS: Array<{ code: LanguageCode; label: string; nativeLabel: string }> = [
  { code: 'ml', label: 'Malayalam', nativeLabel: 'മലയാളം' },
  { code: 'en', label: 'English', nativeLabel: 'English' },
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी' },
  { code: 'ta', label: 'Tamil', nativeLabel: 'தமிழ்' },
  { code: 'te', label: 'Telugu', nativeLabel: 'తెలుగు' },
  { code: 'mr', label: 'Marathi', nativeLabel: 'मराठी' },
  { code: 'bn', label: 'Bengali', nativeLabel: 'বাংলা' },
];

function matchProductByName(name: string, catalog: InventoryProductItem[]): InventoryProductItem | undefined {
  const clean = name.toLowerCase().replace(/[^a-z0-9\s]/g, ' ');
  const tokens = clean.split(/\s+/).filter((t) => t.length >= 3);
  if (tokens.length === 0) return undefined;
  let best: { item: InventoryProductItem; score: number } | null = null;
  for (const item of catalog) {
    const nLower = item.name.toLowerCase();
    const hits = tokens.filter((tok) => nLower.includes(tok)).length;
    if (hits > 0 && (!best || hits > best.score)) {
      best = { item, score: hits };
    }
  }
  return best?.item;
}

/**
 * Lightweight browser ZIP reader using Central Directory (PK\x01\x02) + Web DecompressionStream
 * so Sarvam Doc AI `output.zip` can be parsed without adding external zip dependencies.
 */
async function extractTextFromSarvamZip(zipBytes: Uint8Array): Promise<string> {
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  let eocdOffset = -1;
  for (let i = zipBytes.length - 22; i >= Math.max(0, zipBytes.length - 65558); i--) {
    if (
      zipBytes[i] === 0x50 &&
      zipBytes[i + 1] === 0x4b &&
      zipBytes[i + 2] === 0x05 &&
      zipBytes[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return '';

  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const decoder = new TextDecoder('utf-8');
  let cursor = cdOffset;
  const collected: string[] = [];

  for (let e = 0; e < totalEntries && cursor + 46 <= zipBytes.length; e++) {
    if (view.getUint32(cursor, true) !== 0x02014b50) break;
    const method = view.getUint16(cursor + 10, true);
    const compSize = view.getUint32(cursor + 20, true);
    const fnameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHdrOffset = view.getUint32(cursor + 42, true);
    const filename = decoder.decode(zipBytes.subarray(cursor + 46, cursor + 46 + fnameLen));
    cursor += 46 + fnameLen + extraLen + commentLen;

    if (!/\.(html?|md|txt|json)$/i.test(filename)) continue;
    if (localHdrOffset + 30 > zipBytes.length) continue;

    const lhNameLen = view.getUint16(localHdrOffset + 26, true);
    const lhExtraLen = view.getUint16(localHdrOffset + 28, true);
    const dataStart = localHdrOffset + 30 + lhNameLen + lhExtraLen;
    const payload = zipBytes.subarray(dataStart, dataStart + compSize);

    let outBytes: Uint8Array | null = null;
    if (method === 0) {
      outBytes = payload;
    } else if (method === 8 && typeof DecompressionStream !== 'undefined') {
      try {
        const ds = new DecompressionStream('deflate-raw');
        const copy = new Uint8Array(payload);
        const stream = new Blob([copy.buffer]).stream().pipeThrough(ds);
        const buf = await new Response(stream).arrayBuffer();
        outBytes = new Uint8Array(buf);
      } catch {
        outBytes = null;
      }
    }
    if (outBytes) {
      collected.push(decoder.decode(outBytes));
    }
  }
  return collected.join('\n');
}

function parseRowsFromHtmlOrText(rawText: string, catalog: InventoryProductItem[]): OcrExtractedRow[] {
  const todayIso = new Date().toISOString().slice(0, 10);
  const rows: OcrExtractedRow[] = [];

  // 1) Parse HTML tables if present
  if (typeof DOMParser !== 'undefined' && rawText.includes('<tr')) {
    const doc = new DOMParser().parseFromString(rawText, 'text/html');
    const trList = Array.from(doc.querySelectorAll('tr'));
    for (const tr of trList) {
      const cells = Array.from(tr.querySelectorAll('td,th'))
        .map((c) => (c.textContent || '').trim())
        .filter(Boolean);
      if (cells.length < 2) continue;
      // Skip obvious header row
      if (cells.some((c) => /^(item|product|particular|qty|quantity|amount|price|rate)$/i.test(c))) {
        continue;
      }
      const nums = cells
        .map((c) => Number(c.replace(/[^0-9.]/g, '')))
        .filter((n) => !Number.isNaN(n) && n > 0);
      const textCell = cells.find((c) => /[a-zA-Z\u0D00-\u0D7F\u0900-\u097F]/.test(c) && !/^\d{4}-\d{2}-\d{2}$/.test(c));
      if (!textCell || nums.length === 0) continue;
      const dateCell = cells.find((c) => /\d{4}-\d{2}-\d{2}|\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}/.test(c));
      const qty = nums.length >= 2 ? Math.max(1, Math.round(nums[0])) : 1;
      const price = Math.max(1, Math.round(nums.length >= 2 ? nums[1] : nums[0]));
      const matched = matchProductByName(textCell, catalog);
      rows.push({
        id: `row_${rows.length + 1}_${Date.now()}`,
        date: dateCell ? todayIso : todayIso,
        product_name: textCell,
        matched_product_id: matched?.product_id,
        qty,
        unit_price_inr: price,
        confidence: matched ? 'high' : 'review_needed',
      });
    }
  }

  // 2) Line-by-line fallback from plain extracted text
  if (rows.length === 0) {
    const plain = rawText.replace(/<[^>]+>/g, '\n');
    const lines = plain
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    for (const line of lines) {
      const m = line.match(/^([A-Za-z0-9\u0D00-\u0D7F\u0900-\u097F\s().-]{3,}?)\s+(\d+(?:\.\d+)?)\s*(?:pcs|pkt|packet|kg|l|litre|units?)?\s*[x*@]?\s*(?:₹|Rs\.?)?\s*(\d+(?:\.\d+)?)/i);
      if (m) {
        const name = m[1].trim();
        const qty = Math.max(1, Math.round(Number(m[2])));
        const price = Math.max(1, Math.round(Number(m[3])));
        const matched = matchProductByName(name, catalog);
        rows.push({
          id: `row_${rows.length + 1}_${Date.now()}`,
          date: todayIso,
          product_name: name,
          matched_product_id: matched?.product_id,
          qty,
          unit_price_inr: price,
          confidence: matched ? 'high' : 'review_needed',
        });
      }
    }
  }

  return rows;
}

export function buildDemoSampleOcrResult(
  languageCode: LanguageCode,
  contentType: DocumentContentType,
  catalog: InventoryProductItem[],
  reasonNotice?: string
): DocumentOcrResult {
  const todayIso = new Date().toISOString().slice(0, 10);
  const sampleItems = [
    { name: 'Palakkad Matta Rice (5 kg)', qty: 12, price: 335, pid: 'PRD-001', conf: 'high' as const },
    { name: 'Kera Cold-Pressed Coconut Oil (1 L)', qty: 8, price: 245, pid: 'PRD-003', conf: 'high' as const },
    { name: 'Milma Rich Milk (500 ml)', qty: 30, price: 28, pid: 'PRD-027', conf: 'high' as const },
    { name: 'Nendran Banana Kerala (1 kg - loose register)', qty: 14, price: 68, pid: 'PRD-015', conf: 'review_needed' as const },
  ];

  const rows: OcrExtractedRow[] = sampleItems.map((s, idx) => {
    const matched = catalog.find((c) => c.product_id === s.pid) || matchProductByName(s.name, catalog);
    return {
      id: `demo_ocr_${idx + 1}_${Date.now()}`,
      date: todayIso,
      product_name: s.name,
      matched_product_id: matched?.product_id,
      qty: s.qty,
      unit_price_inr: s.price,
      confidence: s.conf,
    };
  });

  const rawText = [
    `[OCR DEMONSTRATION SAMPLE — ${contentType.toUpperCase()} / ${SARVAM_LANG_MAP[languageCode]}]`,
    `Date: ${todayIso} | Malabar Fresh Mart Manual Counter Book`,
    '1. Palakkad Matta Rice (5 kg)   12 pkt   ₹335',
    '2. Kera Coconut Oil (1 L)       8 L      ₹245',
    '3. Milma Rich Milk (500 ml)     30 pkt   ₹28',
    '4. Nendran Banana Ripe          14 kg    ₹68',
  ].join('\n');

  return {
    mode: 'demonstration_mode',
    languageCode,
    contentType,
    rawExtractedText: rawText,
    rows,
    notice:
      reasonNotice ||
      'OCR Demonstration Mode loaded sample handwritten shop register lines. Edit any quantity, price, or SKU match before confirming import.',
  };
}

function base64ToUint8(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/**
 * Runs Sarvam Document Intelligence (`https://api.sarvam.ai/doc-ai/v1/job/digitise`)
 * using either local client Sarvam keys OR Vercel server-side `/api/doc-ocr` proxy in production.
 * If OCR cannot extract live lines, returns a transparently labelled demonstration review fallback.
 */
export async function extractPaperDocumentWithSarvam(input: {
  file: File;
  languageCode: LanguageCode;
  contentType: DocumentContentType;
  catalog: InventoryProductItem[];
}): Promise<DocumentOcrResult> {
  const { file, languageCode, contentType, catalog } = input;
  const sarvamLang = SARVAM_LANG_MAP[languageCode] || 'en-IN';
  const keys = getSarvamKeys();

  // Path A: Direct client Sarvam keys (local .env.local or browser Settings)
  if (keys.length > 0) {
    for (let i = 0; i < keys.length; i++) {
      const apiKey = keys[i];
      try {
        const fd = new FormData();
        fd.append('file', file, file.name);
        fd.append('language', sarvamLang);
        fd.append('output_format', 'html');
        fd.append('content_type', contentType);
        fd.append('auto_orient', 'true');

        const startRes = await fetch(`${DOC_AI_BASE}/job/digitise`, {
          method: 'POST',
          headers: { 'api-subscription-key': apiKey },
          body: fd,
        });

        if (!startRes.ok) {
          if ([401, 402, 403, 429].includes(startRes.status) && i < keys.length - 1) continue;
          break;
        }

        const startJson = (await startRes.json()) as { job_id?: string };
        const jobId = startJson.job_id;
        if (!jobId) break;

        // Poll up to ~45 seconds
        const deadline = Date.now() + 45_000;
        let finalStatus = 'running';
        while (Date.now() < deadline) {
          const stRes = await fetch(`${DOC_AI_BASE}/job/${encodeURIComponent(jobId)}/status`, {
            headers: { 'api-subscription-key': apiKey },
          });
          if (!stRes.ok) break;
          const stJson = (await stRes.json()) as { status?: string };
          finalStatus = stJson.status || 'running';
          if (finalStatus === 'completed' || finalStatus === 'partially_completed') {
            const dlRes = await fetch(`${DOC_AI_BASE}/job/${encodeURIComponent(jobId)}/download-url`, {
              headers: { 'api-subscription-key': apiKey },
            });
            if (dlRes.ok) {
              const dlJson = (await dlRes.json()) as { url?: string; headers?: Record<string, string> };
              if (dlJson.url) {
                const zipRes = await fetch(dlJson.url, { headers: dlJson.headers || {} });
                if (zipRes.ok) {
                  const zipBytes = new Uint8Array(await zipRes.arrayBuffer());
                  const rawText = await extractTextFromSarvamZip(zipBytes);
                  const parsedRows = parseRowsFromHtmlOrText(rawText, catalog);
                  return {
                    mode: 'sarvam_live',
                    languageCode,
                    contentType,
                    jobId,
                    rawExtractedText: rawText || `Job ${jobId} completed (${finalStatus}), no tabular text detected.`,
                    rows:
                      parsedRows.length > 0
                        ? parsedRows
                        : [
                            {
                              id: `ocr_manual_${Date.now()}`,
                              date: new Date().toISOString().slice(0, 10),
                              product_name: file.name.replace(/\.[^.]+$/, ''),
                              qty: 1,
                              unit_price_inr: 100,
                              confidence: 'review_needed',
                            },
                          ],
                    notice: `Sarvam Document Intelligence extracted "${file.name}" (${finalStatus}). Review and edit before confirming import.`,
                  };
                }
              }
            }
            break;
          }
          if (finalStatus === 'failed' || finalStatus === 'rejected' || finalStatus === 'cancelled') {
            break;
          }
          await new Promise((r) => setTimeout(r, 1500));
        }
      } catch {
        // try next key or fallback
      }
    }
  }

  // Path B: Production Vercel server-side `/api/doc-ocr` proxy
  if (import.meta.env.PROD) {
    try {
      const fd = new FormData();
      fd.append('file', file, file.name);
      fd.append('language', sarvamLang);
      fd.append('output_format', 'html');
      fd.append('content_type', contentType);
      fd.append('auto_orient', 'true');

      const startRes = await fetch('/api/doc-ocr', { method: 'POST', body: fd });
      if (startRes.ok) {
        const { job_id: jobId, keyIdx } = (await startRes.json()) as { job_id?: string; keyIdx?: number };
        if (jobId) {
          const deadline = Date.now() + 45_000;
          while (Date.now() < deadline) {
            const stRes = await fetch(
              `/api/doc-ocr?jobId=${encodeURIComponent(jobId)}&keyIdx=${Number(keyIdx || 0)}`
            );
            if (!stRes.ok) break;
            const stJson = (await stRes.json()) as { status?: string; zipBase64?: string };
            if (stJson.zipBase64) {
              const rawText = await extractTextFromSarvamZip(base64ToUint8(stJson.zipBase64));
              const parsedRows = parseRowsFromHtmlOrText(rawText, catalog);
              return {
                mode: 'sarvam_live',
                languageCode,
                contentType,
                jobId,
                rawExtractedText: rawText || `Job ${jobId} completed via server proxy.`,
                rows:
                  parsedRows.length > 0
                    ? parsedRows
                    : [
                        {
                          id: `ocr_manual_${Date.now()}`,
                          date: new Date().toISOString().slice(0, 10),
                          product_name: file.name.replace(/\.[^.]+$/, ''),
                          qty: 1,
                          unit_price_inr: 100,
                          confidence: 'review_needed',
                        },
                      ],
                notice: `Sarvam Document Intelligence extracted "${file.name}" via server proxy. Verify rows before importing.`,
              };
            }
            if (stJson.status === 'failed' || stJson.status === 'rejected' || stJson.status === 'cancelled') {
              break;
            }
            await new Promise((r) => setTimeout(r, 1500));
          }
        }
      }
    } catch {
      // fall through to explicit Demonstration Mode
    }
  }

  // Honest explicit Demonstration fallback (never claims live OCR succeeded when it did not)
  return buildDemoSampleOcrResult(
    languageCode,
    contentType,
    catalog,
    `Live Sarvam OCR did not return structured lines for "${file.name}" (either no key/proxy active, unsupported format, or network block). Switched cleanly to OCR Demonstration Mode so you can test manual review & edit before importing.`
  );
}
