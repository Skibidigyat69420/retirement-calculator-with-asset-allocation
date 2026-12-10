/**
 * Thin typed client for the wealth-practitioner backend (server/).
 *
 * Same-origin by default: in dev, vite proxies /api/v1 → http://localhost:4000
 * (see vite.config.ts). Set VITE_API_BASE_URL to point at a remote backend.
 *
 * Auth state (bearer token + organization context) lives in module-level
 * variables set by the AuthContext on login/logout; every request carries
 * `authorization` and `x-organization-id` headers.
 */

import type { AssetCategory } from '../types';

const BASE: string =
  (typeof import.meta !== 'undefined' && (import.meta.env?.VITE_API_BASE_URL as string | undefined)) ||
  '/api/v1';

let authToken: string | null = typeof window !== 'undefined' ? localStorage.getItem('stw.token') : null;
let organizationId: string | null = typeof window !== 'undefined' ? localStorage.getItem('stw.orgId') : null;

/**
 * Called whenever the backend answers 401. Registered by AuthContext so the
 * session is cleared in React state — never hard-redirect: a full-page
 * redirect on 401 reloads the SPA, re-fires the failing request, and loops.
 */
let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export function setAuthContext(token: string | null, orgId: string | null): void {
  authToken = token;
  organizationId = orgId;
}

export class ApiRequestError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = 'ApiRequestError';
    this.code = code;
    this.status = status;
  }
}

export interface ClientDraft {
  id: string;
  clientId: string | null;
  name: string;
  status: 'active' | 'archived';
  isSample: boolean;
  data: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  token?: string;
  sessionRequest?: boolean;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  if (authToken) headers['authorization'] = `Bearer ${authToken}`;
  if (options.token) headers['authorization'] = `Bearer ${options.token}`;
  if (organizationId) headers['x-organization-id'] = organizationId;

  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiRequestError(
      'BACKEND_UNREACHABLE',
      'Could not reach the practitioner backend. Is the API server running?',
      0,
    );
  }

  if (!res.ok) {
    if (res.status === 401 && !options.sessionRequest) {
      // Session expired or rejected: clear it through AuthContext and let the
      // router render the sign-in screen. No location.href — that reloads the
      // app, re-triggers the request, gets 401 again, and loops forever.
      unauthorizedHandler?.();
    }

    let code = 'UNKNOWN';
    let message = `Request failed with status ${res.status}.`;
    try {
      const envelope = await res.json();
      if (envelope?.error?.code) code = envelope.error.code;
      if (envelope?.error?.message) message = envelope.error.message;
    } catch {
      // non-JSON error body — keep the status-based message
    }
    throw new ApiRequestError(code, message, res.status);
  }

  return (await res.json()) as T;
}

// ---------------------------------------------------------------- shapes

export interface Membership {
  organizationId: string;
  organizationName: string;
  role: string;
}

export interface SessionUser {
  id: string;
  email: string;
  fullName: string | null;
}

export interface DevLoginResponse {
  token: string;
  tokenType: string;
  expiresIn: number;
  user: SessionUser;
  memberships: Membership[];
}

export interface ClientSummary {
  id: string;
  name: string;
  status: string;
  householdId: string;
  assignedPractitioners: { userId: string; fullName: string | null; assignmentRole: string }[];
  financialSummary: {
    netWorth: number;
    investableAssets: number;
    totalAssets: number;
    totalLiabilities: number;
    /** Optional per-category asset split when the backend includes it. */
    byCategory?: Partial<Record<AssetCategory, number>>;
    assetCount?: number;
  };
}

export interface ClientRecord extends ClientSummary {
  firstName: string;
  lastName: string;
  preferredName: string | null;
  email: string | null;
  phone: string | null;
  dateOfBirth: string | null;
  maritalStatus: string | null;
  notes: string | null;
}

export interface FinancialProfileResponse {
  assets: Record<string, unknown>[];
  liabilities: Record<string, unknown>[];
  cashflows: Record<string, unknown>[];
  goals: Record<string, unknown>[];
  netWorth: number;
  totals: Record<string, number>;
}

export interface PlanRecord extends PlanSummary {
  currentVersionId: string | null;
  currentVersion: {
    id: string;
    versionNumber: number;
    inputSnapshot: Record<string, unknown>;
    assumptionsSnapshot: Record<string, unknown>;
  } | null;
}

