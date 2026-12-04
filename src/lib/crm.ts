import type { AssetCategory, ManualAllocationPolicy, MasterPlanInputs, RiskAnswers } from '../types';
import type { ClientSummary } from './api';

export type CRMStage =
  | 'Lead'
  | 'Discovery'
  | 'Risk Profiling'
  | 'IPS Draft'
  | 'Review & Approval'
  | 'Active Mandate'
  | 'Annual Review';

export type CRMTier = 'Retail' | 'Affluent' | 'HNI' | 'Ultra HNI' | 'Family Office';

export interface CRMInteraction {
  id: string;
  clientId: string;
  date: string;
  type: 'meeting' | 'call' | 'email' | 'review' | 'note';
  title: string;
  notes: string;
  nextAction?: string;
  actionCompleted?: boolean;
  advisorName?: string;
}

/**
 * The offline practice workspace keeps an explicit snapshot per household.
 * This prevents a planner's work for one client from leaking into the next
 * client selected in the directory. The hosted API keeps its own versioned
 * plan records; this is only the resilient local-workspace equivalent.
 */
export interface CRMPlanSnapshot {
  inputs: MasterPlanInputs;
  riskAnswers: RiskAnswers;
  manualTargets: Record<AssetCategory, number> | null;
  manualAllocationPolicy: ManualAllocationPolicy | null;
  updatedAt: string;
}

export interface CRMClient extends ClientSummary {
  email?: string;
  phone?: string;
  pan?: string;
  tier?: CRMTier;
  stage?: CRMStage;
  tags?: string[];
  reviewDate?: string;
  ratifiedDate?: string;
  currentAge?: number;
  retirementAge?: number;
  lifeExpectancy?: number;
  annualIncome?: number;
  monthlyLivingExpenses?: number;
  inflation?: number;
  primaryGoal?: string;
  policyNotes?: string;
  targetAllocation?: Record<AssetCategory, number>;
  interactions?: CRMInteraction[];
  planSnapshot?: CRMPlanSnapshot;
  swpMonthlyNeed?: number;
  swpStartAge?: number;
  swp?: {
    monthlyNeedToday: number;
    postRetirementReturn: number;
    taxRate: number;
    startAge: number;
    endAge: number;
  };
}

export const CRM_STAGES: CRMStage[] = [
  'Lead',
  'Discovery',
  'Risk Profiling',
  'IPS Draft',
  'Review & Approval',
  'Active Mandate',
  'Annual Review',
];

export const CRM_TIERS: CRMTier[] = ['Retail', 'Affluent', 'HNI', 'Ultra HNI', 'Family Office'];

const LOCAL_CLIENTS_KEY = 'stw.local-client-directory.v4';
const ACTIVE_CLIENT_KEY = 'stw.activeClientId';
const CRM_LOGS_PREFIX = 'stw.crm.interactions.';
// Ids of the sample clients older versions seeded into the browser directory.
const LEGACY_SAMPLE_CLIENT_IDS = new Set(['sample-household', 'prospect-aarav', 'client-khanna']);

