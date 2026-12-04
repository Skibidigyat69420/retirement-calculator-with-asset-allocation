import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { expectedSipReturn, projectCorpusAtAges, runWealthEngine, withReturnShift } from '../src/lib/wealthEngine';
import { getDefaultAssumptions } from '../src/lib/assumptions';
import { createEmptyPlan } from '../src/lib/scenarios';
import { calculateSWP, calculateSustainableSWP, requiredRetirementCorpus } from '../src/lib/calculators';
import type { Goal, MasterPlanInputs } from '../src/types';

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

  it('grows each SIP instalment for the rest of the year it is paid in', () => {
    // ₹1 equity asset pins the equity return at 12%; the SIP is the only real money.
    const inputs = retirementPlan({ assetValue: 1, assetReturn: 12, sip: 50_000 });
    const at60 = corpusAt(inputs, 60);
    const monthly = Math.pow(1.12, 1 / 12) - 1;
    const months = 25 * 12;
    // Start-of-month instalments compounding at an effective 12% a year.
    const closedForm = 50_000 * ((Math.pow(1 + monthly, months) - 1) / monthly) * (1 + monthly);
    assert.ok(Math.abs(at60 - closedForm) / closedForm < 0.001, `engine ${at60} vs closed form ${closedForm}`);
  });

  it('gives the same success rate on every run of the same plan', () => {
    const a = runWealthEngine(retirementPlan(), assumptions).monteCarlo.successRate;
    const b = runWealthEngine(retirementPlan(), assumptions).monteCarlo.successRate;
    assert.equal(a, b);
  });

  it('projects a larger corpus for a later retirement age', () => {
    const projected = projectCorpusAtAges(retirementPlan(), assumptions, [57, 60, 62, 65]);
    assert.ok(projected[57] < projected[60]);
    assert.ok(projected[60] < projected[62]);
    assert.ok(projected[62] < projected[65]);
    assert.ok(Math.abs(projected[60] - corpusAt(retirementPlan(), 60)) < 1);
  });

  const goal = (yearsToGoal: number, targetAmount = 1_000_000): Goal => ({
    id: `g-${yearsToGoal}`, name: `Goal in ${yearsToGoal}y`, targetAmount, yearsToGoal, priority: 'important', inflation: 0, recurring: false,
  });
  const run = (inputs: MasterPlanInputs) => runWealthEngine(inputs, assumptions, undefined, null, 'seed');

  it('funds goals with fractional or zero horizons instead of failing every path', () => {
    const base = run(retirementPlan()).monteCarlo.successRate;
    assert.ok(base > 0, 'base plan has some chance of success');
    for (const years of [0, 2.5, 7.4]) {
      const result = run({ ...retirementPlan(), goals: [goal(years, 10_000)] });
      assert.ok(result.monteCarlo.successRate > 0, `goal at ${years}y should not zero the plan`);
      assert.ok(result.goalResults[0].successRate > 0.9, `small goal at ${years}y is funded (${result.goalResults[0].successRate})`);
    }
  });

  it('flags a goal dated after life expectancy without zeroing the plan', () => {
    const base = run(retirementPlan()).monteCarlo.successRate;
    const result = run({ ...retirementPlan(), goals: [goal(80)] });
    assert.equal(result.goalResults[0].beyondHorizon, true);
    assert.equal(result.goalResults[0].successRate, 0);
    assert.equal(result.monteCarlo.successRate, base);
  });

  it('judges each goal on whether it was paid, not on what was left after paying it', () => {
    // ₹50L growing at 12% for 5 years comfortably covers a ₹60L goal, but
    // leaves less than ₹60L behind once it is paid.
    const inputs = { ...retirementPlan({ sip: 0 }), goals: [goal(5, 6_000_000)] };
    const result = run(inputs);
    assert.ok(result.goalResults[0].successRate > 0.5, `success ${result.goalResults[0].successRate}`);
  });

  it('pays post-retirement goals from the drawdown corpus without selling kept assets', () => {
    const plan = retirementPlan();
    const withHouse: MasterPlanInputs = {
      ...plan,
      assets: [...plan.assets, { id: 'home', name: 'Home', category: 'realestate', value: 10_000_000, returnRate: 7, currency: 'INR', liquidateAtRetirement: false }],
    };
    const houseAt = (inputs: MasterPlanInputs, age: number) =>
      run(inputs).snapshots.find((s) => s.age === age)!.values.realestate;
    // Goal at age 65 (30 years from 35), well after retirement at 60.
    const withGoal = { ...withHouse, goals: [goal(30, 2_000_000)] };
    assert.ok(Math.abs(houseAt(withHouse, 66) - houseAt(withGoal, 66)) < 1, 'kept home is untouched by the goal');
    assert.ok(run(withGoal).snapshots.find((s) => s.age === 66)!.total < run(withHouse).snapshots.find((s) => s.age === 66)!.total);
  });

  it('reports the SIP return the engine actually applies', () => {
    // Holdings in equity set the equity return the SIP earns.
    assert.ok(Math.abs(expectedSipReturn(retirementPlan({ assetReturn: 11 }), assumptions) - 11) < 1e-9);
    // With no equity holdings, the SIP earns the market assumption.
    const noAssets = { ...retirementPlan(), assets: [] };
    assert.ok(Math.abs(expectedSipReturn(noAssets, assumptions) - assumptions.categories.equity.mean * 100) < 1e-9);
  });

  it('scenario return shifts move the projection', () => {
    const inputs = retirementPlan();
    const at60 = (shift: number) => {
      const shifted = withReturnShift(inputs, assumptions, { equity: shift, postRetirement: shift });
      return runWealthEngine(shifted.inputs, shifted.assumptions, undefined, null, 'seed').snapshots.find((s) => s.age === 60)!.total;
    };
    assert.ok(at60(-2) < at60(0));
    assert.ok(at60(0) < at60(2));
    assert.ok(Math.abs(expectedSipReturn(withReturnShift(inputs, assumptions, { equity: 2 }).inputs, assumptions) - 14) < 1e-9);
  });
});

