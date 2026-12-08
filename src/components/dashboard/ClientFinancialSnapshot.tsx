import { ArrowUpRight, Landmark, PiggyBank, Target, WalletCards } from 'lucide-react';
import type { Goal } from '../../types';
import type { WealthEngineResult } from '../../lib/wealthEngine';
import { formatCurrencyCompact } from '../../lib/formatters';

interface ClientFinancialSnapshotProps {
  goals: Goal[];
  wealth: WealthEngineResult;
  currency?: string;
}

const clampPercent = (value: number) => Math.max(0, Math.min(100, Math.round(value)));

export const ClientFinancialSnapshot = ({ goals, wealth, currency = 'INR' }: ClientFinancialSnapshotProps) => {
  const liabilities = Math.max(0, wealth.netWorth - wealth.investableNetWorth);
  const goalRows = goals.slice(0, 3).map((goal) => {
    const result = wealth.goalResults.find((entry) => entry.goal.id === goal.id);
    return {
      id: goal.id,
      name: goal.name || 'Untitled goal',
      timing: `${goal.yearsToGoal} ${goal.yearsToGoal === 1 ? 'year' : 'years'}`,
      progress: clampPercent((result?.successRate ?? goal.successRate ?? 0) * 100),
      target: formatCurrencyCompact(result?.futureValue ?? goal.targetAmount, goal.currency || currency),
    };
  });

  const metrics = [
    { label: 'Net worth', value: wealth.netWorth, icon: WalletCards },
    { label: 'Investable assets', value: wealth.investableNetWorth, icon: PiggyBank },
    { label: 'Liabilities', value: liabilities, icon: Landmark },
  ];

  return (
    <section className="client-financial-snapshot" aria-labelledby="financial-snapshot-title">
      <div className="client-financial-snapshot__intro">
        <div>
          <p className="eyebrow">Financial position</p>
          <h2 id="financial-snapshot-title">The household at a glance</h2>
          <p>Current wealth, available capital, and the goals shaping the next decision.</p>
        </div>
        <span className="client-financial-snapshot__status"><ArrowUpRight size={14} aria-hidden="true" /> Live plan data</span>
      </div>

      <div className="client-financial-snapshot__metrics">
        {metrics.map(({ label, value, icon: Icon }) => (
          <div key={label} className="client-financial-snapshot__metric">
            <Icon size={16} aria-hidden="true" />
            <span>{label}</span>
            <strong>{formatCurrencyCompact(value, currency)}</strong>
          </div>
        ))}
      </div>

      <div className="client-financial-snapshot__goals">
        <div className="client-financial-snapshot__goals-heading">
          <div>
            <Target size={16} aria-hidden="true" />
            <span>Financial plans</span>
          </div>
          <span>{goalRows.length ? `${goalRows.length} active` : 'No goals yet'}</span>
        </div>
        {goalRows.length ? (
          <div className="client-financial-snapshot__goal-list">
            {goalRows.map((goal) => (
              <div key={goal.id} className="client-financial-snapshot__goal">
                <div className="client-financial-snapshot__goal-copy">
                  <strong>{goal.name}</strong>
                  <span>{goal.target} · {goal.timing}</span>
                </div>
                <div className="client-financial-snapshot__goal-progress">
                  <span aria-label={`${goal.name}: ${goal.progress}% success probability`}>{goal.progress}%</span>
                  <div aria-hidden="true"><i style={{ width: `${goal.progress}%` }} /></div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="client-financial-snapshot__empty">Add a goal in the Plan workspace to track its funding probability here.</p>
        )}
      </div>
    </section>
  );
};
