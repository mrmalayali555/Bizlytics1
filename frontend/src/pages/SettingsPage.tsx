import { useState } from 'react';
import { Globe, Shield, Store, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DataDeletionResponse, LanguageCode } from '@contracts/types';
import { useDeleteData, useMe } from '@/api/hooks';
import { useAppState, type ScreenPreviewMode } from '@/context/AppStateContext';
import { setAppLanguage, SUPPORTED_LANGUAGES } from '@/i18n';
import { isSarvamConfigured } from '@/services/sarvam';
import { BottomDrawer, StateBoundary } from '@/components/ui';
import { formatShortDate } from '@/utils/formatters';

export function SettingsPage() {
  const { t, i18n } = useTranslation();
  const meQ = useMe();
  const deleteMut = useDeleteData();
  const { isMockMode, previewMode, setPreviewMode } = useAppState();

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [receipt, setReceipt] = useState<DataDeletionResponse | null>(null);

  const handleDelete = async () => {
    const res = await deleteMut.mutateAsync();
    setReceipt(res);
    setConfirmOpen(false);
  };

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-xl font-extrabold text-slate-900 sm:text-2xl">{t('settings.title')}</h1>
        <p className="text-sm text-slate-600">
          {meQ.data?.supermarket.store_name || 'Malabar Fresh Mart'} ·{' '}
          {meQ.data?.supermarket.location || 'Edappally, Kochi'}
        </p>
      </header>

      <StateBoundary isLoading={meQ.isLoading} isError={meQ.isError} onRetry={() => void meQ.refetch()}>
        {/* Store Config */}
        {meQ.data && (
          <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-2 text-xs text-slate-700">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Store className="h-4 w-4 text-brand-600" />
              <span>Supermarket Profile</span>
            </div>
            <p>
              <strong>Store:</strong> {meQ.data.supermarket.store_name} ({meQ.data.supermarket.location},{' '}
              {meQ.data.supermarket.state})
            </p>
            <p>
              <strong>Format:</strong> Medium grocery supermarket · Currency: {meQ.data.supermarket.currency} ·
              Active SKUs: {meQ.data.supermarket.sku_count}
            </p>
          </section>
        )}

        {/* Multi-Language Switcher */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
          <div className="flex items-center gap-2">
            <Globe className="h-5 w-5 text-brand-600" />
            <h2 className="text-base font-bold text-slate-900">{t('settings.languageTitle')}</h2>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {SUPPORTED_LANGUAGES.map((l) => (
              <button
                key={l.code}
                type="button"
                onClick={() => setAppLanguage(l.code as LanguageCode)}
                className={`touch-target rounded-xl border p-2.5 text-left ${
                  i18n.language === l.code
                    ? 'border-brand-600 bg-brand-50 text-brand-900 ring-1 ring-brand-600'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <p className="text-sm font-bold">{l.nativeLabel}</p>
                <p className="text-[11px] text-slate-500">{l.label}</p>
              </button>
            ))}
          </div>

          <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
            <strong>Sarvam AI Status:</strong>{' '}
            {isSarvamConfigured()
              ? 'Active via VITE_SARVAM_API_KEY (dynamic translation cached locally + Saaras voice STT)'
              : 'Instant static translations active (add VITE_SARVAM_API_KEY in .env.local for live dynamic translation)'}
          </p>
        </section>

        {/* UI State Simulator for QA / Judges */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-2.5">
          <h2 className="text-sm font-bold text-slate-900">Screen State Preview (QA / Demo)</h2>
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'normal', label: 'Normal' },
                { id: 'loading', label: 'Loading Skeleton' },
                { id: 'empty', label: 'Empty State' },
                { id: 'error', label: 'Error + Retry' },
                { id: 'low_quality', label: 'Low Quality Warning' },
              ] as Array<{ id: ScreenPreviewMode; label: string }>
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setPreviewMode(m.id)}
                className={`touch-target rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                  previewMode === m.id
                    ? 'border-brand-600 bg-brand-600 text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </section>

        {/* Backend Status */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm text-xs text-slate-700 space-y-1">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Shield className="h-4 w-4 text-brand-600" />
            <span>API Connection</span>
          </div>
          <p>
            Active source: <strong>{isMockMode ? 'MSW Mock Server (/mock-data)' : 'FastAPI Backend (VITE_API_URL)'}</strong>
          </p>
        </section>

        {/* DPDP Deletion */}
        <section className="rounded-xl border border-rose-200 bg-rose-50/70 p-4 shadow-sm space-y-3">
          <div className="flex items-center gap-2 text-rose-900">
            <Trash2 className="h-5 w-5 text-rose-600" />
            <h2 className="text-base font-bold">{t('settings.deleteTitle')}</h2>
          </div>

          {receipt && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-950">
              <p className="font-bold">Erased ({receipt.deletion_id})</p>
              <p>{receipt.dpdp_notice}</p>
              <p>
                Records removed: {receipt.deleted_records_count.toLocaleString('en-IN')} on{' '}
                {formatShortDate(receipt.deleted_at_ist)}
              </p>
            </div>
          )}

          <button
            type="button"
            onClick={() => setConfirmOpen(true)}
            className="touch-target rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-rose-700"
          >
            Delete All My Store Data
          </button>
        </section>
      </StateBoundary>

      <BottomDrawer open={confirmOpen} onClose={() => setConfirmOpen(false)} title="Confirm DPDP Data Erasure">
        <div className="space-y-4">
          <p className="text-sm text-slate-700">
            This permanently deletes uploaded POS sales, inventory batches, and forecasts via <code>DELETE /data</code>.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={deleteMut.isPending}
              onClick={() => void handleDelete()}
              className="touch-target flex-1 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white"
            >
              {deleteMut.isPending ? 'Erasing...' : 'Yes, Delete Data'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmOpen(false)}
              className="touch-target rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-bold text-slate-700"
            >
              {t('common.cancel')}
            </button>
          </div>
        </div>
      </BottomDrawer>
    </div>
  );
}
