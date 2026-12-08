import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardCopy, Download, ExternalLink, Link2, RefreshCw, Shield, Upload, UserRound } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Button } from '../../../components/ui/Button';
import { RiskAssessment } from '../../../components/risk/RiskAssessment';
import { useCalculator } from '../../../context/CalculatorContext';
import { useAuth } from '../../../context/AuthContext';
import {
  ApiRequestError,
  createRiskAssessment,
  exportClientRiskProfile,
  getClientRiskProfile,
  importClientRiskProfile,
  listClientRiskProfileHistory,
  listPracticeRiskProfiles,
  listRiskAssessments,
  saveClientRiskProfile,
  updateClientRiskProfileWorkflow,
  updateRiskAssessmentLifecycle,
  type ClientRiskProfileRecord,
  type ClientRiskProfileVersion,
  type RiskAssessmentRecord,
  type AdviserRiskProfileRecord,
  type RiskWorkflowStatus,
} from '../../../lib/api';
import { calculateRiskScore, getRiskProfile, isComplete, type RiskAnswers } from '../../../lib/riskQuestionnaire';
import { riskProfilerLink } from '../riskProfilerLink';
import { setActiveCRMClient } from '../../../lib/crm';

type AnswerDetails = ClientRiskProfileRecord['answerDetails'];

const serializeAnswers = (answers: RiskAnswers, details: AnswerDetails) => JSON.stringify({ answers, details });
const EMPTY_SERIALIZED = serializeAnswers({}, {});

const STATUS_HINT: Record<RiskWorkflowStatus, string> = {
  draft: 'Draft. Complete every answer, mark the profile reviewed, then apply it to update the plan.',
  sent: 'A client link is open. The client’s submission will replace these answers when it arrives.',
  client_in_progress: 'The client is answering. Their submission will replace these answers when it arrives.',
  submitted: 'The client has submitted. Check the answers below, then mark the profile reviewed.',
  reviewed: 'Reviewed. Apply it to update the plan; until then the plan keeps its current risk answers.',
  applied: 'Applied. The plan uses this risk profile.',
};

/** Adviser-only control surface for the separate, client-facing Risk Profiler. */
export function RiskProfilerDesk() {
  const [activeClientId, setActiveClientId] = useState<string | null>(() => localStorage.getItem('stw.activeClientId'));
  useEffect(() => {
    const syncClient = () => setActiveClientId(localStorage.getItem('stw.activeClientId'));
    window.addEventListener('stw:active-client-changed', syncClient);
    return () => window.removeEventListener('stw:active-client-changed', syncClient);
  }, []);
  // Keyed by household: switching client remounts the desk, so no link,
  // export code, answers or error from the previous household can linger.
  return <RiskProfilerDeskForClient key={activeClientId ?? 'none'} activeClientId={activeClientId} />;
}

