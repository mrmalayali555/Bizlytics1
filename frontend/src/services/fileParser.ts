import type {
  CanonicalBusinessField,
  CleaningOptions,
  NormalizedTransactionRow,
  ParsedFileResult,
  StoredDataset,
  SupportedUploadFormat,
} from '@/types/bi';
import {
  buildDatasetIntelligence,
  getWeekdayFromIso,
  parseIsoDate,
  parseNumericValue,
  profileColumns,
} from './datasetIntelligence';

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB

export const SUPPORTED_EXTENSIONS = [
  'csv',
  'tsv',
  'xlsx',
  'xls',
  'json',
  'jsonl',
  'xml',
  'txt',
  'pdf',
  'parquet',
] as const;

export const CANONICAL_FIELDS: Array<{
  field: CanonicalBusinessField;
  label: string;
  description: string;
  required?: boolean;
}> = [
  { field: 'date', label: 'Date / Time', description: 'Sale or transaction date', required: false },
  { field: 'order_id', label: 'Order / Bill ID', description: 'Receipt or invoice identifier' },
  { field: 'product_id', label: 'Product ID / SKU', description: 'Unique product code' },
  { field: 'product', label: 'Product Name', description: 'Item name / description' },
  { field: 'category', label: 'Category / Dept', description: 'Product category or department' },
  { field: 'quantity', label: 'Quantity', description: 'Units sold' },
  { field: 'revenue', label: 'Revenue / Sales Total', description: 'Line total or net sales' },
  { field: 'unit_price', label: 'Unit Selling Price', description: 'Selling price per unit' },
  { field: 'cost', label: 'Total Cost (COGS)', description: 'Total cost for the line' },
  { field: 'unit_cost', label: 'Unit Purchase Cost', description: 'Cost price per unit' },
  { field: 'profit', label: 'Profit / Margin', description: 'Gross profit amount' },
  { field: 'discount', label: 'Discount', description: 'Discount amount deducted' },
  { field: 'returns', label: 'Returns', description: 'Returned quantity' },
  { field: 'stock', label: 'Current Stock', description: 'On-hand inventory' },
  { field: 'supplier', label: 'Supplier', description: 'Vendor / supplier name' },
  { field: 'lead_time_days', label: 'Lead Time (Days)', description: 'Supplier delivery days' },
  { field: 'expiry_date', label: 'Expiry Date', description: 'Batch expiry date' },
  { field: 'customer_id', label: 'Customer ID', description: 'Customer / loyalty identifier' },
];

const FIELD_CANDIDATES: Record<CanonicalBusinessField, string[]> = {
  date: ['sale_datetime_ist', 'sale_datetime', 'transaction_date', 'order_date', 'sale_date', 'invoice_date', 'date', 'datetime', 'timestamp', 'day'],
  order_id: ['bill_id', 'order_id', 'invoice_id', 'invoice_no', 'receipt_id', 'txn_id', 'transaction_id', 'bill', 'order', 'invoice', 'receipt'],
  product_id: ['product_id', 'item_id', 'sku', 'barcode_sku', 'barcode', 'product_code', 'item_code', 'ean', 'upc'],
  product: ['product_name', 'item_name', 'product', 'item', 'title', 'sku_name', 'description', 'name'],
  category: ['category', 'department', 'dept', 'product_category', 'group', 'type', 'class'],
  quantity: ['quantity', 'qty', 'units_sold', 'sold_qty', 'units', 'count', 'volume'],
  revenue: ['net_sales_inr', 'net_sales', 'total_revenue', 'revenue', 'sales_amount', 'line_total', 'total_sales', 'total_amount', 'amount', 'sales', 'total'],
  unit_price: ['unit_selling_price_inr', 'unit_selling_price', 'selling_price_inr', 'selling_price', 'unit_price', 'price', 'mrp', 'rate'],
  cost: ['total_cost', 'cogs_inr', 'cogs', 'cost_of_goods'],
  unit_cost: ['purchase_cost_inr', 'purchase_cost', 'unit_cost', 'cost_price', 'buy_price', 'cost'],
  profit: ['gross_profit_inr', 'gross_profit', 'net_profit', 'profit_inr', 'profit', 'margin_amount'],
  discount: ['discount_inr', 'discount_amount', 'discount', 'disc'],
  returns: ['return_qty', 'return_quantity', 'returns', 'returned_qty'],
  stock: ['current_stock', 'stock_qty', 'on_hand', 'inventory', 'stock', 'available_stock'],
  supplier: ['supplier_name', 'supplier', 'vendor_name', 'vendor', 'distributor'],
  lead_time_days: ['lead_time_days', 'lead_time', 'delivery_days'],
  expiry_date: ['expiry_date', 'exp_date', 'best_before', 'expiry'],
  customer_id: ['customer_id', 'loyalty_id', 'buyer_id', 'cust_id', 'customer_name', 'customer', 'client'],
};

