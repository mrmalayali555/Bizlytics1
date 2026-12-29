import { useEffect, useState } from 'react';
import { Globe, KeyRound, Shield, Store, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DataDeletionResponse, LanguageCode } from '@contracts/types';
import { useDeleteData, useMe } from '@/api/hooks';
import { useAppState, type ScreenPreviewMode } from '@/context/AppStateContext';
import { setAppLanguage, SUPPORTED_LANGUAGES } from '@/i18n';
import { getGeminiKeyCount, isGeminiConfigured, probeGeminiServerProxy } from '@/services/geminiAgent';
import { getSarvamKeyCount, isSarvamConfigured, probeSarvamServerProxy } from '@/services/sarvam';
import { BottomDrawer, StateBoundary } from '@/components/ui';
import { formatShortDate } from '@/utils/formatters';

export function SettingsPage() {
  const { t, i18n } = useTranslation();
  const meQ = useMe();
  const deleteMut = useDeleteData();
  const { isMockMode, previewMode, setPreviewMode } = useAppState();

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [receipt, setReceipt] = useState<DataDeletionResponse | null>(null);
  const [, setProxyRefreshTick] = useState(0);

  useEffect(() => {
    if (!import.meta.env.PROD) return;
    void Promise.all([probeGeminiServerProxy(), probeSarvamServerProxy()]).then(() => {
      setProxyRefreshTick((n) => n + 1);
    });
  }, []);
  const [geminiInput, setGeminiInput] = useState(() => {
    try {
      return localStorage.getItem('bizlytics_gemini_keys') || localStorage.getItem('bizlytics_gemini_key') || '';
    } catch {
      return '';
    }
  });
  const [sarvamInput, setSarvamInput] = useState(() => {
    try {
      return localStorage.getItem('bizlytics_sarvam_keys') || '';
    } catch {
      return '';
    }
  });
  const [keySavedMsg, setKeySavedMsg] = useState<string | null>(null);

  const handleSaveApiKeys = () => {
    try {
      if (geminiInput.trim()) localStorage.setItem('bizlytics_gemini_keys', geminiInput.trim());
      else {
        localStorage.removeItem('bizlytics_gemini_keys');
        localStorage.removeItem('bizlytics_gemini_key');
      }
      if (sarvamInput.trim()) localStorage.setItem('bizlytics_sarvam_keys', sarvamInput.trim());
      else localStorage.removeItem('bizlytics_sarvam_keys');
      setKeySavedMsg('API keys saved in browser session storage for this deployment.');
    } catch {
      setKeySavedMsg('Could not save keys to browser storage.');
    }
  };

  const handleDelete = async () => {
    const res = await deleteMut.mutateAsync();
    setReceipt(res);
    setConfirmOpen(false);
  };

  return (
    <StateBoundary isLoading={meQ.isLoading} isError={meQ.isError} onRetry={() => void meQ.refetch()}>
      <div className="flex flex-col gap-6">
        {meQ.data && (
          <section className="card-surface p-5 space-y-2 text-[13px] text-text-secondary">
            <div className="flex items-center gap-2 text-[15px] font-semibold text-on-surface">
              <Store className="h-4 w-4 text-primary" />
              <span>Supermarket Store Configuration</span>
            </div>
            <p>
              <strong className="text-on-surface">Store:</strong> {meQ.data.supermarket.store_name} (
              {meQ.data.supermarket.location}, {meQ.data.supermarket.state})
            </p>
            <p>
              <strong className="text-on-surface">Profile:</strong> {meQ.data.supermarket.store_size} grocery
              supermarket · Currency: {meQ.data.supermarket.currency} · Active SKUs:{' '}
              {meQ.data.supermarket.sku_count}
            </p>
          </section>
        )}

        <section className="card-surface p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Globe className="h-5 w-5 text-accent" />
            <h2 className="text-[15px] font-semibold text-on-surface">{t('settings.languageTitle')}</h2>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {SUPPORTED_LANGUAGES.map((l) => (
              <button
                key={l.code}
                type="button"
                onClick={() => setAppLanguage(l.code as LanguageCode)}
                className={`touch-target rounded-xl border p-3 text-left transition ${
                  i18n.language === l.code
                    ? 'border-accent bg-accent-soft text-primary ring-1 ring-accent'
                    : 'border-border bg-white hover:bg-surface'
                }`}
              >
                <p className="text-[13px] font-semibold">{l.nativeLabel}</p>
                <p className="text-[11px] text-text-secondary">{l.label}</p>
              </button>
            ))}
          </div>

          <p className="rounded-lg bg-surface px-3 py-2 text-[12px] text-text-secondary">
            <strong className="text-on-surface">Sarvam AI Status:</strong>{' '}
            {isSarvamConfigured()
              ? 'Enabled via Sarvam API key (dynamic translation + Saaras STT + Bulbul TTS)'
              : 'Instant static translations active (configure VITE_SARVAM_API_KEYS or enter below)'}
          </p>
        </section>

        <section className="card-surface p-5 space-y-3">
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-accent" />
            <h2 className="text-[15px] font-semibold text-on-surface">Live AI &amp; Voice API Keys (Optional Browser Override)</h2>
          </div>
          <p className="text-[12px] text-text-secondary">
            Gemini status: <strong className="text-on-surface">{isGeminiConfigured() ? `Configured ✓ (${getGeminiKeyCount()} keys)` : 'Not configured on this host'}</strong> ·{' '}
            Sarvam Voice status: <strong className="text-on-surface">{isSarvamConfigured() ? `Configured ✓ (${getSarvamKeyCount()} keys)` : 'Not configured on this host'}</strong>. Keys entered here stay strictly in your own browser storage.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="text-[11px] font-semibold text-text-secondary">Gemini API Keys (comma-separated for failover)</label>
              <input
                type="password"
                value={geminiInput}
                onChange={(e) => setGeminiInput(e.target.value)}
                placeholder="Paste Gemini key1, key2..."
                className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-[12px]"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-text-secondary">Sarvam API Keys (comma-separated for failover)</label>
              <input
                type="password"
                value={sarvamInput}
                onChange={(e) => setSarvamInput(e.target.value)}
                placeholder="Paste Sarvam key1, key2..."
                className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-[12px]"
              />
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleSaveApiKeys}
              className="rounded-lg bg-primary px-4 py-2 text-[12px] font-semibold text-white hover:bg-accent"
            >
              Save Keys Locally
            </button>
            {keySavedMsg && <span className="text-[12px] font-medium text-teal">{keySavedMsg}</span>}
          </div>
        </section>

        <section className="card-surface p-5 space-y-3">
          <h2 className="text-[15px] font-semibold text-on-surface">Screen State Preview (QA / Demo)</h2>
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
                className={`touch-target rounded-lg border px-3 py-1.5 text-[12px] font-semibold ${
                  previewMode === m.id
                    ? 'border-primary bg-primary text-white'
                    : 'border-border bg-surface text-on-surface-subtle'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </section>

        <section className="card-surface p-5 text-[13px] text-text-secondary space-y-1">
          <div className="flex items-center gap-2 text-[15px] font-semibold text-on-surface">
            <Shield className="h-4 w-4 text-primary" />
            <span>API Connection</span>
          </div>
          <p>
            Active source:{' '}
            <strong className="text-on-surface">
              {isMockMode ? 'MSW Mock Server (/mock-data)' : 'FastAPI Backend (VITE_API_URL)'}
            </strong>
          </p>
        </section>

        <section className="rounded-xl border border-error/25 bg-error-soft/50 p-5 space-y-3">
          <div className="flex items-center gap-2 text-on-error-soft">
            <Trash2 className="h-5 w-5 text-error" />
            <h2 className="text-[15px] font-semibold">{t('settings.deleteTitle')}</h2>
          </div>

          {receipt && (
            <div className="rounded-lg border border-success/30 bg-success-soft p-3 text-[12px] text-on-success-soft">
              <p className="font-semibold">Erased ({receipt.deletion_id})</p>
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
            className="touch-target rounded-lg bg-error px-4 py-2 text-[13px] font-semibold text-white hover:opacity-90"
          >
            Delete All My Store Data
          </button>
        </section>
      </div>

      <BottomDrawer open={confirmOpen} onClose={() => setConfirmOpen(false)} title="Confirm DPDP Data Erasure">
        <div className="space-y-4">
          <p className="text-[13px] text-on-surface-subtle">
            This permanently deletes uploaded POS sales, inventory batches, and forecasts via <code>DELETE /data</code>.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={deleteMut.isPending}
              onClick={() => void handleDelete()}
              className="touch-target flex-1 rounded-lg bg-error px-4 py-2 text-[13px] font-semibold text-white"
            >
              {deleteMut.isPending ? 'Erasing...' : 'Yes, Delete Data'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmOpen(false)}
              className="touch-target rounded-lg border border-border px-4 py-2 text-[13px] font-semibold text-on-surface"
            >
              {t('common.cancel')}
            </button>
          </div>
        </div>
      </BottomDrawer>
    </StateBoundary>
  );
}
