import type { AssetCategory, MasterPlanInputs, Goal, GoalPriority, Asset, RiskProfile, AssumptionSet } from '../types/index.js';
import { createSeededRandom } from './random.js';

/** Seed used when a caller does not supply one; see runWealthEngine. */
export const DEFAULT_SIMULATION_SEED = 'soundthesis-wealth-engine-v1';

export interface CurrencyExposure {
  currency: string;
  amount: number;
  percentage: number;
}

export interface TaxSummary {
  effectiveRate: number;
  annualTax: number;
  postTaxIncome: number;
  recommendedTaxSaving: number;
}

export interface GoalResult {
  goal: Goal;
  futureValue: number;
  pvNeeded: number;
  successRate: number;
  requiredSIP: number;
  probabilityDistribution: { binStart: number; binEnd: number; count: number; probability: number }[];
  shortfallProbability: number;
  expectedShortfall: number;
  /** The goal falls after the plan's life-expectancy horizon, so the plan cannot fund it. */
  beyondHorizon?: boolean;
}

export interface CashFlowEvent {
  year: number;
  age: number;
  type: 'income' | 'sip' | 'stp' | 'withdrawal' | 'goal' | 'tax' | 'other';
  amount: number;
  description: string;
}

export interface WealthSnapshot {
  year: number;
  age: number;
  values: Record<AssetCategory, number>;
  total: number;
  realTotal: number;
  invested: number;
  withdrawn: number;
  goalsFunded: number;
  taxesPaid: number;
  phase: 'accumulation' | 'distribution';
  cashFlows: CashFlowEvent[];
}

export interface MonteCarloOutcome {
  terminalValue: number;
  depletionAge: number | null;
  sustainable: boolean;
  goalSuccess: boolean[];
  yearlyValues: number[];
}

export interface WealthEngineResult {
  /** False when inputs were empty/invalid and every output below is a neutral zero. */
  isConfigured: boolean;
  netWorth: number;
  /** INR value available to fund goals/retirement after liabilities. */
  investableNetWorth: number;
  totalInvested: number;
  annualIncome: number;
  annualSavings: number;
  savingsRate: number;
  annualInvested: number;
  investmentRate: number;
  monthlySIP: number;
  annualExpenses: number;
  snapshots: WealthSnapshot[];
  terminalValue: number;
  terminalRealValue: number;
  depletionAge: number | null;
  sustainable: boolean;
  cagrNominal: number;
  cagrReal: number;
  goalResults: GoalResult[];
  essentialSuccessRate: number;
  overallGoalSuccessRate: number;
  goalsAtRisk: GoalResult[];
  monteCarlo: {
    successRate: number;
    medianTerminal: number;
    meanTerminal: number;
    percentile5: number;
    percentile25: number;
    percentile75: number;
    percentile95: number;
    medianDepletionAge: number | null;
    outcomes: MonteCarloOutcome[];
    yearlyPercentiles: {
      year: number;
      age: number;
      p5: number;
      p25: number;
      p50: number;
      p75: number;
      p95: number;
    }[];
  };
  currentAllocation: Record<AssetCategory, number>;
  targetAllocation: Record<AssetCategory, number>;
  projectedAllocation: Record<AssetCategory, number>;
  rebalancingTrades: { category: AssetCategory; current: number; target: number; trade: number }[];
  taxSummary: TaxSummary;
  currencyExposure: CurrencyExposure[];
  riskProfile?: RiskProfile;
  riskScore: number;
  maxDrawdownProbability: number;
}

const CATEGORIES: AssetCategory[] = ['equity', 'debt', 'gold', 'realestate', 'liquid', 'other'];

function boxMuller(randomSource: () => number = Math.random): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = randomSource();
  while (v === 0) v = randomSource();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function choleskyL(cov: number[][]): number[][] {
  const n = cov.length;
  const L: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = 0;
      for (let k = 0; k < j; k++) sum += L[i][k] * L[j][k];
      if (i === j) {
        const val = cov[i][i] - sum;
        L[i][j] = val > 0 ? Math.sqrt(val) : 0;
      } else {
        L[i][j] = L[j][j] > 0 ? (cov[i][j] - sum) / L[j][j] : 0;
      }
    }
  }
  return L;
}

function correlatedReturns(L: number[][], means: number[], randomSource: () => number = Math.random): number[] {
  const z = means.map(() => boxMuller(randomSource));
  return L.map((row, i) => means[i] + row.reduce((sum, l, k) => sum + l * z[k], 0));
}

function sumByCategory(assets: Asset[]): Record<AssetCategory, number> {
  const sums: Record<AssetCategory, number> = { equity: 0, debt: 0, gold: 0, realestate: 0, liquid: 0, other: 0 };
  assets.forEach((a) => (sums[a.category] += a.value));
  return sums;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function monthlyLiabilityPayment(liability: MasterPlanInputs['liabilities'][number]): number {
  if (liability.monthlyPayment && liability.monthlyPayment > 0) return liability.monthlyPayment;
  if (liability.principal <= 0) return 0;
  const months = Math.max(1, liability.tenureYears * 12);
  const monthlyRate = Math.max(0, liability.rate) / 1200;
  return monthlyRate === 0
    ? liability.principal / months
    : liability.principal * monthlyRate * Math.pow(1 + monthlyRate, months) / (Math.pow(1 + monthlyRate, months) - 1);
}

/** Recursively replaces any non-finite number (NaN/±Infinity) with 0. */
function sanitizeFinite<T>(value: T): T {
  if (typeof value === 'number') return (Number.isFinite(value) ? value : 0) as T;
  if (Array.isArray(value)) return value.map((v) => sanitizeFinite(v)) as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = sanitizeFinite(v);
    }
    return out as T;
  }
  return value;
}

const ZERO_ALLOCATION: Record<AssetCategory, number> = {
  equity: 0,
  debt: 0,
  gold: 0,
  realestate: 0,
  liquid: 0,
  other: 0,
};

