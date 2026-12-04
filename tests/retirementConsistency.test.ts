import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { projectCorpusAtAges, runWealthEngine } from '../src/lib/wealthEngine';
import { getDefaultAssumptions } from '../src/lib/assumptions';
import { createEmptyPlan } from '../src/lib/scenarios';
import { calculateSWP, calculateSustainableSWP, requiredRetirementCorpus } from '../src/lib/calculators';
import type { MasterPlanInputs } from '../src/types';

const assumptions = getDefaultAssumptions();

function retirementPlan(overrides: {
  liquidate?: boolean;
  postRetirementReturn?: number;
  assetValue?: number;
  assetReturn?: number;
  currentAge?: number;
  sip?: number;
} = {}): MasterPlanInputs {
  const plan = createEmptyPlan();
  return {
    ...plan,
    currentAge: overrides.currentAge ?? 35,
    retirementAge: 60,
    lifeExpectancy: 85,
    inflation: 6,
    assets: [{
      id: 'eq',
      name: 'Equity portfolio',
      category: 'equity',
      value: overrides.assetValue ?? 5_000_000,
      returnRate: overrides.assetReturn ?? 12,
      currency: 'INR',
      liquidateAtRetirement: overrides.liquidate ?? true,
    }],
    sip: { ...plan.sip, amount: overrides.sip ?? 50_000, stepUp: 0, equitySplit: 100, debtSplit: 0 },
    swp: { ...plan.swp, monthlyNeedToday: 100_000, postRetirementReturn: overrides.postRetirementReturn ?? 8, taxRate: 0, startAge: 60, endAge: 85 },
  };
}

const corpusAt = (inputs: MasterPlanInputs, age: number) =>
  runWealthEngine(inputs, assumptions, undefined, null, 'seed').snapshots.find((s) => s.age === age)!.total;

describe('retirement consistency', () => {
  it('does not double-count assets that are kept (not liquidated) at retirement', () => {
    const liquidated = corpusAt(retirementPlan({ liquidate: true }), 60);
    const retained = corpusAt(retirementPlan({ liquidate: false }), 60);
    assert.ok(Math.abs(liquidated - retained) < 1, `liquidated ${liquidated} vs retained ${retained}`);
  });

  it('uses the post-retirement return for the drawdown corpus', () => {
    const at70 = (post: number) => corpusAt(retirementPlan({ postRetirementReturn: post }), 70);
    assert.ok(at70(4) < at70(8), 'a lower post-retirement return leaves less money');
    assert.ok(at70(8) < at70(12), 'a higher post-retirement return leaves more money');
  });

  it('a corpus exactly equal to the required corpus lasts the full horizon in both the schedule and the engine', () => {
    const needAtRetirement = 100_000 * 1.06; // one year of inflation from age 59 to 60
    const required = requiredRetirementCorpus(needAtRetirement * 12, 8, 6, 25);

    const schedule = calculateSWP(required, needAtRetirement, 8, 6, 0, 25);
    assert.equal(schedule.sustainable, true);
    assert.equal(schedule.yearlyData.length, 25);
    assert.ok(schedule.yearlyData[24].corpusLeft < 10, `final balance ${schedule.yearlyData[24].corpusLeft}`);

    // Engine: one accumulation year at 12% lands exactly on the required corpus at 60.
    const funded = retirementPlan({ currentAge: 59, sip: 0, assetValue: (required * 1.0001) / 1.12 });
    const fundedResult = runWealthEngine(funded, assumptions, undefined, null, 'seed');
    assert.equal(fundedResult.depletionAge, null);

    const short = retirementPlan({ currentAge: 59, sip: 0, assetValue: (required * 0.9) / 1.12 });
    const shortResult = runWealthEngine(short, assumptions, undefined, null, 'seed');
    const shortSchedule = calculateSWP(required * 0.9, needAtRetirement, 8, 6, 0, 25);
    assert.ok(shortResult.depletionAge !== null);
    assert.equal(shortResult.depletionAge, 60 + (shortSchedule.depletionYear as number) - 1);
  });

  it('sustainable SWP is the exact inverse of the required corpus', () => {
    const corpus = 100_000_000;
    const { monthlyWithdrawal } = calculateSustainableSWP(corpus, 8, 6, 0, 25);
    const back = requiredRetirementCorpus(monthlyWithdrawal * 12, 8, 6, 25);
    assert.ok(Math.abs(back - corpus) / corpus < 1e-6);
  });

  it('projects a larger corpus for a later retirement age', () => {
    const projected = projectCorpusAtAges(retirementPlan(), assumptions, [57, 60, 62, 65]);
    assert.ok(projected[57] < projected[60]);
    assert.ok(projected[60] < projected[62]);
    assert.ok(projected[62] < projected[65]);
    assert.ok(Math.abs(projected[60] - corpusAt(retirementPlan(), 60)) < 1);
  });
});
