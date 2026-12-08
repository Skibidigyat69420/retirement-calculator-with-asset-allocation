import { Check } from 'lucide-react';
import { cn } from '../../lib/utils';
import type { MasterPlanInputs } from '../../types';
import { PLAN_STEPS } from './MasterPlanSidebar';

interface MasterPlanHorizontalStepperProps {
  activeStep: string;
  onSelectStep: (stepId: string) => void;
  inputs: MasterPlanInputs;
}

export function MasterPlanHorizontalStepper({
  activeStep,
  onSelectStep,
  inputs,
}: MasterPlanHorizontalStepperProps) {
  const isStepComplete = (stepId: string): boolean => {
    switch (stepId) {
      case 'profile':
        return Boolean(inputs.client?.name && inputs.currentAge && inputs.retirementAge);
      case 'financials':
        return inputs.assets.length > 0;
      case 'cashflows':
        return inputs.annualIncome > 0 && inputs.monthlyExpenditure > 0;
      case 'goals':
        return inputs.goals.length > 0;
      case 'risk':
        return true;
      case 'assumptions':
        return inputs.inflation > 0;
      case 'results':
        return true;
      default:
        return false;
    }
  };

  const completedCount = PLAN_STEPS.filter((s) => isStepComplete(s.id)).length;
  const progressPercent = Math.round((completedCount / PLAN_STEPS.length) * 100);
  const activeIndex = PLAN_STEPS.findIndex((s) => s.id === activeStep);

  return (
    <section className="plan-journey mb-8" aria-label="Master Plan journey">
      {/* Top progress indicator bar */}
      <div className="plan-journey__header">
        <div>
          <span className="eyebrow">Plan journey</span>
          <p>Step {activeIndex + 1} of {PLAN_STEPS.length} · <strong>{PLAN_STEPS[activeIndex]?.label}</strong></p>
        </div>
        <span className="plan-journey__completion" aria-label={`${completedCount} of ${PLAN_STEPS.length} steps completed`}>
          {progressPercent}% ready
        </span>
      </div>

      {/* Thin continuous horizontal progress bar */}
      <div className="plan-journey__track" aria-hidden="true">
        <div
          className="plan-journey__fill"
          style={{ width: `${Math.max(5, progressPercent)}%` }}
        />
      </div>

      {/* Horizontal step buttons */}
      <nav
        aria-label="Master Plan Progress"
        className="plan-journey__steps"
      >
          <ol className="flex items-stretch min-w-[760px]">
          {PLAN_STEPS.map((step) => {
            const isActive = activeStep === step.id;
            const complete = isStepComplete(step.id);
            const Icon = step.icon;

            return (
              <li key={step.id} className="flex-1 min-w-0">
                <button
                  type="button"
                  onClick={() => onSelectStep(step.id)}
                  aria-current={isActive ? 'step' : undefined}
                  className={cn(
                    'plan-journey__step w-full h-full text-left p-3.5 flex flex-col justify-between transition-all duration-150 cursor-pointer group relative',
                    isActive
                      ? 'is-active text-ink'
                      : 'text-muted hover:text-ink',
                  )}
                >
                  {/* Active top accent bar */}
                  {isActive && (
                    <span className="plan-journey__active-rule" />
                  )}

                  <div className="flex items-center justify-between gap-1 mb-2">
                    <span
                      className={cn(
                        'w-5 h-5 rounded-full flex items-center justify-center text-xs font-mono font-semibold border transition-colors',
                        'plan-journey__marker',
                        complete && !isActive ? 'is-complete' : isActive ? 'is-active' : '',
                      )}
                    >
                      {complete && !isActive ? (
                        <Check size={11} strokeWidth={2.6} />
                      ) : (
                        step.stepNumber
                      )}
                    </span>
                    <Icon
                      size={15}
                      strokeWidth={isActive ? 2 : 1.6}
                      className={cn(
                        'shrink-0 transition-colors',
                        isActive ? 'text-ink' : 'text-faint group-hover:text-muted',
                      )}
                    />
                  </div>

                  <div className="min-w-0">
                    <span
                      className={cn(
                        'block text-xs leading-tight truncate',
                        isActive ? 'font-semibold text-ink' : 'font-medium text-ink/90',
                      )}
                    >
                      {step.label}
                    </span>
                    <span className="block text-xs text-muted truncate mt-0.5">
                      {step.subtitle}
                    </span>
                  </div>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
    </section>
  );
}