/** Read only locally created offline clients. Samples are never injected. */
export function getCRMClients(): CRMClient[] {
  try {
    const raw = localStorage.getItem(LOCAL_CLIENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const clients = (parsed as CRMClient[]).filter((client) => !LEGACY_SAMPLE_CLIENT_IDS.has(client.id));
    if (clients.length !== parsed.length) {
      localStorage.setItem(LOCAL_CLIENTS_KEY, JSON.stringify(clients));
      if (LEGACY_SAMPLE_CLIENT_IDS.has(localStorage.getItem(ACTIVE_CLIENT_KEY) ?? '')) localStorage.removeItem(ACTIVE_CLIENT_KEY);
    }
    return clients;
  } catch {
    return [];
  }
}

/** Get the household the adviser selected, if it is in the local directory. */
export function getActiveCRMClient(): CRMClient | null {
  // Only the household the adviser actually selected. Falling back to the
  // first local record made an unrelated client look active.
  return getSelectedCRMClient();
}

/** Return the explicitly selected local CRM record, without a fallback.
 * Server-backed plans use the same active-client key but need not have a
 * duplicate record in the browser directory. */
export function getSelectedCRMClient(): CRMClient | null {
  const activeId = localStorage.getItem(ACTIVE_CLIENT_KEY);
  if (!activeId) return null;
  return getCRMClients().find((client) => client.id === activeId) ?? null;
}

/** Set active client ID in localStorage and dispatch event. */
export function setActiveCRMClient(clientId: string): void {
  localStorage.setItem(ACTIVE_CLIENT_KEY, clientId);
  window.dispatchEvent(new Event('stw:active-client-changed'));
}

export function saveCRMClient(client: CRMClient): void {
  const clients = getCRMClients();
  const index = clients.findIndex((c) => c.id === client.id);
  const updatedClient: CRMClient = { ...client };
  if (client.planSnapshot?.inputs.swp) {
    updatedClient.swp = { ...client.planSnapshot.inputs.swp };
    updatedClient.swpMonthlyNeed = client.planSnapshot.inputs.swp.monthlyNeedToday;
    updatedClient.swpStartAge = client.planSnapshot.inputs.swp.startAge;
  }
  let next: CRMClient[];
  if (index >= 0) {
    next = [...clients];
    next[index] = { ...next[index], ...updatedClient };
  } else {
    next = [updatedClient, ...clients];
  }
  localStorage.setItem(LOCAL_CLIENTS_KEY, JSON.stringify(next));
  window.dispatchEvent(new Event('stw:clients-updated'));
}

/** Create a new CRM client. */
export function createCRMClient(data: Partial<CRMClient>): CRMClient {
  const id = `client-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const defaultMonthlyExpenses = data.monthlyLivingExpenses || 0;
  const defaultRetirementAge = data.retirementAge || 60;
  const defaultLifeExpectancy = data.lifeExpectancy || 85;
  const defaultSWPNeed = data.swpMonthlyNeed || data.swp?.monthlyNeedToday || (defaultMonthlyExpenses ? Math.round(defaultMonthlyExpenses * 0.9) : 60000);
  const defaultSWPStartAge = data.swpStartAge || data.swp?.startAge || defaultRetirementAge;

  const newClient: CRMClient = {
    id,
    name: data.name?.trim() || 'New Client Relationship',
    status: data.status || 'Active',
    stage: data.stage || 'Discovery',
    tier: data.tier || 'Affluent',
    email: data.email || '',
    phone: data.phone || '',
    pan: data.pan || '',
    tags: data.tags || ['New Relationship'],
    householdId: `hh-${id}`,
    assignedPractitioners: data.assignedPractitioners || [
      { userId: 'advisor-lead', fullName: 'SoundThesis Capital', assignmentRole: 'Lead Adviser' },
    ],
    reviewDate: data.reviewDate || new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10),
    currentAge: data.currentAge || 40,
    retirementAge: defaultRetirementAge,
    lifeExpectancy: defaultLifeExpectancy,
    annualIncome: data.annualIncome || 0,
    monthlyLivingExpenses: defaultMonthlyExpenses,
    inflation: data.inflation || 6,
    primaryGoal: data.primaryGoal || 'Financial Independence',
    policyNotes: data.policyNotes || '',
    targetAllocation: data.targetAllocation || {
      equity: 50,
      debt: 35,
      gold: 5,
      realestate: 5,
      liquid: 5,
      other: 0,
    },
    swpMonthlyNeed: defaultSWPNeed,
    swpStartAge: defaultSWPStartAge,
    swp: data.swp || {
      monthlyNeedToday: defaultSWPNeed,
      postRetirementReturn: 7.5,
      taxRate: 10,
      startAge: defaultSWPStartAge,
      endAge: defaultLifeExpectancy,
    },
    financialSummary: data.financialSummary || {
      netWorth: 0,
      investableAssets: 0,
      totalAssets: 0,
      totalLiabilities: 0,
    },
    interactions: [
      {
        id: `int-${Date.now()}`,
        clientId: id,
        date: new Date().toISOString().slice(0, 10),
        type: 'meeting',
        title: 'Initial Relationship Onboarding',
        notes: 'Opened client record. Gathered baseline household context and investment objectives.',
        nextAction: 'Complete wealth profile & draft Investment Policy Statement',
        actionCompleted: false,
        advisorName: 'SoundThesis Capital',
      },
    ],
  };

  saveCRMClient(newClient);
  setActiveCRMClient(id);
  return newClient;
}

/** Get interaction log for a specific client. */
export function getCRMInteractions(clientId: string): CRMInteraction[] {
  const client = getCRMClients().find((c) => c.id === clientId);
  if (client?.interactions && client.interactions.length > 0) {
    return client.interactions;
  }
  try {
    const raw = localStorage.getItem(`${CRM_LOGS_PREFIX}${clientId}`);
    return raw ? (JSON.parse(raw) as CRMInteraction[]) : [];
  } catch {
    return [];
  }
}

/** Add an interaction for a client. */
export function addCRMInteraction(
  clientId: string,
  entry: Omit<CRMInteraction, 'id'>,
): CRMInteraction {
  const id = `int-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const interaction: CRMInteraction = { ...entry, id, clientId };

  const clients = getCRMClients();
  const client = clients.find((c) => c.id === clientId);
  if (client) {
    const nextInteractions = [interaction, ...(client.interactions || [])];
    saveCRMClient({ ...client, interactions: nextInteractions });
  }

  try {
    const existing = getCRMInteractions(clientId);
    const updated = [interaction, ...existing.filter((i) => i.id !== id)];
    localStorage.setItem(`${CRM_LOGS_PREFIX}${clientId}`, JSON.stringify(updated));
  } catch {
    // ignore
  }

  return interaction;
}

/** Toggle task completion in an interaction. */
export function toggleCRMActionCompleted(clientId: string, interactionId: string): void {
  const clients = getCRMClients();
  const client = clients.find((c) => c.id === clientId);
  if (client && client.interactions) {
    const nextInteractions = client.interactions.map((item) =>
      item.id === interactionId ? { ...item, actionCompleted: !item.actionCompleted } : item,
    );
    saveCRMClient({ ...client, interactions: nextInteractions });
  }
}