function normalizeHeaderToken(text: string): string {
  return String(text).trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

export function detectFileFormat(filename: string): SupportedUploadFormat | null {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  if ((SUPPORTED_EXTENSIONS as readonly string[]).includes(ext)) {
    return ext as SupportedUploadFormat;
  }
  return null;
}

export function suggestFieldMapping(headers: string[]): Partial<Record<CanonicalBusinessField, string>> {
  const normMap = new Map(headers.map((h) => [h, normalizeHeaderToken(h)]));
  const used = new Set<string>();
  const mapping: Partial<Record<CanonicalBusinessField, string>> = {};

  // Pass 1: exact normalized match
  for (const field of Object.keys(FIELD_CANDIDATES) as CanonicalBusinessField[]) {
    for (const cand of FIELD_CANDIDATES[field]) {
      for (const h of headers) {
        if (used.has(h)) continue;
        if (normMap.get(h) === cand) {
          mapping[field] = h;
          used.add(h);
          break;
        }
      }
      if (mapping[field]) break;
    }
  }

  // Pass 2: scored substring match
  for (const field of Object.keys(FIELD_CANDIDATES) as CanonicalBusinessField[]) {
    if (mapping[field]) continue;
    let best: { header: string; score: number } | null = null;
    for (const h of headers) {
      if (used.has(h)) continue;
      const nh = normMap.get(h) || '';
      if (!nh) continue;
      FIELD_CANDIDATES[field].forEach((cand, idx) => {
        if (cand.length >= 3 && (nh.includes(cand) || (nh.length >= 3 && cand.includes(nh)))) {
          const score = cand.length * 10 - idx;
          if (!best || score > best.score) best = { header: h, score };
        }
      });
    }
    if (best) {
      mapping[field] = (best as { header: string; score: number }).header;
      used.add(mapping[field]!);
    }
  }

  return mapping;
}

// ---------------------------------------------------------------------------
// RFC-4180 Delimited Parser (CSV / TSV / Pipe / Semicolon TXT)
// ---------------------------------------------------------------------------

export function parseDelimitedText(
  rawText: string,
  forcedDelimiter?: string
): { headers: string[]; rows: Array<Record<string, string | number | boolean | null>>; warnings: string[] } {
  const text = rawText.replace(/^\uFEFF/, '');
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error('File contains no readable text or rows.');
  }

  // Sniff delimiter on first few non-empty lines if not forced
  let delimiter = forcedDelimiter || ',';
  if (!forcedDelimiter) {
    const sampleLines = trimmed.split(/\r?\n/).slice(0, 5);
    const candidates = [',', '\t', ';', '|'];
    let bestScore = -1;
    for (const d of candidates) {
      const counts = sampleLines.map((l) => l.split(d).length - 1);
      const minC = Math.min(...counts);
      const avgC = counts.reduce((s, c) => s + c, 0) / counts.length;
      const score = minC >= 1 ? avgC * 2 + minC : avgC * 0.5;
      if (score > bestScore && avgC > 0) {
        bestScore = score;
        delimiter = d;
      }
    }
  }

  const matrix: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c !== '')) matrix.push(row);
      row = [];
      cell = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      if (row.some((c) => c !== '')) matrix.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c !== '')) matrix.push(row);

  if (matrix.length < 2) {
    throw new Error('File must contain a header row and at least one data row.');
  }

  const rawHeaders = matrix[0];
  const headers = rawHeaders.map((h, idx) => h || `column_${idx + 1}`);
  const warnings: string[] = [];
  if (inQuotes) warnings.push('Detected an unclosed double quote near the end of the file.');

  // Deduplicate identical headers
  const seenHeaders = new Map<string, number>();
  const uniqueHeaders = headers.map((h) => {
    const count = seenHeaders.get(h) || 0;
    seenHeaders.set(h, count + 1);
    return count === 0 ? h : `${h}_${count + 1}`;
  });

  const rows: Array<Record<string, string | number | boolean | null>> = matrix.slice(1).map((vals) => {
    const obj: Record<string, string | number | boolean | null> = {};
    uniqueHeaders.forEach((h, idx) => {
      const v = vals[idx];
      obj[h] = v === undefined || v === '' ? null : v;
    });
    return obj;
  });

  return { headers: uniqueHeaders, rows, warnings };
}

