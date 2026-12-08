import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  ExternalLink,
} from 'lucide-react';
import { DonutChart } from '../charts/DonutChart';
import { resolveSliceColor } from '../charts/chartPrimitives';
import { FormSection } from '../ui/FormSection';
import { ASSET_COLORS, ASSET_LABELS } from '../../lib/constants';
import type { MasterPlanInputs, RiskProfile, AssetCategory } from '../../types';

const formatPercentValue = (value: number) => `${Math.round(value)}%`;

interface RiskStepProps {
  inputs: MasterPlanInputs;
  riskProfile: RiskProfile;
  riskScore: number;
  hasRiskAnswers?: boolean;
  manualTargets: Record<AssetCategory, number> | null;
  setManualTargets?: (targets: Record<AssetCategory, number> | null) => void;
}

export const RiskStep = ({
  inputs,
  riskProfile,
  riskScore,
  hasRiskAnswers,
  manualTargets,
}: RiskStepProps) => {
  // Current actual asset weights
  const totalAssets = inputs.assets.reduce((sum, a) => sum + (Number(a.value) || 0), 0);

  const actualWeights: Record<AssetCategory, number> = {
    equity: 0,
    debt: 0,
    gold: 0,
    realestate: 0,
    liquid: 0,
    other: 0,
  };

  if (totalAssets > 0) {
    inputs.assets.forEach((a) => {
      actualWeights[a.category] = (actualWeights[a.category] || 0) + (a.value / totalAssets) * 100;
    });
  }

  const effectiveTargets = manualTargets || riskProfile.targets;

  const targetChartData = (['equity', 'debt', 'gold', 'realestate', 'liquid'] as AssetCategory[])
    .map((cat) => ({
      name: ASSET_LABELS[cat],
      value: Math.round(effectiveTargets[cat] || 0),
      color: ASSET_COLORS[cat],
    }))
    .filter((d) => d.value > 0);

  const actualChartData = (['equity', 'debt', 'gold', 'realestate', 'liquid'] as AssetCategory[])
    .map((cat) => ({
      name: ASSET_LABELS[cat],
      value: Math.round(actualWeights[cat] || 0),
      color: ASSET_COLORS[cat],
    }))
    .filter((d) => d.value > 0);

  const answered = hasRiskAnswers !== false;

  return (
    <div className="risk-workspace">
      <div className="form-step-header py-2.5 pb-4 flex items-center justify-between gap-4 flex-wrap border-b border-border/60 mb-6">
        <div>
          <h2 className="text-lg font-semibold text-ink">Risk Profile & Strategic Asset Allocation</h2>
          <p className="text-xs text-muted max-w-prose mt-0.5">
            Psychometric risk tolerance, policy allocation corridors, tolerable drawdowns, and glidepath calibration.
          </p>
        </div>
      </div>

      <section className="risk-brief" aria-label="Risk allocation summary">
        <div>
          <span>Policy posture</span>
          <strong>{answered ? `${riskProfile.label} profile` : 'Moderate baseline'}</strong>
          <small>{answered ? 'Assessment-led allocation' : 'Assessment pending'}</small>
        </div>
        <div>
          <span>Risk score</span>
          <strong>{answered ? `${riskScore}/100` : '—'}</strong>
          <small>{answered ? `Range ${riskProfile.scoreMin}–${riskProfile.scoreMax}` : 'Complete the questionnaire'}</small>
        </div>
        <div>
          <span>Equity corridor</span>
          <strong>{riskProfile.minEquity}–{riskProfile.maxEquity}%</strong>
          <small>{riskProfile.equityAtRetirement}% at retirement</small>
        </div>
        <div>
          <span>Current holdings</span>
          <strong>{actualChartData.length ? `${Math.round(totalAssets > 0 ? actualWeights.equity : 0)}% equity` : 'Not recorded'}</strong>
          <small>{actualChartData.length ? 'Against strategic policy' : 'Add assets in Financials'}</small>
        </div>
      </section>

      {/* Risk profile — or questionnaire guidance when unanswered */}
      <FormSection
        index="01"
        title="Risk profile"
        meta={answered ? `Score ${riskScore}/100` : undefined}
      >
        {answered ? (
          <>
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_15rem]">
              <div className="space-y-1.5">
                <h3 className="font-display text-2xl text-ink capitalize">{riskProfile.label} profile</h3>
                <p className="text-sm text-muted leading-relaxed max-w-xl">{riskProfile.description}</p>
                <Link
                  to="/risk"
                  className="inline-flex items-center gap-1.5 mt-3 px-3 min-h-8 py-1.5 text-xs font-medium rounded-md border border-border text-ink-soft hover:border-border-strong hover:bg-surface transition-colors"
                >
                  <span>View or edit assessment</span>
                  <ExternalLink size={13} aria-hidden="true" />
                </Link>
              </div>
              <div className="risk-score-card risk-score-card--compact" aria-label={`Risk score ${riskScore} out of 100. ${riskProfile.label} profile range: ${riskProfile.scoreMin} to ${riskProfile.scoreMax}.`}>
                <div className="flex items-center justify-between gap-3"><span>Risk score</span><span className="risk-score-card-band">{riskProfile.scoreMin}–{riskProfile.scoreMax}</span></div>
                <div className="risk-score-card-value">{riskScore}<small>/100</small></div>
                <div className="risk-score-card-track" aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(100, riskScore))}%` }} /></div>
                <p>Assessed {riskProfile.label.toLowerCase()} range</p>
              </div>
            </div>

            {/* Quant risk parameters — hairline rows */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-4 mt-6 border-t border-b border-border divide-x divide-border max-sm:divide-x-0">
              {[
                { label: 'Equity ceiling', value: `${riskProfile.maxEquity}%` },
                { label: 'Equity floor', value: `${riskProfile.minEquity}%` },
                { label: 'Max drawdown', value: `-${riskProfile.maxDrawdown}%` },
                { label: 'Equity at retirement', value: `${riskProfile.equityAtRetirement}%` },
              ].map((p) => (
                <div key={p.label} className="py-4 px-4 first:pl-0">
                  <span className="text-xs font-medium text-muted block">{p.label}</span>
                  <span className="block mt-1.5 font-mono text-lg tabular-nums text-ink">
                    {p.value}
                  </span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 py-2">
            <div className="flex items-start gap-3">
              <ShieldCheck size={18} strokeWidth={1.7} className="text-muted shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h3 className="text-[15px] font-semibold text-ink tracking-tight">
                  Risk questionnaire not completed
                </h3>
                <p className="mt-1 text-sm text-muted leading-relaxed max-w-xl">
                  The allocation targets below show the moderate baseline. Complete the 15-question
                  assessment to personalize policy weights, drawdown tolerance, and the retirement glidepath.
                </p>
              </div>
            </div>
            <Link
              to="/risk"
              className="inline-flex items-center gap-1.5 px-3 min-h-8 py-1.5 text-xs font-medium rounded-md border border-border-strong text-ink hover:border-ink hover:bg-surface transition-colors shrink-0"
            >
              <span>Take the assessment</span>
              <ExternalLink size={13} aria-hidden="true" />
            </Link>
          </div>
        )}
      </FormSection>

      {/* Target vs actual allocation */}
      <FormSection
        index="02"
        title="Target vs. current portfolio"
        className="mt-8"
      >
        {!answered && (
          <p className="mt-0 mb-4 text-xs text-faint">
            Targets reflect the default moderate baseline until the questionnaire is completed.
          </p>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-8">
          <div>
            <span className="text-xs font-semibold text-ink">Policy targets</span>
            <div className="h-44 mt-3">
              <DonutChart data={targetChartData} className="h-full w-full relative" innerRadius={54} outerRadius={80} showLegend={false} format={formatPercentValue} />
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-4 text-[11px] text-muted">
              {targetChartData.map((d, index) => (
                <span key={d.name} className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: resolveSliceColor(d.name, d.color, index) }} aria-hidden="true" />
                  {d.name} <span className="font-mono tabular-nums text-ink">{d.value}%</span>
                </span>
              ))}
            </div>
          </div>

          <div>
            <span className="text-xs font-semibold text-ink">Current portfolio</span>
            {actualChartData.length > 0 ? (
              <>
                <div className="h-44 mt-3">
                  <DonutChart data={actualChartData} className="h-full w-full relative" innerRadius={54} outerRadius={80} showLegend={false} format={formatPercentValue} />
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-4 text-[11px] text-muted">
                  {actualChartData.map((d, index) => (
                    <span key={d.name} className="flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: resolveSliceColor(d.name, d.color, index) }} aria-hidden="true" />
                      {d.name} <span className="font-mono tabular-nums text-ink">{d.value}%</span>
                    </span>
                  ))}
                </div>
              </>
            ) : (
              <p className="mt-4 text-sm text-faint leading-relaxed">
                No assets recorded yet — add holdings in Step 02 to compare actual weights against policy.
              </p>
            )}
          </div>
        </div>
      </FormSection>
    </div>
  );
};