function RiskProfilerDeskForClient({ activeClientId }: { activeClientId: string | null }) {
  const { user } = useAuth();
  const { inputs, refreshSharedRiskProfile, logDecision, showToast } = useCalculator();
  const [records, setRecords] = useState<AdviserRiskProfileRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [exportCode, setExportCode] = useState<string | null>(null);
  const [exportExpiresAt, setExportExpiresAt] = useState<string | null>(null);
  const [importCode, setImportCode] = useState('');
  const [transferring, setTransferring] = useState(false);
  const [assessmentMode, setAssessmentMode] = useState(false);
  const [activeAssessment, setActiveAssessment] = useState<RiskAssessmentRecord | null>(null);
  const [history, setHistory] = useState<ClientRiskProfileVersion[]>([]);
  // The desk edits the household's live shared profile, loaded from the
  // server, not the plan's copy. The plan only changes on "Apply to plan".
  const [profile, setProfile] = useState<ClientRiskProfileRecord | null>(null);
  const [answers, setAnswers] = useState<RiskAnswers>({});
  const [answerDetails, setAnswerDetails] = useState<AnswerDetails>({});
  const [savedSerialized, setSavedSerialized] = useState(EMPTY_SERIALIZED);
  const [profileLoading, setProfileLoading] = useState(Boolean(activeClientId));
  const [saving, setSaving] = useState(false);
  const loadSeqRef = useRef(0);

  const dirty = serializeAnswers(answers, answerDetails) !== savedSerialized;

  const refresh = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const response = await listPracticeRiskProfiles();
      setRecords(response.data);
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : 'Could not load the risk-profile register.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  const applyLoadedProfile = useCallback((record: ClientRiskProfileRecord | null) => {
    const nextAnswers = (record?.answers ?? {}) as RiskAnswers;
    const nextDetails = record?.answerDetails ?? {};
    setProfile(record);
    setAnswers(nextAnswers);
    setAnswerDetails(nextDetails);
    setSavedSerialized(serializeAnswers(nextAnswers, nextDetails));
  }, []);

  /** Loads the latest shared answers and the household's open client link. */
  const loadProfile = useCallback(async () => {
    if (!activeClientId) return;
    const seq = ++loadSeqRef.current;
    setProfileLoading(true);
    try {
      const [record, links] = await Promise.all([
        getClientRiskProfile(activeClientId),
        listRiskAssessments(activeClientId).catch(() => ({ data: [] as RiskAssessmentRecord[] })),
      ]);
      if (seq !== loadSeqRef.current) return;
      applyLoadedProfile('answers' in record ? record : null);
      setActiveAssessment(links.data.find((link) => link.status === 'invited') ?? null);
    } catch (cause) {
      if (seq === loadSeqRef.current) setError(cause instanceof ApiRequestError ? cause.message : 'Could not load this household’s risk profile.');
    } finally {
      if (seq === loadSeqRef.current) setProfileLoading(false);
    }
  }, [activeClientId, applyLoadedProfile]);

  /** Re-reads only the status/version, keeping any answers being edited. */
  const reloadProfileStatus = useCallback(async () => {
    if (!activeClientId) return;
    const record = await getClientRiskProfile(activeClientId);
    if ('answers' in record) setProfile(record);
  }, [activeClientId]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => { void loadProfile(); }, [loadProfile]);
  useEffect(() => {
    if (!activeClientId) return;
    void listClientRiskProfileHistory(activeClientId).then((response) => setHistory(response.data)).catch(() => setHistory([]));
  }, [activeClientId, profile?.version]);

  // A client may submit while this page is open. Pick that up when the
  // adviser comes back to the tab, unless they have unsaved edits.
  useEffect(() => {
    const onFocus = () => { if (!dirty && !saving) { void loadProfile(); void refresh(); } };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [dirty, saving, loadProfile, refresh]);

  // Save desk edits to the shared profile, guarded by the loaded version so a
  // newer client submission is never overwritten by stale answers.
  useEffect(() => {
    if (!activeClientId || profileLoading || saving || !dirty || Object.keys(answers).length === 0) return;
    const serialized = serializeAnswers(answers, answerDetails);
    const timer = window.setTimeout(() => {
      setSaving(true);
      void saveClientRiskProfile(activeClientId, answers, answerDetails, profile?.version ?? 0)
        .then((saved) => {
          setProfile(saved);
          setSavedSerialized(serialized);
          setError(null);
          void refreshSharedRiskProfile().catch(() => undefined);
          void refresh();
        })
        .catch(async (cause) => {
          if (cause instanceof ApiRequestError && cause.status === 409) {
            setError(cause.message);
            await loadProfile();
          } else {
            setError(cause instanceof ApiRequestError ? cause.message : 'Could not save the risk profile. Your changes are still on this page.');
          }
        })
        .finally(() => setSaving(false));
    }, 650);
    return () => window.clearTimeout(timer);
  }, [activeClientId, answers, answerDetails, dirty, loadProfile, profile?.version, profileLoading, refresh, refreshSharedRiskProfile, saving]);

  const createLink = async () => {
    if (!activeClientId || creating || dirty || saving) return;
    setCreating(true);
    setError(null);
    try {
      // The server reads the selected household's current shared profile
      // (this page has no unsaved edits when a link is created). Passing
      // page-local answers could prefill this link from a household
      // selected immediately before the current one.
      const { accessToken, assessment } = await createRiskAssessment(activeClientId);
      const url = riskProfilerLink(accessToken);
      setActiveAssessment(assessment);
      setShareUrl(url);
      try {
        await navigator.clipboard.writeText(url);
        showToast('Risk-profiler link copied.', 'success');
      } catch {
        showToast('Risk-profiler link is ready to copy below.', 'info');
      }
      await reloadProfileStatus();
      void refreshSharedRiskProfile().catch(() => undefined);
      await refresh();
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : 'Could not create the risk-profiler link.');
    } finally {
      setCreating(false);
    }
  };

  const copyClientLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast('Client link copied. Send it by WhatsApp, SMS, or any channel you use.', 'success');
    } catch {
      showToast('Select and copy the link below.', 'info');
    }
  };

  const runWorkflowAction = async (action: 'reviewed' | 'applied') => {
    if (!activeClientId || transferring || dirty || saving) return;
    setTransferring(true);
    setError(null);
    try {
      const next = await updateClientRiskProfileWorkflow(activeClientId, action);
      setProfile(next);
      await refreshSharedRiskProfile();
      await refresh();
      showToast(action === 'reviewed' ? 'Risk profile marked as adviser-reviewed.' : 'Reviewed profile applied to the plan.', 'success');
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : 'Could not update the review status.');
      await reloadProfileStatus().catch(() => undefined);
    } finally {
      setTransferring(false);
    }
  };

  const updateLifecycle = async (action: 'shared' | 'reminded' | 'revoked') => {
    if (!activeClientId || !activeAssessment || transferring) return;
    setTransferring(true);
    setError(null);
    try {
      const next = await updateRiskAssessmentLifecycle(activeClientId, activeAssessment.id, action);
      setActiveAssessment(action === 'revoked' ? null : next);
      if (action === 'revoked') setShareUrl(null);
      await reloadProfileStatus();
      void refreshSharedRiskProfile().catch(() => undefined);
      void refresh();
      showToast(action === 'shared' ? 'Link marked as shared.' : action === 'reminded' ? 'Reminder recorded; copy the same link to send it.' : 'Client link revoked.', 'success');
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : 'Could not update the client link.');
    } finally {
      setTransferring(false);
    }
  };

  const exportProfile = async () => {
    if (!activeClientId || transferring) return;
    setTransferring(true);
    setError(null);
    try {
      const result = await exportClientRiskProfile(activeClientId);
      setExportCode(result.exportCode);
      setExportExpiresAt(result.expiresAt);
      try {
        await navigator.clipboard.writeText(result.exportCode);
        showToast('Portable risk-profile export copied.', 'success');
      } catch {
        showToast('Portable export is ready to copy below.', 'info');
      }
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : 'Could not export the risk profile.');
    } finally {
      setTransferring(false);
    }
  };

  const importProfile = async () => {
    if (!activeClientId || !importCode.trim() || transferring) return;
    setTransferring(true);
    setError(null);
    try {
      const imported = await importClientRiskProfile(activeClientId, importCode);
      applyLoadedProfile(imported);
      void refreshSharedRiskProfile().catch(() => undefined);
      setImportCode('');
      await refresh();
      showToast('Risk profile imported as a draft. Review it, then apply it to update the plan.', 'success');
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : 'Could not import that risk profile.');
    } finally {
      setTransferring(false);
    }
  };

  const activeClientName = inputs.client.name.trim() || 'the selected household';
  const workflowStatus: RiskWorkflowStatus = profile?.workflowStatus ?? 'draft';
  const summary = useMemo(() => ({
    completed: records.filter((record) => record.status === 'completed' && isComplete(record.answers)).length,
    awaiting: records.filter((record) => record.status === 'in_progress').length,
  }), [records]);
  const linkOpen = workflowStatus === 'sent' || workflowStatus === 'client_in_progress';
  const canReview = Boolean(profile) && profile?.status === 'completed' && !linkOpen && workflowStatus !== 'reviewed' && workflowStatus !== 'applied';
  const canApply = Boolean(profile) && workflowStatus === 'reviewed';
  const reviewHint = canReview ? undefined : linkOpen ? 'Available after the client submits, or once the open link is revoked.' : workflowStatus === 'reviewed' || workflowStatus === 'applied' ? 'Already reviewed.' : 'Answer every question first.';
  const saveState = saving ? 'Saving…' : dirty ? 'Unsaved changes' : profile ? 'Saved' : null;

  return (
    <div className="risk-profiler-desk space-y-8 pb-8">
      <PageHeader
        eyebrow="Separate client tool"
        title="Risk profiler"
        description="Send the risk questionnaire to a client and review their answers here. Clients see only the questions and their result."
        actions={<Button variant="outline" size="sm" onClick={() => { void refresh(); if (!dirty) void loadProfile(); }} disabled={loading}><RefreshCw size={14} className={`mr-1 ${loading ? 'animate-spin' : ''}`} />Refresh</Button>}
      />

      <section className="risk-profiler-desk__metrics grid gap-4 border-y border-border py-5 sm:grid-cols-3">
        <Metric label="Recorded profiles" value={String(summary.completed)} />
        <Metric label="Awaiting client" value={String(summary.awaiting)} />
        <Metric label="Selected household" value={activeClientId ? activeClientName : 'Choose a household'} />
      </section>

      {error && <p role="alert" className="rounded-md border border-negative/30 bg-negative/5 px-4 py-3 text-sm text-negative">{error}</p>}

      {activeClientId && (
        <section className="risk-profiler-desk__status rounded-xl border border-border bg-raised p-5 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="eyebrow mb-2">Collaboration status</div>
              <h2 className="text-lg font-semibold text-ink">{activeClientName}</h2>
              <p className="mt-1 text-sm text-muted">{profileLoading ? 'Loading the latest risk profile…' : STATUS_HINT[workflowStatus]}</p>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => void runWorkflowAction('reviewed')} disabled={!canReview || dirty || saving || transferring} title={reviewHint}>Mark reviewed</Button>
              <Button size="sm" onClick={() => void runWorkflowAction('applied')} disabled={!canApply || dirty || saving || transferring} title={canApply ? undefined : 'Review this risk profile first.'}>Apply to plan</Button>
            </div>
          </div>
          <WorkflowTimeline status={workflowStatus} profile={profile} assessment={activeAssessment} />
        </section>
      )}

      <section className="risk-profiler-desk__assessment rounded-xl border border-border bg-raised p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-ink"><Shield size={17} className="text-accent" /> Adviser assessment</div>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">Use the same assessment with the client in the room, or check a client’s submission. Changes save to the shared household profile; the plan changes only when you apply the reviewed profile.</p>
          </div>
          {activeClientId && (
            <div className="flex items-center gap-3">
              {assessmentMode && saveState && <span className="text-xs text-muted" aria-live="polite">{saveState}</span>}
              <Button variant="outline" onClick={() => setAssessmentMode((value) => !value)} disabled={profileLoading}>
                {assessmentMode ? 'Close assessment' : workflowStatus === 'submitted' ? 'Review client answers' : isComplete(answers) ? 'Review or edit' : 'Fill with client'}
              </Button>
            </div>
          )}
        </div>
        {!activeClientId && <p className="mt-4 text-sm text-muted">Select a household first to start its shared risk assessment.</p>}
        {assessmentMode && activeClientId && (
          <div className="mt-6 border-t border-border pt-6">
            <RiskAssessment
              riskAnswers={answers}
              setRiskAnswers={setAnswers}
              answerDetails={answerDetails}
              setAnswerDetails={setAnswerDetails}
              onLogDecision={logDecision}
              onViewReport={() => { setAssessmentMode(false); showToast(dirty || saving ? 'Saving the shared risk profile…' : 'Shared risk profile saved.', 'success'); }}
            />
          </div>
        )}
      </section>

      <section className="risk-profiler-desk__link rounded-xl border border-border bg-raised p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-ink"><Link2 size={17} className="text-accent" /> Client questionnaire link</div>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">Create a private link for {activeClientId ? activeClientName : 'a household selected in All households'}. The selected household’s existing answers are prefilled and client progress saves to this link. A replacement revokes an unfinished earlier link, so there is always one current questionnaire. The completed submission comes back here for your review; it updates the plan only after you apply it.</p>
          </div>
          <Button onClick={() => void createLink()} disabled={!activeClientId || creating || profileLoading || dirty || saving}><Link2 size={14} className="mr-1" />{creating ? 'Creating…' : activeAssessment?.status === 'invited' ? 'Create replacement link' : 'Create link'}</Button>
        </div>
        {shareUrl && <div className="mt-5 rounded-md border border-accent/30 bg-accent-soft p-3"><div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-ink"><span className="inline-flex items-center gap-2"><ClipboardCopy size={14} /> Private link for {activeClientName} — copy this now</span><span className="text-muted">Works by WhatsApp, SMS, or email</span></div><input readOnly value={shareUrl} onFocus={(event) => event.currentTarget.select()} className="mt-2 w-full rounded border border-border bg-surface px-3 py-2 font-mono text-xs text-ink" aria-label="Client risk-profiler link" /><div className="mt-3 flex flex-wrap gap-2"><Button size="sm" onClick={() => void copyClientLink()}><ClipboardCopy size={14} className="mr-1" />Copy link</Button><a href={shareUrl} target="_blank" rel="noreferrer" className="inline-flex items-center rounded-md border border-border bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-sunken"><ExternalLink size={14} className="mr-1" />Preview client view</a></div><p className="mt-3 text-xs text-muted">For security, this private URL is shown only when it is created. Copy it before leaving this page; if it is lost, create a replacement link.</p></div>}
        {activeAssessment && activeAssessment.status === 'invited' && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {!shareUrl && <span className="text-xs text-muted">A link created on {new Date(activeAssessment.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })} is open.</span>}
            <Button variant="outline" size="sm" onClick={() => void updateLifecycle('shared')} disabled={transferring}>{activeAssessment.sentAt ? 'Shared' : 'Mark as shared'}</Button>
            <Button variant="outline" size="sm" onClick={() => void updateLifecycle('reminded')} disabled={transferring}>Record reminder</Button>
            <Button variant="ghost" size="sm" onClick={() => void updateLifecycle('revoked')} disabled={transferring}>Revoke link</Button>
          </div>
        )}
      </section>

      <section className="risk-profiler-desk__transfer rounded-xl border border-border bg-raised p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-ink"><Download size={17} className="text-accent" /> Portable import / export</div>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">Use this only when the profile needs to move between separate adviser workspaces. Export creates a signed, risk-only code with no client name or contact details; select the receiving household, then paste the code to import it as a draft for review.</p>
          </div>
          <Button variant="outline" onClick={() => void exportProfile()} disabled={!activeClientId || transferring || Object.keys(answers).length === 0}><Download size={14} className="mr-1" />{transferring ? 'Working…' : 'Export current profile'}</Button>
        </div>
        {exportCode && <div className="mt-5 rounded-md border border-accent/30 bg-accent-soft p-3"><div className="flex items-center gap-2 text-xs font-semibold text-ink"><ClipboardCopy size={14} /> Signed transfer code {exportExpiresAt ? `· valid until ${new Date(exportExpiresAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}` : ''}</div><textarea readOnly value={exportCode} onFocus={(event) => event.currentTarget.select()} className="mt-2 min-h-20 w-full rounded border border-border bg-surface px-3 py-2 font-mono text-xs text-ink" aria-label="Portable risk-profile export code" /></div>}
        <div className="mt-5 border-t border-border pt-5">
          <label htmlFor="risk-profile-import" className="flex items-center gap-2 text-sm font-semibold text-ink"><Upload size={15} className="text-accent" /> Import into {activeClientId ? activeClientName : 'the selected household'}</label>
          <textarea id="risk-profile-import" value={importCode} onChange={(event) => setImportCode(event.target.value)} placeholder="Paste a signed risk-profile transfer code" className="mt-2 min-h-24 w-full rounded border border-border bg-surface px-3 py-2 font-mono text-xs text-ink placeholder:text-faint" disabled={!activeClientId || transferring} />
          <div className="mt-3 flex justify-end"><Button onClick={() => void importProfile()} disabled={!activeClientId || !importCode.trim() || transferring}><Upload size={14} className="mr-1" />{transferring ? 'Importing…' : 'Import as draft'}</Button></div>
        </div>
      </section>

      <section>
        <div className="mb-4 flex items-end justify-between gap-4">
          <div><div className="eyebrow mb-2">Adviser register</div><h2 className="text-xl font-semibold tracking-tight text-ink">Client mapping & risk verdicts</h2></div>
          <span className="text-xs text-muted">{records.length} record{records.length === 1 ? '' : 's'}</span>
        </div>
        {loading && records.length === 0 && <p className="rounded-lg border border-border p-5 text-sm text-muted">Loading risk profiles…</p>}
        {!loading && !error && records.length === 0 && <p className="rounded-lg border border-dashed border-border p-5 text-sm text-muted">No profiles have been sent yet. Select a household, then create its first link.</p>}
        {records.length > 0 && <div className="overflow-hidden rounded-lg border border-border bg-raised"><div className="hidden grid-cols-[1.2fr_1fr_0.75fr_auto] gap-4 border-b border-border bg-sunken/40 px-5 py-3 text-[11px] font-semibold text-muted md:grid"><span>Client</span><span>Risk verdict</span><span>Source / status</span><span /></div>{records.map((record) => <RiskProfileRow key={record.id} record={record} activeClientId={activeClientId} onSelectClient={() => setActiveCRMClient(record.clientId)} />)}</div>}
      </section>

      {activeClientId && <section className="rounded-xl border border-border bg-raised p-5 sm:p-6"><div className="eyebrow mb-2">Version history</div><h2 className="text-lg font-semibold text-ink">Risk-profile record</h2><div className="mt-4 space-y-2">{history.length === 0 ? <p className="text-sm text-muted">No recorded profile versions yet.</p> : history.slice(0, 8).map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2 text-sm"><span className="font-medium text-ink">v{item.version} · {item.workflowStatus.replaceAll('_', ' ')}</span><span className="text-muted">{item.riskVerdict ?? 'In progress'} · {new Date(item.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span></div>)}</div></section>}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div><div className="text-[11px] font-semibold text-muted">{label}</div><div className="mt-1 truncate text-sm font-semibold text-ink">{value}</div></div>;
}

function WorkflowTimeline({ status, profile, assessment }: { status: string; profile: ClientRiskProfileRecord | null; assessment: RiskAssessmentRecord | null }) {
  const steps = [
    ['draft', 'Drafted by adviser'], ['sent', 'Shared with client'], ['client_in_progress', 'Client in progress'], ['submitted', 'Client submitted'], ['reviewed', 'Adviser reviewed'], ['applied', 'Applied to plan'],
  ] as const;
  const current = Math.max(0, steps.findIndex(([id]) => id === status));
  // Annotations only describe steps reached in the current cycle; earlier
  // timestamps remain in the version history.
  return <ol className="risk-profiler-desk__timeline mt-5 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">{steps.map(([id, label], index) => { const reached = index <= current; return <li key={id} className={`rounded-md border px-3 py-2 text-xs ${reached ? 'border-accent/30 bg-accent-soft text-ink' : 'border-border bg-surface text-faint'}`}><span className="block font-semibold">{index + 1}. {label}</span>{reached && id === 'sent' && assessment?.sentAt && <span>Recorded</span>}{reached && id === 'client_in_progress' && assessment?.openedAt && <span>Opened</span>}{reached && id === 'submitted' && profile?.submittedAt && <span>Received</span>}{reached && id === 'reviewed' && profile?.reviewedAt && <span>Signed off</span>}{reached && id === 'applied' && profile?.appliedAt && <span>Current plan</span>}</li>; })}</ol>;
}

function RiskProfileRow({ record, activeClientId, onSelectClient }: { record: AdviserRiskProfileRecord; activeClientId: string | null; onSelectClient: () => void }) {
  const completed = record.status === 'completed' && isComplete(record.answers);
  const score = completed ? (record.riskScore ?? calculateRiskScore(record.answers)) : null;
  const profile = score === null ? null : getRiskProfile(score);
  const verdict = record.riskVerdict ?? profile?.label ?? null;
  const date = new Date(completed ? record.completedAt || record.updatedAt : record.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  return <div className="grid gap-3 border-b border-border px-5 py-4 last:border-b-0 md:grid-cols-[1.2fr_1fr_0.75fr_auto] md:items-center md:gap-4"><div className="flex min-w-0 items-center gap-3"><span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-accent"><UserRound size={15} /></span><div className="min-w-0"><div className="truncate text-sm font-semibold text-ink">{record.clientName}</div><div className="text-xs text-muted">Updated {date}</div></div></div><div>{verdict ? <div><div className="flex items-center gap-1.5 text-sm font-semibold text-ink"><Shield size={15} className="text-accent" />{verdict}</div><div className="mt-0.5 text-xs text-muted">Risk-o-meter {score}/100</div></div> : <span className="text-sm text-muted">Assessment in progress</span>}</div><div><span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${completed ? 'bg-positive/10 text-positive' : 'bg-accent-soft text-accent-strong'}`}>{record.source === 'client' ? 'Client' : 'Advisor'} · {completed ? 'completed' : 'in progress'}</span></div><div>{record.clientId !== activeClientId && <Button variant="outline" size="sm" onClick={onSelectClient}>Select client</Button>}</div></div>;
}