// ---------------------------------------------------------------------------
// JSON & JSONL Parser
// ---------------------------------------------------------------------------

function flattenObject(obj: Record<string, unknown>, prefix = ''): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v === null || v === undefined) {
      out[key] = null;
    } else if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      out[key] = v;
    } else if (Array.isArray(v)) {
      out[key] = v.every((x) => typeof x !== 'object' || x === null) ? v.join(', ') : JSON.stringify(v);
    } else if (typeof v === 'object') {
      Object.assign(out, flattenObject(v as Record<string, unknown>, key));
    }
  }
  return out;
}

export function parseJsonText(
  rawText: string,
  isJsonl = false
): { headers: string[]; rows: Array<Record<string, string | number | boolean | null>>; warnings: string[] } {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) throw new Error('JSON file is empty.');

  const warnings: string[] = [];
  let records: unknown[] = [];

  if (isJsonl) {
    const lines = trimmed.split(/\r?\n/).filter((l) => l.trim());
    lines.forEach((line, idx) => {
      try {
        records.push(JSON.parse(line));
      } catch {
        warnings.push(`Skipped unparseable JSONL line ${idx + 1}.`);
      }
    });
  } else {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      throw new Error(`Invalid JSON syntax: ${err instanceof Error ? err.message : 'parse error'}`);
    }

    if (Array.isArray(parsed)) {
      records = parsed;
    } else if (parsed && typeof parsed === 'object') {
      // Find first array property holding objects (e.g. { data: [...] }, { sales: [...] }, { records: [...] })
      const obj = parsed as Record<string, unknown>;
      const arrayEntry = Object.entries(obj).find(
        ([, v]) => Array.isArray(v) && v.length > 0 && typeof v[0] === 'object'
      );
      if (arrayEntry) {
        records = arrayEntry[1] as unknown[];
        warnings.push(`Extracted ${records.length} records from nested property "${arrayEntry[0]}".`);
      } else {
        records = [obj];
        warnings.push('JSON contained a single object; imported as 1 row.');
      }
    } else {
      throw new Error('JSON must be an array of objects or an object containing a records array.');
    }
  }

  const flatRows = records
    .filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === 'object' && !Array.isArray(r))
    .map((r) => flattenObject(r));

  if (flatRows.length === 0) {
    throw new Error('No tabular object records found in JSON file.');
  }

  const headerSet = new Set<string>();
  flatRows.forEach((r) => Object.keys(r).forEach((k) => headerSet.add(k)));
  const headers = Array.from(headerSet);
  const rows = flatRows.map((r) => {
    const out: Record<string, string | number | boolean | null> = {};
    headers.forEach((h) => {
      out[h] = h in r ? r[h] : null;
    });
    return out;
  });

  return { headers, rows, warnings };
}

// ---------------------------------------------------------------------------
// XML Parser (pure DOM / browser-safe, plus Node xmldom fallback error handling)
// ---------------------------------------------------------------------------

export function parseXmlText(
  rawText: string
): { headers: string[]; rows: Array<Record<string, string | number | boolean | null>>; warnings: string[] } {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) throw new Error('XML file is empty.');

  if (typeof DOMParser === 'undefined') {
    // Lightweight fallback parser for Node test environments without DOMParser
    return parseXmlFallback(trimmed);
  }

  const doc = new DOMParser().parseFromString(trimmed, 'application/xml');
  const parseError = doc.querySelector('parsererror');
  if (parseError) {
    throw new Error(`Invalid XML syntax: ${(parseError.textContent || 'malformed XML').slice(0, 160)}`);
  }

  const root = doc.documentElement;
  // Find repeating element tag representing rows (search depth 1..3)
  const tagGroups = new Map<string, Element[]>();
  const collect = (el: Element, depth: number) => {
    if (depth > 3) return;
    Array.from(el.children).forEach((child) => {
      const list = tagGroups.get(child.tagName) || [];
      list.push(child);
      tagGroups.set(child.tagName, list);
      if (child.children.length > 0) collect(child, depth + 1);
    });
  };
  collect(root, 1);

  let recordElements: Element[] = [];
  let bestScore = -1;
  for (const [, elems] of tagGroups.entries()) {
    const hasFields = elems.some((e) => e.children.length > 0 || e.attributes.length > 0);
    if (!hasFields) continue;
    const score = elems.length * (elems[0].children.length + elems[0].attributes.length + 1);
    if (score > bestScore) {
      bestScore = score;
      recordElements = elems;
    }
  }

  if (recordElements.length === 0) {
    throw new Error('Could not find repeating record elements in XML file.');
  }

  const headerSet = new Set<string>();
  const rows: Array<Record<string, string | number | boolean | null>> = recordElements.map((el) => {
    const row: Record<string, string | number | boolean | null> = {};
    Array.from(el.attributes).forEach((attr) => {
      headerSet.add(attr.name);
      row[attr.name] = attr.value;
    });
    Array.from(el.children).forEach((child) => {
      const key = child.tagName;
      headerSet.add(key);
      row[key] = child.textContent?.trim() || null;
    });
    return row;
  });

  const headers = Array.from(headerSet);
  if (headers.length === 0) throw new Error('XML records contained no extractable fields.');

  return {
    headers,
    rows: rows.map((r) => {
      const out: Record<string, string | number | boolean | null> = {};
      headers.forEach((h) => {
        out[h] = h in r ? r[h] : null;
      });
      return out;
    }),
    warnings: [],
  };
}

