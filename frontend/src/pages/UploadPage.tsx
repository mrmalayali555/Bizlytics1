import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, FileSpreadsheet, FlaskConical, Info, UploadCloud } from 'lucide-react';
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
    <StateBoundary
      isLoading={uploadMut.isPending}
      isError={uploadMut.isError}
      errorMessage={uploadMut.error?.message}
      onRetry={() => void handleLoadSyntheticDemo()}
    >
      <div className="flex flex-col gap-6">
        <section className="card-surface p-5 space-y-4">
          <div>
            <h2 className="text-[16px] font-semibold text-on-surface">Import Supermarket POS or Inventory Sheet</h2>
            <p className="text-[13px] text-text-secondary">
              Upload CSV or Excel exports, verify column mappings, or explore the synthetic Kerala supermarket demo.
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
                Malabar Fresh Mart · 90 products · 8 categories · Batch expiries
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
          <section className="card-surface p-5 space-y-4">
            <h3 className="text-[15px] font-semibold text-on-surface">Verify Supermarket Column Mapping</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {SUPERMARKET_FIELDS.map((f) => (
                <label key={f.key} className="block text-[12px] font-semibold text-on-surface-subtle">
                  {f.label}
                  {f.required && <span className="text-error"> *</span>}
                  <select
                    value={mappings[f.key] || ''}
                    onChange={(e) => setMappings((prev) => ({ ...prev, [f.key]: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-border bg-surface px-2.5 py-2 text-[12px] text-on-surface"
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

            <button
              type="button"
              disabled={mappingMut.isPending}
              onClick={() => void handleSaveMapping()}
              className="touch-target rounded-lg bg-accent px-5 py-2.5 text-[13px] font-semibold text-white hover:bg-primary"
            >
              {mappingMut.isPending ? 'Applying mapping...' : 'Confirm Mapping & Open Overview'}
            </button>
          </section>
        )}
      </div>
    </StateBoundary>
  );
}
