import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, ArrowRight, Building2, Check, Ticket, UserRound } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AuthInput, AuthLayout } from '../components/auth/AuthLayout';
import { EASE_STANDARD } from '../lib/motion';

export const INVITATION_KEY = 'stw.pendingInvitation';
export function pendingInvitation() {
  return new URLSearchParams(window.location.hash.slice(1)).get('invite') || sessionStorage.getItem(INVITATION_KEY) || '';
}

export function OnboardingPage({ invitationOnly = false }: { invitationOnly?: boolean }) {
  const { createPractice, acceptInvitation, logout, user } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<'create' | 'join'>(() => invitationOnly || pendingInvitation() ? 'join' : 'create');
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [practiceName, setPracticeName] = useState('');
  const [token, setToken] = useState(pendingInvitation);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [shakeKey, setShakeKey] = useState(0);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      if (mode === 'create') await createPractice(fullName.trim(), practiceName.trim());
      else await acceptInvitation(token.trim(), fullName.trim());
      sessionStorage.removeItem(INVITATION_KEY);
      navigate('/', { replace: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Workspace setup failed. Please retry.');
      setShakeKey((key) => key + 1);
    } finally { setBusy(false); }
  };

  const switchMode = (next: 'create' | 'join') => { if (next !== mode) { setMode(next); setError(''); } };

  return (
    <AuthLayout>
      <div className="auth2-steps" aria-label="Setup progress">
        <span className="auth2-step is-done"><b><Check size={12} strokeWidth={3} /></b>Account</span>
        <span className="auth2-step-line" />
        <span className="auth2-step is-current"><b>2</b>Practice</span>
        <span className="auth2-step-line" />
        <span className="auth2-step"><b>3</b>First client</span>
      </div>

      {!invitationOnly && (
        <div className="auth2-tabs" role="tablist" aria-label="Workspace setup">
          {(['create', 'join'] as const).map((tab) => (
            <button key={tab} type="button" role="tab" aria-selected={mode === tab} disabled={busy} className="auth2-tab" onClick={() => switchMode(tab)}>
              {mode === tab && <motion.span layoutId="onboarding-tab-pill" className="auth2-tab-pill" transition={{ type: 'spring', stiffness: 480, damping: 38 }} />}
              {tab === 'create' ? 'Create a practice' : 'Use an invitation'}
            </button>
          ))}
        </div>
      )}

      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={mode} initial={{ opacity: 0, x: 14 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -14 }} transition={{ duration: 0.28, ease: EASE_STANDARD }}>
          <div className="auth2-heading">
            <h2>{mode === 'create' ? 'Set up your practice' : 'Join your practice'}</h2>
            <p>{mode === 'create' ? 'Create a private workspace for your clients and team.' : 'Use an invitation from your administrator. Sign in with the email address they invited.'}</p>
          </div>

          <form className="auth2-form" onSubmit={submit}>
            <AuthInput label="Your full name" icon={UserRound} required maxLength={200} autoComplete="name" placeholder="e.g. Priya Sharma" value={fullName} onChange={(e) => setFullName(e.target.value)} />
            {mode === 'create'
              ? <AuthInput label="Practice name" icon={Building2} required maxLength={200} autoComplete="organization" placeholder="e.g. Sharma Wealth Partners" value={practiceName} onChange={(e) => setPracticeName(e.target.value)} />
              : <AuthInput label="Invitation code" icon={Ticket} required minLength={20} maxLength={200} autoComplete="off" placeholder="Paste the code from your invitation" value={token} onChange={(e) => setToken(e.target.value)} />}

            <AnimatePresence initial={false}>
              {error && (
                <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.25, ease: EASE_STANDARD }}>
                  <p key={shakeKey} role="alert" className="auth2-alert is-shaking"><AlertCircle size={16} />{error}</p>
                </motion.div>
              )}
            </AnimatePresence>

            <button className="auth2-submit" type="submit" disabled={busy}>
              {busy ? <><span className="auth2-spinner" aria-hidden="true" /> Setting up your workspace…</> : <>{mode === 'create' ? 'Create practice' : 'Accept invitation'} <ArrowRight size={17} /></>}
            </button>
          </form>
        </motion.div>
      </AnimatePresence>

      <div className="auth2-ghost-row">
        {user && <button type="button" disabled={busy} onClick={() => { sessionStorage.removeItem(INVITATION_KEY); navigate('/'); }}>Return to workspace</button>}
        <button type="button" disabled={busy} onClick={logout}>Sign out</button>
      </div>
    </AuthLayout>
  );
}