function parseXmlFallback(
  xml: string
): { headers: string[]; rows: Array<Record<string, string | number | boolean | null>>; warnings: string[] } {
  const rowMatches = xml.match(/<(row|record|item|sale|order|entry|transaction)\b[^>]*>[\s\S]*?<\/\1>/gi);
  if (!rowMatches || rowMatches.length === 0) {
    throw new Error('No repeating XML record tags (<row>, <record>, <item>, <sale>, <order>) found.');
  }
  const headerSet = new Set<string>();
  const rawRows: Array<Record<string, string | null>> = [];
  for (const block of rowMatches) {
    const rec: Record<string, string | null> = {};
    const fieldRe = /<([a-zA-Z0-9_:-]+)>([^<]*)<\/\1>/g;
    let m: RegExpExecArray | null;
    while ((m = fieldRe.exec(block)) !== null) {
      if (/^(row|record|item|sale|order|entry|transaction)$/i.test(m[1])) continue;
      headerSet.add(m[1]);
      rec[m[1]] = m[2].trim() || null;
    }
    if (Object.keys(rec).length > 0) rawRows.push(rec);
  }
  const headers = Array.from(headerSet);
  if (headers.length === 0 || rawRows.length === 0) {
    throw new Error('XML records contained no extractable child fields.');
  }
  return {
    headers,
    rows: rawRows.map((r) => {
      const out: Record<string, string | number | boolean | null> = {};
      headers.forEach((h) => {
        out[h] = r[h] ?? null;
      });
      return out;
    }),
    warnings: [],
  };
}

// ---------------------------------------------------------------------------
// TXT Parser (delimited tables OR aligned whitespace tables)
// ---------------------------------------------------------------------------

export function parseTxtText(
  rawText: string
): { headers: string[]; rows: Array<Record<string, string | number | boolean | null>>; warnings: string[] } {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) throw new Error('TXT file is empty.');

  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    throw new Error('TXT file must contain at least a header line and one data line.');
  }

  // Try standard delimiters first (comma, tab, semicolon, pipe)
  if (/[,;\t|]/.test(lines[0])) {
    return parseDelimitedText(trimmed);
  }

  // Fallback: whitespace-aligned columns (2+ spaces)
  const splitRows = lines.map((l) => l.trim().split(/\s{2,}/).map((c) => c.trim()));
  if (splitRows[0].length >= 2) {
    const headers = splitRows[0].map((h, i) => h || `column_${i + 1}`);
    const rows = splitRows.slice(1).map((vals) => {
      const out: Record<string, string | number | boolean | null> = {};
      headers.forEach((h, i) => {
        out[h] = vals[i] ?? null;
      });
      return out;
    });
    return {
      headers,
      rows,
      warnings: ['Parsed TXT using multi-space column alignment. Please verify columns in preview.'],
    };
  }

  throw new Error(
    'Could not detect tabular columns in TXT file. Format rows as CSV, TSV, pipe-separated (|), or multi-space columns.'
  );
}

// ---------------------------------------------------------------------------
// Excel Parser (.xlsx / .xls) via SheetJS (`xlsx`)
// ---------------------------------------------------------------------------