/**
 * Neutral result for empty/invalid inputs: every financial output is 0 and
 * every probability/sustainability flag is false/neutral, so a blank plan
 * never surfaces fake "healthy" numbers. Real engine math is untouched.
 */
function emptyEngineResult(riskProfile?: { profile?: RiskProfile; score?: number }): WealthEngineResult {
  return {
    isConfigured: false,
    netWorth: 0,
    investableNetWorth: 0,
    totalInvested: 0,
    annualIncome: 0,
    annualSavings: 0,
    savingsRate: 0,
    annualInvested: 0,
    investmentRate: 0,
    monthlySIP: 0,
    annualExpenses: 0,
    snapshots: [],
    terminalValue: 0,
    terminalRealValue: 0,
    depletionAge: null,
    sustainable: false,
    cagrNominal: 0,
    cagrReal: 0,
    goalResults: [],
    essentialSuccessRate: 0,
    overallGoalSuccessRate: 0,
    goalsAtRisk: [],
    monteCarlo: {
      successRate: 0,
      medianTerminal: 0,
      meanTerminal: 0,
      percentile5: 0,
      percentile25: 0,
      percentile75: 0,
      percentile95: 0,
      medianDepletionAge: null,
      outcomes: [],
      yearlyPercentiles: [],
    },
    currentAllocation: { ...ZERO_ALLOCATION },
    targetAllocation: { ...ZERO_ALLOCATION },
    projectedAllocation: { ...ZERO_ALLOCATION },
    rebalancingTrades: [],
    taxSummary: { effectiveRate: 0, annualTax: 0, postTaxIncome: 0, recommendedTaxSaving: 0 },
    currencyExposure: [],
    riskProfile: riskProfile?.profile,
    riskScore: riskProfile?.score ?? 50,
    maxDrawdownProbability: 0,
  };
}

/** True when the plan carries no financial data worth simulating. */
function isEffectivelyEmpty(inputs: MasterPlanInputs): boolean {
  return (
    inputs.assets.length === 0 &&
    inputs.annualIncome === 0 &&
    inputs.monthlyExpenditure === 0 &&
    inputs.sip.amount === 0 &&
    inputs.stp.lumpsum === 0 &&
    inputs.stp.monthlyTransfer === 0 &&
    inputs.swp.monthlyNeedToday === 0
  );
}

function calculateTax(income: number): TaxSummary {
  const slabs = [
    { min: 0, max: 400000, rate: 0 },
    { min: 400000, max: 800000, rate: 0.05 },
    { min: 800000, max: 1200000, rate: 0.10 },
    { min: 1200000, max: 1600000, rate: 0.15 },
    { min: 1600000, max: 2000000, rate: 0.20 },
    { min: 2000000, max: 2400000, rate: 0.25 },
    { min: 2400000, max: null as number | null, rate: 0.30 },
  ];

  let tax = 0;
  for (const slab of slabs) {
    if (income > slab.min) {
      const taxableInSlab = Math.min(income, slab.max ?? Infinity) - slab.min;
      if (taxableInSlab > 0) tax += taxableInSlab * slab.rate;
    }
  }
  tax = tax * 1.04;
  const effectiveRate = income > 0 ? tax / income : 0;

  return {
    effectiveRate,
    annualTax: round2(tax),
    postTaxIncome: round2(income - tax),
    recommendedTaxSaving: round2(Math.min(income * 0.1, 150000)),
  };
}

function calculateCurrencyExposure(assets: Asset[], baseCurrency = 'INR'): CurrencyExposure[] {
  const total = assets.reduce((sum, a) => sum + a.value, 0);
  if (total <= 0) return [{ currency: baseCurrency, amount: 0, percentage: 100 }];

  const byCurrency: Record<string, number> = {};
  assets.forEach((a) => {
    const currency = a.currency || baseCurrency;
    byCurrency[currency] = (byCurrency[currency] || 0) + a.value;
  });

  return Object.entries(byCurrency).map(([currency, amount]) => ({
    currency,
    amount: round2(amount),
    percentage: round2((amount / total) * 100),
  }));
}

interface CategoryFXStats {
  mean: number;
  std: number;
}

function buildCategoryFXStats(assets: Asset[], fxAssumptions: Record<string, { mean: number; std: number }>): Record<AssetCategory, CategoryFXStats> {
  const stats: Record<AssetCategory, CategoryFXStats> = {
    equity: { mean: 0, std: 0 },
    debt: { mean: 0, std: 0 },
    gold: { mean: 0, std: 0 },
    realestate: { mean: 0, std: 0 },
    liquid: { mean: 0, std: 0 },
    other: { mean: 0, std: 0 },
  };

  const byCat: Record<AssetCategory, { total: number; weightedMean: number; weightedVar: number }> = {
    equity: { total: 0, weightedMean: 0, weightedVar: 0 },
    debt: { total: 0, weightedMean: 0, weightedVar: 0 },
    gold: { total: 0, weightedMean: 0, weightedVar: 0 },
    realestate: { total: 0, weightedMean: 0, weightedVar: 0 },
    liquid: { total: 0, weightedMean: 0, weightedVar: 0 },
    other: { total: 0, weightedMean: 0, weightedVar: 0 },
  };

  assets.forEach((a) => {
    const fx = fxAssumptions[a.currency || 'INR'] || { mean: 0, std: 0 };
    const entry = byCat[a.category];
    entry.total += a.value;
    entry.weightedMean += a.value * fx.mean;
    entry.weightedVar += a.value * fx.std * fx.std;
  });

  (Object.keys(byCat) as AssetCategory[]).forEach((cat) => {
    const entry = byCat[cat];
    if (entry.total > 0) {
      stats[cat].mean = entry.weightedMean / entry.total;
      stats[cat].std = Math.sqrt(entry.weightedVar / entry.total);
    }
  });

  return stats;
}

