import { createContext, useContext, useState, useMemo, useCallback, useEffect, useRef, useDeferredValue } from 'react';
import type {
  MasterPlanInputs,
  Goal,
  RiskProfile,
  RiskAnswers,
  AssetCategory,
  ClientProfile,
  Liability,
  FamilyMember,
  DecisionLogEntry,
  ClientMeetingState,
  ClientMeetingStageId,
  AssumptionMode,
  ManualAllocationPolicy,
} from '../types';
import { defaultClientInputs } from '../lib/scenarios';
import { canAddHouseholdMember, MAX_HOUSEHOLD_MEMBERS } from '../lib/householdEngine';
import {
  loadAssumptions,
  saveAssumptions,
  buildAssumptionsFromMarketData,
  getAssumptionsForMode,
  getAssumptionSourceLabel,
  type AssumptionSet,
} from '../lib/assumptions';
import { fetchMarketDataFromBackend } from '../lib/marketData';
import { runWealthEngine, type WealthEngineResult } from '../lib/wealthEngine';
import { calculateRiskScore, getRiskProfile } from '../lib/riskQuestionnaire';
import { loadClientData, saveClientData, resetClientData } from '../lib/persistenceUtils';
import { CheckCircle2, AlertCircle, AlertTriangle, Info, X } from 'lucide-react';
import type { StoredPlan } from '../lib/store';
import { savePlan, loadPlan, listPlans, deletePlan } from '../lib/planStorage';
import { getActivePlanId, setActivePlanId } from '../lib/store/localStorageStore';
import { useAuth } from './AuthContext';
import {
  archiveFinancialResource,
  createFinancialResource,
  createPlan,
  createPlanVersion,
  getClientRiskProfile,
  loadClientWorkspace,
  peekClientWorkspace,
  forgetClientWorkspace,
  type ClientWorkspace,
  patchClient,
  patchFinancialResource,
  saveClientRiskProfile,
  type ClientRiskProfileRecord,
  ApiRequestError,
  fetchInrFxRates,
} from '../lib/api';
import { getActiveCRMClient, saveCRMClient } from '../lib/crm';

export interface ToastNotification {
  id: string;
  message: string;
  type: 'success' | 'info' | 'warning' | 'error';
}