export async function parseExcelBuffer(
  buffer: ArrayBuffer,
  sheetNameOverride?: string
): Promise<{
  headers: string[];
  rows: Array<Record<string, string | number | boolean | null>>;
  sheetNames: string[];
  selectedSheet: string;
  warnings: string[];
}> {
  const XLSX = await import('xlsx');
  let wb: ReturnType<typeof XLSX.read>;
  try {
    wb = XLSX.read(buffer, { type: 'array', cellDates: true });
  } catch (err) {
    throw new Error(`Unable to read Excel workbook: ${err instanceof Error ? err.message : 'corrupt file'}`);
  }
  if (!wb.SheetNames || wb.SheetNames.length === 0) {
    throw new Error('Excel workbook contains no sheets.');
  }
  const selectedSheet =
    sheetNameOverride && wb.SheetNames.includes(sheetNameOverride)
      ? sheetNameOverride
      : wb.SheetNames[0];
  const sheet = wb.Sheets[selectedSheet];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: null });
  const nonEmpty = matrix.filter((r) => Array.isArray(r) && r.some((c) => c !== null && String(c).trim() !== ''));
  if (nonEmpty.length < 2) {
    throw new Error(`Sheet "${selectedSheet}" must contain a header row and at least one data row.`);
  }

  const rawHeaders = nonEmpty[0].map((c, idx) =>
    c === null || c === undefined || String(c).trim() === '' ? `column_${idx + 1}` : String(c).trim()
  );
  const seen = new Map<string, number>();
  const headers = rawHeaders.map((h) => {
    const c = seen.get(h) || 0;
    seen.set(h, c + 1);
    return c === 0 ? h : `${h}_${c + 1}`;
  });

  const rows: Array<Record<string, string | number | boolean | null>> = nonEmpty.slice(1).map((vals) => {
    const obj: Record<string, string | number | boolean | null> = {};
    headers.forEach((h, i) => {
      const v = vals[i];
      if (v instanceof Date && !Number.isNaN(v.getTime())) {
        obj[h] = v.toISOString().slice(0, 10);
      } else if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) {
        obj[h] = null;
      } else if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') {
        obj[h] = v;
      } else {
        obj[h] = String(v);
      }
    });
    return obj;
  });

  const warnings: string[] = [];
  if (wb.SheetNames.length > 1) {
    warnings.push(`Workbook has ${wb.SheetNames.length} sheets; currently previewing "${selectedSheet}".`);
  }

  return { headers, rows, sheetNames: wb.SheetNames, selectedSheet, warnings };
}

// ---------------------------------------------------------------------------
// PDF Parser via pdfjs-dist (real client-side PDF text extraction)
// ---------------------------------------------------------------------------

export async function parsePdfBuffer(
  buffer: ArrayBuffer
): Promise<{ headers: string[]; rows: Array<Record<string, string | number | boolean | null>>; warnings: string[] }> {
  const pdfjs = await import('pdfjs-dist');
  // Use CDN-less worker disable when unavailable, or bundled worker URL in Vite
  try {
    const workerModule = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    if (workerModule?.default) {
      pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default;
    }
  } catch {
    // fallback if running in non-Vite context
  }

  let pdf: Awaited<ReturnType<typeof pdfjs.getDocument>['promise']>;
  try {
    pdf = await pdfjs.getDocument({ data: new Uint8Array(buffer) }).promise;
  } catch (err) {
    throw new Error(
      `Unable to open PDF document (${err instanceof Error ? err.message : 'invalid or encrypted PDF'}).`
    );
  }

  const lines: string[] = [];
  const maxPages = Math.min(pdf.numPages, 40);
  for (let p = 1; p <= maxPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const lineBuckets = new Map<number, Array<{ x: number; text: string }>>();

    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue;
      const y = Math.round(item.transform[5] / 4) * 4;
      const x = item.transform[4];
      const arr = lineBuckets.get(y) || [];
      arr.push({ x, text: item.str.trim() });
      lineBuckets.set(y, arr);
    }

    const sortedY = Array.from(lineBuckets.keys()).sort((a, b) => b - a);
    for (const y of sortedY) {
      const cells = (lineBuckets.get(y) || []).sort((a, b) => a.x - b.x);
      lines.push(cells.map((c) => c.text).join('\t'));
    }
  }

  if (lines.length === 0) {
    throw new Error(
      'This PDF contains no selectable text (it may be a scanned image PDF). Use the "Paper Bill / Notebook OCR" tab instead.'
    );
  }

  // Try parsing extracted lines as tab/comma/pipe separated rows
  const text = lines.join('\n');
  const warnings: string[] = [];
  if (pdf.numPages > maxPages) {
    warnings.push(`PDF has ${pdf.numPages} pages; extracted the first ${maxPages} pages.`);
  }

  try {
    const parsed = parseDelimitedText(text, '\t');
    // Filter out obvious prose lines that don't match header width
    const colCount = parsed.headers.length;
    const consistentRows = parsed.rows.filter((r) => {
      const nonNull = Object.values(r).filter((v) => v !== null).length;
      return nonNull >= Math.max(2, Math.floor(colCount * 0.5));
    });
    if (consistentRows.length > 0 && colCount >= 2) {
      return {
        headers: parsed.headers,
        rows: consistentRows,
        warnings: [
          ...warnings,
          'Extracted structured lines from PDF text layer. Review column mapping carefully before importing.',
        ],
      };
    }
  } catch {
    // Fall through to structured line table
  }

  // Fallback: single-column text extract so user still sees actual PDF lines
  return {
    headers: ['page_line', 'extracted_text'],
    rows: lines.map((l, idx) => ({
      page_line: idx + 1,
      extracted_text: l.replace(/\t+/g, '  '),
    })),
    warnings: [
      ...warnings,
      'Could not detect a uniform table inside the PDF; imported extracted text lines for review.',
    ],
  };
}