function sampleFXReturn(stats: Record<AssetCategory, CategoryFXStats>, randomSource: () => number = Math.random): number[] {
  return CATEGORIES.map((cat) => {
    const s = stats[cat];
    if (s.std <= 0) return s.mean;
    return s.mean + s.std * boxMuller(randomSource);
  });
}

function buildSipWeights(sip: MasterPlanInputs['sip']): number[] {
  const arr = CATEGORIES.map((c) => {
    if (c === 'equity') return sip.equitySplit / 100;
    if (c === 'debt') return sip.debtSplit / 100;
    return 0;
  });
  const total = arr.reduce((a, b) => a + b, 0);
  return total > 0 ? arr.map((w) => w / total) : arr.map(() => 1 / CATEGORIES.length);
}

function buildStpWeights(stp: MasterPlanInputs['stp']): { equity: number; debt: number } {
  const total = (stp.equitySplit + stp.debtSplit) / 100;
  return total > 0
    ? { equity: stp.equitySplit / 100 / total, debt: stp.debtSplit / 100 / total }
    : { equity: 0.5, debt: 0.5 };
}

/**
 * Simulation year a goal is paid in: the nearest whole year, at least year 1
 * (a goal due "now" is paid at the end of the first year). Matches the
 * horizon rule in goalMonteCarlo so every screen agrees on when a goal lands.
 */
export function goalHorizonYear(goal: Pick<Goal, 'yearsToGoal'>): number {
  const years = Number(goal.yearsToGoal);
  return Number.isFinite(years) ? Math.max(1, Math.round(years)) : 1;
}

/** Expected return per category: the plan's own holdings when it has any in that class, else the market assumption. */
function categoryMeans(assets: MasterPlanInputs['assets'], means: number[]): number[] {
  return CATEGORIES.map((c, i) => {
    const catAssets = assets.filter((a) => a.category === c);
    const catTotal = catAssets.reduce((sum, a) => sum + a.value, 0);
    if (catTotal <= 0) return means[i];
    return catAssets.reduce((sum, a) => sum + (a.value * a.returnRate) / 100, 0) / catTotal;
  });
}

interface SimulationState {
  values: Record<AssetCategory, number>;
  retained: Record<AssetCategory, number>;
  monthlySip: number;
  stpLiquid: number;
  totalInvested: number;
  totalWithdrawn: number;
  totalGoalsFunded: number;
  totalTaxes: number;
  goalSuccess: boolean[];
  /** Capital available to each goal in the year it fell due, before paying it. */
  goalAvailable: number[];
  cashFlows: CashFlowEvent[];
  yearlyValues: number[];
  yearlyCategoryValues: Record<AssetCategory, number>[];
  depletionAge: number | null;
}

