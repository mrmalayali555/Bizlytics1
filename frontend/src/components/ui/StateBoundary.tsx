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
      <div className="space-y-5" role="status" aria-label={t('common.loading')}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-28 animate-pulse rounded-xl border border-border bg-white" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="h-72 animate-pulse rounded-xl border border-border bg-white lg:col-span-8" />
          <div className="h-72 animate-pulse rounded-xl border border-border bg-white lg:col-span-4" />
        </div>
      </div>
    );
  }

  if (effectiveError) {
    return (
      <div role="alert" className="rounded-xl border border-error/25 bg-error-soft p-6 text-center">
        <ShieldAlert className="mx-auto h-9 w-9 text-error" />
        <h3 className="mt-2 text-base font-semibold text-on-error-soft">{t('common.errorTitle')}</h3>
        <p className="mt-1 text-sm text-on-error-soft/80">{errorMessage || t('common.errorDesc')}</p>
        <button
          type="button"
          onClick={() => {
            if (previewMode === 'error') setPreviewMode('normal');
            onRetry?.();
          }}
          className="mt-4 inline-flex items-center gap-2 rounded-lg bg-error px-4 py-2 text-sm font-semibold text-white hover:opacity-90"
        >
          <RefreshCw className="h-4 w-4" />
          <span>{t('common.retry')}</span>
        </button>
      </div>
    );
  }

  if (effectiveEmpty) {
    return (
      <div className="card-surface p-8 text-center">
        <Database className="mx-auto h-9 w-9 text-text-secondary" />
        <h3 className="mt-3 text-base font-semibold text-on-surface">{t('common.emptyTitle')}</h3>
        <p className="mx-auto mt-1 max-w-md text-sm text-text-secondary">{t('common.emptyDesc')}</p>
        <Link
          to="/upload"
          onClick={() => {
            if (previewMode === 'empty') setPreviewMode('normal');
          }}
          className="mt-4 inline-flex items-center rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-primary"
        >
          {t('common.loadDemo')}
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {dataQuality?.is_synthetic_demo && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-card px-3.5 py-2 text-xs text-text-secondary">
          <div className="flex items-center gap-2">
            <FlaskConical className="h-3.5 w-3.5 shrink-0 text-accent" />
            <span>
              <strong className="text-on-surface">{t('common.syntheticBadge')}:</strong>{' '}
              {dataQuality.data_source_label}
            </span>
          </div>
          <Link to="/upload" className="font-semibold text-accent hover:underline">
            Upload POS CSV
          </Link>
        </div>
      )}

      {showLowQuality && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-xs text-on-warning-soft"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <div>
              <p className="font-semibold">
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
            className="rounded-lg bg-warning px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
          >
            {t('common.fixMapping')}
          </Link>
        </div>
      )}

      {children}
    </div>
  );
}
