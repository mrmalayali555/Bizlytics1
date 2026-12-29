import { useState } from 'react';
import { ArrowRight, Check, Pencil, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { ActionDecision, StructuredRecommendation } from '@contracts/types';

interface RecommendationPanelProps {
  recommendation: StructuredRecommendation;
  showDecisionControls?: boolean;
  isSubmitting?: boolean;
  onRespond?: (payload: { actionId: string; decision: ActionDecision; note?: string }) => void;
}

const STATUS_CLASS = {
  open: 'bg-slate-100 text-slate-700',
  accepted: 'bg-emerald-100 text-emerald-800',
  modified: 'bg-sky-100 text-sky-800',
  dismissed: 'bg-slate-200 text-slate-600',
};

export function RecommendationPanel({
  recommendation,
  showDecisionControls = false,
  isSubmitting = false,
  onRespond,
}: RecommendationPanelProps) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState('');

  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="rounded-md bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-800">
          {recommendation.category}
        </span>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${STATUS_CLASS[recommendation.status]}`}>
          {recommendation.status}
        </span>
      </div>

      <h3 className="text-base font-bold text-slate-900">{recommendation.title}</h3>

      <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
        <div className="rounded-lg bg-slate-50 p-3">
          <p className="font-bold text-slate-700 uppercase tracking-wide text-[10px]">1. What was observed</p>
          <p className="mt-1 text-slate-800 leading-relaxed">{recommendation.observed}</p>
        </div>

        <div className="rounded-lg bg-slate-50 p-3">
          <p className="font-bold text-slate-700 uppercase tracking-wide text-[10px]">2. Supporting data</p>
          <ul className="mt-1 space-y-1">
            {recommendation.supporting_data.map((m, idx) => (
              <li key={idx} className="flex items-center justify-between gap-2 text-slate-800">
                <span className="text-slate-600">{m.label}:</span>
                <span className="font-bold tabular-nums">{m.value}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-lg bg-slate-50 p-3">
          <p className="font-bold text-slate-700 uppercase tracking-wide text-[10px]">3. Why it matters</p>
          <p className="mt-1 text-slate-800 leading-relaxed">{recommendation.why_it_matters}</p>
        </div>

        <div className="rounded-lg bg-brand-50/70 border border-brand-100 p-3">
          <p className="font-bold text-brand-800 uppercase tracking-wide text-[10px]">4. Recommended action</p>
          <p className="mt-1 font-semibold text-slate-900 leading-relaxed">{recommendation.recommended_action}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs">
        <div>
          <span className="font-bold text-slate-600">5. Expected impact: </span>
          <span className="font-semibold text-slate-900">{recommendation.expected_impact}</span>
        </div>
        <Link
          to={recommendation.route}
          className="inline-flex items-center gap-1 font-semibold text-brand-700 hover:text-brand-900"
        >
          <span>Open module</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {showDecisionControls && onRespond && (
        <div className="space-y-2 pt-1">
          {editing && (
            <div className="flex flex-col gap-2 rounded-lg border border-sky-200 bg-sky-50 p-3 sm:flex-row">
              <input
                type="text"
                placeholder="Add adjustment note (e.g. split PO across 2 suppliers)"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
              />
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  onRespond({
                    actionId: recommendation.action_id,
                    decision: 'modify',
                    note: note.trim() || 'Modified by store owner',
                  });
                  setEditing(false);
                }}
                className="rounded-lg bg-brand-600 px-3 py-2 text-xs font-bold text-white hover:bg-brand-700"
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
              className="touch-target inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-700"
            >
              <Check className="h-3.5 w-3.5" />
              <span>{t('common.accept')}</span>
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setEditing((v) => !v)}
              className="touch-target inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Pencil className="h-3.5 w-3.5" />
              <span>{t('common.modify')}</span>
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => onRespond({ actionId: recommendation.action_id, decision: 'dismiss' })}
              className="touch-target inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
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