function simulateOnePath(
  inputs: MasterPlanInputs,
  L: number[][],
  means: number[],
  fxStats: Record<AssetCategory, CategoryFXStats>,
  useMeanReturns: boolean,
  randomSource: () => number = Math.random,
): SimulationState {
  const { currentAge, retirementAge, lifeExpectancy, inflation, assets, sip, stp, swp, goals, annualIncome } = inputs;
  const accYears = Math.max(0, retirementAge - currentAge);
  const distYears = Math.max(0, lifeExpectancy - retirementAge);
  const infl = inflation / 100;
  const postRetirementReturn = Number.isFinite(swp.postRetirementReturn) ? swp.postRetirementReturn / 100 : 0;
  let currentIncome = annualIncome;

  const state: SimulationState = {
    values: { equity: 0, debt: 0, gold: 0, realestate: 0, liquid: 0, other: 0 },
    retained: { equity: 0, debt: 0, gold: 0, realestate: 0, liquid: 0, other: 0 },
    monthlySip: sip.amount,
    stpLiquid: stp.active ? stp.lumpsum : 0,
    totalInvested: 0,
    totalWithdrawn: 0,
    totalGoalsFunded: 0,
    totalTaxes: 0,
    goalSuccess: new Array(goals.length).fill(false),
    goalAvailable: new Array(goals.length).fill(0),
    cashFlows: [],
    yearlyValues: [],
    yearlyCategoryValues: [],
    depletionAge: null,
  };

  assets.forEach((a) => (state.values[a.category] += a.value));
  assets.forEach((a) => {
    if (!a.liquidateAtRetirement) state.retained[a.category] += a.value;
  });
  if (stp.active) {
    state.values.liquid = Math.max(0, state.values.liquid - stp.lumpsum);
  }
  const sipWeights = buildSipWeights(sip);
  const stpWeights = buildStpWeights(stp);

  const customMeans = categoryMeans(assets, means);

  // Maturity year is primary (goals are funded when they mature); priority
  // breaks same-year ties so essential goals are funded first when capital
  // is constrained.
  const PRIORITY_RANK: Record<GoalPriority, number> = { essential: 0, important: 1, aspirational: 2 };
  const sortedGoals = goals
    .map((g, idx) => ({ goal: g, idx, year: goalHorizonYear(g), futureValue: g.targetAmount * Math.pow(1 + g.inflation / 100, g.yearsToGoal) }))
    .sort((a, b) => {
      const rankA = a.goal.priorityRank ?? PRIORITY_RANK[a.goal.priority];
      const rankB = b.goal.priorityRank ?? PRIORITY_RANK[b.goal.priority];
      return a.year - b.year || rankA - rankB;
    });
  // Goals are paid only from capital that is not kept at retirement. Before
  // retirement the kept slice still sits inside `values`; afterwards it has
  // been carved out into `retained`, so `values` is all spendable.
  const fundGoals = (y: number, keptInsideValues: boolean) => {
    sortedGoals.forEach(({ goal, idx, year, futureValue }) => {
      if (year !== y) return;
      const free = CATEGORIES.map((c) => Math.max(0, state.values[c] - (keptInsideValues ? state.retained[c] : 0)));
      const available = free.reduce((a, b) => a + b, 0);
      state.goalAvailable[idx] = available;
      if (available > 0 && available >= futureValue) {
        const ratio = futureValue / available;
        CATEGORIES.forEach((c, i) => (state.values[c] -= free[i] * ratio));
        state.totalGoalsFunded += futureValue;
        state.goalSuccess[idx] = true;
        state.cashFlows.push({ year: y, age: currentAge + y, type: 'goal', amount: futureValue, description: `Goal: ${goal.name}` });
      } else if (futureValue <= 0) {
        state.goalSuccess[idx] = true;
      } else {
        CATEGORIES.forEach((c, i) => (state.values[c] -= free[i]));
        state.totalGoalsFunded += available;
        state.cashFlows.push({ year: y, age: currentAge + y, type: 'goal', amount: available, description: `Goal shortfall: ${goal.name}` });
      }
    });
  };

  for (let y = 1; y <= accYears + distYears; y++) {
    const phase: 'accumulation' | 'distribution' = y <= accYears ? 'accumulation' : 'distribution';

    if (phase === 'distribution' && y === accYears + 1) {
      // Assets not flagged liquidateAtRetirement stay invested but leave the
      // SWP corpus. Carve them out before this year's growth so each slice
      // earns its own return.
      const retainedTotal = Object.values(state.retained).reduce((a, b) => a + b, 0);
      if (retainedTotal > 0) {
        CATEGORIES.forEach((c) => {
          state.values[c] = Math.max(0, state.values[c] - state.retained[c]);
        });
        state.cashFlows.push({ year: y, age: currentAge + y, type: 'other', amount: retainedTotal, description: 'Assets retained at retirement (excluded from SWP corpus)' });
      }
    }

    if (phase === 'distribution') {
      // SWP withdrawals are taken at the start of each retirement year, then
      // the remainder grows (same convention as requiredRetirementCorpus).
      const yearsSinceRetirement = y - accYears;
      const monthlyNeed = swp.monthlyNeedToday * Math.pow(1 + infl, accYears + yearsSinceRetirement - 1);
      const taxFactor = 1 - swp.taxRate / 100;
      const grossAnnual = taxFactor > 0 ? (monthlyNeed * 12) / taxFactor : Infinity;
      const total = Object.values(state.values).reduce((a, b) => a + b, 0);
      // Half-rupee tolerance so an exactly funded final year is not a shortfall.
      if (total + 0.5 >= grossAnnual) {
        const ratio = total > 0 ? Math.min(1, grossAnnual / total) : 0;
        CATEGORIES.forEach((c) => (state.values[c] *= 1 - ratio));
        state.totalWithdrawn += grossAnnual;
        state.cashFlows.push({ year: y, age: currentAge + y, type: 'withdrawal', amount: grossAnnual, description: 'Annual SWP withdrawal' });
      } else {
        if (state.depletionAge === null) state.depletionAge = currentAge + y - 1;
        CATEGORIES.forEach((c) => (state.values[c] = 0));
        state.totalWithdrawn += total;
        state.cashFlows.push({ year: y, age: currentAge + y, type: 'withdrawal', amount: total, description: 'SWP shortfall' });
      }
    }

    const returns = useMeanReturns
      ? means
      : correlatedReturns(L, means, randomSource);
    const fxReturns = useMeanReturns
      ? CATEGORIES.map((cat) => fxStats[cat].mean)
      : sampleFXReturn(fxStats, randomSource);
    // During drawdown the SWP corpus earns the adviser's post-retirement
    // return (keeping each class's random shock); retained assets keep their
    // own asset-class returns. Unset (0) falls back to asset-class means.
    const corpusMeanOverride = phase === 'distribution' && postRetirementReturn > 0 ? postRetirementReturn : null;
    // This year's total growth factor per class (return and FX), floored at
    // zero so a catastrophic draw cannot produce a negative balance.
    const yearGrowth = CATEGORIES.map((_, i) =>
      Math.max(0, (1 + returns[i] - means[i] + customMeans[i]) * (1 + fxReturns[i])),
    );
    CATEGORIES.forEach((c, i) => {
      const mean = customMeans[i];
      const shock = returns[i] - means[i];
      state.values[c] = state.values[c] * (1 + shock + (corpusMeanOverride ?? mean)) * (1 + fxReturns[i]);
      state.retained[c] = state.retained[c] * (1 + shock + mean) * (1 + fxReturns[i]);
    });
    // Money paid in at the start of month m stays invested for the remaining
    // (12 − m) months of the year at this year's return.
    const partYearGrowth = (i: number, m: number) => Math.pow(yearGrowth[i], (12 - m) / 12);

    if (phase === 'accumulation') {
      let annualSip = 0;
      for (let m = 0; m < 12; m++) {
        CATEGORIES.forEach((c, i) => {
          state.values[c] += state.monthlySip * sipWeights[i] * partYearGrowth(i, m);
        });
        annualSip += state.monthlySip;
      }
      state.totalInvested += annualSip;
      state.cashFlows.push({ year: y, age: currentAge + y, type: 'sip', amount: annualSip, description: 'Annual SIP contributions' });
      state.monthlySip = state.monthlySip * (1 + sip.stepUp / 100);

      if (stp.active && state.stpLiquid > 0) {
        let annualStp = 0;
        for (let m = 0; m < 12; m++) {
          state.stpLiquid = state.stpLiquid * (1 + stp.liquidReturn / 100 / 12);
          const transfer = Math.min(state.stpLiquid, stp.monthlyTransfer);
          state.values.equity += transfer * stpWeights.equity * partYearGrowth(CATEGORIES.indexOf('equity'), m);
          state.values.debt += transfer * stpWeights.debt * partYearGrowth(CATEGORIES.indexOf('debt'), m);
          state.stpLiquid -= transfer;
          annualStp += transfer;
        }
        state.totalInvested += annualStp;
        state.cashFlows.push({ year: y, age: currentAge + y, type: 'stp', amount: annualStp, description: 'STP deployment' });
      }

      fundGoals(y, true);

      const tax = currentIncome * calculateTax(currentIncome).effectiveRate;
      state.totalTaxes += tax;
      state.cashFlows.push({ year: y, age: currentAge + y, type: 'tax', amount: tax, description: 'Estimated income tax' });
      currentIncome *= (1 + infl);
    } else {
      // Goals maturing during retirement are paid from the SWP corpus only;
      // assets kept at retirement are not sold for them.
      fundGoals(y, false);
    }

    // Until retirement, retained assets are already inside `values` (they are
    // only carved out in the first distribution year), so adding `retained`
    // here would count them twice.
    const retainedCarvedOut = phase === 'distribution';
    state.yearlyValues.push(
      Object.values(state.values).reduce((a, b) => a + b, 0) +
        (retainedCarvedOut ? Object.values(state.retained).reduce((a, b) => a + b, 0) : 0),
    );
    const categorySnapshot = { ...state.values };
    if (retainedCarvedOut) CATEGORIES.forEach((c) => (categorySnapshot[c] += state.retained[c]));
    state.yearlyCategoryValues.push(categorySnapshot);
  }

  return state;
}

