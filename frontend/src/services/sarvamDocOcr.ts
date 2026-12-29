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

const INDIC_ALIAS_TO_SKU: Array<{ keywords: string[]; pid: string }> = [
  { keywords: ['മട്ട അരി', 'അരി', 'चावल', 'अरिसी', 'அரிசி', 'బియ్యం', 'तांदूळ', 'চাল', 'matta', 'rice'], pid: 'PRD-001' },
  { keywords: ['വെളിച്ചെണ്ണ', 'നല്ലെണ്ണ', 'तेल', 'नारियल', 'தேங்காய்', 'కొబ్బరి', 'नारळ', 'নারকেল', 'coconut oil', 'kera'], pid: 'PRD-003' },
  { keywords: ['പാൽ', 'മിൽമ', 'दूध', 'பால்', 'పాలు', 'दुध', 'দুধ', 'milk', 'milma'], pid: 'PRD-027' },
  { keywords: ['നേന്ത്രപ്പഴം', 'വാഴപ്പഴം', 'പഴം', 'केला', 'வாழை', 'అరటి', 'केळी', 'কলা', 'nendran', 'banana'], pid: 'PRD-015' },
  { keywords: ['തക്കാളി', 'टमाटर', 'தக்காளி', 'టమోటా', 'टोमॅटो', 'টমেটো', 'tomato'], pid: 'PRD-018' },
  { keywords: ['പഞ്ചസാര', 'चीनी', 'சர்க்கரை', 'చక్కెర', 'साखर', 'চিনি', 'sugar'], pid: 'PRD-007' },
];

export interface NotebookGuideTemplate {
  heading: string;
  headerLine: string;
  rows: Array<{ item: string; qtyLabel: string; rate: number }>;
  tipText: string;
}