// ---------------------------------------------------------------------------
// Parquet Parser via `hyparquet`
// ---------------------------------------------------------------------------

export async function parseParquetBuffer(
  buffer: ArrayBuffer
): Promise<{ headers: string[]; rows: Array<Record<string, string | number | boolean | null>>; warnings: string[] }> {
  const { parquetReadObjects } = await import('hyparquet');
  let objects: Array<Record<string, unknown>>;
  try {
    objects = (await parquetReadObjects({ file: buffer })) as Array<Record<string, unknown>>;
  } catch (err) {
    throw new Error(`Unable to read Parquet file: ${err instanceof Error ? err.message : 'invalid format'}`);
  }
  if (!objects || objects.length === 0) {
    throw new Error('Parquet file contains zero rows.');
  }
  const headerSet = new Set<string>();
  objects.forEach((o) => Object.keys(o).forEach((k) => headerSet.add(k)));
  const headers = Array.from(headerSet);
  const rows = objects.map((o) => {
    const out: Record<string, string | number | boolean | null> = {};
    headers.forEach((h) => {
      const v = o[h];
      if (v === null || v === undefined) out[h] = null;
      else if (v instanceof Date) out[h] = v.toISOString().slice(0, 10);
      else if (typeof v === 'bigint') out[h] = Number(v);
      else if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') out[h] = v;
      else out[h] = String(v);
    });
    return out;
  });
  return { headers, rows, warnings: [] };
}

// ---------------------------------------------------------------------------
// Duplicate & Invalid Row Detection
// ---------------------------------------------------------------------------

export function detectRowIssues(
  headers: string[],
  rows: Array<Record<string, string | number | boolean | null>>,
  mapping: Partial<Record<CanonicalBusinessField, string>>
): { duplicateIndices: number[]; invalidIndices: number[] } {
  const seen = new Set<string>();
  const duplicateIndices: number[] = [];
  const invalidIndices: number[] = [];

  const numericCols = (['quantity', 'revenue', 'unit_price', 'cost', 'unit_cost', 'discount', 'returns', 'stock'] as CanonicalBusinessField[])
    .map((f) => mapping[f])
    .filter((c): c is string => Boolean(c));
  const dateCol = mapping.date;

  rows.forEach((row, idx) => {
    const key = headers.map((h) => String(row[h] ?? '').trim().toLowerCase()).join('|');
    if (seen.has(key)) {
      duplicateIndices.push(idx);
    } else {
      seen.add(key);
    }

    let isInvalid = false;
    for (const col of numericCols) {
      const raw = row[col];
      if (raw !== null && raw !== undefined && String(raw).trim() !== '') {
        const n = parseNumericValue(raw);
        if (n === null || (col !== mapping.profit && n < 0)) {
          isInvalid = true;
          break;
        }
      }
    }
    if (!isInvalid && dateCol) {
      const rawD = row[dateCol];
      if (rawD !== null && rawD !== undefined && String(rawD).trim() !== '') {
        if (!parseIsoDate(rawD)) isInvalid = true;
      }
    }
    if (isInvalid) invalidIndices.push(idx);
  });

  return { duplicateIndices, invalidIndices };
}

