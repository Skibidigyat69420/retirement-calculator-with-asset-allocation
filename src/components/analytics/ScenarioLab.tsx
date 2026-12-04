import { useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  FlaskConical,
  TrendingUp,
  TrendingDown,
  ArrowRight,
  RotateCcw,
  Pencil,
  Check,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import { Button } from '../ui/Button';
import { Slider } from '../ui/Slider';
import { FinancialMetric } from '../ui/FinancialMetric';
import { EmptyState } from '../ui/EmptyState';
import { SegmentedControl } from '../ui/SegmentedControl';
import { useCalculator } from '../../context/CalculatorContext';
import { expectedSipReturn, runWealthEngine, withReturnShift, type WealthEngineResult } from '../../lib/wealthEngine';
import { requiredMonthlySIPForGoal } from '../../lib/goals';
import { requiredRetirementCorpus } from '../../lib/calculators';
import { formatCurrency, formatCurrencyCompact, formatPercent } from '../../lib/formatters';
import { guardNumber, formatOrDash } from '../../lib/planState';
import { cn } from '../../lib/utils';
import type { AssumptionSet, MasterPlanInputs } from '../../types';

type RailId = 'base' | 'conservative' | 'optimistic' | 'what-if' | 'stress';

interface WhatIfState {
  retirementAge: number;
  monthlyInvestment: number;
  stepUp: number;
  inflation: number;
  returnShift: number;
  lifestyle: number;
}

interface RailEntry {
  id: RailId;
  label: string;
  description: string;
  scenarioInputs: MasterPlanInputs;
  scenarioAssumptions: AssumptionSet;
  result: WealthEngineResult;
  editable?: boolean;
}

const TOOLTIP_STYLE = {
  borderRadius: '10px',
  border: '1px solid var(--color-border)',
  backgroundColor: 'var(--color-raised)',
  boxShadow: 'var(--shadow-popover)',
  padding: '10px 14px',
  fontSize: '12px',
  color: 'var(--color-ink)',
};

const signedCompact = (v: number | null): string => {
  if (v === null) return '—';
  return `${v >= 0 ? '+' : ''}${formatCurrencyCompact(v)}`;
};

export const ScenarioLab = () => {
  const { inputs, wealthResult, planningAssumptions: assumptions, riskProfile, riskScore, updateInputs, showToast } = useCalculator();
  // Scenarios run with the same risk profile (and so the same number of
  // simulated paths) as the base plan, so differences are like-for-like.
  const scenarioProfile = useMemo(() => ({ profile: riskProfile, score: riskScore }), [riskProfile, riskScore]);
  const configured = wealthResult.isConfigured;

  // What-if model: every lever follows the live plan until the adviser moves
  // its slider, so later plan edits are not hidden behind stale values.
  const planWhatIf = useMemo<WhatIfState>(() => ({
    retirementAge: inputs.retirementAge,
    monthlyInvestment: inputs.sip.amount,
    stepUp: inputs.sip.stepUp,
    inflation: inputs.inflation,
    returnShift: 0,
    lifestyle: inputs.swp.monthlyNeedToday,
  }), [inputs.retirementAge, inputs.sip.amount, inputs.sip.stepUp, inputs.inflation, inputs.swp.monthlyNeedToday]);
  const [whatIfEdits, setWhatIfEdits] = useState<Partial<WhatIfState>>({});
  const whatIf = useMemo<WhatIfState>(() => ({ ...planWhatIf, ...whatIfEdits }), [planWhatIf, whatIfEdits]);
  const setWhatIf = useCallback((update: (prev: WhatIfState) => WhatIfState) => {
    setWhatIfEdits((edits) => {
      const prev = { ...planWhatIf, ...edits };
      const next = update(prev);
      const changed: Partial<WhatIfState> = { ...edits };
      (Object.keys(next) as (keyof WhatIfState)[]).forEach((key) => {
        if (next[key] !== prev[key]) changed[key] = next[key];
      });
      return changed;
    });
  }, [planWhatIf]);
  const [whatIfName, setWhatIfName] = useState('What-if');
  const [isRenaming, setIsRenaming] = useState(false);

  const [selectedId, setSelectedId] = useState<RailId>('base');
  const [preset, setPreset] = useState('market');

  const resetWhatIf = () => {
    setWhatIfEdits({});
    setPreset('market');
  };

  // The return slider moves every asset class (and the drawdown return) by
  // the same number of points, through the engine's own return inputs.
  const whatIfScenario = useMemo(() => {
    const shift = whatIf.returnShift;
    return withReturnShift(
      {
        ...inputs,
        retirementAge: whatIf.retirementAge,
        inflation: whatIf.inflation,
        sip: { ...inputs.sip, amount: whatIf.monthlyInvestment, stepUp: whatIf.stepUp },
        swp: { ...inputs.swp, monthlyNeedToday: whatIf.lifestyle },
      },
      assumptions,
      { equity: shift, debt: shift, gold: shift, realestate: shift, liquid: shift, other: shift, postRetirement: shift },
    );
  }, [inputs, whatIf, assumptions]);

  // Fixed scenarios depend only on the plan; the what-if is computed apart so
  // moving a slider re-runs one projection, not all four.
  const fixedEntries = useMemo(() => {
    if (!configured) return null;
    const conservative = withReturnShift(
      { ...inputs, inflation: inputs.inflation + 1 },
      assumptions,
      { equity: -2.5, debt: -1, postRetirement: -1.5 },
    );
    const optimistic = withReturnShift(
      { ...inputs, inflation: Math.max(4, inputs.inflation - 0.5) },
      assumptions,
      { equity: 2, postRetirement: 1 },
    );
    const stressInputs: MasterPlanInputs = {
      ...inputs,
      inflation: Math.max(inputs.inflation, 8),
      assets: inputs.assets.map(a =>
        a.category === 'equity' ? { ...a, value: Math.round(a.value * 0.65) } : a,
      ),
    };
    const conservativeEntry: RailEntry = {
      id: 'conservative',
      label: 'Conservative',
      description: 'Equity returns 2.5pp and debt 1pp below plan, drawdown return 1.5pp lower, inflation 1pp higher.',
      scenarioInputs: conservative.inputs,
      scenarioAssumptions: conservative.assumptions,
      result: runWealthEngine(conservative.inputs, conservative.assumptions, scenarioProfile),
    };
    const optimisticEntry: RailEntry = {
      id: 'optimistic',
      label: 'Optimistic',
      description: 'Equity returns 2pp and drawdown return 1pp above plan, slightly lower inflation.',
      scenarioInputs: optimistic.inputs,
      scenarioAssumptions: optimistic.assumptions,
      result: runWealthEngine(optimistic.inputs, optimistic.assumptions, scenarioProfile),
    };
    const stressEntry: RailEntry = {
      id: 'stress',
      label: 'Stress',
      description: '35% equity drawdown at retirement plus 8% inflation.',
      scenarioInputs: stressInputs,
      scenarioAssumptions: assumptions,
      result: runWealthEngine(stressInputs, assumptions, scenarioProfile),
    };
    return { conservativeEntry, optimisticEntry, stressEntry };
  }, [configured, inputs, assumptions, scenarioProfile]);

  const whatIfResult = useMemo(
    () => (configured ? runWealthEngine(whatIfScenario.inputs, whatIfScenario.assumptions, scenarioProfile) : null),
    [configured, whatIfScenario, scenarioProfile],
  );

  const railEntries = useMemo<RailEntry[]>(() => {
    if (!fixedEntries || !whatIfResult) return [];
    return [
      { id: 'base', label: 'Base', description: 'The current master plan, unmodified.', scenarioInputs: inputs, scenarioAssumptions: assumptions, result: wealthResult },
      fixedEntries.conservativeEntry,
      fixedEntries.optimisticEntry,
      {
        id: 'what-if',
        label: whatIfName,
        description: 'Manipulate the model directly — every slider re-runs the projection.',
        scenarioInputs: whatIfScenario.inputs,
        scenarioAssumptions: whatIfScenario.assumptions,
        result: whatIfResult,
        editable: true,
      },
      fixedEntries.stressEntry,
    ];
  }, [fixedEntries, whatIfResult, inputs, assumptions, wealthResult, whatIfScenario, whatIfName]);

  const selected = railEntries.find(e => e.id === selectedId) ?? railEntries[0];

  // Required corpus under the live plan — the reference every scenario is measured against.
  const reference = useMemo(() => {
    const yearsToRet = Math.max(0, inputs.retirementAge - inputs.currentAge);
    const monthlyAtRet = inputs.swp.monthlyNeedToday * Math.pow(1 + inputs.inflation / 100, yearsToRet);
    const taxFactor = 1 - inputs.swp.taxRate / 100;
    const distYears = Math.max(1, inputs.lifeExpectancy - inputs.retirementAge);
    // Same convention as the Retirement page (withdraw at the start of each year).
    const required = taxFactor > 0
      ? requiredRetirementCorpus((monthlyAtRet * 12) / taxFactor, inputs.swp.postRetirementReturn, inputs.inflation, distYears)
      : 0;
    return { required, yearsToRet };
  }, [inputs]);

  const metricsFor = (entry: RailEntry | undefined) => {
    if (!entry) {
      return { corpus: null, probability: null, depletion: null, sipNeeded: null };
    }
    const retAge = entry.scenarioInputs.retirementAge;
    const snap =
      entry.result.snapshots.find(s => s.age === retAge) ??
      entry.result.snapshots.filter(s => s.phase === 'accumulation').slice(-1)[0];
    const corpus = guardNumber(snap?.total ?? null);
    const probability = guardNumber(entry.result.monteCarlo.successRate * 100);
    const depletion = entry.result.sustainable
      ? `Age ${entry.scenarioInputs.lifeExpectancy}+`
      : formatOrDash(entry.result.depletionAge, v => `Age ${v}`);
    const gap = corpus === null ? null : corpus - reference.required;
    const yearsToRet = Math.max(0, retAge - entry.scenarioInputs.currentAge);
    const blended = expectedSipReturn(entry.scenarioInputs, entry.scenarioAssumptions);
    const sipNeeded =
      gap !== null && gap < 0 && yearsToRet > 0
        ? Math.round(requiredMonthlySIPForGoal(-gap, yearsToRet, blended))
        : null;
    return { corpus, probability, depletion, sipNeeded };
  };

  const selectedMetrics = metricsFor(selected);
  const baseMetrics = metricsFor(railEntries[0]);

  const chartData = useMemo(
    () => (selected ? selected.result.snapshots.map(s => ({ label: `Age ${s.age}`, total: s.total })) : []),
    [selected],
  );

  // Only the plan's own levers are written back. Return shifts and the stress
  // drawdown are market views used for comparison; writing them would alter
  // the household's recorded holdings.
  const handleApply = (entry: RailEntry) => {
    const s = entry.scenarioInputs;
    updateInputs({
      retirementAge: s.retirementAge,
      inflation: s.inflation,
      sip: { ...inputs.sip, amount: s.sip.amount, stepUp: s.sip.stepUp },
      swp: { ...inputs.swp, monthlyNeedToday: s.swp.monthlyNeedToday },
    });
    showToast(`Applied "${entry.label}" to the master plan (retirement age, inflation, SIP and lifestyle). Market return views are not saved to the plan.`, 'success');
  };

  const handlePreset = (value: string) => {
    setPreset(value);
    setWhatIf(prev => ({
      ...prev,
      returnShift: value === 'conservative' ? -2 : value === 'historical' ? 1 : 0,
      inflation: value === 'conservative' ? inputs.inflation + 1 : inputs.inflation,
    }));
  };

  if (!configured) {
    return (
      <EmptyState
        icon={FlaskConical}
        title="Scenarios need a configured plan"
        description="Set up the client's profile, retirement target and financial position on the master plan before running scenario comparisons."
        action={
          <Link to="/master-plan">
            <Button>
              Configure master plan <ArrowRight size={15} strokeWidth={1.8} />
            </Button>
          </Link>
        }
      />
    );
  }

  const deltaCorpus =
    selectedMetrics.corpus !== null && baseMetrics.corpus !== null
      ? selectedMetrics.corpus - baseMetrics.corpus
      : null;
  const deltaProb =
    selectedMetrics.probability !== null && baseMetrics.probability !== null
      ? selectedMetrics.probability - baseMetrics.probability
      : null;

  return (
    <section className="space-y-6">
      {/* Header */}
      <div className="border-b border-border pb-5">
        <h3 className="font-display text-3xl sm:text-4xl text-ink">
          Explore the futures your client could face.
        </h3>
        <p className="mt-2 text-sm text-muted max-w-prose leading-relaxed">
          Five lenses on the same plan — a conservative tape, an optimistic tape, a market stress, and a
          what-if model you can manipulate live. Deltas are measured against the base plan.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[230px_minmax(0,1fr)] gap-6">
        {/* Left scenario rail */}
        <div className="flex lg:flex-col gap-2 overflow-x-auto lg:overflow-visible" role="tablist" aria-label="Scenarios">
          {railEntries.map(entry => {
            const m = metricsFor(entry);
            const active = entry.id === selectedId;
            return (
              <button
                key={entry.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedId(entry.id)}
                className={cn(
                  'shrink-0 lg:w-full text-left px-3.5 py-3 rounded-md border transition-colors cursor-pointer select-none',
                  active
                    ? 'border-accent bg-accent-soft/50 shadow-card'
                    : 'border-border bg-surface hover:border-border-strong',
                )}
              >
                <span className="block text-[13px] font-semibold text-ink truncate">{entry.label}</span>
                <span className="mt-1 flex items-center gap-1.5 text-[11px] font-mono tabular-nums">
                  <span className="text-muted">{formatPercent(m.probability ?? 0, 0)}</span>
                  {entry.id !== 'base' && m.corpus !== null && baseMetrics.corpus !== null && (
                    <span className={cn('inline-flex items-center gap-0.5', m.corpus - baseMetrics.corpus >= 0 ? 'text-positive' : 'text-negative')}>
                      {m.corpus - baseMetrics.corpus >= 0 ? <TrendingUp size={11} strokeWidth={1.8} /> : <TrendingDown size={11} strokeWidth={1.8} />}
                      {signedCompact(m.corpus - baseMetrics.corpus)}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>

        {/* Central panel */}
        <div className="space-y-5 min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              {selected?.editable && isRenaming ? (
                <form
                  className="flex items-center gap-2"
                  onSubmit={e => {
                    e.preventDefault();
                    setIsRenaming(false);
                  }}
                >
                  <input
                    value={whatIfName}
                    onChange={e => setWhatIfName(e.currentTarget.value)}
                    autoFocus
                    aria-label="Scenario name"
                    className="bg-surface border border-border rounded-md px-2.5 py-1.5 text-[15px] font-semibold text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-soft"
                  />
                  <Button size="sm" variant="secondary" onClick={() => setIsRenaming(false)}>
                    <Check size={13} strokeWidth={1.8} /> Save
                  </Button>
                </form>
              ) : (
                <h4 className="text-[15px] font-semibold text-ink tracking-tight flex items-center gap-2">
                  {selected?.label}
                  {selected?.editable && (
                    <button
                      type="button"
                      onClick={() => setIsRenaming(true)}
                      aria-label="Rename scenario"
                      className="text-faint hover:text-ink transition-colors cursor-pointer"
                    >
                      <Pencil size={13} strokeWidth={1.7} />
                    </button>
                  )}
                </h4>
              )}
              <p className="text-xs text-muted mt-0.5 leading-relaxed">{selected?.description}</p>
            </div>
            {selected && (
              <div className="flex items-center gap-2 shrink-0">
                {selected.id === 'what-if' && (
                  <Button variant="ghost" size="sm" onClick={resetWhatIf}>
                    <RotateCcw size={13} strokeWidth={1.8} /> Reset
                  </Button>
                )}
                {selected.id !== 'base' && (
                  <Button size="sm" onClick={() => handleApply(selected)}>
                    Apply to plan <ArrowRight size={13} strokeWidth={1.8} />
                  </Button>
                )}
              </div>
            )}
          </div>

          {/* Projection chart */}
          <div className="rounded-lg border border-border bg-surface p-4">
            <div className="flex items-center justify-between gap-3 px-1 pb-2">
              <span className="text-xs font-semibold text-ink">Projection</span>
              <span className="flex items-center gap-4 text-[11px] text-muted font-mono">
                <span className="flex items-center gap-2">
                  <span className="w-5 h-0.5 bg-accent inline-block" /> Scenario
                </span>
                <span className="flex items-center gap-2">
                  <span className="w-5 border-t border-dashed border-brass inline-block" /> Required
                </span>
              </span>
            </div>
            <div className="h-72 w-full" role="img" aria-label={`Corpus projection for the ${selected?.label ?? ''} scenario`}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="scenarioLabFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--color-accent)" stopOpacity={0.13} />
                      <stop offset="100%" stopColor="var(--color-accent)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="2 6" vertical={false} stroke="var(--color-border-subtle)" />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: 'var(--color-faint)' }}
                    axisLine={false}
                    tickLine={false}
                    tickMargin={10}
                    interval={Math.max(0, Math.ceil(chartData.length / 9) - 1)}
                  />
                  <YAxis
                    tickFormatter={(v: number) => formatCurrencyCompact(v)}
                    tick={{ fontSize: 11, fill: 'var(--color-faint)' }}
                    axisLine={false}
                    tickLine={false}
                    width={72}
                  />
                  <Tooltip
                    formatter={(value: any) => formatCurrencyCompact(typeof value === 'number' ? value : Number(value))}
                    contentStyle={TOOLTIP_STYLE}
                  />
                  <ReferenceLine
                    y={reference.required}
                    stroke="var(--color-brass)"
                    strokeDasharray="6 4"
                    strokeWidth={1.4}
                    label={{
                      value: `Required ${formatCurrencyCompact(reference.required)}`,
                      position: 'insideTopRight',
                      fill: 'var(--color-brass-strong)',
                      fontSize: 11,
                      fontFamily: 'var(--font-mono)',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="total"
                    name="Projected corpus"
                    stroke="var(--color-accent)"
                    strokeWidth={2}
                    fill="url(#scenarioLabFill)"
                    dot={false}
                    activeDot={{ r: 4, strokeWidth: 0 }}
                    isAnimationActive
                    animationDuration={500}
                    animationBegin={0}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Key outcomes */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 border-y border-border py-5">
            <FinancialMetric
              label="Corpus at retirement"
              value={selectedMetrics.corpus === null ? null : formatCurrencyCompact(selectedMetrics.corpus)}
              size="sm"
              hint={`Age ${selected?.scenarioInputs.retirementAge ?? inputs.retirementAge}`}
            />
            <FinancialMetric
              label="Plan probability"
              value={selectedMetrics.probability === null ? null : formatPercent(selectedMetrics.probability)}
              size="sm"
              hint="Monte Carlo"
            />
            <FinancialMetric
              label="Depletion age"
              value={selectedMetrics.depletion}
              size="sm"
              hint={selected?.result.sustainable ? 'Outlasts life expectancy' : 'Corpus runs out early'}
            />
            <FinancialMetric
              label="SIP needed"
              value={selectedMetrics.sipNeeded === null ? null : formatCurrency(selectedMetrics.sipNeeded)}
              size="sm"
              hint={selectedMetrics.sipNeeded === null ? 'No shortfall to close' : 'Extra monthly, to close gap'}
            />
          </div>

          {/* Assumption rail — drives the what-if model */}
          {selectedId === 'what-if' && (
            <div className="rounded-lg border border-border bg-surface p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-ink">Assumptions</div>
                  <p className="text-xs text-muted mt-0.5">Every change re-runs the full projection engine live.</p>
                </div>
                <SegmentedControl
                  ariaLabel="Assumption presets"
                  value={preset}
                  onChange={handlePreset}
                  options={[
                    { value: 'market', label: 'Market' },
                    { value: 'conservative', label: 'Conservative' },
                    { value: 'historical', label: 'Historical' },
                  ]}
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-x-8 gap-y-5">
                <Slider
                  label="Retirement age"
                  value={whatIf.retirementAge}
                  onChange={v => setWhatIf(prev => ({ ...prev, retirementAge: v }))}
                  min={inputs.currentAge + 1}
                  max={Math.max(inputs.currentAge + 2, inputs.lifeExpectancy - 1)}
                  step={1}
                  suffix=" yrs"
                />
                <Slider
                  label="Monthly investment"
                  value={whatIf.monthlyInvestment}
                  onChange={v => setWhatIf(prev => ({ ...prev, monthlyInvestment: v }))}
                  min={0}
                  max={Math.max(100000, inputs.sip.amount * 2, 50000)}
                  step={2500}
                  formatValue={v => formatCurrency(v)}
                />
                <Slider
                  label="SIP step-up"
                  value={whatIf.stepUp}
                  onChange={v => setWhatIf(prev => ({ ...prev, stepUp: v }))}
                  min={0}
                  max={15}
                  step={0.5}
                  suffix="% p.a."
                />
                <Slider
                  label="Inflation"
                  value={whatIf.inflation}
                  onChange={v => setWhatIf(prev => ({ ...prev, inflation: v }))}
                  min={4}
                  max={10}
                  step={0.5}
                  suffix="% p.a."
                />
                <Slider
                  label="Return shift"
                  value={whatIf.returnShift}
                  onChange={v => setWhatIf(prev => ({ ...prev, returnShift: v }))}
                  min={-5}
                  max={5}
                  step={0.5}
                  formatValue={v => `${v >= 0 ? '+' : ''}${v.toFixed(1)}pp`}
                />
                <Slider
                  label="Lifestyle / mo"
                  value={whatIf.lifestyle}
                  onChange={v => setWhatIf(prev => ({ ...prev, lifestyle: v }))}
                  min={10000}
                  max={Math.max(300000, inputs.swp.monthlyNeedToday * 2)}
                  step={5000}
                  formatValue={v => formatCurrency(v)}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Comparison table — deltas live in their own column */}
      <div className="rounded-lg border border-border bg-surface overflow-hidden">
        <div className="px-5 pt-4 pb-3 border-b border-border-subtle">
          <div className="text-sm font-semibold text-ink">Comparison</div>
          <p className="text-xs text-muted mt-0.5">All scenarios measured against the base plan.</p>
        </div>
        <div className="overflow-x-auto" role="region" aria-label="Scenario comparison table" tabIndex={0}>
          <table className="w-full text-sm min-w-[640px]">
            <thead>
              <tr className="border-b border-border text-left text-xs font-medium text-muted">
                <th className="py-2.5 pl-5 pr-4 font-medium">Scenario</th>
                <th className="py-2.5 pr-4 font-medium text-right">Corpus at retirement</th>
                <th className="py-2.5 pr-4 font-medium text-right">Δ Corpus</th>
                <th className="py-2.5 pr-4 font-medium text-right">Probability</th>
                <th className="py-2.5 pr-4 font-medium text-right">Δ Prob</th>
                <th className="py-2.5 pr-4 font-medium text-right">Depletion</th>
                <th className="py-2.5 pl-4 pr-5 font-medium text-right">SIP needed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {railEntries.map(entry => {
                const m = metricsFor(entry);
                const dCorpus = m.corpus !== null && baseMetrics.corpus !== null ? m.corpus - baseMetrics.corpus : null;
                const dProb = m.probability !== null && baseMetrics.probability !== null ? m.probability - baseMetrics.probability : null;
                const isBase = entry.id === 'base';
                return (
                  <tr
                    key={entry.id}
                    onClick={() => setSelectedId(entry.id)}
                    className={cn(
                      'cursor-pointer transition-colors',
                      entry.id === selectedId ? 'bg-accent-soft/40' : 'hover:bg-sunken/50',
                    )}
                  >
                    <td className="py-2.5 pl-5 pr-4">
                      <span className="font-medium text-ink">{entry.label}</span>
                      {isBase && <span className="ml-2 text-xs text-muted font-medium">Base</span>}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-ink">
                      {m.corpus === null ? '—' : formatCurrencyCompact(m.corpus)}
                    </td>
                    <td
                      className={cn(
                        'py-2.5 pr-4 text-right font-mono tabular-nums',
                        isBase ? 'text-faint' : dCorpus === null ? 'text-faint' : dCorpus >= 0 ? 'text-positive' : 'text-negative',
                      )}
                    >
                      {isBase ? '—' : signedCompact(dCorpus)}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-ink">
                      {m.probability === null ? '—' : formatPercent(m.probability, 0)}
                    </td>
                    <td
                      className={cn(
                        'py-2.5 pr-4 text-right font-mono tabular-nums',
                        isBase ? 'text-faint' : dProb === null ? 'text-faint' : dProb >= 0 ? 'text-positive' : 'text-negative',
                      )}
                    >
                      {isBase ? '—' : dProb === null ? '—' : `${dProb >= 0 ? '+' : ''}${dProb.toFixed(0)}pp`}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-ink">{m.depletion}</td>
                    <td className="py-2.5 pl-4 pr-5 text-right font-mono tabular-nums text-ink">
                      {m.sipNeeded === null ? '—' : formatCurrency(m.sipNeeded)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {deltaCorpus !== null && deltaProb !== null && (
          <p className="px-5 py-3 border-t border-border-subtle text-xs text-muted leading-relaxed">
            The <strong className="text-ink">{selected?.label}</strong> scenario moves the retirement corpus by{' '}
            <strong className={deltaCorpus >= 0 ? 'text-positive' : 'text-negative'}>{signedCompact(deltaCorpus)}</strong>{' '}
            and the plan probability by{' '}
            <strong className={deltaProb >= 0 ? 'text-positive' : 'text-negative'}>
              {deltaProb >= 0 ? '+' : ''}
              {deltaProb.toFixed(0)}pp
            </strong>{' '}
            versus the base plan.
          </p>
        )}
      </div>
    </section>
  );
};