export const REGIONAL_NOTEBOOK_TEMPLATES: Record<LanguageCode, NotebookGuideTemplate> = {
  ml: {
    heading: 'മലയാളം കട ബുക്ക് മാതൃക (Malayalam Counter Book)',
    headerLine: '29-12-2026  |  മലബാർ ഫ്രഷ് മാർട്ട് — കൗണ്ടർ ബിൽ ബുക്ക്',
    rows: [
      { item: 'പാലക്കാട് മട്ട അരി (5 kg)', qtyLabel: '12 pkt', rate: 335 },
      { item: 'കേര വെളിച്ചെണ്ണ (1 L)', qtyLabel: '8 L', rate: 245 },
      { item: 'മിൽമ പാൽ (500 ml)', qtyLabel: '30 pkt', rate: 28 },
      { item: 'നേന്ത്രപ്പഴം (നാടൻ)', qtyLabel: '14 kg', rate: 68 },
    ],
    tipText: 'വരികൾ നേരെയായി എഴുതുക: സാധനത്തിന്റെ പേര് → എണ്ണം → ഒരു പീസിന്റെ വില (₹).',
  },
  en: {
    heading: 'English Counter Notebook Sample',
    headerLine: '29-12-2026  |  Malabar Fresh Mart — Counter Register',
    rows: [
      { item: 'Palakkad Matta Rice (5 kg)', qtyLabel: '12 pkt', rate: 335 },
      { item: 'Kera Cold-Pressed Coconut Oil (1 L)', qtyLabel: '8 L', rate: 245 },
      { item: 'Milma Rich Milk (500 ml)', qtyLabel: '30 pkt', rate: 28 },
      { item: 'Nendran Banana Kerala (1 kg)', qtyLabel: '14 kg', rate: 68 },
    ],
    tipText: 'Write one item per line left-to-right: Item Name -> Quantity -> Unit Price (₹).',
  },
  hi: {
    heading: 'हिन्दी दुकान रजिस्टर नमूना (Hindi Register)',
    headerLine: '29-12-2026  |  मलबार फ्रेश मार्ट — दैनिक बिक्री बुक',
    rows: [
      { item: 'पलक्कड़ मट्टा चावल (5 kg)', qtyLabel: '12 pkt', rate: 335 },
      { item: 'केरा नारियल तेल (1 L)', qtyLabel: '8 L', rate: 245 },
      { item: 'मिल्मा दूध (500 ml)', qtyLabel: '30 pkt', rate: 28 },
      { item: 'नेंद्रन केला (1 kg)', qtyLabel: '14 kg', rate: 68 },
    ],
    tipText: 'हर लाइन में क्रम रखें: सामान का नाम → मात्रा → 1 पीस/किलो का दाम (₹)।',
  },
  ta: {
    heading: 'தமிழ் கடை குறிப்பேடு மாதிரி (Tamil Notebook)',
    headerLine: '29-12-2026  |  மலபார் ஃபிரெஷ் மார்ட் — விற்பனை புத்தகம்',
    rows: [
      { item: 'மட்ட அரிசி (5 kg)', qtyLabel: '12 pkt', rate: 335 },
      { item: 'கேரா தேங்காய் எண்ணெய் (1 L)', qtyLabel: '8 L', rate: 245 },
      { item: 'மில்மா பால் (500 ml)', qtyLabel: '30 pkt', rate: 28 },
      { item: 'நேந்திரன் வாழைப்பழம் (1 kg)', qtyLabel: '14 kg', rate: 68 },
    ],
    tipText: 'ஒவ்வொரு வரியிலும் எழுதவும்: பொருள் பெயர் → அளவு → விலை (₹).',
  },
  te: {
    heading: 'తెలుగు దుకాణపు పుస్తకం నమూనా (Telugu Book)',
    headerLine: '29-12-2026  |  మలబార్ ఫ్రెష్ మార్ట్ — కౌంటర్ బుక్',
    rows: [
      { item: 'మట్ట బియ్యం (5 kg)', qtyLabel: '12 pkt', rate: 335 },
      { item: 'కేరా కొబ్బరి నూనె (1 L)', qtyLabel: '8 L', rate: 245 },
      { item: 'మిల్మా పాలు (500 ml)', qtyLabel: '30 pkt', rate: 28 },
      { item: 'నేంద్రన్ అరటిపండు (1 kg)', qtyLabel: '14 kg', rate: 68 },
    ],
    tipText: 'ప్రతి వరుసలో రాయండి: వస్తువు పేరు → పరిమాణం → యూనిట్ ధర (₹).',
  },
  mr: {
    heading: 'मराठी दुकान नोंदवही नमुना (Marathi Register)',
    headerLine: '29-12-2026  |  मलबार फ्रेश मार्ट — विक्री नोंदवही',
    rows: [
      { item: 'मट्टा तांदूळ (5 kg)', qtyLabel: '12 pkt', rate: 335 },
      { item: 'केरा खोबरेल तेल (1 L)', qtyLabel: '8 L', rate: 245 },
      { item: 'मिल्मा दूध (500 ml)', qtyLabel: '30 pkt', rate: 28 },
      { item: 'नेंद्रन केळी (1 kg)', qtyLabel: '14 kg', rate: 68 },
    ],
    tipText: 'प्रत्येक ओळीत क्रम ठेवा: वस्तूचे नाव → नग/वजन → एका नगाची किंमत (₹).',
  },
  bn: {
    heading: 'বাংলা দোকানের খাতার নমুনা (Bengali Register)',
    headerLine: '29-12-2026  |  মালাবার ফ্রেশ মার্ট — বিক্রয় খাতা',
    rows: [
      { item: 'মট্টা চাল (5 kg)', qtyLabel: '12 pkt', rate: 335 },
      { item: 'কেরা নারকেল তেল (1 L)', qtyLabel: '8 L', rate: 245 },
      { item: 'মিলমা দুধ (500 ml)', qtyLabel: '30 pkt', rate: 28 },
      { item: 'নেন্দ্রান কলা (1 kg)', qtyLabel: '14 kg', rate: 68 },
    ],
    tipText: 'প্রতিটি লাইনে লিখুন: পণ্যের নাম → পরিমাণ → প্রতি ইউনিট দাম (₹)।',
  },
};