export interface PlanSummary {
  id: string;
  clientId: string;
  name: string;
  status: string;
}

export interface CalculationResult {
  requiredCorpus?: number;
  projectedCorpus?: number;
  fundingRatio?: number;
  probabilityOfSuccess?: number;
  [key: string]: unknown;
}

export interface CalculateResponse {
  result: CalculationResult;
  baseScenarioRecalculated: boolean;
}

export interface FxRatesResponse {
  base: 'INR';
  rates: Record<string, number>;
  currencies: string[];
  asOf: string;
  fetchedAt: string;
  source: 'frankfurter' | 'frankfurter-cache' | 'bundled-fallback';
  stale: boolean;
}

export type ReportStatus = 'draft' | 'review' | 'approved' | 'archived';
export type ReportKind = 'plan-report' | 'dossier';
export interface ReportRecord {
  id: string;
  clientId: string;
  kind: ReportKind;
  name: string;
  clientName: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  status: ReportStatus;
}

export type RiskAssessmentStatus = 'invited' | 'completed' | 'revoked' | 'expired';

/** A standalone client-completed risk questionnaire, retained outside plan versions. */
export interface RiskAssessmentRecord {
  id: string;
  recipientName: string | null;
  status: RiskAssessmentStatus;
  answers: Record<string, number>;
  answerDetails: Record<string, { owner: 'advisor' | 'client' | 'joint'; note?: string; uncertain?: boolean }>;
  riskScore: number | null;
  riskVerdict: string | null;
  expiresAt: string;
  sentAt: string | null;
  openedAt: string | null;
  reminderSentAt: string | null;
  revokedAt: string | null;
  workflowStatus: RiskWorkflowStatus | null;
  clientConfirmedAt: string | null;
  /** The adviser-reviewed answers the client is asked to confirm (null until reviewed). */
  reviewedAnswers?: Record<string, number> | null;
  reviewedRiskScore?: number | null;
  reviewedRiskVerdict?: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdviserRiskAssessmentRecord extends RiskAssessmentRecord {
  clientId: string;
  clientName: string;
}

export interface ClientRiskProfileRecord {
  id: string;
  status: 'in_progress' | 'completed';
  source: 'advisor' | 'client' | 'imported';
  workflowStatus: RiskWorkflowStatus;
  answers: Record<string, number>;
  answerDetails: Record<string, { owner: 'advisor' | 'client' | 'joint'; note?: string; uncertain?: boolean }>;
  riskScore: number | null;
  riskVerdict: string | null;
  completedAt: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  appliedAt: string | null;
  clientConfirmedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdviserRiskProfileRecord extends ClientRiskProfileRecord {
  clientId: string;
  clientName: string;
}

export type RiskWorkflowStatus = 'draft' | 'sent' | 'client_in_progress' | 'submitted' | 'reviewed' | 'applied';
export interface ClientRiskProfileVersion extends ClientRiskProfileRecord { profileId: string; }

// ------------------------------------------------------------- endpoints

export function devLogin(email: string): Promise<DevLoginResponse> {
  return request<DevLoginResponse>('/auth/dev-login', { method: 'POST', body: { email } });
}

export function getAuthSession(token: string): Promise<Pick<DevLoginResponse, 'user' | 'memberships'>> {
  return request('/auth/session', { token, sessionRequest: true });
}

/** Public INR normalization rates. Each value is INR per one unit of currency. */
export function fetchInrFxRates(): Promise<FxRatesResponse> {
  return request<FxRatesResponse>('/fx/rates');
}

// The directory is read repeatedly while an adviser moves between a household
// and its plan. Keep the compact list in memory so returning to Households is
// instant, then refresh it quietly in the background.
const clientDirectoryCache = new Map<string, { data: ClientSummary[]; fetchedAt: number }>();
const clientDirectoryRequests = new Map<string, Promise<{ data: ClientSummary[] }>>();
const CLIENT_DIRECTORY_PREFETCH_TTL_MS = 30_000;

function clientDirectoryKey(): string {
  return organizationId ?? 'anonymous';
}

export function peekClientDirectory(): ClientSummary[] | null {
  return clientDirectoryCache.get(clientDirectoryKey())?.data ?? null;
}

export function listClients(options: { force?: boolean } = {}): Promise<{ data: ClientSummary[] }> {
  const key = clientDirectoryKey();
  const cached = clientDirectoryCache.get(key);
  const pending = clientDirectoryRequests.get(key);
  if (pending) return pending;
  if (cached && !options.force) return Promise.resolve({ data: cached.data });

  const next = request<{ data: ClientSummary[] }>('/clients')
    .then((response) => {
      clientDirectoryCache.set(key, { data: response.data, fetchedAt: Date.now() });
      return response;
    })
    .finally(() => clientDirectoryRequests.delete(key));
  clientDirectoryRequests.set(key, next);
  return next;
}

export function prefetchClientDirectory(): void {
  const cached = clientDirectoryCache.get(clientDirectoryKey());
  if (cached && Date.now() - cached.fetchedAt < CLIENT_DIRECTORY_PREFETCH_TTL_MS) return;
  void listClients({ force: true }).catch(() => undefined);
}

export function listClientDrafts(): Promise<{ data: ClientDraft[] }> {
  return request<{ data: ClientDraft[] }>('/client-drafts');
}

export function archiveClientDraft(id: string): Promise<ClientDraft> {
  return request<ClientDraft>(`/client-drafts/${id}`, { method: 'PATCH', body: { status: 'archived' } });
}

export function createClient(body: { firstName: string; lastName: string; preferredName?: string; email?: string; phone?: string }): Promise<ClientRecord> {
  return request<ClientRecord>('/clients', { method: 'POST', body });
}


export function getClient(clientId: string): Promise<ClientRecord> {
  return request<ClientRecord>(`/clients/${clientId}`);
}

export function getClientProfile(clientId: string): Promise<FinancialProfileResponse> {
  return request<FinancialProfileResponse>(`/clients/${clientId}/profile`);
}

export function patchClient(clientId: string, body: Record<string, unknown>): Promise<ClientRecord> {
  return request<ClientRecord>(`/clients/${clientId}`, { method: 'PATCH', body });
}

export function getPlan(planId: string): Promise<PlanRecord> {
  return request<PlanRecord>(`/plans/${planId}`);
}

export function patchPlan(planId: string, body: Record<string, unknown>): Promise<PlanRecord> {
  return request<PlanRecord>(`/plans/${planId}`, { method: 'PATCH', body });
}

export function deletePlan(planId: string): Promise<PlanRecord> {
  return request<PlanRecord>(`/plans/${planId}`, { method: 'DELETE' });
}

export function createPlan(clientId: string, body: Record<string, unknown>): Promise<PlanRecord> {
  return request<PlanRecord>(`/clients/${clientId}/plans`, { method: 'POST', body });
}


export function createPlanVersion(planId: string, inputSnapshot: Record<string, unknown>, assumptionsSnapshot: Record<string, unknown> = {}): Promise<unknown> {
  return request(`/plans/${planId}/versions`, { method: 'POST', body: { inputSnapshot, assumptionsSnapshot, changeSummary: 'Workspace inputs updated' } });
}

export type FinancialResource = 'assets' | 'liabilities' | 'cashflows' | 'goals';

export function createFinancialResource(clientId: string, resource: FinancialResource, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  return request<Record<string, unknown>>(`/clients/${clientId}/${resource}`, { method: 'POST', body });
}

export function patchFinancialResource(clientId: string, resource: FinancialResource, id: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  return request<Record<string, unknown>>(`/clients/${clientId}/${resource}/${id}`, { method: 'PATCH', body });
}

export function archiveFinancialResource(clientId: string, resource: FinancialResource, id: string): Promise<Record<string, unknown>> {
  return request<Record<string, unknown>>(`/clients/${clientId}/${resource}/${id}/archive`, { method: 'POST' });
}

export function listPlans(clientId: string): Promise<{ data: PlanSummary[] }> {
  return request<{ data: PlanSummary[] }>(`/clients/${clientId}/plans`);
}

export function listRiskAssessments(clientId: string): Promise<{ data: RiskAssessmentRecord[] }> {
  return request<{ data: RiskAssessmentRecord[] }>(`/clients/${clientId}/risk-assessments`);
}

export function listPracticeRiskAssessments(): Promise<{ data: AdviserRiskAssessmentRecord[] }> {
  return request<{ data: AdviserRiskAssessmentRecord[] }>('/risk-assessments');
}

/** Everything needed to open a household, from one request. */
export interface ClientWorkspace {
  client: ClientRecord;
  profile: FinancialProfileResponse;
  plan: PlanRecord | null;
  riskProfile: ClientRiskProfileRecord | { data: null };
}

export function getClientWorkspace(clientId: string): Promise<ClientWorkspace> {
  return request<ClientWorkspace>(`/clients/${clientId}/workspace`);
}

// Households read recently, so switching to one opens it at once while a
// fresh copy loads behind it. Hovering a household in the switcher warms it.
const WORKSPACE_PREFETCH_TTL_MS = 60_000;
const workspaceCache = new Map<string, { data: ClientWorkspace; fetchedAt: number }>();
const workspaceRequests = new Map<string, Promise<ClientWorkspace>>();

export function loadClientWorkspace(clientId: string): Promise<ClientWorkspace> {
  const pending = workspaceRequests.get(clientId);
  if (pending) return pending;
  const next = getClientWorkspace(clientId)
    .then((data) => {
      workspaceCache.set(clientId, { data, fetchedAt: Date.now() });
      return data;
    })
    .finally(() => workspaceRequests.delete(clientId));
  workspaceRequests.set(clientId, next);
  return next;
}

export function peekClientWorkspace(clientId: string): ClientWorkspace | null {
  return workspaceCache.get(clientId)?.data ?? null;
}

export function prefetchClientWorkspace(clientId: string): void {
  const cached = workspaceCache.get(clientId);
  if (workspaceRequests.has(clientId) || (cached && Date.now() - cached.fetchedAt < WORKSPACE_PREFETCH_TTL_MS)) return;
  void loadClientWorkspace(clientId).catch(() => undefined);
}

export function forgetClientWorkspace(clientId?: string): void {
  if (clientId) workspaceCache.delete(clientId);
  else workspaceCache.clear();
}

export function getClientRiskProfile(clientId: string): Promise<ClientRiskProfileRecord | { data: null }> {
  return request<ClientRiskProfileRecord | { data: null }>(`/clients/${clientId}/risk-profile`);
}

/**
 * `expectedVersion` is the profile version the editor loaded (0 if none
 * existed); the server answers 409 RISK_PROFILE_CHANGED when it is stale.
 */
export function saveClientRiskProfile(clientId: string, answers: Record<string, number>, answerDetails?: ClientRiskProfileRecord['answerDetails'], expectedVersion?: number): Promise<ClientRiskProfileRecord> {
  return request<ClientRiskProfileRecord>(`/clients/${clientId}/risk-profile`, { method: 'PUT', body: { answers, answerDetails, expectedVersion } });
}

export function listClientRiskProfileHistory(clientId: string): Promise<{ data: ClientRiskProfileVersion[] }> { return request(`/clients/${clientId}/risk-profile/history`); }
export function updateClientRiskProfileWorkflow(clientId: string, action: 'reviewed' | 'applied'): Promise<ClientRiskProfileRecord> { return request(`/clients/${clientId}/risk-profile/${action}`, { method: 'POST' }); }

export function exportClientRiskProfile(clientId: string): Promise<{ exportCode: string; expiresAt: string; profile: ClientRiskProfileRecord }> {
  return request<{ exportCode: string; expiresAt: string; profile: ClientRiskProfileRecord }>(`/clients/${clientId}/risk-profile/export`, { method: 'POST' });
}

export function importClientRiskProfile(clientId: string, exportCode: string): Promise<ClientRiskProfileRecord> {
  return request<ClientRiskProfileRecord>(`/clients/${clientId}/risk-profile/import`, { method: 'POST', body: { exportCode } });
}

export function listPracticeRiskProfiles(): Promise<{ data: AdviserRiskProfileRecord[] }> {
  return request<{ data: AdviserRiskProfileRecord[] }>('/risk-profiles');
}

export function createRiskAssessment(
  clientId: string,
  body: { recipientName?: string; expiresInDays?: number; initialAnswers?: Record<string, number> } = {},
): Promise<{ assessment: RiskAssessmentRecord; accessToken: string }> {
  return request<{ assessment: RiskAssessmentRecord; accessToken: string }>(
    `/clients/${clientId}/risk-assessments`,
    { method: 'POST', body },
  );
}

export function updateRiskAssessmentLifecycle(clientId: string, assessmentId: string, action: 'shared' | 'reminded' | 'revoked'): Promise<RiskAssessmentRecord> {
  return request(`/clients/${clientId}/risk-assessments/${assessmentId}/${action}`, { method: 'POST' });
}

export function getPublicRiskAssessment(token: string): Promise<RiskAssessmentRecord> {
  return request<RiskAssessmentRecord>(`/public/risk-assessments/${encodeURIComponent(token)}`);
}

export function submitPublicRiskAssessment(
  token: string,
  answers: Record<string, number>,
  answerDetails?: RiskAssessmentRecord['answerDetails'],
): Promise<RiskAssessmentRecord> {
  return request<RiskAssessmentRecord>(`/public/risk-assessments/${encodeURIComponent(token)}/submit`, {
    method: 'POST',
    body: { answers, answerDetails },
  });
}

export function savePublicRiskAssessmentDraft(
  token: string,
  answers: Record<string, number>,
  answerDetails?: RiskAssessmentRecord['answerDetails'],
): Promise<RiskAssessmentRecord> {
  return request<RiskAssessmentRecord>(`/public/risk-assessments/${encodeURIComponent(token)}/draft`, {
    method: 'PATCH',
    body: { answers, answerDetails },
  });
}

export function confirmPublicRiskAssessment(token: string): Promise<RiskAssessmentRecord> {
  return request(`/public/risk-assessments/${encodeURIComponent(token)}/confirm`, { method: 'POST' });
}

export function calculatePlan(planId: string): Promise<CalculateResponse> {
  return request<CalculateResponse>(`/plans/${planId}/calculate`, { method: 'POST', body: {} });
}

export function listReports(clientId?: string): Promise<{ data: ReportRecord[] }> {
  const query = clientId ? `?clientId=${encodeURIComponent(clientId)}` : '';
  return request<{ data: ReportRecord[] }>(`/reports${query}`);
}

export function createReport(clientId: string, body: { kind: ReportKind; name?: string }): Promise<ReportRecord> {
  return request<ReportRecord>(`/clients/${clientId}/reports`, { method: 'POST', body });
}

export function updateReport(reportId: string, body: { status: ReportStatus }): Promise<ReportRecord> {
  return request<ReportRecord>(`/reports/${reportId}`, { method: 'PATCH', body });
}

export function archiveReport(reportId: string): Promise<ReportRecord> {
  return request<ReportRecord>(`/reports/${reportId}/archive`, { method: 'POST' });
}

export function getReportDownloadUrl(reportId: string): Promise<{ url: string; expiresAt: string }> {
  return request<{ url: string; expiresAt: string }>(`/reports/${reportId}/download-url`);
}

/** Authenticated JSON export — returns a Blob ready for download. */
export async function exportClientBundle(clientId: string, clientName: string): Promise<void> {
  const headers: Record<string, string> = {};
  if (authToken) headers['authorization'] = `Bearer ${authToken}`;
  if (organizationId) headers['x-organization-id'] = organizationId;

  const res = await fetch(`${BASE}/clients/${clientId}/export?format=json`, { headers });
  if (!res.ok) {
    throw new ApiRequestError('EXPORT_FAILED', `Export failed with status ${res.status}.`, res.status);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${clientName.replace(/\s+/g, '-').toLowerCase()}-export.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}

// Practice setup uses a verified identity before an organization exists.
export function createPracticeWorkspace(token: string, fullName: string, practiceName: string): Promise<{ organization: { id: string; name: string } }> {
  return request('/auth/onboarding/practice', { method: 'POST', body: { fullName, practiceName }, token, sessionRequest: true });
}
export function acceptPracticeInvitation(token: string, invitationToken: string, fullName: string): Promise<{ organization: { id: string; name: string } }> {
  return request('/auth/invitations/accept', { method: 'POST', body: { token: invitationToken, fullName }, token, sessionRequest: true });
}
export type InviteRole = 'practice_admin' | 'wealth_practitioner' | 'associate' | 'read_only';
export interface PracticeInvitation { id: string; email: string; role: InviteRole; status: string; expiresAt: string; }
export function listPracticeInvitations(): Promise<{ data: PracticeInvitation[] }> {
  return request('/organizations/current/invitations');
}
export function invitePracticeMember(email: string, role: InviteRole): Promise<PracticeInvitation & { token: string }> {
  return request('/organizations/current/invitations', { method: 'POST', body: { email, role } });
}
export function revokePracticeInvitation(id: string): Promise<unknown> {
  return request('/organizations/current/invitations/' + encodeURIComponent(id) + '/revoke', { method: 'POST' });
}
