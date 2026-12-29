import type React from 'react';
import { AlertTriangle, Database, FlaskConical, RefreshCw, ShieldAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { DataQualityBanner } from '@contracts/types';
import { useAppState } from '@/context/AppStateContext';

interface StateBoundaryProps {
  isLoading: boolean;
  isError: boolean;
  isEmpty?: boolean;
  dataQuality?: DataQualityBanner | null;
  errorMessage?: string;
  onRetry?: () => void;
  children: React.ReactNode;
}

export function StateBoundary({
  isLoading,
  isError,
  isEmpty = false,
  dataQuality,
  errorMessage,
  onRetry,
  children,
}: StateBoundaryProps) {
  const { t } = useTranslation();
  const { previewMode, setPreviewMode } = useAppState();

  const effectiveLoading = isLoading || previewMode === 'loading';
  const effectiveError = !effectiveLoading && (isError || previewMode === 'error');
  const effectiveEmpty = !effectiveLoading && !effectiveError && (isEmpty || previewMode === 'empty');
  const showLowQuality = previewMode === 'low_quality' || (dataQuality && dataQuality.status !== 'good');

  if (effectiveLoading) {
    return (
      <div className="space-y-4" role="status" aria-label={t('common.loading')}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-24 animate-pulse rounded-xl bg-slate-200" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="h-64 animate-pulse rounded-xl bg-slate-200" />
          <div className="h-64 animate-pulse rounded-xl bg-slate-200" />
        </div>
      </div>
    );
  }

  if (effectiveError) {
    return (
      <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-center">
        <ShieldAlert className="mx-auto h-9 w-9 text-rose-600" />
        <h3 className="mt-2 text-base font-bold text-rose-950">{t('common.errorTitle')}</h3>
        <p className="mt-1 text-sm text-rose-800">{errorMessage || t('common.errorDesc')}</p>
        <button
          type="button"
          onClick={() => {
            if (previewMode === 'error') setPreviewMode('normal');
            onRetry?.();
          }}
          className="touch-target mt-4 inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700"
        >
          <RefreshCw className="h-4 w-4" />
          <span>{t('common.retry')}</span>
        </button>
      </div>
    );
  }

  if (effectiveEmpty) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
        <Database className="mx-auto h-9 w-9 text-slate-400" />
        <h3 className="mt-3 text-base font-bold text-slate-900">{t('common.emptyTitle')}</h3>
        <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">{t('common.emptyDesc')}</p>
        <Link
          to="/upload"
          onClick={() => {
            if (previewMode === 'empty') setPreviewMode('normal');
          }}
          className="touch-target mt-4 inline-flex items-center rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-700"
        >
          {t('common.loadDemo')}
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {dataQuality?.is_synthetic_demo && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs text-sky-900">
          <div className="flex items-center gap-2">
            <FlaskConical className="h-4 w-4 shrink-0 text-sky-700" />
            <span>
              <strong>{t('common.syntheticBadge')}:</strong> {dataQuality.data_source_label}
            </span>
          </div>
          <Link to="/upload" className="font-semibold text-sky-800 underline hover:text-sky-950">
            Upload your store CSV
          </Link>
        </div>
      )}

      {showLowQuality && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div>
              <p className="font-bold">
                {t('common.lowQualityTitle')} ({previewMode === 'low_quality' ? 58 : dataQuality?.score}/100)
              </p>
              <p>
                {dataQuality?.warning_message ||
                  'Some POS rows are missing cost or expiry fields; review column mappings.'}
              </p>
            </div>
          </div>
          <Link
            to="/upload"
            className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
          >
            {t('common.fixMapping')}
          </Link>
        </div>
      )}

      {children}
    </div>
  );
}