function matchProductByName(name: string, catalog: InventoryProductItem[]): InventoryProductItem | undefined {
  const lower = name.toLowerCase();
  for (const alias of INDIC_ALIAS_TO_SKU) {
    if (alias.keywords.some((kw) => lower.includes(kw))) {
      const found = catalog.find((c) => c.product_id === alias.pid);
      if (found) return found;
    }
  }
  const clean = lower.replace(/[^a-z0-9\s]/g, ' ');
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
      const textCell = cells.find((c) => /[a-zA-Z\u0900-\u0DFF]/.test(c) && !/^\d{4}-\d{2}-\d{2}$/.test(c));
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

  // 2) Line-by-line fallback supporting Indic scripts, tabs/pipes/commas, and optional numbering
  if (rows.length === 0) {
    const plain = rawText.replace(/<[^>]+>/g, '\n');
    const lines = plain
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    for (const rawLine of lines) {
      const line = rawLine.replace(/^\d+[.)]\s*/, '').replace(/[|,]+/g, ' ');
      const m = line.match(/^([A-Za-z0-9\u0900-\u0DFF\s().-]{2,}?)\s+(\d+(?:\.\d+)?)\s*(?:pcs|pkt|packet|kg|g|l|litre|ml|box|units?)?\s*[x*@×-]?\s*(?:₹|Rs\.?|INR)?\s*(\d+(?:\.\d+)?)/i);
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

export function parseCustomNotebookLines(
  rawText: string,
  languageCode: LanguageCode,
  contentType: DocumentContentType,
  catalog: InventoryProductItem[]
): DocumentOcrResult {
  const parsed = parseRowsFromHtmlOrText(rawText, catalog);
  return {
    mode: 'demonstration_mode',
    languageCode,
    contentType,
    rawExtractedText: rawText,
    rows:
      parsed.length > 0
        ? parsed
        : [
            {
              id: `custom_ocr_${Date.now()}`,
              date: new Date().toISOString().slice(0, 10),
              product_name: rawText.trim().slice(0, 40) || 'Item',
              qty: 1,
              unit_price_inr: 100,
              confidence: 'review_needed',
            },
          ],
    notice:
      parsed.length > 0
        ? `Parsed ${parsed.length} row(s) from your pasted/typed register format into the editable review table.`
        : 'Could not auto-detect Quantity + Price on each line — review and edit values in the table below before importing.',
  };
}

export function buildDemoSampleOcrResult(
  languageCode: LanguageCode,
  contentType: DocumentContentType,
  catalog: InventoryProductItem[],
  reasonNotice?: string
): DocumentOcrResult {
  const todayIso = new Date().toISOString().slice(0, 10);
  const tpl = REGIONAL_NOTEBOOK_TEMPLATES[languageCode] || REGIONAL_NOTEBOOK_TEMPLATES.en;
  const pidList = ['PRD-001', 'PRD-003', 'PRD-027', 'PRD-015'];

  const rows: OcrExtractedRow[] = tpl.rows.map((s, idx) => {
    const qtyNum = Math.max(1, parseInt(s.qtyLabel, 10) || 1);
    const pid = pidList[idx];
    const matched = catalog.find((c) => c.product_id === pid) || matchProductByName(s.item, catalog);
    return {
      id: `demo_ocr_${idx + 1}_${Date.now()}`,
      date: todayIso,
      product_name: s.item,
      matched_product_id: matched?.product_id,
      qty: qtyNum,
      unit_price_inr: s.rate,
      confidence: matched ? 'high' : 'review_needed',
    };
  });

  const rawText = [
    `[OCR DEMONSTRATION SAMPLE — ${contentType.toUpperCase()} / ${SARVAM_LANG_MAP[languageCode]}]`,
    tpl.headerLine,
    ...tpl.rows.map((r, i) => `${i + 1}. ${r.item}   ${r.qtyLabel}   ₹${r.rate}`),
  ].join('\n');

  return {
    mode: 'demonstration_mode',
    languageCode,
    contentType,
    rawExtractedText: rawText,
    rows,
    notice:
      reasonNotice ||
      `OCR Demonstration Mode loaded ${tpl.heading} lines. Edit any quantity, price, or SKU match before confirming import.`,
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
