import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Database,
  FileSpreadsheet,
  MessageSquare,
  Plus,
  ScanText,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import type { LanguageCode } from '@contracts/types';
import type {
  CanonicalBusinessField,
  CleaningOptions,
  ParsedFileResult,
  StoredDataset,
} from '@/types/bi';
import { useInventoryOverview } from '@/api/hooks';
import { useDatasetStore } from '@/services/datasetStore';
import {
  buildStoredDatasetFromParsed,
  CANONICAL_FIELDS,
  parseBusinessFile,
  SUPPORTED_EXTENSIONS,
} from '@/services/fileParser';
import {
  buildDemoSampleOcrResult,
  extractPaperDocumentWithSarvam,
  OCR_LANGUAGE_OPTIONS,
  type DocumentContentType,
  type DocumentOcrResult,
  type OcrExtractedRow,
} from '@/services/sarvamDocOcr';
import { importVerifiedOcrRecords } from '@/services/storeLedger';
import { formatINR } from '@/utils/formatters';

type UploadTab = 'structured' | 'datasets' | 'ocr';

export function UploadPage() {
  const navigate = useNavigate();
  const invQ = useInventoryOverview({ filter: 'all', page: 1, limit: 100 });
  const {
    datasets,
    uploaded,
    activeId,
    setActiveDatasetId,
    saveUploadedDataset,
    deleteUploadedDataset,
  } = useDatasetStore();

  const [tab, setTab] = useState<UploadTab>('structured');
  const [dragOver, setDragOver] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [rawFile, setRawFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<ParsedFileResult | null>(null);
  const [datasetName, setDatasetName] = useState('');
  const [mapping, setMapping] = useState<Partial<Record<CanonicalBusinessField, string>>>({});
  const [cleaning, setCleaning] = useState<CleaningOptions>({
    removeDuplicates: true,
    excludeInvalidRows: false,
    trimWhitespace: true,
    fillMissingNumericsWithZero: false,
  });
  const [importedDataset, setImportedDataset] = useState<StoredDataset | null>(null);

  // OCR state
  const [ocrLang, setOcrLang] = useState<LanguageCode>('en');
  const [contentType, setContentType] = useState<DocumentContentType>('handwritten');
  const [recordType, setRecordType] = useState<'sale' | 'purchase'>('sale');
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrResult, setOcrResult] = useState<DocumentOcrResult | null>(null);
  const [ocrRows, setOcrRows] = useState<OcrExtractedRow[]>([]);
  const [ocrMsg, setOcrMsg] = useState<string | null>(null);
  const catalog = invQ.data?.items || [];

  const handleFileSelected = async (file: File, sheetOverride?: string) => {
    setParsing(true);
    setParseError(null);
    setImportedDataset(null);
    setRawFile(file);
    try {
      const res = await parseBusinessFile(file, sheetOverride);
      setParsed(res);
      setDatasetName(file.name.replace(/\.[^.]+$/, ''));
      setMapping(res.suggestedMapping);
    } catch (err) {
      setParsed(null);
      setParseError(err instanceof Error ? err.message : 'Unable to parse uploaded file.');
    } finally {
      setParsing(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!parsed) return;
    setParseError(null);
    try {
      const ds = buildStoredDatasetFromParsed(parsed, mapping, cleaning, datasetName);
      await saveUploadedDataset(ds, true);
      setImportedDataset(ds);
      setParsed(null);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Failed to save dataset.');
    }
  };

  const handleOcrFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setOcrBusy(true);
    setOcrError(null);
    setOcrMsg(null);
    try {
      const res = await extractPaperDocumentWithSarvam({
        file,
        languageCode: ocrLang,
        contentType,
        catalog,
      });
      if (res.mode !== 'sarvam_live') {
        setOcrResult(null);
        setOcrRows([]);
        setOcrError(res.notice);
      } else {
        setOcrResult(res);
        setOcrRows(res.rows);
      }
    } catch (err) {
      setOcrError(err instanceof Error ? err.message : 'OCR processing failed.');
    } finally {
      setOcrBusy(false);
    }
  };

  const handleExplicitOcrSample = () => {
    setOcrError(null);
    setOcrMsg(null);
    const demo = buildDemoSampleOcrResult(
      ocrLang,
      contentType,
      catalog,
      'Explicitly loaded test sample (NOT scanned from a live document). Edit values before importing.'
    );
    setOcrResult(demo);
    setOcrRows(demo.rows);
  };

  const handleConfirmOcr = () => {
    const valid = ocrRows.filter((r) => r.product_name.trim() && r.qty > 0 && r.unit_price_inr > 0);
    if (valid.length === 0) return;
    importVerifiedOcrRecords(
      valid.map((r) => ({
        source_filename: 'paper-bill-ocr',
        record_date: r.date,
        record_type: recordType,
        product_id: r.matched_product_id,
        product_name: r.product_name.trim(),
        qty: r.qty,
        unit_price_inr: r.unit_price_inr,
        total_inr: Math.round(r.qty * r.unit_price_inr),
      }))
    );
    setOcrMsg(`Imported ${valid.length} verified ${recordType} row(s) into store ledger.`);
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Tabs */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-white p-3">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setTab('structured')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[12px] font-semibold ${
              tab === 'structured' ? 'bg-primary text-white' : 'bg-surface text-text-secondary hover:text-on-surface'
            }`}
          >
            <FileSpreadsheet className="h-4 w-4" />
            <span>Multi-Format Data Import</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('datasets')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[12px] font-semibold ${
              tab === 'datasets' ? 'bg-primary text-white' : 'bg-surface text-text-secondary hover:text-on-surface'
            }`}
          >
            <Database className="h-4 w-4" />
            <span>Saved Datasets ({datasets.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('ocr')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[12px] font-semibold ${
              tab === 'ocr' ? 'bg-primary text-white' : 'bg-surface text-text-secondary hover:text-on-surface'
            }`}
          >
            <ScanText className="h-4 w-4" />
            <span>Paper Bill OCR</span>
          </button>
        </div>

        <span className="text-[11px] font-medium text-text-secondary">
          Formats: {SUPPORTED_EXTENSIONS.map((e) => e.toUpperCase()).join(' · ')}
        </span>
      </section>

      {tab === 'structured' && (
        <div className="flex flex-col gap-5">
          {/* Drag-and-Drop Uploader */}
          <section className="card-surface p-5 space-y-4">
            <div>
              <h2 className="text-[16px] font-semibold text-on-surface">
                Upload Business Dataset for AI Analysis
              </h2>
              <p className="text-[13px] text-text-secondary">
                Drag and drop or select CSV, TSV, Excel (.xlsx/.xls), JSON/JSONL, XML, TXT, PDF, or Parquet files (max 25 MB). Files are parsed locally, validated, cleaned, and profiled before import.
              </p>
            </div>

            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const f = e.dataTransfer.files?.[0];
                if (f) void handleFileSelected(f);
              }}
              className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-8 text-center transition ${
                dragOver
                  ? 'border-accent bg-accent-soft/50'
                  : 'border-border-strong bg-surface hover:border-accent hover:bg-accent-soft/20'
              }`}
            >
              <UploadCloud className="h-9 w-9 text-accent" />
              <span className="text-[14px] font-semibold text-on-surface">
                {parsing ? 'Reading & analyzing file...' : 'Drop your dataset here or click to browse'}
              </span>
              <span className="text-[12px] text-text-secondary">
                Supported: .csv, .tsv, .xlsx, .xls, .json, .jsonl, .xml, .txt, .pdf, .parquet
              </span>
              <input
                type="file"
                accept={SUPPORTED_EXTENSIONS.map((e) => `.${e}`).join(',')}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFileSelected(f);
                  e.target.value = '';
                }}
                className="sr-only"
              />
            </label>

            {parseError && (
              <div role="alert" className="flex items-start gap-2 rounded-lg border border-error/40 bg-error-soft p-3 text-[13px] text-on-error-soft">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <strong>File Error:</strong> {parseError}
                </div>
              </div>
            )}
          </section>

          {/* Preview + Cleaning + Column Mapping + Confirm */}
          {parsed && (
            <section className="card-surface p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
                <div>
                  <h3 className="text-[15px] font-semibold text-on-surface">
                    Step 2 · Preview, Clean &amp; Map Columns — {parsed.filename}
                  </h3>
                  <p className="text-[12px] text-text-secondary">
                    Format: {parsed.format.toUpperCase()} · {parsed.rows.length.toLocaleString('en-IN')} rows ·{' '}
                    {parsed.headers.length} columns · {parsed.duplicateIndices.length} duplicate(s) ·{' '}
                    {parsed.invalidIndices.length} invalid row(s)
                  </p>
                </div>

                {parsed.sheetNames && parsed.sheetNames.length > 1 && rawFile && (
                  <label className="text-[12px] font-semibold text-text-secondary flex items-center gap-2">
                    <span>Sheet:</span>
                    <select
                      value={parsed.selectedSheet}
                      onChange={(e) => void handleFileSelected(rawFile, e.target.value)}
                      className="rounded-lg border border-border bg-surface px-2 py-1 text-[12px]"
                    >
                      {parsed.sheetNames.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </label>
                )}
              </div>

              {parsed.warnings.length > 0 && (
                <div className="rounded-lg border border-warning/40 bg-warning-soft/50 p-3 text-[12px] text-on-warning-soft space-y-1">
                  {parsed.warnings.map((w, i) => (
                    <p key={i} className="flex items-start gap-1.5">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{w}</span>
                    </p>
                  ))}
                </div>
              )}

              {/* Dataset name + cleaning options */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <label className="block text-[12px] font-semibold text-on-surface-subtle">
                  Dataset Display Name
                  <input
                    type="text"
                    value={datasetName}
                    onChange={(e) => setDatasetName(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-[13px] font-normal text-on-surface"
                  />
                </label>

                <div className="rounded-lg border border-border bg-surface p-3 space-y-1.5 text-[12px]">
                  <p className="font-semibold text-on-surface">Data Cleaning Options</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cleaning.removeDuplicates}
                        onChange={(e) => setCleaning((c) => ({ ...c, removeDuplicates: e.target.checked }))}
                      />
                      <span>Remove duplicates ({parsed.duplicateIndices.length})</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cleaning.excludeInvalidRows}
                        onChange={(e) => setCleaning((c) => ({ ...c, excludeInvalidRows: e.target.checked }))}
                      />
                      <span>Exclude invalid rows ({parsed.invalidIndices.length})</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cleaning.trimWhitespace}
                        onChange={(e) => setCleaning((c) => ({ ...c, trimWhitespace: e.target.checked }))}
                      />
                      <span>Trim whitespace</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cleaning.fillMissingNumericsWithZero}
                        onChange={(e) => setCleaning((c) => ({ ...c, fillMissingNumericsWithZero: e.target.checked }))}
                      />
                      <span>Fill empty numerics with 0</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Column Mapping Grid */}
              <div className="space-y-2">
                <p className="text-[13px] font-semibold text-on-surface">
                  Map File Columns to Business Fields
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {CANONICAL_FIELDS.map((cf) => (
                    <label key={cf.field} className="rounded-lg border border-border bg-surface p-2.5 text-[11px]">
                      <span className="font-semibold text-on-surface block">{cf.label}</span>
                      <select
                        value={mapping[cf.field] || ''}
                        onChange={(e) =>
                          setMapping((m) => ({
                            ...m,
                            [cf.field]: e.target.value || undefined,
                          }))
                        }
                        className="mt-1 w-full rounded border border-border bg-white px-2 py-1 text-[12px]"
                      >
                        <option value="">— Not mapped —</option>
                        {parsed.headers.map((h) => (
                          <option key={h} value={h}>{h}</option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
              </div>

              {/* Data Preview Table */}
              <div className="space-y-2">
                <p className="text-[13px] font-semibold text-on-surface">
                  Preview (first {Math.min(8, parsed.rows.length)} of {parsed.rows.length} rows)
                </p>
                <div className="overflow-x-auto rounded-lg border border-border">
                  <table className="w-full border-collapse text-left text-[12px]">
                    <thead className="bg-surface-subtle border-b border-border">
                      <tr>
                        <th className="px-2.5 py-2 text-[11px] font-semibold text-text-secondary">#</th>
                        {parsed.headers.map((h) => (
                          <th key={h} className="px-2.5 py-2 text-[11px] font-semibold text-on-surface-subtle whitespace-nowrap">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {parsed.rows.slice(0, 8).map((row, idx) => (
                        <tr key={idx} className={parsed.duplicateIndices.includes(idx) ? 'bg-warning-soft/30' : parsed.invalidIndices.includes(idx) ? 'bg-error-soft/30' : ''}>
                          <td className="px-2.5 py-1.5 text-[11px] text-text-secondary">{idx + 1}</td>
                          {parsed.headers.map((h) => (
                            <td key={h} className="px-2.5 py-1.5 whitespace-nowrap text-on-surface">
                              {row[h] === null || row[h] === undefined ? <span className="text-text-secondary italic">null</span> : String(row[h])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border pt-4">
                <button
                  type="button"
                  onClick={() => setParsed(null)}
                  className="rounded-lg border border-border bg-white px-4 py-2 text-[13px] font-semibold text-on-surface"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmImport()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal px-5 py-2 text-[13px] font-semibold text-white hover:opacity-90"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Confirm &amp; Import Dataset</span>
                </button>
              </div>
            </section>
          )}

          {/* Post-Import Dataset Intelligence Report */}
          {importedDataset && <DatasetIntelligencePanel dataset={importedDataset} onOpenAdvisor={() => navigate('/advisor')} />}
        </div>
      )}

      {tab === 'datasets' && (
        <div className="flex flex-col gap-5">
          <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {datasets.map((ds) => {
              const isActive = ds.id === activeId;
              return (
                <article
                  key={ds.id}
                  className={`card-surface p-5 space-y-3 ${isActive ? 'ring-2 ring-accent' : ''}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-[14px] font-semibold text-on-surface truncate">{ds.name}</h3>
                        <span className="rounded-full bg-surface border border-border px-2 py-0.5 text-[10px] font-bold uppercase text-text-secondary">
                          {ds.sourceKind === 'database' ? 'Database' : ds.format}
                        </span>
                        {isActive && (
                          <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-bold text-accent">
                            ACTIVE
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-text-secondary mt-0.5">
                        {ds.rowCount.toLocaleString('en-IN')} rows · {ds.headers.length} columns · Quality {ds.intelligence.qualityScore}/100
                      </p>
                    </div>
                    {ds.sourceKind === 'uploaded' && (
                      <button
                        type="button"
                        onClick={() => void deleteUploadedDataset(ds.id)}
                        title="Delete dataset"
                        className="rounded p-1.5 text-text-secondary hover:bg-error-soft hover:text-error"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  <p className="text-[12px] text-on-surface-subtle leading-relaxed">
                    {ds.intelligence.summary}
                  </p>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {!isActive && (
                      <button
                        type="button"
                        onClick={() => setActiveDatasetId(ds.id)}
                        className="rounded-lg bg-primary px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-accent"
                      >
                        Set Active
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setActiveDatasetId(ds.id);
                        navigate('/advisor');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-3 py-1.5 text-[12px] font-semibold text-on-surface hover:border-accent"
                    >
                      <BarChart3 className="h-3.5 w-3.5" />
                      <span>Open in Advisor</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </section>

          {uploaded.length === 0 && (
            <div className="card-surface p-6 text-center text-[13px] text-text-secondary">
              No uploaded datasets yet. Switch to <strong>Multi-Format Data Import</strong> to upload CSV, Excel, JSON, PDF, TXT, XML, TSV, or Parquet files.
            </div>
          )}

          {datasets.find((d) => d.id === activeId) && (
            <DatasetIntelligencePanel
              dataset={datasets.find((d) => d.id === activeId)!}
              onOpenAdvisor={() => navigate('/advisor')}
            />
          )}
        </div>
      )}

      {tab === 'ocr' && (
        <section className="card-surface p-5 space-y-4">
          <div>
            <h2 className="text-[16px] font-semibold text-on-surface">Paper Bill / Handwritten Register OCR</h2>
            <p className="text-[13px] text-text-secondary">
              Requires a configured Sarvam Document AI key/proxy. If OCR is unavailable, an error is shown honestly — sample data is only loaded if you explicitly click the test button.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="text-[12px] font-semibold text-text-secondary">
              Bill Language
              <select
                value={ocrLang}
                onChange={(e) => setOcrLang(e.target.value as LanguageCode)}
                className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-[13px]"
              >
                {OCR_LANGUAGE_OPTIONS.map((o) => (
                  <option key={o.code} value={o.code}>{o.nativeLabel} ({o.label})</option>
                ))}
              </select>
            </label>
            <label className="text-[12px] font-semibold text-text-secondary">
              Document Style
              <select
                value={contentType}
                onChange={(e) => setContentType(e.target.value as DocumentContentType)}
                className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-[13px]"
              >
                <option value="handwritten">Handwritten</option>
                <option value="printed">Printed</option>
              </select>
            </label>
            <label className="text-[12px] font-semibold text-text-secondary">
              Import As
              <select
                value={recordType}
                onChange={(e) => setRecordType(e.target.value as 'sale' | 'purchase')}
                className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-[13px]"
              >
                <option value="sale">Customer Sale</option>
                <option value="purchase">Supplier Purchase</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[13px] font-semibold text-white hover:bg-accent">
              <UploadCloud className="h-4 w-4" />
              <span>{ocrBusy ? 'Digitising...' : 'Upload Photo / PDF Bill'}</span>
              <input type="file" accept="image/*,.pdf" disabled={ocrBusy} onChange={(e) => void handleOcrFile(e)} className="sr-only" />
            </label>
            <button
              type="button"
              onClick={handleExplicitOcrSample}
              className="rounded-lg border border-border bg-white px-4 py-2.5 text-[13px] font-semibold text-on-surface hover:border-accent"
            >
              Load Test Sample (Manual QA Only)
            </button>
          </div>

          {ocrError && (
            <div role="alert" className="rounded-lg border border-error/40 bg-error-soft p-3 text-[12px] text-on-error-soft flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{ocrError}</span>
            </div>
          )}

          {ocrMsg && (
            <div role="status" className="rounded-lg border border-success/30 bg-success-soft p-3 text-[12px] text-on-success-soft">
              {ocrMsg}
            </div>
          )}

          {ocrResult && (
            <div className="space-y-3 border-t border-border pt-3">
              <div className="flex items-center justify-between">
                <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${ocrResult.mode === 'sarvam_live' ? 'bg-success-soft text-on-success-soft' : 'bg-warning-soft text-on-warning-soft'}`}>
                  {ocrResult.mode === 'sarvam_live' ? 'Sarvam Live OCR' : 'Explicit Test Sample'}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setOcrRows((prev) => [
                      ...prev,
                      { id: `m_${Date.now()}`, date: new Date().toISOString().slice(0, 10), product_name: '', qty: 1, unit_price_inr: 0, confidence: 'review_needed' },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded border border-border px-2.5 py-1 text-[11px] font-semibold"
                >
                  <Plus className="h-3 w-3" /> Add Row
                </button>
              </div>
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-left text-[12px]">
                  <thead className="bg-surface-subtle border-b border-border">
                    <tr>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Product</th>
                      <th className="px-3 py-2">Qty</th>
                      <th className="px-3 py-2">Unit Price</th>
                      <th className="px-3 py-2">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {ocrRows.map((r) => (
                      <tr key={r.id}>
                        <td className="px-3 py-1.5">
                          <input type="date" value={r.date} onChange={(e) => setOcrRows((p) => p.map((x) => (x.id === r.id ? { ...x, date: e.target.value } : x)))} className="rounded border border-border px-1.5 py-0.5" />
                        </td>
                        <td className="px-3 py-1.5">
                          <input type="text" value={r.product_name} onChange={(e) => setOcrRows((p) => p.map((x) => (x.id === r.id ? { ...x, product_name: e.target.value } : x)))} className="w-full rounded border border-border px-1.5 py-0.5" />
                        </td>
                        <td className="px-3 py-1.5">
                          <input type="number" min={1} value={r.qty} onChange={(e) => setOcrRows((p) => p.map((x) => (x.id === r.id ? { ...x, qty: Math.max(1, Number(e.target.value)) } : x)))} className="w-16 rounded border border-border px-1.5 py-0.5" />
                        </td>
                        <td className="px-3 py-1.5">
                          <input type="number" min={0} value={r.unit_price_inr} onChange={(e) => setOcrRows((p) => p.map((x) => (x.id === r.id ? { ...x, unit_price_inr: Math.max(0, Number(e.target.value)) } : x)))} className="w-20 rounded border border-border px-1.5 py-0.5" />
                        </td>
                        <td className="px-3 py-1.5 font-semibold tabular-nums">{formatINR(r.qty * r.unit_price_inr)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button
                type="button"
                onClick={handleConfirmOcr}
                className="rounded-lg bg-teal px-4 py-2 text-[13px] font-semibold text-white"
              >
                Confirm &amp; Import {ocrRows.length} Row(s)
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function DatasetIntelligencePanel({
  dataset,
  onOpenAdvisor,
}: {
  dataset: StoredDataset;
  onOpenAdvisor: () => void;
}) {
  const intel = dataset.intelligence;
  return (
    <section className="card-surface p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-[16px] font-semibold text-on-surface flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-accent" />
            <span>Dataset Intelligence Report — {dataset.name}</span>
          </h3>
          <p className="text-[12px] text-text-secondary">{intel.summary}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onOpenAdvisor}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-[12px] font-semibold text-white hover:bg-accent"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span>Analyse in Advisor &amp; Chat</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl border border-border bg-surface p-3">
          <p className="text-[11px] text-text-secondary">Records</p>
          <p className="text-[18px] font-bold text-primary tabular-nums">{intel.recordCount.toLocaleString('en-IN')}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-3">
          <p className="text-[11px] text-text-secondary">Quality Score</p>
          <p className="text-[18px] font-bold text-teal tabular-nums">{intel.qualityScore}/100</p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-3">
          <p className="text-[11px] text-text-secondary">Missing Cells</p>
          <p className="text-[18px] font-bold text-on-surface tabular-nums">{intel.missingValuesTotal}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-3">
          <p className="text-[11px] text-text-secondary">Anomalies Detected</p>
          <p className="text-[18px] font-bold text-warning tabular-nums">{intel.anomalies.length}</p>
        </div>
      </div>

      {/* Warnings */}
      {intel.warnings.length > 0 && (
        <div className="rounded-xl border border-warning/40 bg-warning-soft/40 p-3.5 space-y-1 text-[12px] text-on-warning-soft">
          <p className="font-semibold">Data Quality Warnings</p>
          {intel.warnings.map((w) => (
            <p key={w.id}>• {w.message}</p>
          ))}
        </div>
      )}

      {/* Column Profiles */}
      <div className="space-y-2">
        <h4 className="text-[13px] font-semibold text-on-surface">Column Profiles &amp; Statistical Summaries</h4>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full border-collapse text-left text-[12px]">
            <thead className="bg-surface-subtle border-b border-border text-[11px]">
              <tr>
                <th className="px-3 py-2">Column</th>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2">Missing</th>
                <th className="px-3 py-2">Unique</th>
                <th className="px-3 py-2">Summary / Stats</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {intel.columns.map((c) => (
                <tr key={c.name}>
                  <td className="px-3 py-2 font-semibold text-on-surface">{c.name}</td>
                  <td className="px-3 py-2 uppercase text-[10px] font-bold text-accent">{c.inferredType}</td>
                  <td className="px-3 py-2 tabular-nums">{c.nullCount} ({c.nullPct}%)</td>
                  <td className="px-3 py-2 tabular-nums">{c.uniqueCount}</td>
                  <td className="px-3 py-2 text-[11px] text-text-secondary">
                    {c.numericStats
                      ? `sum ${c.numericStats.sum.toLocaleString('en-IN')} · mean ${c.numericStats.mean.toLocaleString('en-IN')} · min ${c.numericStats.min} · max ${c.numericStats.max}`
                      : c.dateRange
                      ? `${c.dateRange.min} to ${c.dateRange.max}`
                      : c.description}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Trends, Correlations & Anomalies */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-border bg-surface p-3.5 space-y-2 text-[12px]">
          <p className="font-semibold text-on-surface">Detected Trends</p>
          {intel.trends.length === 0 ? (
            <p className="text-text-secondary">Insufficient dated records for trend detection.</p>
          ) : (
            intel.trends.map((t, i) => <p key={i} className="text-on-surface-subtle">• {t.description}</p>)
          )}
        </div>

        <div className="rounded-xl border border-border bg-surface p-3.5 space-y-2 text-[12px]">
          <p className="font-semibold text-on-surface">Correlations</p>
          {intel.correlations.length === 0 ? (
            <p className="text-text-secondary">No strong linear correlations detected (|r| ≥ 0.35).</p>
          ) : (
            intel.correlations.map((c, i) => <p key={i} className="text-on-surface-subtle">• {c.interpretation}</p>)
          )}
        </div>

        <div className="rounded-xl border border-border bg-surface p-3.5 space-y-2 text-[12px]">
          <p className="font-semibold text-on-surface">Anomalies (Outliers)</p>
          {intel.anomalies.length === 0 ? (
            <p className="text-text-secondary">No extreme statistical outliers detected.</p>
          ) : (
            intel.anomalies.slice(0, 5).map((a, i) => <p key={i} className="text-on-surface-subtle">• {a.description}</p>)
          )}
        </div>
      </div>
    </section>
  );
}
