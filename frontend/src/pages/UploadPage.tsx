import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BookOpen,
  AlertCircle,
  Camera,
  CheckCircle2,
  FileSpreadsheet,
  FlaskConical,
  Info,
  Plus,
  ScanText,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import type { DatasetUploadResponse, LanguageCode } from '@contracts/types';
import {
  useInventoryOverview,
  useQualityReport,
  useSubmitColumnMapping,
  useUploadDataset,
} from '@/api/hooks';
import { StateBoundary } from '@/components/ui';
import {
  buildDemoSampleOcrResult,
  extractPaperDocumentWithSarvam,
  OCR_LANGUAGE_OPTIONS,
  parseCustomNotebookLines,
  REGIONAL_NOTEBOOK_TEMPLATES,
  type DocumentContentType,
  type DocumentOcrResult,
  type OcrExtractedRow,
} from '@/services/sarvamDocOcr';
import { importVerifiedOcrRecords, useStoreLedger } from '@/services/storeLedger';
import { formatINR } from '@/utils/formatters';

type UploadModeTab = 'csv' | 'ocr';

export function UploadPage() {
  const navigate = useNavigate();
  const uploadMut = useUploadDataset();
  const mappingMut = useSubmitColumnMapping();
  const invQ = useInventoryOverview({ filter: 'all', page: 1, limit: 100 });
  const ledger = useStoreLedger();

  const [tab, setTab] = useState<UploadModeTab>('csv');
  const [uploaded, setUploaded] = useState<DatasetUploadResponse | null>(null);
  const [autoApplied, setAutoApplied] = useState(false);
  const mappingAppliedRef = useRef(false);

  // Paper Document OCR state (Priority 5)
  const [ocrLang, setOcrLang] = useState<LanguageCode>('en');
  const [contentType, setContentType] = useState<DocumentContentType>('handwritten');
  const [recordType, setRecordType] = useState<'sale' | 'purchase'>('sale');
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrResult, setOcrResult] = useState<DocumentOcrResult | null>(null);
  const [ocrFilename, setOcrFilename] = useState<string>('');
  const [ocrRows, setOcrRows] = useState<OcrExtractedRow[]>([]);
  const [showRawText, setShowRawText] = useState(false);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [customLinesText, setCustomLinesText] = useState('');
  const [ocrConfirmedMsg, setOcrConfirmedMsg] = useState<string | null>(null);

  const qualityQ = useQualityReport(uploaded?.dataset_id || null);
  const catalog = invQ.data?.items || [];

  useEffect(() => {
    if (!uploaded || mappingAppliedRef.current) return;
    mappingAppliedRef.current = true;
    setAutoApplied(false);
    const mappings = uploaded.suggested_mapping || {};
    mappingMut
      .mutateAsync({ datasetId: uploaded.dataset_id, body: { mappings } })
      .then(() => setAutoApplied(true))
      .catch(() => setAutoApplied(false));
  }, [uploaded]);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    mappingAppliedRef.current = false;
    const res = await uploadMut.mutateAsync({ file });
    setUploaded(res);
  };

  const handleLoadSyntheticDemo = async () => {
    mappingAppliedRef.current = false;
    const res = await uploadMut.mutateAsync({ use_demo: true });
    setUploaded(res);
  };

  const handleOcrFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setOcrBusy(true);
    setOcrConfirmedMsg(null);
    setOcrFilename(file.name);
    try {
      const result = await extractPaperDocumentWithSarvam({
        file,
        languageCode: ocrLang,
        contentType,
        catalog,
      });
      setOcrResult(result);
      setOcrRows(result.rows);
    } finally {
      setOcrBusy(false);
    }
  };

  const handleLoadOcrDemo = () => {
    setOcrConfirmedMsg(null);
    setOcrFilename('handwritten-register-sample.jpg');
    const demo = buildDemoSampleOcrResult(ocrLang, contentType, catalog);
    setOcrResult(demo);
    setOcrRows(demo.rows);
  };

  const handleParseCustomLines = () => {
    if (!customLinesText.trim()) return;
    setOcrConfirmedMsg(null);
    setOcrFilename('typed-register-lines.txt');
    const parsed = parseCustomNotebookLines(customLinesText, ocrLang, contentType, catalog);
    setOcrResult(parsed);
    setOcrRows(parsed.rows);
  };

  const selectOcrLanguage = (nextLang: LanguageCode) => {
    setOcrLang(nextLang);
    // Keep any already-loaded Demonstration sample in sync with the chosen example language
    if (ocrResult && ocrFilename === 'handwritten-register-sample.jpg') {
      const demo = buildDemoSampleOcrResult(nextLang, contentType, catalog);
      setOcrResult(demo);
      setOcrRows(demo.rows);
    }
  };

  const activeTemplate = REGIONAL_NOTEBOOK_TEMPLATES[ocrLang] || REGIONAL_NOTEBOOK_TEMPLATES.en;

  const updateRow = (id: string, patch: Partial<OcrExtractedRow>) => {
    setOcrRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const addBlankRow = () => {
    setOcrRows((prev) => [
      ...prev,
      {
        id: `manual_${Date.now()}`,
        date: new Date().toISOString().slice(0, 10),
        product_name: '',
        qty: 1,
        unit_price_inr: 0,
        confidence: 'review_needed',
      },
    ]);
  };

  const handleConfirmOcrImport = () => {
    const valid = ocrRows.filter((r) => r.product_name.trim() && r.qty > 0 && r.unit_price_inr > 0);
    if (valid.length === 0) return;

    importVerifiedOcrRecords(
      valid.map((r) => ({
        source_filename: ocrFilename || 'paper-bill.jpg',
        record_date: r.date || new Date().toISOString().slice(0, 10),
        record_type: recordType,
        product_id: r.matched_product_id,
        product_name: r.product_name.trim(),
        qty: r.qty,
        unit_price_inr: r.unit_price_inr,
        total_inr: Math.round(r.qty * r.unit_price_inr),
      }))
    );

    const sumVal = valid.reduce((s, r) => s + Math.round(r.qty * r.unit_price_inr), 0);
    setOcrConfirmedMsg(
      `Imported ${valid.length} verified ${recordType === 'sale' ? 'sales' : 'stock purchase'} record(s) totaling ${formatINR(sumVal)}. Updated store ledger.`
    );
  };

  const report = qualityQ.data;
  const ocrTotalValue = ocrRows.reduce((s, r) => s + Math.round(r.qty * r.unit_price_inr), 0);

  return (
    <StateBoundary
      isLoading={uploadMut.isPending}
      isError={uploadMut.isError}
      errorMessage={uploadMut.error?.message}
      onRetry={() => void handleLoadSyntheticDemo()}
    >
      <div className="flex flex-col gap-6">
        {/* Mode Switcher: CSV/Excel vs Paper Document OCR */}
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-white p-3">
          <div className="inline-flex rounded-lg border border-border bg-surface p-0.5">
            <button
              type="button"
              onClick={() => setTab('csv')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-[12px] font-semibold transition ${
                tab === 'csv' ? 'bg-primary text-white shadow-sm' : 'text-text-secondary hover:text-on-surface'
              }`}
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>CSV / Excel POS Import</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('ocr')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-[12px] font-semibold transition ${
                tab === 'ocr' ? 'bg-primary text-white shadow-sm' : 'text-text-secondary hover:text-on-surface'
              }`}
            >
              <ScanText className="h-4 w-4" />
              <span>Paper Bill / Notebook OCR (Indus / Sarvam)</span>
            </button>
          </div>
          {ledger.ocrImports.length > 0 && (
            <span className="rounded-full bg-teal-soft px-3 py-1 text-[11px] font-semibold text-on-teal-soft">
              {ledger.ocrImports.length} Verified OCR Row(s) Imported
            </span>
          )}
        </section>

        {tab === 'csv' ? (
          <>
            <section className="card-surface p-5 space-y-4">
              <div>
                <h2 className="text-[16px] font-semibold text-on-surface">
                  Import Supermarket POS or Inventory Sheet
                </h2>
                <p className="text-[13px] text-text-secondary">
                  Upload CSV or Excel exports, inspect data quality checks, or explore the 365-day Kerala supermarket demo.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="touch-target flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border-strong bg-surface p-6 text-center transition hover:border-accent hover:bg-accent-soft/30">
                  <UploadCloud className="h-7 w-7 text-accent" />
                  <span className="text-[14px] font-semibold text-on-surface">Upload CSV / Excel</span>
                  <span className="text-[12px] text-text-secondary">.csv, .xlsx, .xls · POS &amp; Tally exports</span>
                  <input type="file" accept=".csv,.xlsx,.xls" onChange={(e) => void handleFile(e)} className="sr-only" />
                </label>

                <button
                  type="button"
                  onClick={() => void handleLoadSyntheticDemo()}
                  className="touch-target flex flex-col items-center justify-center gap-2 rounded-xl border border-accent/30 bg-accent-soft/50 p-6 text-center transition hover:bg-accent-soft"
                >
                  <FlaskConical className="h-7 w-7 text-accent" />
                  <span className="text-[14px] font-semibold text-primary">Load Synthetic Kerala Supermarket Demo</span>
                  <span className="text-[12px] text-on-accent-soft">
                    Malabar Fresh Mart · 90 products · 365-day history
                  </span>
                </button>
              </div>

              {uploaded && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-success/30 bg-success-soft px-3.5 py-2.5 text-[12px] text-on-success-soft">
                  <div className="flex items-center gap-2">
                    <FileSpreadsheet className="h-4 w-4 text-success" />
                    <span>
                      Loaded <strong>{uploaded.filename}</strong> ({uploaded.row_count.toLocaleString('en-IN')} rows,{' '}
                      {uploaded.product_count} products)
                    </span>
                  </div>
                  {uploaded.is_synthetic_demo && (
                    <span className="rounded-full bg-white px-2.5 py-0.5 font-semibold text-accent">
                      Synthetic Demo Dataset
                    </span>
                  )}
                </div>
              )}
            </section>

            {uploaded && report && (
              <section className="card-surface p-5 space-y-4">
                <div>
                  <h3 className="text-[15px] font-semibold text-on-surface">
                    Data Quality Report — {report.overall_score}/100 ({report.status.toUpperCase()})
                  </h3>
                  <p className="text-[12px] text-text-secondary">
                    Preserved {report.preserved_records_count.toLocaleString('en-IN')} /{' '}
                    {report.row_count.toLocaleString('en-IN')} records (zero silent drops) · {report.date_range.start_date} to{' '}
                    {report.date_range.end_date}
                  </p>
                </div>

                <p className="text-[13px] text-on-surface-subtle">{report.summary_message}</p>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {report.checks.map((chk) => (
                    <div key={chk.check_id} className="flex items-start gap-2 rounded-lg border border-border bg-surface p-3 text-[12px]">
                      {chk.status === 'pass' ? (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                      ) : (
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                      )}
                      <div>
                        <p className="font-semibold text-on-surface">{chk.label}</p>
                        <p className="text-text-secondary">{chk.details}</p>
                      </div>
                    </div>
                  ))}
                </div>

                {report.unsupported_fields.length > 0 && (
                  <div className="rounded-lg border border-border bg-surface p-3 text-[12px] space-y-1">
                    <p className="flex items-center gap-1.5 font-semibold text-on-surface">
                      <Info className="h-4 w-4 text-accent" />
                      Unsupported Columns Explained (Preserved Safely)
                    </p>
                    {report.unsupported_fields.map((u) => (
                      <p key={u.column_name} className="text-text-secondary">
                        <code className="font-mono text-on-surface">{u.column_name}</code>: {u.reason}
                      </p>
                    ))}
                  </div>
                )}
              </section>
            )}

            {uploaded && (
              <section className="card-surface p-5 space-y-3">
                <h3 className="text-[15px] font-semibold text-on-surface">Column Mapping</h3>
                <p className="text-[12px] text-text-secondary">
                  {mappingMut.isPending
                    ? 'Applying the detected column mapping automatically...'
                    : autoApplied
                    ? 'Column mapping was applied automatically. You can open the overview now.'
                    : 'Preparing the detected column mapping...'}
                </p>
                <button
                  type="button"
                  onClick={() => navigate('/overview')}
                  className="touch-target rounded-lg bg-accent px-5 py-2.5 text-[13px] font-semibold text-white hover:bg-primary"
                >
                  Open Overview
                </button>
              </section>
            )}
          </>
        ) : (
          /* Priority 5: Paper Document OCR & Manual Verification */
          <div className="flex flex-col gap-5">
            {ocrConfirmedMsg && (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-success/30 bg-success-soft px-4 py-3 text-[13px] font-medium text-on-success-soft"
              >
                <span className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-success" />
                  {ocrConfirmedMsg}
                </span>
                <div className="flex items-center gap-3 text-[12px] font-semibold underline">
                  <button type="button" onClick={() => navigate('/overview')}>
                    View Overview
                  </button>
                  <button type="button" onClick={() => navigate('/inventory')}>
                    View Inventory
                  </button>
                </div>
              </div>
            )}

            <section className="card-surface p-5 space-y-4">
              <div>
                <h2 className="text-[16px] font-semibold text-on-surface">
                  Paper Bill &amp; Handwritten Register OCR (Indus by Sarvam AI)
                </h2>
                <p className="text-[13px] text-text-secondary">
                  Upload photos or PDFs of handwritten counter books or supplier bills. Choose your script language first, inspect the extracted table, fix any numbers, and confirm before importing.
                </p>
              </div>

              {/* Step 1: Prominent Script Language Selector (asks shopkeeper upfront if book is English, Malayalam, Hindi, etc.) */}
              <div className="rounded-xl border border-accent/25 bg-accent-soft/35 p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[13px] font-bold text-primary">
                      Step 1 · Which language is written in your paper bill or book?
                    </p>
                    <p className="text-[11px] text-text-secondary">
                      ഏത് ഭാഷയിലാണ് ബിൽ / ബുക്ക് എഴുതിയിരിക്കുന്നത്? · आपका बिल किस भाषा में लिखा है? Tap one before uploading:
                    </p>
                  </div>
                  <span className="rounded-full bg-white border border-accent/30 px-2.5 py-0.5 text-[11px] font-semibold text-accent">
                    Active OCR Script: {OCR_LANGUAGE_OPTIONS.find((o) => o.code === ocrLang)?.label}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7" role="radiogroup" aria-label="OCR Document Language">
                  {OCR_LANGUAGE_OPTIONS.map((l) => {
                    const selected = ocrLang === l.code;
                    return (
                      <button
                        key={l.code}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => selectOcrLanguage(l.code)}
                        className={`touch-target rounded-lg border px-2.5 py-2 text-left transition ${
                          selected
                            ? 'border-accent bg-white text-primary ring-2 ring-accent/30 shadow-sm'
                            : 'border-border bg-white/80 text-on-surface-subtle hover:border-accent/50 hover:bg-white'
                        }`}
                      >
                        <p className="text-[12px] font-bold leading-tight">{l.nativeLabel}</p>
                        <p className="text-[10px] text-text-secondary">{l.label}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step 2: Document Style + Record Purpose */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-[12px] font-semibold text-on-surface-subtle">
                  Step 2A · Document Style
                  <select
                    aria-label="Document style"
                    value={contentType}
                    onChange={(e) => setContentType(e.target.value as DocumentContentType)}
                    className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-[13px] font-medium text-on-surface"
                  >
                    <option value="handwritten">Handwritten Counter Book / Note</option>
                    <option value="printed">Printed Bill / Supplier Invoice</option>
                  </select>
                </label>

                <label className="block text-[12px] font-semibold text-on-surface-subtle">
                  Step 2B · Record Purpose (Updates Ledger On Confirm)
                  <select
                    aria-label="Record type"
                    value={recordType}
                    onChange={(e) => setRecordType(e.target.value as 'sale' | 'purchase')}
                    className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-[13px] font-medium text-on-surface"
                  >
                    <option value="sale">Customer Sales Bill (Adds to Revenue)</option>
                    <option value="purchase">Supplier Purchase Receipt (Adds to Stock)</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="touch-target flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border-strong bg-surface p-6 text-center transition hover:border-accent hover:bg-accent-soft/30">
                  <Camera className="h-7 w-7 text-accent" />
                  <span className="text-[14px] font-semibold text-on-surface">
                    {ocrBusy ? 'Digitising via Sarvam Doc AI...' : 'Upload Photo or PDF Bill'}
                  </span>
                  <span className="text-[12px] text-text-secondary">
                    .jpg, .png, .webp, .pdf · Handwritten or Printed
                  </span>
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    disabled={ocrBusy}
                    onChange={(e) => void handleOcrFile(e)}
                    className="sr-only"
                  />
                </label>

                <button
                  type="button"
                  onClick={handleLoadOcrDemo}
                  className="touch-target flex flex-col items-center justify-center gap-2 rounded-xl border border-accent/30 bg-accent-soft/50 p-6 text-center transition hover:bg-accent-soft"
                >
                  <ScanText className="h-7 w-7 text-accent" />
                  <span className="text-[14px] font-semibold text-primary">
                    Load Handwritten Counter Note Sample (Demo)
                  </span>
                  <span className="text-[12px] text-on-accent-soft">
                    Inspect editable OCR review table before importing
                  </span>
                </button>
              </div>

              {/* Shopkeeper Writing Guide & Ruled Paper Demo Order */}
              <div className="rounded-xl border border-amber-300/70 bg-amber-50/45 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <BookOpen className="h-4 w-4 text-amber-700" />
                    <h3 className="text-[13px] font-bold text-on-surface">
                      How to Write Your Paper Book So Bizlytics Reads It Easily ({activeTemplate.heading})
                    </h3>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                    <span className="rounded-full bg-white border border-amber-200 px-2 py-0.5 text-on-surface">
                      1. Date (Top)
                    </span>
                    <span className="text-amber-700">→</span>
                    <span className="rounded-full bg-white border border-amber-200 px-2 py-0.5 text-on-surface">
                      2. Item Name
                    </span>
                    <span className="text-amber-700">→</span>
                    <span className="rounded-full bg-white border border-amber-200 px-2 py-0.5 text-on-surface">
                      3. Qty + Unit
                    </span>
                    <span className="text-amber-700">→</span>
                    <span className="rounded-full bg-white border border-amber-200 px-2 py-0.5 text-on-surface">
                      4. Rate (₹)
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  {/* Visual Ruled Paper Sample Page */}
                  <div className="lg:col-span-7 rounded-lg border border-amber-300 bg-[#FFFDF7] shadow-sm overflow-hidden">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-rose-300/80 bg-amber-100/60 px-3.5 py-2">
                      <span className="text-[11px] font-bold text-amber-950">
                        {activeTemplate.headerLine}
                      </span>
                      <div className="flex flex-wrap items-center gap-1" aria-label="Switch sample book language">
                        {OCR_LANGUAGE_OPTIONS.map((o) => (
                          <button
                            key={o.code}
                            type="button"
                            onClick={() => selectOcrLanguage(o.code)}
                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition ${
                              ocrLang === o.code
                                ? 'bg-amber-900 text-white shadow-sm'
                                : 'bg-white/80 text-amber-950 hover:bg-white border border-amber-300/70'
                            }`}
                          >
                            {o.nativeLabel}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="divide-y divide-sky-200/70 px-3.5 py-1 text-[12px]">
                      <div className="grid grid-cols-12 gap-2 py-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                        <span className="col-span-1">#</span>
                        <span className="col-span-6">Product / Item</span>
                        <span className="col-span-2 text-right">Qty</span>
                        <span className="col-span-3 text-right">Price (₹)</span>
                      </div>
                      {activeTemplate.rows.map((r, i) => (
                        <div key={r.item} className="grid grid-cols-12 gap-2 py-2 text-slate-800 items-center">
                          <span className="col-span-1 font-mono text-[11px] text-slate-400">{i + 1}.</span>
                          <span className="col-span-6 font-medium">{r.item}</span>
                          <span className="col-span-2 text-right font-mono text-[11px]">{r.qtyLabel}</span>
                          <span className="col-span-3 text-right font-semibold tabular-nums">₹{r.rate}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Practical Instructions & Instant Demo / Custom Parser Actions */}
                  <div className="lg:col-span-5 flex flex-col justify-between gap-3 rounded-lg border border-amber-200 bg-white p-3.5 text-[12px]">
                    <div className="space-y-1.5">
                      <p className="font-semibold text-on-surface">Shopkeeper Quick Tips:</p>
                      <p className="text-amber-900 font-medium">{activeTemplate.tipText}</p>
                      <ul className="list-disc pl-4 space-y-1 text-[11px] text-text-secondary">
                        <li>Write clearly on separate lines in any supported script ({OCR_LANGUAGE_OPTIONS.find((o) => o.code === ocrLang)?.nativeLabel}).</li>
                        <li>Keep phone camera straight over the notebook page in good light.</li>
                        <li>Review &amp; fix any line in the editable table below before confirming import.</li>
                      </ul>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={handleLoadOcrDemo}
                        className="rounded-lg bg-primary px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-accent"
                      >
                        Try This Sample Page in Table →
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowPasteBox((v) => !v)}
                        className="rounded-lg border border-border bg-surface px-3 py-1.5 text-[11px] font-semibold text-on-surface hover:bg-surface-subtle"
                      >
                        {showPasteBox ? 'Hide Line Tester' : 'Type / Paste Lines'}
                      </button>
                    </div>
                  </div>
                </div>

                {showPasteBox && (
                  <div className="rounded-lg border border-border bg-white p-3 space-y-2">
                    <p className="text-[11px] font-semibold text-on-surface">
                      Paste or type lines matching the format above (`Item Name  Qty  ₹Price`) to test instant extraction:
                    </p>
                    <textarea
                      rows={3}
                      value={customLinesText}
                      onChange={(e) => setCustomLinesText(e.target.value)}
                      placeholder={activeTemplate.rows.map((r, i) => `${i + 1}. ${r.item}  ${r.qtyLabel}  ₹${r.rate}`).join('\n')}
                      className="w-full rounded-lg border border-border bg-surface p-2 text-[12px] font-mono"
                    />
                    <button
                      type="button"
                      onClick={handleParseCustomLines}
                      className="rounded-lg bg-teal px-3.5 py-1.5 text-[11px] font-semibold text-white"
                    >
                      Extract Rows into Review Table
                    </button>
                  </div>
                )}
              </div>
            </section>

            {/* Editable Review & Verification Table */}
            {ocrResult && (
              <section className="card-surface overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[15px] font-semibold text-on-surface">
                        Review Extracted Paper Records ({ocrRows.length} rows)
                      </h3>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          ocrResult.mode === 'sarvam_live'
                            ? 'bg-success-soft text-on-success-soft'
                            : 'bg-warning-soft text-on-warning-soft'
                        }`}
                      >
                        {ocrResult.mode === 'sarvam_live'
                          ? 'Sarvam Live Document OCR'
                          : 'OCR Demonstration Mode'}
                      </span>
                    </div>
                    <p className="text-[12px] text-text-secondary">{ocrResult.notice}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowRawText((v) => !v)}
                      className="rounded-lg border border-border bg-surface px-3 py-1.5 text-[12px] font-semibold text-on-surface"
                    >
                      {showRawText ? 'Hide Raw Extract' : 'View Raw Extract'}
                    </button>
                    <button
                      type="button"
                      onClick={addBlankRow}
                      className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-3 py-1.5 text-[12px] font-semibold text-on-surface"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add Row</span>
                    </button>
                  </div>
                </div>

                {showRawText && (
                  <pre className="max-h-40 overflow-auto border-b border-border bg-surface p-4 text-[11px] text-on-surface-subtle whitespace-pre-wrap">
                    {ocrResult.rawExtractedText}
                  </pre>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[780px] border-collapse text-left text-[13px]">
                    <thead className="border-b border-border bg-surface-subtle text-[12px] font-semibold text-on-surface-subtle">
                      <tr>
                        <th className="px-4 py-2.5">Date</th>
                        <th className="px-4 py-2.5">Product Name (Editable)</th>
                        <th className="px-4 py-2.5">Match Store SKU</th>
                        <th className="px-4 py-2.5 text-right">Qty</th>
                        <th className="px-4 py-2.5 text-right">Unit Price (₹)</th>
                        <th className="px-4 py-2.5 text-right">Line Total</th>
                        <th className="w-12 px-3 py-2.5"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {ocrRows.map((row) => (
                        <tr key={row.id} className="hover:bg-surface">
                          <td className="px-4 py-2">
                            <input
                              type="date"
                              value={row.date}
                              onChange={(e) => updateRow(row.id, { date: e.target.value })}
                              className="rounded border border-border bg-white px-2 py-1 text-[12px]"
                            />
                          </td>
                          <td className="px-4 py-2">
                            <input
                              type="text"
                              value={row.product_name}
                              onChange={(e) => updateRow(row.id, { product_name: e.target.value })}
                              placeholder="Product name..."
                              className="w-full rounded border border-border bg-white px-2 py-1 text-[12px]"
                            />
                          </td>
                          <td className="px-4 py-2">
                            <select
                              value={row.matched_product_id || ''}
                              onChange={(e) => updateRow(row.id, { matched_product_id: e.target.value || undefined })}
                              className="w-44 rounded border border-border bg-white px-2 py-1 text-[12px]"
                            >
                              <option value="">-- Unlinked item --</option>
                              {catalog.map((p) => (
                                <option key={p.product_id} value={p.product_id}>
                                  {p.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-4 py-2 text-right">
                            <input
                              type="number"
                              min={1}
                              value={row.qty}
                              onChange={(e) => updateRow(row.id, { qty: Math.max(1, Number(e.target.value || 1)) })}
                              className="w-20 rounded border border-border bg-white px-2 py-1 text-right text-[12px]"
                            />
                          </td>
                          <td className="px-4 py-2 text-right">
                            <input
                              type="number"
                              min={1}
                              value={row.unit_price_inr}
                              onChange={(e) =>
                                updateRow(row.id, { unit_price_inr: Math.max(0, Number(e.target.value || 0)) })
                              }
                              className="w-24 rounded border border-border bg-white px-2 py-1 text-right text-[12px]"
                            />
                          </td>
                          <td className="px-4 py-2 text-right font-semibold tabular-nums">
                            {formatINR(Math.round(row.qty * row.unit_price_inr))}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              aria-label="Remove OCR row"
                              onClick={() => setOcrRows((prev) => prev.filter((x) => x.id !== row.id))}
                              className="rounded p-1 text-text-secondary hover:bg-error-soft hover:text-error"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-surface p-4">
                  <div className="text-[13px] text-on-surface-subtle">
                    Reviewed Total Value:{' '}
                    <strong className="text-[16px] text-primary tabular-nums">{formatINR(ocrTotalValue)}</strong> ·{' '}
                    <span>Nothing is saved until you click Confirm Import.</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleConfirmOcrImport}
                    className="touch-target rounded-lg bg-teal px-5 py-2.5 text-[13px] font-semibold text-white hover:opacity-90"
                  >
                    Confirm &amp; Import {ocrRows.length} Verified Records
                  </button>
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </StateBoundary>
  );
}
