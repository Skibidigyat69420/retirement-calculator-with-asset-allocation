import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, ClipboardList, Compass, Scale, Wallet } from 'lucide-react';
import { PageHeader } from '../components/ui/PageHeader';
import { EmptyState } from '../components/ui/EmptyState';
import { Button } from '../components/ui/Button';
import { useCalculator } from '../context/CalculatorContext';
import { isComplete } from '../lib/riskQuestionnaire';
import { RiskAssessment } from '../components/risk/RiskAssessment';
import { RiskReport } from '../components/risk/RiskReport';
import { RISK_GROUPS } from '../components/risk/assessmentGroups';
import { WorkflowFooter } from '../components/layout/WorkflowFooter';

type RiskMode = 'intro' | 'assessment' | 'report';

/**
 * Risk assessment page. Three modes:
 *  - intro:       no answers yet — an invitation, never a score.
 *  - assessment:  the grouped questionnaire (partial answers resume here).
 *  - report:      the assessment report — only once every question is answered.
 */
export const RiskQuestionnaire = () => {
  const {
    riskAnswers,
    setRiskAnswers,
    riskProfile,
    applyRiskProfileToPlan,
    inputs,
    hasRiskAnswers,
    logDecision,
  } = useCalculator();
  const navigate = useNavigate();
  const complete = isComplete(riskAnswers);

  const [mode, setMode] = useState<RiskMode>(() =>
    complete ? 'report' : hasRiskAnswers ? 'assessment' : 'intro',
  );

  // The report must never render from an incomplete questionnaire.
  const effectiveMode: RiskMode = mode === 'report' && !complete ? 'assessment' : mode;

  const handleApply = () => {
    applyRiskProfileToPlan();
    navigate('/policy?source=risk');
  };

  const handleReset = () => {
    setRiskAnswers({});
    setMode('intro');
  };

  if (effectiveMode === 'intro') {
    return (
      <div className="risk-workspace risk-workspace--intro space-y-6 pb-8">
        <PageHeader
          title="Risk profile"
          eyebrow="Client suitability"
          variant="hero"
          description="The risk profile establishes a recommended risk budget: strategic allocation, volatility constraints and goal-success thresholds. You can accept that starting point, refine it for the client, or write an independent IPS after the assessment."
          actions={<Button variant="outline" onClick={() => navigate('/risk-profiler')}>Create client link</Button>}
        />

        <EmptyState
          display
          icon={ClipboardList}
          title="No assessment yet"
          description="Answer the questionnaire to establish the client's risk budget — fourteen questions across eight dimensions, grouped by ability, attitude and experience. The resulting allocation remains an adviser-reviewed starting point, not an automatic mandate."
          action={
            <Button size="lg" onClick={() => setMode('assessment')}>
              Begin assessment
              <ArrowRight size={16} strokeWidth={1.7} className="ml-2" aria-hidden="true" />
            </Button>
          }
        />

        <section className="risk-intro-dimensions grid grid-cols-1 md:grid-cols-3 gap-x-8">
          {[
            { icon: Wallet, group: RISK_GROUPS[0] },
            { icon: Scale, group: RISK_GROUPS[1] },
            { icon: Compass, group: RISK_GROUPS[2] },
          ].map(({ icon: Icon, group }) => (
            <div key={group.id} className="py-5 border-t border-border">
              <div className="flex items-center gap-2 mb-2">
                <Icon size={15} strokeWidth={1.7} className="text-accent" aria-hidden="true" />
                <span className="text-xs font-semibold text-ink">
                  {group.index}. {group.title}
                </span>
              </div>
              <p className="text-sm text-muted leading-relaxed">{group.description}</p>
            </div>
          ))}
        </section>

        <section className="risk-starting-point" aria-label="Assessment workflow">
          <div><span>01</span><strong>Capture the client’s capacity</strong><p>Income resilience, investment horizon and liquidity needs.</p></div>
          <div><span>02</span><strong>Understand comfort with risk</strong><p>Market experience, loss tolerance and decision behaviour.</p></div>
          <div><span>03</span><strong>Review the risk budget together</strong><p>Use the result as an adviser-reviewed allocation starting point.</p></div>
        </section>

        <p className="text-xs text-faint leading-relaxed">
          This questionnaire is for planning purposes. It does not constitute investment advice.
        </p>
      </div>
    );
  }

  if (effectiveMode === 'assessment') {
    return (
      <div className="risk-workspace risk-workspace--assessment space-y-6 pb-8">
        <PageHeader
          title="Risk questionnaire"
          eyebrow="Client suitability"
          description="Fourteen questions. Answers save as you go, and the result sets the target allocation and risk limits."
          actions={
            <div className="flex gap-2"><Button variant="outline" onClick={() => navigate('/risk-profiler')}>Create client link</Button><Button variant="outline" disabled={!complete} onClick={() => setMode('report')} title={complete ? undefined : 'Answer every question to view the report'}>View report<ArrowRight size={15} strokeWidth={1.7} className="ml-1.5" aria-hidden="true" /></Button></div>
          }
        />

        <RiskAssessment
          riskAnswers={riskAnswers}
          setRiskAnswers={setRiskAnswers}
          onLogDecision={logDecision}
          onViewReport={() => setMode('report')}
        />
      </div>
    );
  }

  return (
    <div className="risk-workspace risk-workspace--report space-y-6 pb-8">
      <div className="flex items-center justify-between gap-4">
        <div className="text-xs font-semibold text-ink">Risk Profile · Assessment Report</div>
        <div className="text-xs text-faint font-mono tabular-nums">
          {new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
        </div>
      </div>

      <RiskReport
        riskAnswers={riskAnswers}
        riskProfile={riskProfile}
        inputs={inputs}
        onApply={handleApply}
        onEdit={() => setMode('assessment')}
        onReset={handleReset}
      />

      <WorkflowFooter
        prev={{ path: '/', label: 'IPS desk' }}
        next={{ path: '/policy?source=risk', label: 'Policy & IPS' }}
        flowHint="Risk profile establishes a recommended risk budget; use Policy & IPS to accept it, customise it, or create a standalone mandate."
      />
    </div>
  );
};