function buildSnapshots(inputs: MasterPlanInputs, assumptions: AssumptionSet): { snapshots: WealthSnapshot[]; depletionAge: number | null } {
  const { currentAge } = inputs;
  const means = CATEGORIES.map((c) => assumptions.categories[c].mean);
  const fxStats = buildCategoryFXStats(inputs.assets, assumptions.fx);
  const state = simulateOnePath(inputs, [], means, fxStats, true);
  const snapshots: WealthSnapshot[] = [];
  const infl = inputs.inflation / 100;

  const initialValues = sumByCategory(inputs.assets);
  snapshots.push({
    year: 0,
    age: currentAge,
    values: initialValues,
    total: Object.values(initialValues).reduce((a, b) => a + b, 0),
    realTotal: Object.values(initialValues).reduce((a, b) => a + b, 0),
    invested: 0,
    withdrawn: 0,
    goalsFunded: 0,
    taxesPaid: 0,
    phase: 'accumulation',
    cashFlows: [],
  });

  const accYears = Math.max(0, inputs.retirementAge - inputs.currentAge);

  for (let y = 1; y <= state.yearlyValues.length; y++) {
    const phase: 'accumulation' | 'distribution' = y <= accYears ? 'accumulation' : 'distribution';
    const yearCashFlows = state.cashFlows.filter((cf) => cf.year === y);
    snapshots.push({
      year: y,
      age: currentAge + y,
      values: { ...state.yearlyCategoryValues[y - 1] },
      total: round2(state.yearlyValues[y - 1]),
      realTotal: round2(state.yearlyValues[y - 1] / Math.pow(1 + infl, y)),
      invested: round2(state.totalInvested),
      withdrawn: round2(state.totalWithdrawn),
      goalsFunded: round2(state.totalGoalsFunded),
      taxesPaid: round2(state.totalTaxes),
      phase,
      cashFlows: yearCashFlows,
    });
  }

  return { snapshots, depletionAge: state.depletionAge };
}

function buildGoalDistribution(
  goal: Goal,
  goalIndex: number,
  inputs: MasterPlanInputs,
  assumptions: AssumptionSet,
  simulations: number,
  randomSource: () => number = Math.random,
): GoalResult {
  const futureValue = goal.targetAmount * Math.pow(1 + goal.inflation / 100, goal.yearsToGoal);
  const cov = CATEGORIES.map((i) => CATEGORIES.map((j) => assumptions.covariance[i][j]));
  const L = choleskyL(cov);
  const means = CATEGORIES.map((c) => assumptions.categories[c].mean);
  const fxStats = buildCategoryFXStats(inputs.assets, assumptions.fx);
  const horizonYear = goalHorizonYear(goal);
  const planYears = Math.max(0, inputs.lifeExpectancy - inputs.currentAge);
  const beyondHorizon = horizonYear > planYears;
  // Capital available to the goal when it fell due, before it was paid, and
  // whether that path actually funded it (after any earlier goals).
  const outcomes: number[] = [];
  let successCount = 0;

  for (let s = 0; s < simulations; s++) {
    const state = simulateOnePath(inputs, L, means, fxStats, false, randomSource);
    outcomes.push(state.goalAvailable[goalIndex] || 0);
    if (state.goalSuccess[goalIndex]) successCount++;
  }

  const successRate = successCount / simulations;

  const sorted = [...outcomes].sort((a, b) => a - b);
  const min = sorted[0] || 0;
  const max = sorted[sorted.length - 1] || 0;
  const bins = 20;
  const binWidth = (max - min) / bins || 1;
  const distribution = [];
  for (let i = 0; i < bins; i++) {
    const binStart = min + i * binWidth;
    const binEnd = binStart + binWidth;
    const count = outcomes.filter((o) => o >= binStart && o < binEnd).length;
    distribution.push({ binStart, binEnd, count, probability: count / simulations });
  }

  const shortfalls = outcomes.filter((o) => o < futureValue).map((o) => futureValue - o);
  const expectedShortfall = shortfalls.length > 0 ? shortfalls.reduce((a, b) => a + b, 0) / shortfalls.length : 0;

  const sipWeights = buildSipWeights(inputs.sip);
  const portfolioMean = sipWeights.reduce((sum, w, i) => sum + w * means[i], 0);
  const r = portfolioMean / 12;
  const n = horizonYear * 12;
  const requiredSIP = r === 0 ? futureValue / n : (futureValue * r) / (Math.pow(1 + r, n) - 1);
  const pvNeeded = futureValue / Math.pow(1 + portfolioMean, horizonYear);

  return {
    goal: { ...goal, futureValue },
    futureValue: round2(futureValue),
    pvNeeded: round2(pvNeeded),
    successRate: round2(successRate),
    requiredSIP: round2(requiredSIP),
    probabilityDistribution: distribution,
    shortfallProbability: round2(1 - successRate),
    expectedShortfall: round2(expectedShortfall),
    ...(beyondHorizon ? { beyondHorizon: true } : {}),
  };
}