// ---------------------------------------------------------------------------
// Unified File Entry Point
// ---------------------------------------------------------------------------

export async function parseBusinessFile(
  file: File,
  sheetNameOverride?: string
): Promise<ParsedFileResult> {
  if (!file || file.size === 0) {
    throw new Error('The selected file is empty (0 bytes).');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error(`File exceeds the 25 MB upload limit (${(file.size / 1024 / 1024).toFixed(1)} MB).`);
  }

  const format = detectFileFormat(file.name);
  if (!format) {
    throw new Error(
      `Unsupported file format for "${file.name}". Supported: ${SUPPORTED_EXTENSIONS.map((e) => `.${e}`).join(', ')}.`
    );
  }

  let headers: string[] = [];
  let rows: Array<Record<string, string | number | boolean | null>> = [];
  let warnings: string[] = [];
  let sheetNames: string[] | undefined;
  let selectedSheet: string | undefined;

  if (format === 'csv') {
    const res = parseDelimitedText(await file.text());
    headers = res.headers;
    rows = res.rows;
    warnings = res.warnings;
  } else if (format === 'tsv') {
    const res = parseDelimitedText(await file.text(), '\t');
    headers = res.headers;
    rows = res.rows;
    warnings = res.warnings;
  } else if (format === 'json' || format === 'jsonl') {
    const res = parseJsonText(await file.text(), format === 'jsonl');
    headers = res.headers;
    rows = res.rows;
    warnings = res.warnings;
  } else if (format === 'xml') {
    const res = parseXmlText(await file.text());
    headers = res.headers;
    rows = res.rows;
    warnings = res.warnings;
  } else if (format === 'txt') {
    const res = parseTxtText(await file.text());
    headers = res.headers;
    rows = res.rows;
    warnings = res.warnings;
  } else if (format === 'xlsx' || format === 'xls') {
    const res = await parseExcelBuffer(await file.arrayBuffer(), sheetNameOverride);
    headers = res.headers;
    rows = res.rows;
    sheetNames = res.sheetNames;
    selectedSheet = res.selectedSheet;
    warnings = res.warnings;
  } else if (format === 'pdf') {
    const res = await parsePdfBuffer(await file.arrayBuffer());
    headers = res.headers;
    rows = res.rows;
    warnings = res.warnings;
  } else if (format === 'parquet') {
    const res = await parseParquetBuffer(await file.arrayBuffer());
    headers = res.headers;
    rows = res.rows;
    warnings = res.warnings;
  }

  const suggestedMapping = suggestFieldMapping(headers);
  const columnProfiles = profileColumns(headers, rows);
  const { duplicateIndices, invalidIndices } = detectRowIssues(headers, rows, suggestedMapping);

  return {
    filename: file.name,
    format,
    fileSizeBytes: file.size,
    sheetNames,
    selectedSheet,
    headers,
    rows,
    suggestedMapping,
    columnProfiles,
    duplicateIndices,
    invalidIndices,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// Finalize & Build StoredDataset from Preview + Mapping + Cleaning Options
// ---------------------------------------------------------------------------

export function buildStoredDatasetFromParsed(
  parsed: ParsedFileResult,
  mapping: Partial<Record<CanonicalBusinessField, string>>,
  cleaning: CleaningOptions,
  customName?: string
): StoredDataset {
  const { duplicateIndices, invalidIndices } = detectRowIssues(parsed.headers, parsed.rows, mapping);
  const dupSet = new Set(duplicateIndices);
  const invSet = new Set(invalidIndices);

  const keptRawRows: Array<Record<string, string | number | boolean | null>> = [];
  parsed.rows.forEach((rawRow, idx) => {
    if (cleaning.removeDuplicates && dupSet.has(idx)) return;
    if (cleaning.excludeInvalidRows && invSet.has(idx)) return;
    const cleaned: Record<string, string | number | boolean | null> = {};
    for (const h of parsed.headers) {
      let v = rawRow[h];
      if (cleaning.trimWhitespace && typeof v === 'string') {
        v = v.trim();
        if (v === '') v = null;
      }
      cleaned[h] = v;
    }
    keptRawRows.push(cleaned);
  });

  const getRaw = (row: Record<string, string | number | boolean | null>, field: CanonicalBusinessField) => {
    const col = mapping[field];
    return col ? row[col] : null;
  };
  const getNum = (row: Record<string, string | number | boolean | null>, field: CanonicalBusinessField): number | null => {
    const col = mapping[field];
    if (!col) return null;
    const n = parseNumericValue(row[col]);
    if (n === null) return cleaning.fillMissingNumericsWithZero ? 0 : null;
    return n;
  };
  const getStr = (row: Record<string, string | number | boolean | null>, field: CanonicalBusinessField): string | null => {
    const v = getRaw(row, field);
    if (v === null || v === undefined) return null;
    const s = String(v).trim();
    return s || null;
  };

  const normalizedRows: NormalizedTransactionRow[] = keptRawRows.map((raw, idx) => {
    const dateIso = mapping.date ? parseIsoDate(getRaw(raw, 'date')) : null;
    const qty = getNum(raw, 'quantity');
    const unitPrice = getNum(raw, 'unit_price');
    const unitCost = getNum(raw, 'unit_cost');
    const discount = getNum(raw, 'discount');
    const returns = getNum(raw, 'returns');
    let revenue = getNum(raw, 'revenue');
    let cost = getNum(raw, 'cost');
    let profit = getNum(raw, 'profit');

    // Derive revenue deterministically ONLY when unit_price & quantity exist
    if (revenue === null && unitPrice !== null && qty !== null) {
      const effectiveQty = Math.max(0, qty - (returns || 0));
      revenue = Number(Math.max(0, effectiveQty * unitPrice - (discount || 0)).toFixed(2));
    }
    // Derive cost deterministically ONLY when unit_cost & quantity exist
    if (cost === null && unitCost !== null && qty !== null) {
      const effectiveQty = Math.max(0, qty - (returns || 0));
      cost = Number((effectiveQty * unitCost).toFixed(2));
    }
    // Derive profit deterministically ONLY when revenue & cost exist
    if (profit === null && revenue !== null && cost !== null) {
      profit = Number((revenue - cost).toFixed(2));
    }

    return {
      rowIndex: idx,
      date: dateIso,
      weekday: getWeekdayFromIso(dateIso),
      order_id: getStr(raw, 'order_id'),
      product_id: getStr(raw, 'product_id'),
      product: getStr(raw, 'product'),
      category: getStr(raw, 'category'),
      quantity: qty,
      revenue,
      unit_price: unitPrice,
      cost,
      profit,
      discount,
      returns,
      stock: getNum(raw, 'stock'),
      supplier: getStr(raw, 'supplier'),
      lead_time_days: getNum(raw, 'lead_time_days'),
      expiry_date: mapping.expiry_date ? parseIsoDate(getRaw(raw, 'expiry_date')) : null,
      customer_id: getStr(raw, 'customer_id'),
      raw,
    };
  });

  const name = customName?.trim() || parsed.filename;
  const remainingIssues = detectRowIssues(parsed.headers, keptRawRows, mapping);
  const intelligence = buildDatasetIntelligence(
    name,
    parsed.headers,
    keptRawRows,
    normalizedRows,
    remainingIssues.duplicateIndices.length,
    remainingIssues.invalidIndices.length
  );

  const hasMetric = {
    date: normalizedRows.some((r) => r.date !== null),
    revenue: normalizedRows.some((r) => r.revenue !== null),
    profit: normalizedRows.some((r) => r.profit !== null),
    cost: normalizedRows.some((r) => r.cost !== null),
    quantity: normalizedRows.some((r) => r.quantity !== null),
    orders: normalizedRows.some((r) => r.order_id !== null) || normalizedRows.length > 0,
    product: normalizedRows.some((r) => r.product !== null || r.product_id !== null),
    category: normalizedRows.some((r) => r.category !== null),
    discount: normalizedRows.some((r) => r.discount !== null && r.discount > 0),
    returns: normalizedRows.some((r) => r.returns !== null && r.returns > 0),
    stock: normalizedRows.some((r) => r.stock !== null),
    expiry: normalizedRows.some((r) => r.expiry_date !== null),
    customer: normalizedRows.some((r) => r.customer_id !== null),
  };

  return {
    id: `ds_up_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name,
    filename: parsed.filename,
    sourceKind: 'uploaded',
    isSyntheticDemo: false,
    format: parsed.format,
    uploadedAtIso: new Date().toISOString(),
    rowCount: keptRawRows.length,
    rawRowCount: parsed.rows.length,
    excludedRowCount: parsed.rows.length - keptRawRows.length,
    cleaningOptions: cleaning,
    headers: parsed.headers,
    mapping,
    rows: normalizedRows,
    intelligence,
    hasMetric,
  };
}
