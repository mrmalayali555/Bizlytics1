import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { BarChart3, CheckCircle2, Globe, Lock, ShieldCheck, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { LanguageCode } from '@contracts/types';
import { useLogin, useRecordConsent } from '@/api/hooks';
import { useAppState } from '@/context/AppStateContext';
import { setAppLanguage, SUPPORTED_LANGUAGES } from '@/i18n';
import { BottomDrawer } from '@/components/ui';

export function LoginPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = (location.state as { from?: string } | null)?.from || '/overview';

  const { loginWithToken } = useAppState();
  const loginMut = useLogin();
  const consentMut = useRecordConsent();

  const [phoneOrEmail, setPhoneOrEmail] = useState('+919847011220');
  const [otpOrPassword, setOtpOrPassword] = useState('123456');
  const [consentProcess, setConsentProcess] = useState(true);
  const [consentDeleteInfo, setConsentDeleteInfo] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deletionDrawerOpen, setDeletionDrawerOpen] = useState(false);

  const canSubmit = consentProcess && consentDeleteInfo && phoneOrEmail.trim() && otpOrPassword.trim();
  const isSubmitting = loginMut.isPending || consentMut.isPending;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) {
      setErrorMsg('Please enter credentials and accept the DPDP consent checkboxes.');
      return;
    }
    setErrorMsg(null);
    try {
      const loginRes = await loginMut.mutateAsync({
        phone_or_email: phoneOrEmail.trim(),
        otp_or_password: otpOrPassword.trim(),
      });
      loginWithToken(loginRes.access_token);
      await consentMut.mutateAsync({
        purpose_version: '2026.1',
        accepted: true,
        purposes: [
          'supermarket_sales_and_profit_analytics',
          'inventory_expiry_and_demand_forecasting',
          'ai_business_advisor_grounding',
        ],
        language: (i18n.language || 'en') as LanguageCode,
      });
      navigate(redirectTo);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to sign in');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 px-3 py-8 sm:px-6">
      <div className="mx-auto max-w-md space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-600 text-white shadow-sm">
              <BarChart3 className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-lg font-extrabold text-slate-900 leading-none">{t('app.name')}</h1>
              <p className="mt-0.5 text-xs text-slate-600">{t('app.tagline')}</p>
            </div>
          </div>

          <div className="relative flex items-center">
            <Globe className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-500" />
            <select
              aria-label="Language"
              value={i18n.language}
              onChange={(e) => setAppLanguage(e.target.value as LanguageCode)}
              className="touch-target rounded-lg border border-slate-300 bg-white pl-7 pr-2.5 py-1.5 text-xs font-semibold text-slate-800"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.nativeLabel}
                </option>
              ))}
            </select>
          </div>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4"
        >
          <div>
            <h2 className="text-xl font-extrabold text-slate-900">{t('login.title')}</h2>
            <p className="mt-1 text-sm text-slate-600">{t('login.subtitle')}</p>
          </div>

          <div className="rounded-lg border border-brand-100 bg-brand-50 px-3 py-2 text-xs font-medium text-brand-900">
            {t('login.demoNote')}
          </div>

          <div className="space-y-3">
            <label className="block text-sm font-semibold text-slate-800">
              {t('login.phoneLabel')}
              <input
                type="text"
                value={phoneOrEmail}
                onChange={(e) => setPhoneOrEmail(e.target.value)}
                required
                className="touch-target mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900"
              />
            </label>

            <label className="block text-sm font-semibold text-slate-800">
              {t('login.otpLabel')}
              <input
                type="password"
                value={otpOrPassword}
                onChange={(e) => setOtpOrPassword(e.target.value)}
                required
                className="touch-target mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900"
              />
            </label>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-800">
              <ShieldCheck className="h-4 w-4 text-brand-600" />
              <span>{t('login.consentTitle')}</span>
            </div>
            <p className="text-xs leading-relaxed text-slate-700">{t('login.consentPurpose')}</p>

            <label className="flex items-start gap-2.5 text-xs font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={consentProcess}
                onChange={(e) => setConsentProcess(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600"
              />
              <span>{t('login.consentCheck1')}</span>
            </label>

            <label className="flex items-start gap-2.5 text-xs font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={consentDeleteInfo}
                onChange={(e) => setConsentDeleteInfo(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600"
              />
              <span>{t('login.consentCheck2')}</span>
            </label>

            <button
              type="button"
              onClick={() => setDeletionDrawerOpen(true)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700 underline"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t('login.deleteLink')}</span>
            </button>
          </div>

          {errorMsg && (
            <p role="alert" className="rounded-lg bg-rose-50 p-2.5 text-xs font-semibold text-rose-700">
              {errorMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={!canSubmit || isSubmitting}
            className="touch-target flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 py-3 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50"
          >
            <Lock className="h-4 w-4" />
            <span>{isSubmitting ? 'Signing in...' : t('login.submit')}</span>
          </button>
        </form>
      </div>

      <BottomDrawer
        open={deletionDrawerOpen}
        onClose={() => setDeletionDrawerOpen(false)}
        title="DPDP Act 2023 — Store Data Privacy"
      >
        <ul className="space-y-2.5 text-sm text-slate-700">
          <li className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <span>All uploaded POS bills, supplier prices, and expiry batches belong strictly to your store.</span>
          </li>
          <li className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <span>You can permanently delete all uploaded store records anytime in Settings.</span>
          </li>
        </ul>
      </BottomDrawer>
    </div>
  );
}