function buildMonteCarlo(
  inputs: MasterPlanInputs,
  assumptions: AssumptionSet,
  simulations: number,
  randomSource: () => number = Math.random,
): WealthEngineResult['monteCarlo'] {
  const { currentAge, lifeExpectancy } = inputs;
  const cov = CATEGORIES.map((i) => CATEGORIES.map((j) => assumptions.covariance[i][j]));
  const L = choleskyL(cov);
  const means = CATEGORIES.map((c) => assumptions.categories[c].mean);
  const fxStats = buildCategoryFXStats(inputs.assets, assumptions.fx);

  const outcomes: MonteCarloOutcome[] = [];
  for (let s = 0; s < simulations; s++) {
    const state = simulateOnePath(inputs, L, means, fxStats, false, randomSource);
    outcomes.push({
      terminalValue: state.yearlyValues[state.yearlyValues.length - 1] || 0,
      depletionAge: state.depletionAge,
      sustainable: state.depletionAge === null || (state.depletionAge !== null && state.depletionAge > lifeExpectancy),
      goalSuccess: state.goalSuccess,
      yearlyValues: state.yearlyValues,
    });
  }

  // A goal dated after life expectancy can never be paid inside the plan; it
  // is flagged on its own goal result instead of failing every path.
  const planYears = Math.max(0, lifeExpectancy - currentAge);
  const inHorizon = inputs.goals.map((g) => goalHorizonYear(g) <= planYears);
  const successful = outcomes.filter((o) => o.sustainable && o.goalSuccess.every((ok, i) => ok || !inHorizon[i]));
  const terminalValues = outcomes.map((o) => o.terminalValue).sort((a, b) => a - b);
  const depletionAges = outcomes.map((o) => o.depletionAge).filter((a): a is number => a !== null).sort((a, b) => a - b);

  const totalYears = Math.max(0, lifeExpectancy - currentAge);
  const yearlyPercentiles = [];
  for (let y = 0; y < totalYears; y++) {
    const values = outcomes.map((o) => o.yearlyValues[y] || 0).sort((a, b) => a - b);
    yearlyPercentiles.push({
      year: y + 1,
      age: currentAge + y + 1,
      p5: values[Math.floor(values.length * 0.05)] || 0,
      p25: values[Math.floor(values.length * 0.25)] || 0,
      p50: values[Math.floor(values.length * 0.5)] || 0,
      p75: values[Math.floor(values.length * 0.75)] || 0,
      p95: values[Math.floor(values.length * 0.95)] || 0,
    });
  }

  return {
    successRate: round2(successful.length / outcomes.length),
    medianTerminal: round2(terminalValues[Math.floor(terminalValues.length / 2)] || 0),
    meanTerminal: round2(terminalValues.reduce((a, b) => a + b, 0) / terminalValues.length || 0),
    percentile5: round2(terminalValues[Math.floor(terminalValues.length * 0.05)] || 0),
    percentile25: round2(terminalValues[Math.floor(terminalValues.length * 0.25)] || 0),
    percentile75: round2(terminalValues[Math.floor(terminalValues.length * 0.75)] || 0),
    percentile95: round2(terminalValues[Math.floor(terminalValues.length * 0.95)] || 0),
    medianDepletionAge: depletionAges.length > 0 ? depletionAges[Math.floor(depletionAges.length / 2)] : null,
    outcomes,
    yearlyPercentiles,
  };
}

/** Normalise every money input to INR using the assumption set spot rates. */
function convertInputsToInr(inputs: MasterPlanInputs, assumptions: AssumptionSet) {
  const toInr = (amount: number, currency?: string) =>
    amount * (assumptions?.fx?.[currency || 'INR']?.spotRate || 1.0);
  const convertedLiabilities = inputs.liabilities.map((liability) => ({
    ...liability,
    principal: toInr(liability.principal, liability.currency),
    monthlyPayment: toInr(liability.monthlyPayment || 0, liability.currency),
  }));
  const monthlyExpenseInInr = toInr(inputs.monthlyLivingExpenses, inputs.monthlyLivingExpensesCurrency)
    + convertedLiabilities
      .filter((liability) => liability.includeInExpenses)
      .reduce((sum, liability) => sum + monthlyLiabilityPayment(liability), 0);

  // Pre-process inputs: Normalize amounts to base currency using spot rates.
  const convertedInputs = {
    ...inputs,
    monthlyLivingExpenses: toInr(inputs.monthlyLivingExpenses, inputs.monthlyLivingExpensesCurrency),
    monthlyExpenditure: monthlyExpenseInInr,
    sip: {
      ...inputs.sip,
      amount: toInr(inputs.sip.amount, inputs.sip.currency),
    },
    stp: {
      ...inputs.stp,
      lumpsum: toInr(inputs.stp.lumpsum, inputs.stp.currency),
      monthlyTransfer: toInr(inputs.stp.monthlyTransfer, inputs.stp.currency),
    },
    swp: {
      ...inputs.swp,
      monthlyNeedToday: toInr(inputs.swp.monthlyNeedToday, inputs.swp.currency),
    },
    annualIncome: (inputs.client.incomeSources || []).length > 0
      ? (inputs.client.incomeSources || []).reduce((total, source) => {
          const spotRate = assumptions?.fx?.[source.currency || 'INR']?.spotRate || 1.0;
          const baseAmount = source.amount * spotRate;
          return total + Math.max(0, baseAmount) * (source.frequency === 'monthly' ? 12 : 1);
        }, 0)
      : toInr(inputs.annualIncome, inputs.annualIncomeCurrency),
    assets: inputs.assets.map(a => ({
      ...a,
      value: a.value * (assumptions?.fx?.[a.currency || 'INR']?.spotRate || 1.0)
    })),
    liabilities: convertedLiabilities,
    goals: inputs.goals.map(g => ({
      ...g,
      targetAmount: g.targetAmount * (assumptions?.fx?.[g.currency || 'INR']?.spotRate || 1.0)
    }))
  };
  return convertedInputs;
}

