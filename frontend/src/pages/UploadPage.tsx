import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, FileSpreadsheet, FlaskConical, Info, UploadCloud } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DatasetUploadResponse } from '@contracts/types';
import { useQualityReport, useSubmitColumnMapping, useUploadDataset } from '@/api/hooks';
import { StateBoundary } from '@/components/ui';

const SUPERMARKET_FIELDS: Array<{ key: string; label: string; required?: boolean }> = [
  { key: 'bill_id', label: 'Bill ID', required: true },
  { key: 'sale_datetime', label: 'Sale Date & Time (IST)', required: true },
  { key: 'product_id', label: 'Product ID', required: true },
  { key: 'sku', label: 'SKU / Barcode' },
  { key: 'product_name', label: 'Product Name', required: true },
  { key: 'category', label: 'Category', required: true },
  { key: 'unit', label: 'Unit (kg, g, litre, ml, piece, packet, box)', required: true },
  { key: 'quantity', label: 'Quantity Sold', required: true },
  { key: 'purchase_cost_inr', label: 'Purchase Cost (INR)', required: true },
  { key: 'unit_selling_price_inr', label: 'Selling Price (INR)', required: true },
  { key: 'discount_inr', label: 'Discount (INR)' },
  { key: 'return_quantity', label: 'Return Quantity' },
  { key: 'current_stock', label: 'Current Stock', required: true },
  { key: 'supplier', label: 'Supplier Name' },
  { key: 'lead_time_days', label: 'Supplier Lead Time (days)' },
  { key: 'batch_no', label: 'Batch No.' },
  { key: 'expiry_date', label: 'Expiry Date' },
  { key: 'customer_id', label: 'Customer ID (Optional)' },
];

