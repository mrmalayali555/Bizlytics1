import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CheckCircle2, Globe, Lock, ShieldCheck, Trash2 } from 'lucide-react';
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
    <div className="min-h-screen bg-surface px-4 py-10">
      <div className="mx-auto max-w-md space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <svg width="34" height="34" viewBox="0 0 28 28" fill="none" aria-hidden="true">
              <rect width="28" height="28" rx="8" fill="#172554" />
              <path d="M8 18V12M14 18V8M20 18V14" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
              <circle cx="20" cy="9" r="2" fill="#0F9D8A" />
            </svg>
            <div>
              <h1 className="text-[16px] font-bold tracking-tight text-primary leading-none">BIZLYTICS</h1>
              <p className="mt-0.5 text-[12px] text-text-secondary">{t('app.tagline')}</p>
            </div>
          </div>

          <div className="relative flex items-center">
            <Globe className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-text-secondary" />
            <select
              aria-label="Language"
              value={i18n.language}
              onChange={(e) => setAppLanguage(e.target.value as LanguageCode)}
              className="h-9 rounded-lg border border-border bg-white pl-7 pr-2.5 text-[12px] font-medium text-on-surface"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.nativeLabel}
                </option>
              ))}
            </select>
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="card-surface p-6 space-y-4">
          <div>
            <h2 className="text-[20px] font-bold text-on-surface">{t('login.title')}</h2>
            <p className="mt-1 text-[13px] text-text-secondary">{t('login.subtitle')}</p>
          </div>

          <div className="rounded-lg border border-accent/20 bg-accent-soft px-3 py-2 text-[12px] font-medium text-on-accent-soft">
            {t('login.demoNote')}
          </div>

          <div className="space-y-3">
            <label className="block text-[13px] font-semibold text-on-surface">
              {t('login.phoneLabel')}
              <input
                type="text"
                value={phoneOrEmail}
                onChange={(e) => setPhoneOrEmail(e.target.value)}
                required
                className="mt-1 w-full rounded-lg border border-border bg-surface px-3.5 py-2.5 text-[14px] text-on-surface focus:border-accent focus:outline-none"
              />
            </label>

            <label className="block text-[13px] font-semibold text-on-surface">
              {t('login.otpLabel')}
              <input
                type="password"
                value={otpOrPassword}
                onChange={(e) => setOtpOrPassword(e.target.value)}
                required
                className="mt-1 w-full rounded-lg border border-border bg-surface px-3.5 py-2.5 text-[14px] text-on-surface focus:border-accent focus:outline-none"
              />
            </label>
          </div>

          <div className="rounded-xl border border-border bg-surface p-3.5 space-y-2.5">
            <div className="flex items-center gap-2 text-[12px] font-semibold text-primary">
              <ShieldCheck className="h-4 w-4 text-accent" />
              <span>{t('login.consentTitle')}</span>
            </div>
            <p className="text-[12px] leading-relaxed text-text-secondary">{t('login.consentPurpose')}</p>

            <label className="flex items-start gap-2.5 text-[12px] text-on-surface cursor-pointer">
              <input
                type="checkbox"
                checked={consentProcess}
                onChange={(e) => setConsentProcess(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-border-strong text-accent"
              />
              <span>{t('login.consentCheck1')}</span>
            </label>

            <label className="flex items-start gap-2.5 text-[12px] text-on-surface cursor-pointer">
              <input
                type="checkbox"
                checked={consentDeleteInfo}
                onChange={(e) => setConsentDeleteInfo(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-border-strong text-accent"
              />
              <span>{t('login.consentCheck2')}</span>
            </label>

            <button
              type="button"
              onClick={() => setDeletionDrawerOpen(true)}
              className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-accent hover:underline"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t('login.deleteLink')}</span>
            </button>
          </div>

          {errorMsg && (
            <p role="alert" className="rounded-lg bg-error-soft p-2.5 text-[12px] font-semibold text-on-error-soft">
              {errorMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={!canSubmit || isSubmitting}
            className="touch-target flex w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-[14px] font-semibold text-white hover:bg-primary disabled:opacity-50"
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
        <ul className="space-y-2.5 text-[13px] text-on-surface-subtle">
          <li className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
            <span>All uploaded POS bills, supplier prices, and expiry batches remain strictly scoped to your store.</span>
          </li>
          <li className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
            <span>You can permanently delete all uploaded store records anytime from Settings.</span>
          </li>
        </ul>
      </BottomDrawer>
    </div>
  );
}