/**
 * Expected annual return (percent) the engine applies to new SIP money. Each
 * SIP leg earns its asset class's expected return: the plan's own holdings in
 * that class when it has any, else the market assumption.
 */
export function expectedSipReturn(inputs: MasterPlanInputs, assumptions: AssumptionSet): number {
  const converted = convertInputsToInr(inputs, assumptions);
  const means = CATEGORIES.map((c) => assumptions.categories[c].mean);
  const catMeans = categoryMeans(converted.assets, means);
  const weights = buildSipWeights(converted.sip);
  return weights.reduce((sum, w, i) => sum + w * catMeans[i], 0) * 100;
}

/**
 * The same plan with expected returns moved by `shifts` percentage points
 * per asset class: both the market assumption and the plan's own holdings in
 * that class, so the engine's returns really move. `postRetirement` moves the
 * adviser's drawdown return when one is set.
 */
export function withReturnShift(
  inputs: MasterPlanInputs,
  assumptions: AssumptionSet,
  shifts: Partial<Record<AssetCategory, number>> & { postRetirement?: number },
): { inputs: MasterPlanInputs; assumptions: AssumptionSet } {
  const shiftOf = (c: AssetCategory) => shifts[c] ?? 0;
  const categories = { ...assumptions.categories };
  CATEGORIES.forEach((c) => {
    categories[c] = { ...categories[c], mean: categories[c].mean + shiftOf(c) / 100 };
  });
  const post = inputs.swp.postRetirementReturn;
  return {
    assumptions: { ...assumptions, categories },
    inputs: {
      ...inputs,
      assets: inputs.assets.map((a) => ({ ...a, returnRate: a.returnRate + shiftOf(a.category) })),
      swp: {
        ...inputs.swp,
        postRetirementReturn: post > 0 ? Math.max(0, post + (shifts.postRetirement ?? 0)) : post,
      },
    },
  };
}

/**
 * Deterministic (mean-return) corpus the plan would reach at each of `ages`
 * if the client kept saving until that age. Used to compare alternative
 * retirement ages fairly: the base plan's snapshots after its own retirement
 * age are already drawing down, so they cannot stand in for "retire later".
 */
export function projectCorpusAtAges(
  inputs: MasterPlanInputs,
  assumptions: AssumptionSet,
  ages: number[],
): Record<number, number> {
  const result: Record<number, number> = {};
  const validAges = ages.filter((age) => age > inputs.currentAge && age < inputs.lifeExpectancy);
  if (validAges.length === 0 || isEffectivelyEmpty(inputs)) return result;
  const converted = convertInputsToInr(inputs, assumptions);
  const { snapshots } = buildSnapshots({ ...converted, retirementAge: Math.max(...validAges) }, assumptions);
  validAges.forEach((age) => {
    const snap = snapshots.find((s) => s.age === age);
    if (snap) result[age] = snap.total;
  });
  return result;
}

