import { Link } from 'react-router-dom';
import { ArrowRight, ClipboardList, Landmark, Plus, ShieldCheck, Target } from 'lucide-react';
import { useMemo } from 'react';
import { useCalculator } from '../context/CalculatorContext';
import { computePlanHealthScore } from '../lib/planHealthScore';
import { generatePlanRecommendations } from '../lib/recommendationEngine';
import { isPlanEmpty } from '../lib/planState';
import { PriorityQueue } from '../components/dashboard/PriorityQueue';
import { PlanHealthScoreCard } from '../components/dashboard/PlanHealthScoreCard';
import { RecommendationsList } from '../components/dashboard/RecommendationsList';
import { WhatChangedPanel } from '../components/dashboard/WhatChangedPanel';
import { NetWorthEvolutionChart } from '../components/dashboard/charts/NetWorthEvolutionChart';
import { PageHeader } from '../components/ui/PageHeader';
import { Button } from '../components/ui/Button';
import { WorkflowFooter } from '../components/layout/WorkflowFooter';
import { formatReportingCurrency } from '../lib/formatters';

/** Review is an operating queue, not an executive dashboard. */
export const Dashboard = () => {
  const { inputs, wealthResult, riskScore, assumptions } = useCalculator();
  const configured = wealthResult.isConfigured;
  const empty = isPlanEmpty(inputs);
  const planHealth = useMemo(
    () => (configured ? computePlanHealthScore(inputs, wealthResult, riskScore) : null),
    [configured, inputs, wealthResult, riskScore],
  );
  const recommendations = useMemo(
    () => (planHealth ? generatePlanRecommendations(inputs, wealthResult, planHealth, riskScore) : []),
    [inputs, wealthResult, planHealth, riskScore],
  );
  const trajectory = useMemo(
    () => wealthResult.snapshots.map((snapshot) => ({
      label: `Age ${snapshot.age}`,
      nominal: snapshot.total,
      real: snapshot.realTotal,
    })),
    [wealthResult.snapshots],
  );
  const liabilities = Math.max(0, wealthResult.netWorth - wealthResult.investableNetWorth);
  const reportingCurrency = inputs.reportingCurrency || 'INR';
  const formatValue = (value: number) =>
    formatReportingCurrency(value, reportingCurrency, assumptions.fx, true);

  if (empty) {
    return (
      <div className="space-y-8 pb-8">
        <PageHeader
          eyebrow="Review"
          title="Build the first household plan"
          description="Start with the household record, then add the facts that make a plan and review possible."
          actions={<Link to="/clients?add=1"><Button><Plus size={14} /> Add household</Button></Link>}
        />
        <section className="dashboard-empty-state" aria-label="Getting started">
          <div className="dashboard-empty-state__intro">
            <div className="dashboard-empty-state__icon"><ClipboardList size={22} strokeWidth={1.55} /></div>
            <p className="eyebrow">A considered starting point</p>
            <h2>One household, then a connected plan.</h2>
            <p>Create the relationship first. The balance sheet, goals, risk view and adviser review will then stay connected to the same household.</p>
            <Link to="/clients?add=1"><Button><Plus size={14} /> Create household</Button></Link>
          </div>
          <ol className="dashboard-empty-state__steps">
            <li><span>01</span><div><strong>Set the household</strong><p>Name the relationship and capture the decision makers.</p></div></li>
            <li><span>02</span><div><strong>Map the balance sheet</strong><p>Add assets, liabilities, income and recurring commitments.</p></div></li>
            <li><span>03</span><div><strong>Frame the plan</strong><p>Set goals and risk preferences to unlock the review workspace.</p></div></li>
          </ol>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-8">
      <PageHeader
        eyebrow={inputs.client.name?.trim() || 'Review'}
        title="Plan overview"
        description="A clear view of the household's position, trajectory and next adviser actions."
        actions={<Link to="/clients"><Button variant="secondary">Open households <ArrowRight size={14} /></Button></Link>}
      />

      <section className="dashboard-metric-strip" aria-label="Plan summary">
        <article className="dashboard-metric-card">
          <div className="dashboard-metric-card__icon"><Landmark size={17} strokeWidth={1.7} /></div>
          <span>Net worth</span>
          <strong>{formatValue(wealthResult.netWorth)}</strong>
          <p>{formatValue(liabilities)} in liabilities accounted for</p>
        </article>
        <article className="dashboard-metric-card">
          <div className="dashboard-metric-card__icon"><Target size={17} strokeWidth={1.7} /></div>
          <span>Goal confidence</span>
          <strong>{Math.round(wealthResult.overallGoalSuccessRate * 100)}%</strong>
          <p>{inputs.goals.length ? `${inputs.goals.length} active goal${inputs.goals.length === 1 ? '' : 's'} mapped` : 'Add goals to activate funding analysis'}</p>
        </article>
        <article className="dashboard-metric-card dashboard-metric-card--health">
          <div className="dashboard-metric-card__icon"><ShieldCheck size={17} strokeWidth={1.7} /></div>
          <span>Plan health</span>
          <strong>{planHealth ? `${planHealth.overallScore}/100` : '—'}</strong>
          <p>{planHealth ? planHealth.status.replaceAll('_', ' ').toLowerCase() : 'Complete core inputs to calculate'}</p>
        </article>
      </section>

      <section className="dashboard-overview-grid" aria-label="Plan trajectory and adviser actions">
        <article className="dashboard-trajectory">
          <div className="dashboard-trajectory__heading">
            <div>
              <p className="eyebrow">Long-range view</p>
              <h2>Plan trajectory</h2>
              <p>Projected household wealth in nominal and today’s purchasing-power terms.</p>
            </div>
            <Link to="/retirement" className="dashboard-trajectory__link">Open retirement plan <ArrowRight size={14} /></Link>
          </div>
          <NetWorthEvolutionChart
            data={trajectory}
            ariaLabel="Projected household wealth over the planning horizon"
            summary="Nominal and inflation-adjusted household wealth projection."
          />
          <div className="dashboard-trajectory__footer">
            <span>Projected terminal corpus</span>
            <strong>{formatValue(wealthResult.terminalValue)}</strong>
            <span>{wealthResult.sustainable ? 'Plan remains funded through the selected horizon.' : `Projection depletes around age ${wealthResult.depletionAge ?? '—'}.`}</span>
          </div>
        </article>

        <aside className="dashboard-adviser-rail" aria-label="Adviser action rail">
          <div className="dashboard-adviser-rail__section">
            {planHealth ? <PlanHealthScoreCard health={planHealth} /> : <p className="py-6 text-sm text-muted">Complete the core plan inputs to calculate the current plan position.</p>}
          </div>
          <div className="dashboard-adviser-rail__section dashboard-adviser-rail__queue">
            <PriorityQueue />
          </div>
        </aside>
      </section>

      <section className="dashboard-decision-grid" aria-label="Plan decisions and activity">
        {recommendations.length > 0 && (
          <article className="dashboard-decision-panel dashboard-decision-panel--recommendations" aria-label="Plan attention">
            <RecommendationsList recommendations={recommendations.slice(0, 5)} />
          </article>
        )}
        <article className="dashboard-decision-panel" aria-label="Recent decisions">
          <WhatChangedPanel />
        </article>
      </section>

      <WorkflowFooter
        prev={{ path: '/dossier', label: 'Client Dossier' }}
        next={{ path: '/clients', label: 'Households Directory' }}
        stepIndicator="Step 5 of 5 · Review"
      />
    </div>
  );
};