interface CalculatorContextType {
  inputs: MasterPlanInputs;
  setInputs: React.Dispatch<React.SetStateAction<MasterPlanInputs>>;
  updateInputs: (patch: Partial<MasterPlanInputs>) => void;
  updateClient: (patch: Partial<ClientProfile>) => void;
  updateAsset: (id: string, patch: Partial<MasterPlanInputs['assets'][number]>) => void;
  addAsset: (asset?: Partial<MasterPlanInputs['assets'][number]>) => void;
  removeAsset: (id: string) => void;
  updateLiability: (id: string, patch: Partial<Liability>) => void;
  addLiability: (liability?: Partial<Liability>) => void;
  removeLiability: (id: string) => void;
  updateSIP: (patch: Partial<MasterPlanInputs['sip']>) => void;
  updateSTP: (patch: Partial<MasterPlanInputs['stp']>) => void;
  updateSWP: (patch: Partial<MasterPlanInputs['swp']>) => void;
  addGoal: (goal?: Partial<Goal>) => string;
  updateGoal: (id: string, patch: Partial<Goal>) => void;
  removeGoal: (id: string) => void;
  wealthResult: WealthEngineResult;
  assumptions: AssumptionSet;
  /** The assumption set the wealth engine is currently running on (mode applied). */
  planningAssumptions: AssumptionSet;
  /** Where edits to the current plan are persisted. */
  planStorage: 'cloud' | 'local' | 'unlinked';
  setAssumptions: React.Dispatch<React.SetStateAction<AssumptionSet>>;
  riskAnswers: RiskAnswers;
  setRiskAnswers: React.Dispatch<React.SetStateAction<RiskAnswers>>;
  riskAnswerDetails: ClientRiskProfileRecord['answerDetails'];
  setRiskAnswerDetails: React.Dispatch<React.SetStateAction<ClientRiskProfileRecord['answerDetails']>>;
  refreshSharedRiskProfile: () => Promise<void>;
  riskProfile: RiskProfile;
  riskScore: number;
  hasRiskAnswers: boolean;
  applyRiskProfileToPlan: () => void;
  manualTargets: Record<AssetCategory, number> | null;
  setManualTargets: React.Dispatch<React.SetStateAction<Record<AssetCategory, number> | null>>;
  manualAllocationPolicy: ManualAllocationPolicy | null;
  setManualAllocationPolicy: React.Dispatch<React.SetStateAction<ManualAllocationPolicy | null>>;
  resetToDefaults: () => void;
  setAssetOwnership: (assetId: string, ownerMemberIds: string[]) => void;
  addFamilyMember: (member?: Partial<FamilyMember>) => void;
  removeFamilyMember: (id: string) => void;
  showToast: (message: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
  savedPlans: StoredPlan[];
  refreshSavedPlans: () => Promise<void>;
  /**
   * Saves the plan. Without a name it records a new version of the household's
   * current plan; with a name it saves a separate, named plan. Resolves to
   * whether the save succeeded (failures are also shown as a toast).
   */
  saveCurrentPlan: (name?: string) => Promise<boolean>;
  loadSavedPlan: (id: string) => Promise<void>;
  deleteSavedPlan: (id: string) => Promise<void>;
  decisionHistory: DecisionLogEntry[];
  logDecision: (
    entry: Omit<DecisionLogEntry, 'id' | 'timestamp' | 'dateFormatted'> & {
      timestamp?: string;
      dateFormatted?: string;
    },
  ) => void;
  revertDecision: (id: string) => void;
  deleteDecision: (id: string) => void;
  clearDecisionHistory: () => void;
  meetingState: ClientMeetingState;
  updateMeetingStage: (stageId: ClientMeetingStageId) => void;
  toggleMeetingChecklist: (checklistId: string) => void;
  saveMeetingNotes: (stageId: ClientMeetingStageId, notes: string) => void;
  assumptionMode: AssumptionMode;
  setAssumptionMode: (mode: AssumptionMode) => void;
  customCategoryReturns: Partial<Record<AssetCategory, number>>;
  setCustomCategoryReturns: React.Dispatch<React.SetStateAction<Partial<Record<AssetCategory, number>>>>;
  activeAssumptionSourceLabel: string;
}

const CalculatorContext = createContext<CalculatorContextType | undefined>(undefined);

const RISK_ANSWERS_KEY = 'soundthesis_risk_answers';
const MANUAL_TARGETS_KEY = 'soundthesis_manual_targets';
const MANUAL_ALLOCATION_POLICY_KEY = 'soundthesis_manual_allocation_policy';
const DECISION_HISTORY_KEY = 'soundthesis_decision_history';
const MEETING_STATE_KEY = 'soundthesis_meeting_state';
const ASSUMPTION_MODE_KEY = 'soundthesis_assumption_mode';
const CUSTOM_RETURNS_KEY = 'soundthesis_custom_returns';

const STAGE_CHECKLIST_MAP: Record<ClientMeetingStageId, string[]> = {
  1: ['m1-profile', 'm1-assets', 'm1-cashflow', 'm1-goals', 'm1-risk'],
  2: ['m2-networth', 'm2-readiness', 'm2-conflicts', 'm2-scenarios'],
  3: ['m3-allocation', 'm3-waterfall', 'm3-rebalance', 'm3-transition'],
  4: ['m4-dossier', 'm4-ips', 'm4-actions'],
};

function computeCompletedStages(checklists: Record<string, boolean>): ClientMeetingStageId[] {
  const result: ClientMeetingStageId[] = [];
  ([1, 2, 3, 4] as ClientMeetingStageId[]).forEach((stageId) => {
    const ids = STAGE_CHECKLIST_MAP[stageId];
    if (ids && ids.every((id) => Boolean(checklists[id]))) {
      result.push(stageId);
    }
  });
  return result;
}

const DEFAULT_MEETING_STATE: ClientMeetingState = {
  currentStage: 1,
  completedStages: [],
  stageChecklists: {
    'm1-profile': false,
    'm1-assets': false,
    'm1-cashflow': false,
    'm1-goals': false,
    'm1-risk': false,
    'm2-networth': false,
    'm2-readiness': false,
    'm2-conflicts': false,
    'm2-scenarios': false,
    'm3-allocation': false,
    'm3-waterfall': false,
    'm3-rebalance': false,
    'm3-transition': false,
    'm4-dossier': false,
    'm4-ips': false,
    'm4-actions': false,
  },
  notes: {},
  lastUpdated: new Date().toISOString(),
};

function loadRiskAnswers(): RiskAnswers {
  try {
    const raw = localStorage.getItem(RISK_ANSWERS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return {};
}

function saveRiskAnswers(answers: RiskAnswers): void {
  localStorage.setItem(RISK_ANSWERS_KEY, JSON.stringify(answers));
}

function loadManualTargets(): Record<AssetCategory, number> | null {
  try {
    const raw = localStorage.getItem(MANUAL_TARGETS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return null;
}

function loadManualAllocationPolicy(): ManualAllocationPolicy | null {
  try {
    const raw = localStorage.getItem(MANUAL_ALLOCATION_POLICY_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore malformed legacy values
  }
  return null;
}

function getDecisionHistoryKey(clientId: string | null): string {
  return clientId ? `${DECISION_HISTORY_KEY}:${clientId}` : DECISION_HISTORY_KEY;
}

function loadDecisionHistory(clientId: string | null = null): DecisionLogEntry[] {
  try {
    const raw = localStorage.getItem(getDecisionHistoryKey(clientId));
    if (raw) {
      const parsed = JSON.parse(raw) as DecisionLogEntry[];
      return [...parsed].sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
      );
    }
  } catch {
    // ignore
  }
  return [];
}

function loadMeetingState(): ClientMeetingState {
  try {
    const raw = localStorage.getItem(MEETING_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const mergedChecklists = { ...DEFAULT_MEETING_STATE.stageChecklists, ...(parsed.stageChecklists || {}) };
      return {
        ...DEFAULT_MEETING_STATE,
        ...parsed,
        notes: { ...DEFAULT_MEETING_STATE.notes, ...(parsed.notes || {}) },
        stageChecklists: mergedChecklists,
        completedStages: computeCompletedStages(mergedChecklists),
      };
    }
  } catch {
    // ignore
  }
  return {
    ...DEFAULT_MEETING_STATE,
    completedStages: computeCompletedStages(DEFAULT_MEETING_STATE.stageChecklists),
  };
}

function loadAssumptionMode(): AssumptionMode {
  try {
    const raw = localStorage.getItem(ASSUMPTION_MODE_KEY);
    if (raw && ['market', 'conservative', 'historical', 'override'].includes(raw)) {
      return raw as AssumptionMode;
    }
  } catch {
    // ignore
  }
  return 'market';
}

function loadCustomCategoryReturns(): Partial<Record<AssetCategory, number>> {
  try {
    const raw = localStorage.getItem(CUSTOM_RETURNS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return {};
}

/** Generate a unique ID that won't collide on rapid creation */
function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function liabilityEmi(liability: Liability): number {
  const principal = Math.max(0, Number(liability.principal) || 0);
  const rate = Math.max(0, Number(liability.rate) || 0);
  const years = Math.max(1, Number(liability.tenureYears) || 1);
  if (Number(liability.monthlyPayment) > 0) return Number(liability.monthlyPayment);
  if (!principal) return 0;
  const monthlyRate = rate / 1200;
  return monthlyRate === 0
    ? principal / (years * 12)
    : principal * monthlyRate * Math.pow(1 + monthlyRate, years * 12) / (Math.pow(1 + monthlyRate, years * 12) - 1);
}

function linkedMonthlyExpenditure(inputs: MasterPlanInputs): number {
  const living = Number(inputs.monthlyLivingExpenses ?? inputs.monthlyExpenditure) || 0;
  const emi = (inputs.liabilities || [])
    .filter((liability) => liability.includeInExpenses)
    .reduce((sum, liability) => sum + liabilityEmi(liability), 0);
  return Math.max(0, Math.round(living + emi));
}

function normalizePlan(saved: Partial<MasterPlanInputs>): MasterPlanInputs {
  const blank = defaultClientInputs();
  return {
    ...blank,
    ...saved,
    client: { ...blank.client, ...(saved.client || {}) },
    assets: saved.assets || [],
    liabilities: saved.liabilities || [],
    goals: saved.goals || [],
    monthlyLivingExpenses: saved.monthlyLivingExpenses ?? saved.monthlyExpenditure ?? 0,
  };
}

function numberValue(value: unknown): number { return Number(value ?? 0) || 0; }

function mapServerAsset(row: Record<string, unknown>) {
  return {
    id: String(row.id), name: String(row.name || 'Asset'), value: numberValue(row.currentValue),
    returnRate: numberValue(row.expectedReturn), category: (row.assetCategory || 'other') as AssetCategory,
    currency: String(row.currency || 'INR'), liquidateAtRetirement: Boolean(row.liquidateAtRetirement),
  };
}

function mapServerLiability(row: Record<string, unknown>): Liability {
  const metadata = (row.metadata && typeof row.metadata === 'object' ? row.metadata : {}) as Record<string, unknown>;
  return {
    id: String(row.id), name: String(row.name || 'Liability'), principal: numberValue(row.outstandingAmount),
    rate: numberValue(row.interestRate), tenureYears: Math.max(1, numberValue(metadata.tenureYears) || 1),
    monthlyPayment: numberValue(row.monthlyPayment), includeInExpenses: metadata.includeInExpenses !== false,
  };
}

function mapServerGoal(row: Record<string, unknown>): Goal {
  return {
    id: String(row.id), name: String(row.name || 'Goal'), targetAmount: numberValue(row.targetAmount),
    yearsToGoal: numberValue(row.yearsToGoal), priority: (row.priority || 'important') as Goal['priority'],
    inflation: numberValue(row.inflationRate), recurring: Boolean(row.recurring),
  };
}

type CashflowType = 'income' | 'expense' | 'sip' | 'swp';

/**
 * A household opened in the workspace: the planning state on screen plus the
 * server ids it saves to. Built from the API, and remembered per household so
 * switching back to one is instant.
 */
interface WorkspaceView {
  /** Identity of the server data this view was built from. */
  serverKey: string;
  planId: string | null;
  cashflowIds: Partial<Record<CashflowType, string>>;
  sharedRisk: Pick<ClientRiskProfileRecord, 'version' | 'workflowStatus'> | null;
  syncedRiskKey: string | null;
  inputs: MasterPlanInputs;
  riskAnswers: RiskAnswers;
  riskAnswerDetails: ClientRiskProfileRecord['answerDetails'];
  manualTargets: Record<AssetCategory, number> | null;
  manualAllocationPolicy: ManualAllocationPolicy | null;
}

function buildWorkspaceView(workspace: ClientWorkspace): WorkspaceView {
  const { client, profile, plan, riskProfile } = workspace;
  const rawSnapshot = (plan?.currentVersion?.inputSnapshot || {}) as Record<string, any>;
  const snapshot = (rawSnapshot.inputs && typeof rawSnapshot.inputs === 'object'
    ? { ...rawSnapshot.inputs, ...rawSnapshot }
    : rawSnapshot) as Partial<MasterPlanInputs> & {
    riskAnswers?: RiskAnswers;
    manualTargets?: Record<AssetCategory, number> | null;
    manualAllocationPolicy?: ManualAllocationPolicy | null;
  };
  const incomeRule = profile.cashflows.find((row) => row.type === 'income');
  const expenseRule = profile.cashflows.find((row) => row.type === 'expense');
  const sipRule = profile.cashflows.find((row) => row.type === 'sip');
  const cashflowIds: Partial<Record<CashflowType, string>> = {};
  for (const type of ['income', 'expense', 'sip', 'swp'] as const) {
    const rule = profile.cashflows.find((row) => row.type === type);
    if (rule?.id) cashflowIds[type] = String(rule.id);
  }

  const assets = profile.assets.length > 0
    ? profile.assets.map(mapServerAsset)
    : Array.isArray(snapshot.assets) ? snapshot.assets : [];
  const liabilities = profile.liabilities.length > 0
    ? profile.liabilities.map(mapServerLiability)
    : Array.isArray(snapshot.liabilities) ? snapshot.liabilities : [];
  const goals = profile.goals.length > 0
    ? profile.goals.map(mapServerGoal)
    : Array.isArray(snapshot.goals) ? snapshot.goals : [];

  const inputs = normalizePlan({
    ...snapshot,
    client: {
      ...defaultClientInputs().client,
      ...(snapshot.client || {}),
      name: client.preferredName || [client.firstName, client.lastName].filter(Boolean).join(' ') || '',
      email: client.email || '', phone: client.phone || '', notes: client.notes || '',
    },
    annualIncome: incomeRule ? numberValue(incomeRule.annualAmount) : snapshot.annualIncome,
    monthlyLivingExpenses: expenseRule ? numberValue(expenseRule.monthlyAmount) : snapshot.monthlyLivingExpenses,
    assets,
    liabilities,
    goals,
    sip: { ...defaultClientInputs().sip, ...(snapshot.sip || {}), amount: sipRule ? numberValue(sipRule.monthlyAmount) : numberValue(snapshot.sip?.amount) },
  });

  // The plan uses its own saved answers. The shared Risk Profiler record only
  // replaces them once an adviser has applied it, so a client submission never
  // changes the plan before it is reviewed. A legacy plan snapshot is promoted
  // once when no shared profile exists, preserving existing adviser work.
  const shared = 'answers' in riskProfile ? riskProfile : null;
  const planRiskAnswers = (snapshot.riskAnswers ?? {}) as RiskAnswers;
  const planHasRiskAnswers = Object.keys(planRiskAnswers).length > 0;
  const useShared = shared !== null && (shared.workflowStatus === 'applied' || (!planHasRiskAnswers && shared.workflowStatus === 'reviewed'));
  const riskAnswers = useShared ? shared.answers as RiskAnswers : planRiskAnswers;
  const riskAnswerDetails = useShared ? shared.answerDetails : {};

  return {
    serverKey: JSON.stringify(workspace),
    planId: plan?.id ?? null,
    cashflowIds,
    sharedRisk: shared ? { version: shared.version, workflowStatus: shared.workflowStatus } : null,
    syncedRiskKey: shared || !planHasRiskAnswers ? JSON.stringify({ riskAnswers, riskAnswerDetails }) : null,
    inputs,
    riskAnswers,
    riskAnswerDetails,
    manualTargets: snapshot.manualTargets ?? null,
    manualAllocationPolicy: snapshot.manualAllocationPolicy ?? null,
  };
}

/** While a client link is open or a submission awaits review, the client owns the shared answers. */
const CLIENT_OWNED_RISK_STATUSES: ReadonlyArray<ClientRiskProfileRecord['workflowStatus']> = ['sent', 'client_in_progress', 'submitted'];

export const CalculatorProvider = ({ children }: { children: React.ReactNode }) => {
  const { user, organizationId } = useAuth();
  const backendEnabled = Boolean(user && organizationId);
  const [savedPlans, setSavedPlans] = useState<StoredPlan[]>([]);
  const [, setActivePlanIdState] = useState<string | null>(() => getActivePlanId());

  const [inputs, setInputs] = useState<MasterPlanInputs>(() => {
    const saved = loadClientData();
    if (!saved) return defaultClientInputs();
    return normalizePlan(saved);
  });
  const [assumptions, setAssumptions] = useState<AssumptionSet>(() => loadAssumptions());
  // Market calibration and FX rates load asynchronously after mount. Until
  // both have settled, the assumptions on screen are provisional.
  const [marketSettled, setMarketSettled] = useState(false);
  const [fxSettled, setFxSettled] = useState(false);
  const assumptionsSettled = marketSettled && fxSettled;
  const [riskAnswers, setRiskAnswersState] = useState<RiskAnswers>(() => loadRiskAnswers());
  const [riskAnswerDetails, setRiskAnswerDetails] = useState<ClientRiskProfileRecord['answerDetails']>({});
  const [manualTargets, setManualTargetsState] = useState<Record<AssetCategory, number> | null>(() => loadManualTargets());
  const [manualAllocationPolicy, setManualAllocationPolicyState] = useState<ManualAllocationPolicy | null>(() => loadManualAllocationPolicy());
  const [activeClientId, setActiveClientId] = useState<string | null>(() => localStorage.getItem('stw.activeClientId'));
  const [decisionHistory, setDecisionHistory] = useState<DecisionLogEntry[]>(() =>
    loadDecisionHistory(localStorage.getItem('stw.activeClientId')),
  );
  const [meetingState, setMeetingState] = useState<ClientMeetingState>(() => loadMeetingState());
  const [assumptionMode, setAssumptionModeState] = useState<AssumptionMode>(() => loadAssumptionMode());
  const [customCategoryReturns, setCustomCategoryReturns] = useState<Partial<Record<AssetCategory, number>>>(() => loadCustomCategoryReturns());
  const backendPlanIdRef = useRef<string | null>(null);
  const backendCashflowIdsRef = useRef<Partial<Record<'income' | 'expense' | 'sip' | 'swp', string>>>({});
  const backendLoadedRef = useRef(false);
  const backendHydratingRef = useRef(false);
  const syncedRiskAnswersRef = useRef<string | null>(null);
  // Content key of the last plan version written (or loaded), so autosave
  // only records a version when the plan actually changed.
  const lastVersionKeyRef = useRef<string | null>(null);
  const versionBaselinePendingRef = useRef(false);
  // Version and workflow state of the household's shared risk profile, as
  // last seen by this session. Used to avoid overwriting newer answers.
  const sharedRiskProfileRef = useRef<Pick<ClientRiskProfileRecord, 'version' | 'workflowStatus'> | null>(null);

  // Each household opened this session is remembered as it was last shown,
  // so switching back to it is instant. The server copy is always re-read
  // behind it and replaces the remembered view unless the adviser has
  // already started editing.
  const workspaceViewsRef = useRef(new Map<string, WorkspaceView>());
  const serverKeyRef = useRef<string | null>(null);
  const appliedViewRef = useRef<WorkspaceView | null>(null);
  const liveStateRef = useRef({ inputs, riskAnswers, riskAnswerDetails, manualTargets, manualAllocationPolicy });
  useEffect(() => {
    liveStateRef.current = { inputs, riskAnswers, riskAnswerDetails, manualTargets, manualAllocationPolicy };
  }, [inputs, riskAnswers, riskAnswerDetails, manualTargets, manualAllocationPolicy]);
  // A plan version waiting for its debounce. Leaving a household writes it
  // at once instead of dropping the last edits.
  const pendingVersionSaveRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    // A different adviser or practice never sees another's remembered views.
    workspaceViewsRef.current.clear();
    forgetClientWorkspace();
  }, [organizationId, user?.id]);

  const applyWorkspaceView = useCallback((view: WorkspaceView) => {
    backendPlanIdRef.current = view.planId;
    backendCashflowIdsRef.current = { ...view.cashflowIds };
    sharedRiskProfileRef.current = view.sharedRisk;
    syncedRiskAnswersRef.current = view.syncedRiskKey;
    serverKeyRef.current = view.serverKey;
    appliedViewRef.current = view;
    setInputs(view.inputs);
    setRiskAnswersState(view.riskAnswers);
    setRiskAnswerDetails(view.riskAnswerDetails);
    setManualTargetsState(view.manualTargets);
    setManualAllocationPolicyState(view.manualAllocationPolicy);
    // The next autosave tick records the shown state as the baseline instead
    // of writing a new version just for opening the household.
    versionBaselinePendingRef.current = true;
    lastVersionKeyRef.current = null;
    backendLoadedRef.current = true;
  }, []);

  useEffect(() => {
    if (!backendEnabled || !activeClientId) return;
    const clientId = activeClientId;
    let cancelled = false;
    const remembered = workspaceViewsRef.current.get(clientId);
    const prefetched = remembered ? null : peekClientWorkspace(clientId);
    const instant = remembered ?? (prefetched ? buildWorkspaceView(prefetched) : null);
    if (instant) {
      applyWorkspaceView(instant);
      backendHydratingRef.current = false;
    } else {
      backendHydratingRef.current = true;
      backendLoadedRef.current = false;
      backendPlanIdRef.current = null;
      backendCashflowIdsRef.current = {};
      sharedRiskProfileRef.current = null;
      appliedViewRef.current = null;
    }

    (async () => {
      try {
        let workspace = await loadClientWorkspace(clientId);
        if (!workspace.plan) {
          try {
            await createInitialPlanOnce(
              clientId,
              `${workspace.client.preferredName || workspace.client.firstName || 'Client'}'s Master Plan`,
            );
            workspace = await loadClientWorkspace(clientId);
          } catch (e) {
            console.warn('Could not auto-initialize client plan on backend:', e);
          }
        }
        if (cancelled) return;
        const fresh = buildWorkspaceView(workspace);
        if (instant && fresh.serverKey === serverKeyRef.current) return;
        const live = liveStateRef.current;
        const shown = appliedViewRef.current;
        const editedSinceShown = Boolean(instant && shown && (
          live.inputs !== shown.inputs
          || live.riskAnswers !== shown.riskAnswers
          || live.manualTargets !== shown.manualTargets
          || live.manualAllocationPolicy !== shown.manualAllocationPolicy
        ));
        if (editedSinceShown) {
          // Keep the adviser's edits; only adopt the server's ids.
          backendPlanIdRef.current = fresh.planId ?? backendPlanIdRef.current;
          backendCashflowIdsRef.current = { ...fresh.cashflowIds, ...backendCashflowIdsRef.current };
          sharedRiskProfileRef.current = fresh.sharedRisk;
          serverKeyRef.current = fresh.serverKey;
          return;
        }
        applyWorkspaceView(fresh);
      } catch (error) {
        if (!cancelled && error instanceof ApiRequestError && (error.status === 404 || error.status === 403)) {
          // The remembered household no longer exists or is no longer
          // visible to this adviser. Drop it rather than keep editing a
          // stale copy that can never be saved.
          workspaceViewsRef.current.delete(clientId);
          forgetClientWorkspace(clientId);
          localStorage.removeItem('stw.activeClientId');
          backendPlanIdRef.current = null;
          backendLoadedRef.current = false;
          setActiveClientId(null);
          setInputs(normalizePlan(defaultClientInputs()));
          setRiskAnswersState({});
          setRiskAnswerDetails({});
          setManualTargetsState(null);
          setManualAllocationPolicyState(null);
          window.dispatchEvent(new Event('stw:active-client-changed'));
          showToast('That household is no longer available. Choose a household to continue.', 'error');
          return;
        }
        if (!cancelled) console.warn('Could not hydrate the selected client from the backend:', error);
      } finally {
        if (!cancelled) backendHydratingRef.current = false;
      }
    })();

    return () => {
      cancelled = true;
      // Write any edit still waiting for its debounce, then remember the
      // household exactly as it was shown.
      pendingVersionSaveRef.current?.();
      pendingVersionSaveRef.current = null;
      if (backendLoadedRef.current && !backendHydratingRef.current) {
        const live = liveStateRef.current;
        workspaceViewsRef.current.set(clientId, {
          serverKey: serverKeyRef.current ?? '',
          planId: backendPlanIdRef.current,
          cashflowIds: { ...backendCashflowIdsRef.current },
          sharedRisk: sharedRiskProfileRef.current,
          syncedRiskKey: syncedRiskAnswersRef.current,
          inputs: live.inputs,
          riskAnswers: live.riskAnswers,
          riskAnswerDetails: live.riskAnswerDetails,
          manualTargets: live.manualTargets,
          manualAllocationPolicy: live.manualAllocationPolicy,
        });
      }
    };
  }, [activeClientId, backendEnabled, organizationId, user, applyWorkspaceView]);

  useEffect(() => {
    const syncActiveClient = () => setActiveClientId(localStorage.getItem('stw.activeClientId'));
    window.addEventListener('stw:active-client-changed', syncActiveClient);
    return () => window.removeEventListener('stw:active-client-changed', syncActiveClient);
  }, []);

  // The API hydrates server-backed households above. In the offline practice
  // workspace, keep the same promise with a client-scoped local snapshot.
  // A new relationship receives a useful planning shell from its CRM record;
  // thereafter every plan, policy and risk change belongs to that household.
  useEffect(() => {
    if (backendEnabled || !activeClientId) return;
    const client = getActiveCRMClient();
    if (!client || client.id !== activeClientId) return;
    const snapshot = client.planSnapshot;
    if (snapshot) {
      setInputs(normalizePlan(snapshot.inputs));
      setRiskAnswersState(snapshot.riskAnswers || {});
      setManualTargetsState(snapshot.manualTargets ?? client.targetAllocation ?? null);
      setManualAllocationPolicyState(snapshot.manualAllocationPolicy ?? null);
      return;
    }

    const defaults = defaultClientInputs();
    const categories: AssetCategory[] = ['equity', 'debt', 'gold', 'realestate', 'liquid', 'other'];
    const assets = categories
      .map((category) => ({ category, value: Number(client.financialSummary?.byCategory?.[category] || 0) }))
      .filter((asset) => asset.value > 0)
      .map((asset) => ({
        id: `crm-${client.id}-${asset.category}`,
        name: `${asset.category === 'realestate' ? 'Real estate' : asset.category[0].toUpperCase() + asset.category.slice(1)} holdings`,
        category: asset.category,
        value: asset.value,
        returnRate: 0,
        currency: 'INR',
        liquidateAtRetirement: false,
      }));
    setInputs(normalizePlan({
      ...defaults,
      client: {
        ...defaults.client,
        name: client.name,
        email: client.email || '',
        phone: client.phone || '',
        advisor: client.assignedPractitioners?.[0]?.fullName || defaults.client.advisor,
        reviewDate: client.reviewDate || defaults.client.reviewDate,
        notes: client.policyNotes || '',
      },
      currentAge: client.currentAge || defaults.currentAge,
      retirementAge: client.retirementAge || defaults.retirementAge,
      lifeExpectancy: client.lifeExpectancy || defaults.lifeExpectancy,
      annualIncome: client.annualIncome || 0,
      monthlyLivingExpenses: client.monthlyLivingExpenses || 0,
      monthlyExpenditure: client.monthlyLivingExpenses || 0,
      inflation: client.inflation || defaults.inflation,
      assets,
      goals: client.primaryGoal ? [{
        id: `crm-goal-${client.id}`,
        name: client.primaryGoal,
        targetAmount: 0,
        yearsToGoal: Math.max(1, (client.retirementAge || defaults.retirementAge) - (client.currentAge || defaults.currentAge)),
        priority: 'essential',
        inflation: client.inflation || defaults.inflation,
        recurring: false,
      }] : [],
    }));
    setRiskAnswersState({});
    setManualTargetsState(client.targetAllocation ?? null);
    setManualAllocationPolicyState(null);
  }, [activeClientId, backendEnabled]);

  const planStorage: CalculatorContextType['planStorage'] = !activeClientId
    ? 'unlinked'
    : backendEnabled ? 'cloud' : 'local';

  const activeAssumptions = useMemo(() => {
    return getAssumptionsForMode(assumptionMode, assumptions, customCategoryReturns);
  }, [assumptionMode, assumptions, customCategoryReturns]);

  const activeAssumptionSourceLabel = useMemo(() => {
    return getAssumptionSourceLabel(assumptionMode);
  }, [assumptionMode]);

  const setAssumptionMode = useCallback((mode: AssumptionMode) => {
    setAssumptionModeState(mode);
    localStorage.setItem(ASSUMPTION_MODE_KEY, mode);
  }, []);

  useEffect(() => {
    localStorage.setItem(CUSTOM_RETURNS_KEY, JSON.stringify(customCategoryReturns));
  }, [customCategoryReturns]);

  useEffect(() => {
    setDecisionHistory(loadDecisionHistory(activeClientId));
  }, [activeClientId]);

  const logDecision = useCallback(
    (
      entry: Omit<DecisionLogEntry, 'id' | 'timestamp' | 'dateFormatted'> & {
        timestamp?: string;
        dateFormatted?: string;
      },
    ) => {
      const parsedDate = entry.timestamp ? new Date(entry.timestamp) : new Date();
      const validDate = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
      const newEntry: DecisionLogEntry = {
        ...entry,
        id: generateId('dec'),
        timestamp: validDate.toISOString(),
        dateFormatted:
          entry.dateFormatted ||
          validDate.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      };
      const storageKey = getDecisionHistoryKey(activeClientId);
      setDecisionHistory((prev) => {
        const next = [newEntry, ...prev].sort(
          (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
        );
        localStorage.setItem(storageKey, JSON.stringify(next));
        return next;
      });
    },
    [activeClientId],
  );

  const deleteDecision = useCallback(
    (id: string) => {
      const storageKey = getDecisionHistoryKey(activeClientId);
      setDecisionHistory((prev) => {
        const next = prev.filter((e) => e.id !== id);
        localStorage.setItem(storageKey, JSON.stringify(next));
        return next;
      });
    },
    [activeClientId],
  );

  const clearDecisionHistory = useCallback(() => {
    setDecisionHistory([]);
    localStorage.removeItem(getDecisionHistoryKey(activeClientId));
  }, [activeClientId]);

  const revertDecision = useCallback(
    (id: string) => {
      const storageKey = getDecisionHistoryKey(activeClientId);
      setDecisionHistory((prev) => {
        const entry = prev.find((e) => e.id === id);
        if (entry?.revertPatch) {
          setInputs((inputs) => ({ ...inputs, ...entry.revertPatch }));
        }
        const next = prev.filter((e) => e.id !== id);
        localStorage.setItem(storageKey, JSON.stringify(next));
        return next;
      });
    },
    [activeClientId],
  );

  const updateMeetingStage = useCallback((stageId: ClientMeetingStageId) => {
    setMeetingState((prev) => {
      const next = {
        ...prev,
        currentStage: stageId,
        lastUpdated: new Date().toISOString(),
      };
      localStorage.setItem(MEETING_STATE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const toggleMeetingChecklist = useCallback((checklistId: string) => {
    setMeetingState((prev) => {
      const isDone = !prev.stageChecklists[checklistId];
      const nextChecklists = { ...prev.stageChecklists, [checklistId]: isDone };
      const completedStages = computeCompletedStages(nextChecklists);
      const next = {
        ...prev,
        stageChecklists: nextChecklists,
        completedStages,
        lastUpdated: new Date().toISOString(),
      };
      localStorage.setItem(MEETING_STATE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const saveMeetingNotes = useCallback((stageId: ClientMeetingStageId, notes: string) => {
    setMeetingState((prev) => {
      const next = {
        ...prev,
        notes: { ...prev.notes, [stageId]: notes },
        lastUpdated: new Date().toISOString(),
      };
      localStorage.setItem(MEETING_STATE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  // Debounced persistence for client inputs (always keeps local storage resilient as offline backup)
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => saveClientData(inputs), 500);
    return () => { if (saveTimerRef.current) clearTimeout(saveTimerRef.current); };
  }, [inputs]);

  useEffect(() => {
    if (backendEnabled || !activeClientId) return;
    const timer = window.setTimeout(() => {
      const client = getActiveCRMClient();
      if (!client || client.id !== activeClientId) return;
      saveCRMClient({
        ...client,
        planSnapshot: {
          inputs,
          riskAnswers,
          manualTargets,
          manualAllocationPolicy,
          updatedAt: new Date().toISOString(),
        },
        targetAllocation: manualTargets ?? client.targetAllocation,
      });
    }, 650);
    return () => window.clearTimeout(timer);
  }, [activeClientId, backendEnabled, inputs, manualAllocationPolicy, manualTargets, riskAnswers]);

  // The database is authoritative for an advisor-selected client. Full
  // planning state is versioned on the plan, and row-shaped financial
  // records are synchronized through table endpoints.
  useEffect(() => {
    if (!backendEnabled || !activeClientId || !backendLoadedRef.current || backendHydratingRef.current || !backendPlanIdRef.current) return;
    // Wait for market and FX assumptions, so opening a household does not
    // record a version just because calibration finished after the baseline.
    if (!assumptionsSettled) return;
    const save = () => {
      pendingVersionSaveRef.current = null;
      const planId = backendPlanIdRef.current;
      if (!planId) return;
      const versionSnapshot = buildVersionSnapshot(inputs, riskAnswers, manualTargets, manualAllocationPolicy);
      const key = versionKey(versionSnapshot, activeAssumptions);
      if (versionBaselinePendingRef.current) {
        // First settle after opening the household: this is what was loaded.
        versionBaselinePendingRef.current = false;
        lastVersionKeyRef.current = key;
        return;
      }
      if (key === lastVersionKeyRef.current) return;
      lastVersionKeyRef.current = key;
      // Send the assumptions too, so a server-side calculation on this
      // version uses the same market assumptions as the screen.
      void createPlanVersion(planId, versionSnapshot, activeAssumptions as unknown as Record<string, unknown>)
        .catch((error) => {
          lastVersionKeyRef.current = null; // retry on the next change
          console.warn('Plan version save failed:', error);
        });
    };
    pendingVersionSaveRef.current = save;
    const timer = setTimeout(save, 1500);
    return () => clearTimeout(timer);
  }, [activeClientId, backendEnabled, inputs, manualTargets, manualAllocationPolicy, riskAnswers, activeAssumptions, assumptionsSettled]);

  // Risk answers edited inside the plan are also offered to the shared
  // household profile (as an adviser draft that must be reviewed again).
  // They are never pushed while a client link is open or a client submission
  // awaits review, and a stale version is rejected by the server.
  useEffect(() => {
    if (!backendEnabled || !activeClientId || !backendLoadedRef.current || backendHydratingRef.current || Object.keys(riskAnswers).length === 0) return;
    const serialized = JSON.stringify({ riskAnswers, riskAnswerDetails });
    if (syncedRiskAnswersRef.current === serialized) return;
    const timer = window.setTimeout(() => {
      const shared = sharedRiskProfileRef.current;
      if (shared && CLIENT_OWNED_RISK_STATUSES.includes(shared.workflowStatus)) return;
      const details = Object.keys(riskAnswerDetails).length > 0 ? riskAnswerDetails : undefined;
      void saveClientRiskProfile(activeClientId, riskAnswers, details, shared?.version ?? 0)
        .then((profile) => {
          syncedRiskAnswersRef.current = serialized;
          sharedRiskProfileRef.current = { version: profile.version, workflowStatus: profile.workflowStatus };
        })
        .catch(async (error) => {
          console.warn('Shared risk-profile save failed:', error);
          if (error instanceof ApiRequestError && error.status === 409) {
            const latest = await getClientRiskProfile(activeClientId).catch(() => null);
            if (latest && 'answers' in latest) sharedRiskProfileRef.current = { version: latest.version, workflowStatus: latest.workflowStatus };
          }
        });
    }, 650);
    return () => window.clearTimeout(timer);
  }, [activeClientId, backendEnabled, riskAnswers, riskAnswerDetails]);

  // Re-reads the shared profile. Its answers replace the plan's only once the
  // adviser has applied it; otherwise only the version/status is updated.
  const refreshSharedRiskProfile = useCallback(async () => {
    if (!backendEnabled || !activeClientId) return;
    const profile = await getClientRiskProfile(activeClientId);
    if (!('answers' in profile)) { sharedRiskProfileRef.current = null; return; }
    sharedRiskProfileRef.current = { version: profile.version, workflowStatus: profile.workflowStatus };
    if (profile.workflowStatus !== 'applied') return;
    const answers = profile.answers as RiskAnswers;
    syncedRiskAnswersRef.current = JSON.stringify({ riskAnswers: answers, riskAnswerDetails: profile.answerDetails });
    setRiskAnswersState(answers);
    setRiskAnswerDetails(profile.answerDetails);
  }, [activeClientId, backendEnabled]);

  // The public questionnaire is a separate page. Refresh the shared record
  // when an adviser returns, so the live plan does not retain stale answers.
  useEffect(() => {
    if (!backendEnabled || !activeClientId) return;
    const refreshOnReturn = () => {
      if (document.visibilityState === 'visible') {
        void refreshSharedRiskProfile().catch((error) => console.warn('Could not refresh the shared risk profile:', error));
      }
    };
    window.addEventListener('focus', refreshOnReturn);
    document.addEventListener('visibilitychange', refreshOnReturn);
    return () => {
      window.removeEventListener('focus', refreshOnReturn);
      document.removeEventListener('visibilitychange', refreshOnReturn);
    };
  }, [activeClientId, backendEnabled, refreshSharedRiskProfile]);

  // Auto-calibrate assumptions using extracted historical market-data CSV bundle
  useEffect(() => {
    let active = true;
    fetchMarketDataFromBackend()
      .then((marketData) => {
        if (!active || !marketData) return;
        const empiricalAssumptions = buildAssumptionsFromMarketData(marketData);
        setAssumptions((previous) => {
          const currencies = new Set([
            ...Object.keys(empiricalAssumptions.fx),
            ...Object.keys(previous.fx),
          ]);
          const fx = Object.fromEntries(Array.from(currencies).map((code) => {
            const empirical = empiricalAssumptions.fx[code];
            const prior = previous.fx[code];
            return [code, {
              mean: empirical?.mean ?? prior?.mean ?? 0,
              std: empirical?.std ?? prior?.std ?? 0,
              spotRate: prior?.spotRate ?? empirical?.spotRate ?? (code === 'INR' ? 1 : 0),
            }];
          }));
          return { ...empiricalAssumptions, fx };
        });
      })
      .catch((err) => {
        console.warn('Could not auto-calibrate assumptions from CSV bundle:', err);
      })
      .finally(() => { if (active) setMarketSettled(true); });
    return () => { active = false; };
  }, []);

  // Reference FX is fetched by our backend, not directly by the browser. The
  // engine then converts every native-currency amount to INR before doing any
  // allocation, goal, cash-flow, or dossier calculation.
  useEffect(() => {
    let active = true;
    fetchInrFxRates()
      .then((response) => {
        if (!active) return;
        setAssumptions((previous) => {
          const fx = { ...previous.fx };
          for (const [code, spotRate] of Object.entries(response.rates)) {
            if (!Number.isFinite(spotRate) || spotRate <= 0) continue;
            fx[code] = {
              mean: previous.fx[code]?.mean ?? 0,
              std: previous.fx[code]?.std ?? 0,
              spotRate,
            };
          }
          return {
            ...previous,
            fx,
            fxAsOf: response.asOf,
            fxFetchedAt: response.fetchedAt,
            fxSource: response.source,
            fxStale: response.stale,
          };
        });
      })
      .catch((error) => {
        console.warn('Could not refresh INR currency rates; using bundled reference rates:', error);
      })
      .finally(() => { if (active) setFxSettled(true); });
    return () => { active = false; };
  }, []);

  // Keep the last calibrated set so the next page load starts from it
  // instead of flashing the built-in defaults until market data arrives.
  useEffect(() => {
    if (marketSettled) saveAssumptions(assumptions);
  }, [assumptions, marketSettled]);

  const setManualTargets = useCallback((value: React.SetStateAction<Record<AssetCategory, number> | null>) => {
    setManualTargetsState((prev) => {
      const next = typeof value === 'function'
        ? (value as (prev: Record<AssetCategory, number> | null) => Record<AssetCategory, number> | null)(prev)
        : value;
      if (next) localStorage.setItem(MANUAL_TARGETS_KEY, JSON.stringify(next));
      else localStorage.removeItem(MANUAL_TARGETS_KEY);
      return next;
    });
  }, []);

  const setManualAllocationPolicy = useCallback((value: React.SetStateAction<ManualAllocationPolicy | null>) => {
    setManualAllocationPolicyState((prev) => {
      const next = typeof value === 'function'
        ? (value as (prev: ManualAllocationPolicy | null) => ManualAllocationPolicy | null)(prev)
        : value;
      if (next) localStorage.setItem(MANUAL_ALLOCATION_POLICY_KEY, JSON.stringify(next));
      else localStorage.removeItem(MANUAL_ALLOCATION_POLICY_KEY);
      return next;
    });
  }, []);

  const setRiskAnswers = useCallback((value: React.SetStateAction<RiskAnswers>) => {
    setRiskAnswersState((prev) => {
      const next = typeof value === 'function' ? (value as (prev: RiskAnswers) => RiskAnswers)(prev) : value;
      saveRiskAnswers(next);
      return next;
    });
  }, []);

  const riskScore = useMemo(() => {
    // Same computation as the RiskQuestionnaire page (partial answers score
    // unanswered questions as 0); only fall back to a neutral Balanced score
    // when no answers exist at all.
    if (Object.keys(riskAnswers).length === 0) return 50;
    return calculateRiskScore(riskAnswers);
  }, [riskAnswers]);

  const hasRiskAnswers = useMemo(() => Object.keys(riskAnswers).length > 0, [riskAnswers]);

  const riskProfile = useMemo(() => {
    return getRiskProfile(riskScore);
  }, [riskScore]);

  const [toasts, setToasts] = useState<ToastNotification[]>([]);
  const showToast = useCallback((message: string, type: ToastNotification['type'] = 'success') => {
    const id = `toast-${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const updateClient = useCallback((patch: Partial<ClientProfile>) => {
    setInputs((prev) => ({
      ...prev,
      client: { ...prev.client, ...patch },
    }));
    if (backendEnabled && activeClientId) {
      const nameParts = String(patch.name || '').trim().split(/\s+/).filter(Boolean);
      // Keep the client row API payload separate from the richer profile
      // snapshot. Household arrays and advisory fields live in the versioned
      // plan snapshot, while these scalar fields belong to the client table.
      const body: Record<string, unknown> = {};
      for (const key of ['email', 'phone', 'maritalStatus', 'notes'] as const) {
        if (patch[key] !== undefined) body[key] = patch[key];
      }
      if (patch.name !== undefined) {
        body.firstName = nameParts.shift() || '';
        body.lastName = nameParts.join(' ') || 'Client';
      }
      if (Object.keys(body).length > 0) {
        void patchClient(activeClientId, body).catch((error) => console.warn('Client profile save failed:', error));
      }
    }
  }, [activeClientId, backendEnabled]);

  const applyRiskProfileToPlan = useCallback(() => {
    const targets = riskProfile.targets;
    const total = targets.equity + targets.debt;
    const equitySplit = total > 0 ? Math.round((targets.equity / total) * 100) : 50;
    setInputs((prev) => ({
      ...prev,
      sip: { ...prev.sip, equitySplit, debtSplit: 100 - equitySplit },
      stp: { ...prev.stp, equitySplit, debtSplit: 100 - equitySplit },
    }));
    setManualTargets(null); // Reset manual overrides to match risk profile
    setManualAllocationPolicy(null);
    showToast(`Applied ${riskProfile.label} profile (${targets.equity}% Equity / ${targets.debt}% Debt) to allocation & SIP/STP!`, 'success');
  }, [riskProfile, setManualTargets, setManualAllocationPolicy, showToast]);

  const resetToDefaults = useCallback(() => {
    setInputs(defaultClientInputs());
    setRiskAnswers({});
    setManualTargets(null);
    setManualAllocationPolicy(null);
    resetClientData();
    localStorage.removeItem(RISK_ANSWERS_KEY);
    setActivePlanIdState(null);
    setActivePlanId(null);
    showToast('Workspace reset to a blank planning state.', 'info');
  }, [setRiskAnswers, setManualTargets, setManualAllocationPolicy, showToast]);

  // Ownership tags and household membership live in the versioned plan
  // snapshot only — there is no backend column for them, so no API sync here.
  const setAssetOwnership = useCallback((assetId: string, ownerMemberIds: string[]) => {
    setInputs((prev) => ({
      ...prev,
      assets: prev.assets.map((a) => (a.id === assetId ? { ...a, ownerMemberIds } : a)),
    }));
  }, []);

  const addFamilyMember = useCallback((member?: Partial<FamilyMember>) => {
    setInputs((prev) => {
      if (!canAddHouseholdMember(prev)) {
        showToast(`Household is full — a maximum of ${MAX_HOUSEHOLD_MEMBERS} members is allowed.`, 'warning');
        return prev;
      }
      const newMember: FamilyMember = {
        id: member?.id || generateId('member'),
        name: member?.name ?? '',
        relationship: member?.relationship ?? '',
        ...member,
      };
      return {
        ...prev,
        client: {
          ...prev.client,
          familyMembers: [...(prev.client.familyMembers ?? []), newMember],
        },
      };
    });
  }, [showToast]);

  const removeFamilyMember = useCallback((id: string) => {
    setInputs((prev) => ({
      ...prev,
      client: {
        ...prev.client,
        familyMembers: (prev.client.familyMembers ?? []).filter((m) => m.id !== id),
      },
      // Drop the removed member from asset ownership tags so views stay clean.
      assets: prev.assets.map((a) =>
        a.ownerMemberIds?.includes(id)
          ? { ...a, ownerMemberIds: a.ownerMemberIds.filter((ownerId) => ownerId !== id) }
          : a,
      ),
    }));
  }, []);

  const refreshSavedPlans = useCallback(async () => {
    try {
      const plans = await listPlans();
      setSavedPlans(plans);
    } catch (err) {
      console.error('Failed to refresh saved plans:', err);
    }
  }, []);

  const saveCurrentPlan = useCallback(async (name?: string): Promise<boolean> => {
    try {
      // A household opened from the backend already has a plan: record a new
      // version of it rather than creating another plan on every save.
      const currentPlanId = backendPlanIdRef.current;
      if (!name && backendEnabled && activeClientId && currentPlanId && backendLoadedRef.current) {
        const versionSnapshot = buildVersionSnapshot(inputs, riskAnswers, manualTargets, manualAllocationPolicy);
        await createPlanVersion(
          currentPlanId,
          versionSnapshot,
          activeAssumptions as unknown as Record<string, unknown>,
        );
        lastVersionKeyRef.current = versionKey(versionSnapshot, activeAssumptions);
        showToast('Plan saved to cloud', 'success');
        return true;
      }
      const result = await savePlan({ inputs, assumptions, riskAnswers, manualTargets, manualAllocationPolicy }, undefined, name);
      if (!result.success) {
        showToast(result.error || 'Failed to save plan', 'error');
        return false;
      }
      showToast(name ? `Saved plan: ${name}` : 'Plan saved', 'success');
      await refreshSavedPlans();
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save plan', 'error');
      return false;
    }
  }, [inputs, assumptions, activeAssumptions, riskAnswers, manualTargets, manualAllocationPolicy, showToast, refreshSavedPlans, backendEnabled, activeClientId]);

  const loadSavedPlan = useCallback(async (id: string) => {
    try {
      const plan = await loadPlan(id);
      if (!plan) {
        showToast('Plan not found', 'error');
        return;
      }
      if (plan.inputs) setInputs(normalizePlan(plan.inputs as Partial<MasterPlanInputs>));
      if (plan.assumptions) setAssumptions(plan.assumptions as AssumptionSet);
      if (plan.riskAnswers) setRiskAnswers(plan.riskAnswers as RiskAnswers);
      if (plan.manualTargets !== undefined) setManualTargets(plan.manualTargets as Record<AssetCategory, number> | null);
      if (plan.manualAllocationPolicy !== undefined) setManualAllocationPolicy(plan.manualAllocationPolicy as ManualAllocationPolicy | null);
      setActivePlanIdState(plan.id);
      setActivePlanId(plan.id);
      showToast(`Loaded plan: ${plan.name}`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load plan', 'error');
    }
  }, [showToast, setRiskAnswers, setManualTargets, setManualAllocationPolicy]);

  const deleteSavedPlan = useCallback(async (id: string) => {
    try {
      await deletePlan(id);
      // Clear the active-plan marker both in state and persistent storage
      // when the deleted plan was the active one (functional check avoids a
      // stale closure on the active plan id).
      setActivePlanIdState((prev) => (prev === id ? null : prev));
      setActivePlanId(getActivePlanId() === id ? null : getActivePlanId());
      showToast('Plan deleted', 'info');
      await refreshSavedPlans();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete plan', 'error');
    }
  }, [showToast, refreshSavedPlans]);

  // Load saved plans from local storage on mount
  useEffect(() => {
    const timer = setTimeout(() => refreshSavedPlans(), 0);
    return () => clearTimeout(timer);
  }, [refreshSavedPlans]);

  const syncCashflowRule = useCallback(async (
    type: 'income' | 'expense' | 'sip' | 'swp',
    values: { annualAmount?: number; monthlyAmount?: number },
  ) => {
    if (!backendEnabled || !activeClientId || !backendLoadedRef.current || backendHydratingRef.current) return;
    const id = backendCashflowIdsRef.current[type];
    try {
      if (id) {
        await patchFinancialResource(activeClientId, 'cashflows', id, values);
        return;
      }
      const row = await createFinancialResource(activeClientId, 'cashflows', {
        type,
        name: type === 'income' ? 'Household income' : type === 'expense' ? 'Household living expenses' : type.toUpperCase(),
        ...values,
        metadata: { source: 'planning-studio' },
      });
      if (row.id) backendCashflowIdsRef.current[type] = String(row.id);
    } catch (error) {
      console.warn(`Could not sync ${type} cashflow to the backend:`, error);
    }
  }, [activeClientId, backendEnabled]);

  const updateInputs = useCallback((patch: Partial<MasterPlanInputs>) => {
    setInputs((prev) => ({
      ...prev,
      ...patch,
      monthlyLivingExpenses: patch.monthlyLivingExpenses !== undefined
        ? patch.monthlyLivingExpenses
        : patch.monthlyExpenditure !== undefined
          ? Math.max(0, patch.monthlyExpenditure - (prev.liabilities || []).filter((l) => l.includeInExpenses).reduce((s, l) => s + liabilityEmi(l), 0))
          : prev.monthlyLivingExpenses ?? prev.monthlyExpenditure,
      sip: patch.sip ? { ...prev.sip, ...patch.sip } : prev.sip,
      stp: patch.stp ? { ...prev.stp, ...patch.stp } : prev.stp,
      swp: patch.swp ? { ...prev.swp, ...patch.swp } : prev.swp,
      client: patch.client ? { ...prev.client, ...patch.client } : prev.client,
    }));
    if (patch.annualIncome !== undefined) {
      void syncCashflowRule('income', { annualAmount: patch.annualIncome, monthlyAmount: patch.annualIncome / 12 });
    }
    if (patch.monthlyLivingExpenses !== undefined || patch.monthlyExpenditure !== undefined) {
      const monthly = patch.monthlyLivingExpenses ?? Math.max(0, patch.monthlyExpenditure || 0);
      void syncCashflowRule('expense', { monthlyAmount: monthly });
    }
    if (patch.sip?.amount !== undefined) {
      void syncCashflowRule('sip', { monthlyAmount: patch.sip.amount });
    }
    if (patch.swp?.monthlyNeedToday !== undefined) {
      void syncCashflowRule('swp', { monthlyAmount: patch.swp.monthlyNeedToday });
    }
  }, [syncCashflowRule]);

  const updateLiability = useCallback((id: string, patch: Partial<Liability>) => {
    setInputs((prev) => ({
      ...prev,
      liabilities: (prev.liabilities || []).map((liability) => liability.id === id ? { ...liability, ...patch } : liability),
    }));
    if (backendEnabled && activeClientId && id.length > 20) {
      const metadata: Record<string, unknown> = {};
      if (patch.tenureYears !== undefined) metadata.tenureYears = patch.tenureYears;
      if (patch.includeInExpenses !== undefined) metadata.includeInExpenses = patch.includeInExpenses;
      const apiPatch: Record<string, unknown> = {};
      if (patch.name !== undefined) apiPatch.name = patch.name;
      if (patch.principal !== undefined) apiPatch.outstandingAmount = patch.principal;
      if (patch.rate !== undefined) apiPatch.interestRate = patch.rate;
      if (patch.monthlyPayment !== undefined) apiPatch.monthlyPayment = patch.monthlyPayment;
      if (Object.keys(metadata).length) apiPatch.metadata = metadata;
      void patchFinancialResource(activeClientId, 'liabilities', id, apiPatch).catch((error) => console.warn('Liability save failed:', error));
    }
  }, [activeClientId, backendEnabled]);

  const addLiability = useCallback((liability?: Partial<Liability>) => {
    const localLiability: Liability = { id: generateId('liability'), name: 'New liability', principal: 0, rate: 0, tenureYears: 1, includeInExpenses: true, ...liability };
    setInputs((prev) => ({
      ...prev,
      liabilities: [...(prev.liabilities || []), localLiability],
    }));
    if (backendEnabled && activeClientId) void createFinancialResource(activeClientId, 'liabilities', { name: localLiability.name, liabilityType: 'loan', outstandingAmount: localLiability.principal, interestRate: localLiability.rate, monthlyPayment: localLiability.monthlyPayment, metadata: { tenureYears: localLiability.tenureYears, includeInExpenses: localLiability.includeInExpenses } })
      .then((row) => setInputs((prev) => ({ ...prev, liabilities: prev.liabilities.map((item) => item.id === localLiability.id ? mapServerLiability(row) : item) })))
      .catch((error) => console.warn('Liability create failed:', error));
  }, [activeClientId, backendEnabled]);

  const removeLiability = useCallback((id: string) => {
    setInputs((prev) => ({ ...prev, liabilities: (prev.liabilities || []).filter((liability) => liability.id !== id) }));
    if (backendEnabled && activeClientId && id.length > 20) void archiveFinancialResource(activeClientId, 'liabilities', id).catch((error) => console.warn('Liability archive failed:', error));
  }, [activeClientId, backendEnabled]);

  const updateAsset = useCallback((id: string, patch: Partial<MasterPlanInputs['assets'][number]>) => {
    setInputs((prev) => ({
      ...prev,
      assets: prev.assets.map((a) => (a.id === id ? { ...a, ...patch } : a)),
    }));
    if (backendEnabled && activeClientId && id.length > 20) {
      const apiPatch: Record<string, unknown> = {};
      if (patch.name !== undefined) apiPatch.name = patch.name;
      if (patch.value !== undefined) apiPatch.currentValue = patch.value;
      if (patch.returnRate !== undefined) apiPatch.expectedReturn = patch.returnRate;
      if (patch.category !== undefined) { apiPatch.assetCategory = patch.category; apiPatch.assetType = patch.category; }
      if (patch.currency !== undefined) apiPatch.currency = patch.currency;
      if (patch.liquidateAtRetirement !== undefined) apiPatch.liquidateAtRetirement = patch.liquidateAtRetirement;
      void patchFinancialResource(activeClientId, 'assets', id, apiPatch).catch((error) => console.warn('Asset save failed:', error));
    }
  }, [activeClientId, backendEnabled]);

  const addAsset = useCallback((asset?: Partial<MasterPlanInputs['assets'][number]>) => {
    const localAsset = { id: generateId('asset'), name: 'New Asset', value: 0, returnRate: 0, category: 'other' as AssetCategory, currency: 'INR', liquidateAtRetirement: false, ...asset };
    setInputs((prev) => ({
      ...prev,
      assets: [...prev.assets, localAsset],
    }));
    if (backendEnabled && activeClientId) void createFinancialResource(activeClientId, 'assets', { name: localAsset.name, assetType: localAsset.category, assetCategory: localAsset.category, currency: localAsset.currency, currentValue: localAsset.value, expectedReturn: localAsset.returnRate, liquidateAtRetirement: localAsset.liquidateAtRetirement })
      .then((row) => setInputs((prev) => ({ ...prev, assets: prev.assets.map((item) => item.id === localAsset.id ? mapServerAsset(row) : item) })))
      .catch((error) => console.warn('Asset create failed:', error));
  }, [activeClientId, backendEnabled]);

  const removeAsset = useCallback((id: string) => {
    setInputs((prev) => ({
      ...prev,
      assets: prev.assets.filter((a) => a.id !== id),
    }));
    if (backendEnabled && activeClientId && id.length > 20) void archiveFinancialResource(activeClientId, 'assets', id).catch((error) => console.warn('Asset archive failed:', error));
  }, [activeClientId, backendEnabled]);

  const updateSIP = useCallback((patch: Partial<MasterPlanInputs['sip']>) => {
    setInputs((prev) => ({
      ...prev,
      sip: { ...prev.sip, ...patch },
    }));
    if (patch.amount !== undefined) void syncCashflowRule('sip', { monthlyAmount: patch.amount });
  }, [syncCashflowRule]);

  const updateSTP = useCallback((patch: Partial<MasterPlanInputs['stp']>) => {
    setInputs((prev) => ({
      ...prev,
      stp: { ...prev.stp, ...patch },
    }));
  }, []);

  const updateSWP = useCallback((patch: Partial<MasterPlanInputs['swp']>) => {
    setInputs((prev) => ({
      ...prev,
      swp: { ...prev.swp, ...patch },
    }));
    if (patch.monthlyNeedToday !== undefined) void syncCashflowRule('swp', { monthlyAmount: patch.monthlyNeedToday });
  }, [syncCashflowRule]);

  const addGoal = useCallback((goal?: Partial<Goal>) => {
    const localGoal: Goal = {
      name: 'New Goal',
      targetAmount: 0,
      yearsToGoal: 0,
      priority: 'important',
      inflation: 0,
      recurring: false,
      ...goal,
      id: goal?.id || generateId('goal'),
    };
    setInputs((prev) => ({
      ...prev,
      goals: [...prev.goals, localGoal],
    }));
    if (backendEnabled && activeClientId) {
      void createFinancialResource(activeClientId, 'goals', {
        name: localGoal.name,
        targetAmount: localGoal.targetAmount,
        yearsToGoal: localGoal.yearsToGoal,
        priority: localGoal.priority,
        inflationRate: localGoal.inflation,
        recurring: localGoal.recurring,
      })
        .then((row) =>
          setInputs((prev) => ({
            ...prev,
            goals: prev.goals.map((item) => (item.id === localGoal.id ? mapServerGoal(row) : item)),
          })),
        )
        .catch((error) => console.warn('Goal create failed:', error));
    }
    return localGoal.id;
  }, [activeClientId, backendEnabled]);

  const updateGoal = useCallback((id: string, patch: Partial<Goal>) => {
    setInputs((prev) => ({
      ...prev,
      goals: prev.goals.map((g) => (g.id === id ? { ...g, ...patch, id: g.id } : g)),
    }));
    if (backendEnabled && activeClientId && id.length > 20) {
      const apiPatch: Record<string, unknown> = {};
      if (patch.name !== undefined) apiPatch.name = patch.name;
      if (patch.targetAmount !== undefined) apiPatch.targetAmount = patch.targetAmount;
      if (patch.yearsToGoal !== undefined) apiPatch.yearsToGoal = patch.yearsToGoal;
      if (patch.priority !== undefined) apiPatch.priority = patch.priority;
      if (patch.inflation !== undefined) apiPatch.inflationRate = patch.inflation;
      if (patch.recurring !== undefined) apiPatch.recurring = patch.recurring;
      void patchFinancialResource(activeClientId, 'goals', id, apiPatch).catch((error) =>
        console.warn('Goal save failed:', error),
      );
    }
  }, [activeClientId, backendEnabled]);

  const removeGoal = useCallback((id: string) => {
    setInputs((prev) => ({
      ...prev,
      goals: prev.goals.filter((g) => g.id !== id),
    }));
    if (backendEnabled && activeClientId && id.length > 20) {
      void archiveFinancialResource(activeClientId, 'goals', id).catch((error) =>
        console.warn('Goal archive failed:', error),
      );
    }
  }, [activeClientId, backendEnabled]);

  // Defer the heavy Monte Carlo recomputation so keystrokes stay responsive.
  // Memoize the profile object first so useDeferredValue can actually defer it.
  const riskProfileBundle = useMemo(
    () => ({ profile: riskProfile, score: riskScore }),
    [riskProfile, riskScore],
  );
  // Isolate financial parameters so editing client profile text (name, notes, email, phone)
  // does not recompute wealthEngine or trigger Monte Carlo!
  const financialInputs = useMemo(
    () => ({
      currentAge: inputs.currentAge,
      retirementAge: inputs.retirementAge,
      lifeExpectancy: inputs.lifeExpectancy,
      inflation: inputs.inflation,
      annualIncome: inputs.annualIncome,
      annualIncomeCurrency: inputs.annualIncomeCurrency,
      monthlyLivingExpenses: inputs.monthlyLivingExpenses,
      monthlyLivingExpensesCurrency: inputs.monthlyLivingExpensesCurrency,
      monthlyExpenditure: inputs.monthlyExpenditure,
      assets: inputs.assets,
      liabilities: inputs.liabilities,
      goals: inputs.goals,
      sip: inputs.sip,
      stp: inputs.stp,
      swp: inputs.swp,
      client: {
        ...(inputs.client || {}),
        name: inputs.client?.name || '',
        advisor: inputs.client?.advisor || '',
        reviewDate: inputs.client?.reviewDate || '',
        incomeSources: inputs.client?.incomeSources || [],
        familyMembers: inputs.client?.familyMembers || [],
        insurancePolicies: inputs.client?.insurancePolicies || [],
      },
    }),
    [
      inputs.currentAge,
      inputs.retirementAge,
      inputs.lifeExpectancy,
      inputs.inflation,
      inputs.annualIncome,
      inputs.annualIncomeCurrency,
      inputs.monthlyLivingExpenses,
      inputs.monthlyLivingExpensesCurrency,
      inputs.monthlyExpenditure,
      inputs.assets,
      inputs.liabilities,
      inputs.goals,
      inputs.sip,
      inputs.stp,
      inputs.swp,
      inputs.client?.incomeSources,
      inputs.client?.familyMembers,
      inputs.client?.insurancePolicies,
    ],
  );

  const linkedInputs = useMemo(
    () => ({ ...inputs, monthlyExpenditure: linkedMonthlyExpenditure(inputs) }),
    [inputs],
  );
  const deferredFinancialInputs = useDeferredValue(financialInputs);
  const deferredAssumptions = useDeferredValue(activeAssumptions);
  const deferredProfile = useDeferredValue(riskProfileBundle);
  const deferredManualTargets = useDeferredValue(manualTargets);

  const wealthResult = useMemo(
    () =>
      runWealthEngine(
        {
          ...inputs,
          ...deferredFinancialInputs,
          monthlyExpenditure: linkedMonthlyExpenditure(deferredFinancialInputs as MasterPlanInputs),
        },
        deferredAssumptions,
        deferredProfile,
        deferredManualTargets,
      ),
    [deferredFinancialInputs, deferredAssumptions, deferredProfile, deferredManualTargets],
  );

  const contextValue = useMemo<CalculatorContextType>(
    () => ({
      inputs: linkedInputs,
      setInputs,
      updateInputs,
      updateClient,
      updateAsset,
      addAsset,
      removeAsset,
      updateLiability,
      addLiability,
      removeLiability,
      updateSIP,
      updateSTP,
      updateSWP,
      addGoal,
      updateGoal,
      removeGoal,
      wealthResult,
      assumptions,
      planningAssumptions: deferredAssumptions,
      planStorage,
      setAssumptions,
      riskAnswers,
      setRiskAnswers,
      riskAnswerDetails,
      setRiskAnswerDetails,
      refreshSharedRiskProfile,
      riskProfile,
      riskScore,
      hasRiskAnswers,
      applyRiskProfileToPlan,
      manualTargets,
      setManualTargets,
      manualAllocationPolicy,
      setManualAllocationPolicy,
      resetToDefaults,
      setAssetOwnership,
      addFamilyMember,
      removeFamilyMember,
      showToast,
      savedPlans,
      refreshSavedPlans,
      saveCurrentPlan,
      loadSavedPlan,
      deleteSavedPlan,
      decisionHistory,
      logDecision,
      revertDecision,
      deleteDecision,
      clearDecisionHistory,
      meetingState,
      updateMeetingStage,
      toggleMeetingChecklist,
      saveMeetingNotes,
      assumptionMode,
      setAssumptionMode,
      customCategoryReturns,
      setCustomCategoryReturns,
      activeAssumptionSourceLabel,
    }),
    [
      linkedInputs,
      updateInputs,
      updateClient,
      updateAsset,
      addAsset,
      removeAsset,
      updateLiability,
      addLiability,
      removeLiability,
      updateSIP,
      updateSTP,
      updateSWP,
      addGoal,
      updateGoal,
      removeGoal,
      wealthResult,
      assumptions,
      deferredAssumptions,
      planStorage,
      riskAnswers,
      setRiskAnswers,
      riskAnswerDetails,
      setRiskAnswerDetails,
      refreshSharedRiskProfile,
      riskProfile,
      riskScore,
      hasRiskAnswers,
      applyRiskProfileToPlan,
      manualTargets,
      setManualTargets,
      manualAllocationPolicy,
      setManualAllocationPolicy,
      resetToDefaults,
      setAssetOwnership,
      addFamilyMember,
      removeFamilyMember,
      showToast,
      savedPlans,
      refreshSavedPlans,
      saveCurrentPlan,
      loadSavedPlan,
      deleteSavedPlan,
      decisionHistory,
      logDecision,
      revertDecision,
      deleteDecision,
      clearDecisionHistory,
      meetingState,
      updateMeetingStage,
      toggleMeetingChecklist,
      saveMeetingNotes,
      assumptionMode,
      setAssumptionMode,
      customCategoryReturns,
      setCustomCategoryReturns,
      activeAssumptionSourceLabel,
    ],
  );

  return (
    <CalculatorContext.Provider value={contextValue}>
      {children}

      {/* Floating Toast Notification Stack */}
      <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-md pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-3 p-3.5 rounded-md shadow-popover border text-sm transition-all duration-300 transform translate-y-0 bg-raised text-ink ${
              t.type === 'success'
                ? 'border-positive/40'
                : t.type === 'error'
                ? 'border-negative/40'
                : t.type === 'warning'
                ? 'border-warning/40'
                : 'border-border'
            }`}
          >
            {t.type === 'success' && <CheckCircle2 className="text-positive shrink-0 mt-0.5" size={18} />}
            {t.type === 'error' && <AlertCircle className="text-negative shrink-0 mt-0.5" size={18} />}
            {t.type === 'warning' && <AlertTriangle className="text-warning shrink-0 mt-0.5" size={18} />}
            {t.type === 'info' && <Info className="text-info shrink-0 mt-0.5" size={18} />}
            <div className="flex-1 font-medium leading-snug">{t.message}</div>
            <button
              onClick={() => removeToast(t.id)}
              className="text-muted hover:text-ink shrink-0 ml-1"
              aria-label="Close notification"
            >
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </CalculatorContext.Provider>
  );
};

// oxlint-disable-next-line react/only-export-components
export const useCalculator = () => {
  const ctx = useContext(CalculatorContext);
  if (!ctx) throw new Error('useCalculator must be used within CalculatorProvider');
  return ctx;
};

/** The snapshot stored on each plan version: flat fields plus a nested copy for older readers. */
function buildVersionSnapshot(
  inputs: MasterPlanInputs,
  riskAnswers: RiskAnswers,
  manualTargets: Record<AssetCategory, number> | null,
  manualAllocationPolicy: ManualAllocationPolicy | null,
): Record<string, unknown> {
  const { monthlyExpenditure: _total, ...fullSnapshot } = inputs;
  return { ...fullSnapshot, inputs: fullSnapshot, manualTargets, manualAllocationPolicy, riskAnswers };
}

/**
 * Content identity of a plan version. Fetch timestamps on the assumption set
 * are left out so a background FX refresh alone does not create a version.
 */
function versionKey(snapshot: Record<string, unknown>, assumptionSet: AssumptionSet): string {
  const { fetchedAt: _fetchedAt, fxFetchedAt: _fxFetchedAt, ...assumptionContent } = assumptionSet;
  return JSON.stringify({ snapshot, assumptions: assumptionContent });
}

// A household with no plan gets one on first open. Share the in-flight request
// so a remount (React StrictMode, quick client switches) cannot create two.
const initialPlanRequests = new Map<string, Promise<string>>();
function createInitialPlanOnce(clientId: string, name: string): Promise<string> {
  let request = initialPlanRequests.get(clientId);
  if (!request) {
    request = createPlan(clientId, { name }).then((plan) => plan.id);
    initialPlanRequests.set(clientId, request);
    request.catch(() => initialPlanRequests.delete(clientId));
  }
  return request;
}