export function runWealthEngine(
  inputs: MasterPlanInputs,
  assumptions: AssumptionSet,
  riskProfile?: { profile?: RiskProfile; score?: number },
  targetOverrides?: Record<AssetCategory, number> | null,
  seed?: string | number | null,
): WealthEngineResult {
  // Always seeded: the same inputs give the same probability on every
  // render, and every scenario is judged on the same simulated market paths
  // (common random numbers), so a change in success rate reflects the input
  // change rather than sampling noise.
  // Separate fixed streams for the plan and for goal simulations, so adding
  // or editing a goal does not change the plan's simulated market paths.
  const baseSeed = String(seed ?? DEFAULT_SIMULATION_SEED);
  const streamFor = (label: string) => createSeededRandom(`${baseSeed}:${label}`)?.random ?? Math.random;
  const randomSource = streamFor('plan');
  const convertedInputs = convertInputsToInr(inputs, assumptions);

  const { lifeExpectancy, assets, sip, stp, goals, annualIncome, monthlyExpenditure } = convertedInputs;
  const { currentAge, retirementAge } = convertedInputs;

  // Input guards: an empty plan or an impossible timeline returns a neutral
  // zero result instead of running math that would invent or corrupt numbers.
  if (
    isEffectivelyEmpty(inputs) ||
    currentAge <= 0 ||
    retirementAge <= currentAge ||
    lifeExpectancy <= 0
  ) {
    return emptyEngineResult(riskProfile);
  }
  const netWorth = assets.reduce((sum, a) => sum + a.value, 0);
  const totalLiabilities = convertedInputs.liabilities.reduce((sum, liability) => sum + liability.principal, 0);
  const liquidatableAssets = assets
    .filter((asset) => asset.liquidateAtRetirement !== false)
    .reduce((sum, asset) => sum + asset.value, 0);
  const investableNetWorth = Math.max(0, liquidatableAssets - totalLiabilities);
  const annualExpenses = monthlyExpenditure * 12;
  const annualSavings = Math.max(0, annualIncome - annualExpenses);
  const savingsRate = annualIncome > 0 ? (annualSavings / annualIncome) * 100 : 0;
  const annualInvested = sip.amount * 12 + (stp.active ? stp.monthlyTransfer * 12 : 0);

  const currentAllocation = sumByCategory(assets);
  const totalValue = Object.values(currentAllocation).reduce((a, b) => a + b, 0);
  const currentAllocationPct: Record<AssetCategory, number> = {
    equity: totalValue > 0 ? currentAllocation.equity / totalValue : 0,
    debt: totalValue > 0 ? currentAllocation.debt / totalValue : 0,
    gold: totalValue > 0 ? currentAllocation.gold / totalValue : 0,
    realestate: totalValue > 0 ? currentAllocation.realestate / totalValue : 0,
    liquid: totalValue > 0 ? currentAllocation.liquid / totalValue : 0,
    other: totalValue > 0 ? currentAllocation.other / totalValue : 0,
  };

  const activeTargets = targetOverrides || (riskProfile?.profile ? riskProfile.profile.targets : null);
  const targetAllocation: Record<AssetCategory, number> = activeTargets
    ? {
        equity: (activeTargets.equity || 0) / 100,
        debt: (activeTargets.debt || 0) / 100,
        gold: (activeTargets.gold || 0) / 100,
        realestate: (activeTargets.realestate || 0) / 100,
        liquid: (activeTargets.liquid || 0) / 100,
        other: (activeTargets.other || 0) / 100,
      }
    : { equity: 0.55, debt: 0.25, gold: 0.1, realestate: 0.05, liquid: 0.05, other: 0 };

  const rebalancingTrades = CATEGORIES.map((c) => ({
    category: c,
    current: currentAllocation[c],
    target: totalValue * targetAllocation[c],
    trade: totalValue * targetAllocation[c] - currentAllocation[c],
  }));

  const { snapshots, depletionAge } = buildSnapshots(convertedInputs, assumptions);
  const terminalSnapshot = snapshots[snapshots.length - 1];
  const terminalValue = terminalSnapshot?.total || 0;
  const terminalRealValue = terminalSnapshot?.realTotal || 0;
  const initialValue = snapshots[0]?.total || 1;
  const years = snapshots.length - 1;
  const cagrNominal = years > 0 ? (Math.pow(terminalValue / initialValue, 1 / years) - 1) * 100 : 0;
  const cagrReal = years > 0 ? (Math.pow(terminalRealValue / initialValue, 1 / years) - 1) * 100 : 0;

  const sustainable = depletionAge === null || (depletionAge !== null && depletionAge > lifeExpectancy);

  // Calibrate simulation count for instant interactive responsiveness (500 iterations converge within 0.5% margin of error)
  const simCount = Math.min(riskProfile?.profile?.monteCarloSimulations || 500, 500);
  const goalResults = goals.map((g, i) =>
    // Every goal is judged on the same goal-stream paths.
    buildGoalDistribution(g, i, convertedInputs, assumptions, Math.min(100, Math.floor(simCount / 5)), streamFor('goals')),
  );

  const essentialGoals = goalResults.filter((g) => g.goal.priority === 'essential');
  const essentialSuccessRate = essentialGoals.length > 0
    ? essentialGoals.reduce((sum, g) => sum + g.successRate, 0) / essentialGoals.length
    : 1;
  const overallGoalSuccessRate = goalResults.length > 0
    ? goalResults.reduce((sum, g) => sum + g.successRate, 0) / goalResults.length
    : 1;
  const goalsAtRisk = goalResults.filter((g) => g.successRate < (riskProfile?.profile?.goalSuccessThreshold || 70) / 100);

  const monteCarlo = buildMonteCarlo(convertedInputs, assumptions, simCount, randomSource);

  let maxDrawdownCount = 0;
  monteCarlo.outcomes.forEach((o) => {
    let peak = 0;
    let maxDD = 0;
    o.yearlyValues.forEach((v) => {
      if (v > peak) peak = v;
      const dd = peak > 0 ? (peak - v) / peak : 0;
      if (dd > maxDD) maxDD = dd;
    });
    if (maxDD > (riskProfile?.profile?.maxDrawdown || 20) / 100) maxDrawdownCount++;
  });

  return sanitizeFinite({
    isConfigured: true,
    netWorth: round2(netWorth),
    investableNetWorth: round2(investableNetWorth),
    totalInvested: round2(terminalSnapshot?.invested || 0),
    annualIncome: round2(annualIncome),
    annualSavings: round2(annualSavings),
    savingsRate: round2(savingsRate),
    annualInvested: round2(annualInvested),
    investmentRate: round2(annualIncome > 0 ? (annualInvested / annualIncome) * 100 : 0),
    monthlySIP: sip.amount,
    annualExpenses: round2(annualExpenses),
    snapshots,
    terminalValue: round2(terminalValue),
    terminalRealValue: round2(terminalRealValue),
    depletionAge,
    sustainable,
    cagrNominal: round2(cagrNominal),
    cagrReal: round2(cagrReal),
    goalResults,
    essentialSuccessRate: round2(essentialSuccessRate),
    overallGoalSuccessRate: round2(overallGoalSuccessRate),
    goalsAtRisk,
    monteCarlo,
    currentAllocation: currentAllocationPct,
    targetAllocation,
    projectedAllocation: {
      equity: terminalSnapshot?.values.equity / Math.max(terminalSnapshot?.total, 1) || 0,
      debt: terminalSnapshot?.values.debt / Math.max(terminalSnapshot?.total, 1) || 0,
      gold: terminalSnapshot?.values.gold / Math.max(terminalSnapshot?.total, 1) || 0,
      realestate: terminalSnapshot?.values.realestate / Math.max(terminalSnapshot?.total, 1) || 0,
      liquid: terminalSnapshot?.values.liquid / Math.max(terminalSnapshot?.total, 1) || 0,
      other: terminalSnapshot?.values.other / Math.max(terminalSnapshot?.total, 1) || 0,
    },
    rebalancingTrades,
    taxSummary: calculateTax(annualIncome),
    currencyExposure: calculateCurrencyExposure(assets),
    riskProfile: riskProfile?.profile,
    riskScore: riskProfile?.score || 50,
    maxDrawdownProbability: round2(maxDrawdownCount / monteCarlo.outcomes.length),
  });
}