export function UploadPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const uploadMut = useUploadDataset();
  const mappingMut = useSubmitColumnMapping();

  const [uploaded, setUploaded] = useState<DatasetUploadResponse | null>(null);
  const [mappings, setMappings] = useState<Record<string, string>>({});

  const qualityQ = useQualityReport(uploaded?.dataset_id || null);

  useEffect(() => {
    if (uploaded?.suggested_mapping) {
      setMappings(uploaded.suggested_mapping);
    }
  }, [uploaded]);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const res = await uploadMut.mutateAsync({ file });
    setUploaded(res);
  };

  const handleLoadSyntheticDemo = async () => {
    const res = await uploadMut.mutateAsync({ use_demo: true });
    setUploaded(res);
  };

  const handleSaveMapping = async () => {
    if (!uploaded) return;
    await mappingMut.mutateAsync({ datasetId: uploaded.dataset_id, body: { mappings } });
    navigate('/overview');
  };

  const report = qualityQ.data;

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-xl font-extrabold text-slate-900 sm:text-2xl">{t('upload.title')}</h1>
        <p className="text-sm text-slate-600">{t('upload.subtitle')}</p>
      </header>

      <StateBoundary
        isLoading={uploadMut.isPending}
        isError={uploadMut.isError}
        errorMessage={uploadMut.error?.message}
        onRetry={() => void handleLoadSyntheticDemo()}
      >
        {/* Upload & Synthetic Demo Selector */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="touch-target flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-6 text-center transition hover:border-brand-500 hover:bg-brand-50/40">
              <UploadCloud className="h-7 w-7 text-brand-600" />
              <span className="text-sm font-bold text-slate-900">Upload Supermarket CSV / Excel</span>
              <span className="text-xs text-slate-600">.csv, .xlsx, .xls · POS &amp; Tally exports</span>
              <input type="file" accept=".csv,.xlsx,.xls" onChange={(e) => void handleFile(e)} className="sr-only" />
            </label>

            <button
              type="button"
              onClick={() => void handleLoadSyntheticDemo()}
              className="touch-target flex flex-col items-center justify-center gap-2 rounded-xl border border-sky-300 bg-sky-50 p-6 text-center transition hover:bg-sky-100"
            >
              <FlaskConical className="h-7 w-7 text-sky-700" />
              <span className="text-sm font-bold text-sky-950">Load Synthetic Kerala Supermarket Demo</span>
              <span className="text-xs text-sky-800">
                Malabar Fresh Mart · 90 products · 8 categories · Batch expiries
              </span>
            </button>
          </div>

          {uploaded && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-950">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
                <span>
                  Loaded <strong>{uploaded.filename}</strong> ({uploaded.row_count.toLocaleString('en-IN')} rows,{' '}
                  {uploaded.product_count} products)
                </span>
              </div>
              {uploaded.is_synthetic_demo && (
                <span className="rounded bg-sky-100 px-2 py-0.5 font-bold text-sky-900">
                  Synthetic Demo Dataset
                </span>
              )}
            </div>
          )}
        </section>

        {/* Data Quality Report & Unsupported Fields */}
        {uploaded && report && (
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Data Quality Report — {report.overall_score}/100 ({report.status.toUpperCase()})
                </h2>
                <p className="text-xs text-slate-600">
                  Preserved {report.preserved_records_count.toLocaleString('en-IN')} /{' '}
                  {report.row_count.toLocaleString('en-IN')} records (zero silent drops) ·{' '}
                  {report.date_range.start_date} to {report.date_range.end_date}
                </p>
              </div>
            </div>

            <p className="text-sm text-slate-700">{report.summary_message}</p>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {report.checks.map((chk) => (
                <div key={chk.check_id} className="flex items-start gap-2 rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs">
                  {chk.status === 'pass' ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  ) : (
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  )}
                  <div>
                    <p className="font-bold text-slate-900">{chk.label}</p>
                    <p className="text-slate-600">{chk.details}</p>
                  </div>
                </div>
              ))}
            </div>

            {report.unsupported_fields.length > 0 && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                <p className="flex items-center gap-1.5 font-bold text-slate-800">
                  <Info className="h-4 w-4 text-slate-600" />
                  Unsupported or Unmapped Columns Explained
                </p>
                {report.unsupported_fields.map((u) => (
                  <p key={u.column_name} className="text-slate-700">
                    <code>{u.column_name}</code>: {u.reason}
                  </p>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Column Mapping Editor */}
        {uploaded && (
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
            <h2 className="text-base font-bold text-slate-900">Verify Supermarket Column Mapping</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {SUPERMARKET_FIELDS.map((f) => (
                <label key={f.key} className="block text-xs font-semibold text-slate-700">
                  {f.label}
                  {f.required && <span className="text-rose-600"> *</span>}
                  <select
                    value={mappings[f.key] || ''}
                    onChange={(e) => setMappings((prev) => ({ ...prev, [f.key]: e.target.value }))}
                    className="touch-target mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                  >
                    <option value="">-- Not mapped --</option>
                    {uploaded.detected_columns.map((col) => (
                      <option key={col} value={col}>
                        {col}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>

            {uploaded.sample_rows.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="min-w-full text-left text-xs">
                  <thead className="bg-slate-100 text-slate-700">
                    <tr>
                      {uploaded.detected_columns.slice(0, 7).map((col) => (
                        <th key={col} className="px-3 py-2 font-bold whitespace-nowrap">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {uploaded.sample_rows.map((row, idx) => (
                      <tr key={idx}>
                        {uploaded.detected_columns.slice(0, 7).map((col) => (
                          <td key={col} className="px-3 py-2 text-slate-700 whitespace-nowrap">
                            {row[col] || '—'}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <button
              type="button"
              disabled={mappingMut.isPending}
              onClick={() => void handleSaveMapping()}
              className="touch-target w-full rounded-xl bg-brand-600 px-4 py-3 text-sm font-bold text-white hover:bg-brand-700 sm:w-auto"
            >
              {mappingMut.isPending ? 'Applying mapping...' : 'Confirm Mapping & Open Business Overview'}
            </button>
          </section>
        )}
      </StateBoundary>
    </div>
  );
}
