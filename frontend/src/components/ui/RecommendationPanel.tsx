import { useMemo, useState } from 'react';
import { ArrowRight, Check, Pencil, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { ActionDecision, LanguageCode, StructuredRecommendation } from '@contracts/types';
import { useTranslatedRecommendations } from '@/hooks/useTranslatedCopy';

interface RecommendationPanelProps {
  recommendation: StructuredRecommendation | null | undefined;
  showDecisionControls?: boolean;
  isSubmitting?: boolean;
  onRespond?: (payload: { actionId: string; decision: ActionDecision; note?: string }) => void;
}

const STATUS_STYLE = {
  open: 'bg-error-soft text-on-error-soft',
  accepted: 'bg-success-soft text-on-success-soft',
  modified: 'bg-accent-soft text-on-accent-soft',
  dismissed: 'bg-surface-subtle text-text-secondary',
};

export function RecommendationPanel({
  recommendation,
  showDecisionControls = false,
  isSubmitting = false,
  onRespond,
}: RecommendationPanelProps) {
  const { t, i18n } = useTranslation();
  const lang = (i18n.language || 'en') as LanguageCode;
  const wrapped = useMemo(() => (recommendation ? [recommendation] : []), [recommendation]);
  const [rec] = useTranslatedRecommendations(wrapped, lang);
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState('');

  if (!recommendation || !rec) return null;

  return (
    <article className="card-surface flex flex-col gap-3 p-5">
      <header className="flex items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] font-medium text-text-secondary">
              {rec.category}
            </span>
            <span className="rounded bg-primary-soft px-1.5 py-0.5 text-[10px] font-bold text-primary">
              {rec.expected_impact_inr && rec.expected_impact_inr >= 30000 ? 'High Priority' : 'Medium Priority'}
            </span>
            <span className="rounded bg-teal-soft px-1.5 py-0.5 text-[10px] font-semibold text-on-teal-soft">
              High Confidence
            </span>
          </div>
          <h3 className="mt-0.5 text-[15px] font-semibold text-on-surface">{rec.title}</h3>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[12px] font-medium capitalize ${
            STATUS_STYLE[rec.status]
          }`}
        >
          {rec.status === 'open' ? 'Action Needed' : rec.status}
        </span>
      </header>

      <div className="space-y-1.5 text-[13px] leading-relaxed text-on-surface-subtle">
        <p>
          <strong className="text-on-surface">Observed:</strong> {rec.observed}
        </p>
        <p>
          <strong className="text-on-surface">Supporting figures:</strong>{' '}
          {rec.supporting_data.map((m) => `${m.label}: ${m.value}`).join(' · ')}
        </p>
        <p className="text-text-secondary">
          <strong className="text-on-surface">Why it matters:</strong> {rec.why_it_matters}
        </p>
        <p>
          <strong className="text-on-surface">Expected impact (Estimate):</strong> {rec.expected_impact}
        </p>
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        <span className="text-[12px] font-semibold text-on-teal-soft">
          Recommended: {rec.recommended_action}
        </span>
        <Link
          to={rec.route}
          className="inline-flex items-center gap-1 rounded-lg bg-accent-soft px-3 py-1.5 text-[12px] font-semibold text-on-accent-soft hover:bg-primary-soft"
        >
          <span>Open module</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </footer>

      {showDecisionControls && onRespond && (
        <div className="space-y-2 pt-1">
          {editing && (
            <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3 sm:flex-row">
              <input
                type="text"
                placeholder="Adjustment note (e.g., split PO across 2 suppliers)"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="flex-1 rounded-lg border border-border bg-white px-3 py-1.5 text-[13px] text-on-surface"
              />
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  onRespond({
                    actionId: recommendation.action_id,
                    decision: 'modify',
                    note: note.trim() || 'Adjusted by owner',
                  });
                  setEditing(false);
                }}
                className="rounded-lg bg-accent px-3 py-1.5 text-[12px] font-semibold text-white"
              >
                {t('common.save')}
              </button>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => onRespond({ actionId: recommendation.action_id, decision: 'accept' })}
              className="touch-target inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-[12px] font-semibold text-white hover:bg-accent"
            >
              <Check className="h-3.5 w-3.5" />
              <span>{t('common.accept')}</span>
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setEditing((v) => !v)}
              className="touch-target inline-flex items-center gap-1.5 rounded-lg border border-border bg-white px-3.5 py-1.5 text-[12px] font-semibold text-on-surface hover:bg-surface-subtle"
            >
              <Pencil className="h-3.5 w-3.5" />
              <span>{t('common.modify')}</span>
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => onRespond({ actionId: recommendation.action_id, decision: 'dismiss' })}
              className="touch-target inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-subtle px-3.5 py-1.5 text-[12px] font-semibold text-text-secondary hover:text-on-surface"
            >
              <X className="h-3.5 w-3.5" />
              <span>{t('common.dismiss')}</span>
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
