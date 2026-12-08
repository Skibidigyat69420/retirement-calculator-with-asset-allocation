import { useEffect, useState } from 'react';
import { Clock3, Copy, Link2, ShieldCheck, UserPlus, UsersRound } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { invitePracticeMember, listPracticeInvitations, revokePracticeInvitation, type InviteRole, type PracticeInvitation } from '../lib/api';
import { Button } from '../components/ui/Button';

export function PracticeTeamPage() {
  const { memberships, organizationId, organizationName } = useAuth();
  const role = memberships.find(m => m.organizationId === organizationId)?.role;
  const canInvite = ['practice_owner', 'practice_admin', 'platform_admin'].includes(role ?? '');
  const [email, setEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<InviteRole>('wealth_practitioner');
  const [invitations, setInvitations] = useState<PracticeInvitation[]>([]);
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!canInvite) return;
    let active = true;
    void listPracticeInvitations().then(result => { if (active) setInvitations(result.data); })
      .catch(cause => { if (active) setError(cause instanceof Error ? cause.message : 'Could not load invitations.'); });
    return () => { active = false; };
  }, [canInvite, organizationId]);
  const refresh = async () => setInvitations((await listPracticeInvitations()).data);
  const invite = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError(''); setLink('');
    try {
      const result = await invitePracticeMember(email.trim(), inviteRole);
      setLink(`${window.location.origin}/join-practice#invite=${encodeURIComponent(result.token)}`);
      setEmail(''); await refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Invitation failed.'); }
    finally { setBusy(false); }
  };
  const revoke = async (id: string) => {
    setBusy(true); setError('');
    try { await revokePracticeInvitation(id); setLink(''); await refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not revoke invitation.'); }
    finally { setBusy(false); }
  };
  if (!canInvite) return <section className="practice-team-page mx-auto max-w-5xl p-6"><div className="practice-team-page__restricted" role="alert"><ShieldCheck size={22} aria-hidden="true" /><div><strong>Team invitations are managed by your practice administrator.</strong><p>You can continue working with households and plans, but only practice owners and administrators can change team access.</p></div></div></section>;
  const pendingCount = invitations.filter((invitation) => invitation.status === 'pending' && new Date(invitation.expiresAt).getTime() > Date.now()).length;
  return <section className="practice-team-page mx-auto max-w-5xl p-6 sm:p-8">
    <header className="practice-team-page__hero">
      <div><p className="eyebrow">Practice operations</p><h1>People who shape the practice.</h1><p>Invite trusted colleagues to {organizationName} and keep access deliberate. Secure invitation links expire after 72 hours.</p></div>
      <div className="practice-team-page__hero-mark" aria-hidden="true"><UsersRound size={28} strokeWidth={1.5} /></div>
    </header>
    <div className="practice-team-page__metrics" aria-label="Practice team summary">
      <div><span>My access</span><strong>{role?.replaceAll('_', ' ') ?? 'Member'}</strong></div>
      <div><span>Pending invitations</span><strong>{pendingCount}</strong></div>
      <div><span>Invitation validity</span><strong>72 hours</strong></div>
    </div>
    <div className="practice-team-page__layout">
      <form onSubmit={invite} className="practice-team-page__invite">
        <div className="practice-team-page__section-heading"><span className="practice-team-page__section-icon"><UserPlus size={17} /></span><div><h2>Invite a colleague</h2><p>Create a secure, single-use link for a teammate.</p></div></div>
        <label className="auth-field"><span>Colleague’s email</span><div className="auth-input-wrap"><input type="email" required placeholder="name@firm.com" value={email} onChange={e => setEmail(e.target.value)} /></div></label>
        <label className="auth-field"><span>Access role</span><select className="border border-border rounded-md p-3 bg-surface" value={inviteRole} onChange={e => setInviteRole(e.target.value as InviteRole)}>
        <option value="wealth_practitioner">Wealth practitioner</option><option value="practice_admin">Practice administrator</option><option value="associate">Associate</option><option value="read_only">Read only</option>
      </select></label>
        <p className="practice-team-page__role-note">Roles can be adjusted by an administrator after your colleague joins.</p>
        <Button type="submit" disabled={busy}>{busy ? 'Please wait…' : <>Create invitation <Link2 size={15} /></>}</Button>
      </form>
      <section className="practice-team-page__invitation-area" aria-labelledby="practice-invitations-heading">
        <div className="practice-team-page__section-heading"><span className="practice-team-page__section-icon"><Clock3 size={17} /></span><div><h2 id="practice-invitations-heading">Invitation register</h2><p>Review outstanding access links before they expire.</p></div></div>
        {error && <p role="alert" className="auth-error">{error}</p>}
        {link && <div role="status" className="practice-team-page__link"><div><strong>Invitation created</strong><p>Copy the secure link and share it directly. No email has been sent by the platform.</p></div><div className="practice-team-page__link-input"><input aria-label="Invitation link" readOnly value={link} onFocus={e => e.currentTarget.select()} /><Copy size={16} aria-hidden="true" /></div><small>The invited colleague must verify the same email address before accepting.</small></div>}
        {invitations.length > 0 ? <ul className="practice-team-page__list">{invitations.map(invitation => { const expired = invitation.status === 'pending' && new Date(invitation.expiresAt).getTime() <= Date.now(); const status = expired ? 'expired' : invitation.status; return <li key={invitation.id}><div className="practice-team-page__avatar" aria-hidden="true">{invitation.email.slice(0, 1).toUpperCase()}</div><div className="practice-team-page__person"><strong>{invitation.email}</strong><span>{invitation.role.replaceAll('_', ' ')}</span></div><span className={`practice-team-page__status is-${status}`}>{status}</span>{invitation.status === 'pending' && <Button variant="outline" size="sm" disabled={busy} onClick={() => void revoke(invitation.id)}>Revoke</Button>}</li>; })}</ul> : <div className="practice-team-page__empty"><UsersRound size={22} aria-hidden="true" /><strong>No invitations are outstanding</strong><p>Your practice has no pending access links. Create an invitation when a colleague is ready to join.</p></div>}
      </section>
    </div>
  </section>;
}
