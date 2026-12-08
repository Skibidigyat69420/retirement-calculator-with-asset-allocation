import { useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle2, KeyRound, Lock, Mail, ShieldCheck } from 'lucide-react';
import { AuthInput, AuthLayout } from '../components/auth/AuthLayout';
import { useAuth } from '../context/AuthContext';
import { demoAuth } from '../lib/authClient';
import { EASE_STANDARD } from '../lib/motion';

type Mode = 'sign-in' | 'sign-up' | 'reset' | 'recovery';

const STRENGTH = [
  { label: 'Too short', color: 'var(--color-negative)' },
  { label: 'Fair', color: 'var(--color-warning)' },
  { label: 'Good', color: 'var(--color-accent)' },
  { label: 'Strong', color: 'var(--color-positive)' },
];

function passwordScore(password: string) {
  if (password.length < 8) return 0;
  let score = 1;
  if (password.length >= 12) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/\d/.test(password) && /[^A-Za-z0-9]/.test(password)) score += 1;
  return Math.min(score, 3);
}

const COPY: Record<Mode, { title: string; description: string; submit: string }> = {
  'sign-in': { title: 'Welcome back', description: 'Sign in to pick up where you left off with your clients.', submit: 'Sign in' },
  'sign-up': { title: 'Create your account', description: 'Start with an account, then set up or join your practice.', submit: 'Create account' },
  reset: { title: 'Reset your password', description: 'We’ll email you a secure link to choose a new password.', submit: 'Send reset link' },
  recovery: { title: 'Choose a new password', description: 'Use a new password to restore access to your workspace.', submit: 'Update password' },
};

const MODE_CONTEXT: Record<Mode, string> = {
  'sign-in': 'Your workspace is encrypted and isolated from every other practice.',
  'sign-up': 'You will create or join a private practice after confirming your email.',
  reset: 'For your security, reset links can only be used by the account owner.',
  recovery: 'Choose a new password to restore access to your private workspace.',
};

export function AuthPage({ initialMode = 'sign-in' }: { initialMode?: Mode }) {
  const { login, signup, resetPassword, updatePassword, recovery, sessionError } = useAuth();
  const [mode, setMode] = useState<Mode>(recovery ? 'recovery' : initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [shakeKey, setShakeKey] = useState(0);

  const changeMode = (next: Mode) => {
    setMode(next);
    setError('');
    setNotice('');
    setPassword('');
    setConfirmPassword('');
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (mode === 'sign-in') {
        await login(email.trim(), password);
      } else if (mode === 'sign-up') {
        if (password.length < 8) throw new Error('Use a password with at least 8 characters.');
        if (password !== confirmPassword) throw new Error('Passwords do not match.');
        await signup(email.trim(), password);
        setNotice('Check your email to confirm your account, then return here to sign in.');
        setPassword('');
        setConfirmPassword('');
      } else if (mode === 'reset') {
        await resetPassword(email.trim());
        setNotice('If an account exists for that email, a password-reset link has been sent.');
      } else {
        if (password.length < 8) throw new Error('Use a password with at least 8 characters.');
        if (password !== confirmPassword) throw new Error('Passwords do not match.');
        await updatePassword(password);
        changeMode('sign-in');
        setNotice('Your password was updated. Please sign in.');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to continue. Please try again.');
      setShakeKey((key) => key + 1);
    } finally {
      setBusy(false);
    }
  };

  const shownError = error || sessionError;
  const creatingPassword = mode === 'sign-up' || mode === 'recovery';
  const score = passwordScore(password);
  const confirmState = !confirmPassword ? null : confirmPassword === password ? 'match' : 'mismatch';
  const copy = COPY[mode];
  const tabbed = mode === 'sign-in' || mode === 'sign-up';

  return (
    <AuthLayout visualMode={mode}>
      {tabbed ? (
        <div className="auth2-tabs" role="tablist" aria-label="Account">
          {(['sign-in', 'sign-up'] as const).map((tab) => (
            <button key={tab} type="button" role="tab" aria-selected={mode === tab} className="auth2-tab" onClick={() => mode !== tab && changeMode(tab)}>
              {mode === tab && <motion.span layoutId="auth-tab-pill" className="auth2-tab-pill" transition={{ type: 'spring', stiffness: 480, damping: 38 }} />}
              {tab === 'sign-in' ? 'Sign in' : 'Create account'}
            </button>
          ))}
        </div>
      ) : (
        <button type="button" className="auth2-link mb-6 inline-flex items-center gap-1.5 text-sm" onClick={() => changeMode('sign-in')}>
          <ArrowLeft size={15} /> Back to sign in
        </button>
      )}

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={mode}
          initial={{ opacity: 0, x: 14 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -14 }}
          transition={{ duration: 0.28, ease: EASE_STANDARD }}
        >
          <div className="auth2-heading">
            <div className="auth2-mode-context"><ShieldCheck size={15} strokeWidth={1.8} aria-hidden="true" />{MODE_CONTEXT[mode]}</div>
            <h2>{copy.title}</h2>
            <p>{copy.description}</p>
          </div>

          <form className="auth2-form" onSubmit={submit}>
            {mode !== 'recovery' && (
              <AuthInput label="Email address" icon={Mail} required type="email" autoComplete="email" placeholder="you@practice.com" value={email} onChange={(event) => setEmail(event.target.value)} autoFocus />
            )}
            {mode !== 'reset' && (
              <AuthInput
                label={mode === 'recovery' ? 'New password' : 'Password'}
                icon={Lock}
                revealable
                // Local development sign-in ignores the password. The length
                // rule applies only when choosing a new password.
                required={!(demoAuth && mode === 'sign-in')}
                minLength={mode === 'sign-in' ? undefined : 8}
                autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
                placeholder={mode === 'sign-in' ? (demoAuth ? 'Not needed for local development' : 'Your password') : 'At least 8 characters'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                hint={mode === 'sign-in' && !demoAuth ? <button type="button" className="auth2-link" onClick={() => changeMode('reset')}>Forgot password?</button> : undefined}
              />
            )}
            {creatingPassword && password && <StrengthMeter score={score} />}
            {creatingPassword && (
              <AuthInput
                label="Confirm password"
                icon={KeyRound}
                revealable
                required
                minLength={8}
                autoComplete="new-password"
                placeholder="Repeat your password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                hint={confirmState && (
                  <span style={{ color: confirmState === 'match' ? 'var(--color-positive)' : 'var(--color-negative)' }}>
                    {confirmState === 'match' ? 'Passwords match' : 'Doesn’t match yet'}
                  </span>
                )}
              />
            )}

            <AnimatePresence initial={false}>
              {shownError && (
                <motion.div key="error" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.25, ease: EASE_STANDARD }}>
                  <p key={shakeKey} role="alert" className={`auth2-alert ${shakeKey ? 'is-shaking' : ''}`}><AlertCircle size={16} />{shownError}</p>
                </motion.div>
              )}
              {notice && (
                <motion.div key="notice" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.25, ease: EASE_STANDARD }}>
                  <p role="status" className="auth2-success"><CheckCircle2 size={16} />{notice}</p>
                </motion.div>
              )}
            </AnimatePresence>

            <button className="auth2-submit" type="submit" disabled={busy}>
              {busy ? <><span className="auth2-spinner" aria-hidden="true" /> Please wait…</> : <>{copy.submit} <ArrowRight size={17} /></>}
            </button>
          </form>
        </motion.div>
      </AnimatePresence>

    </AuthLayout>
  );
}

function StrengthMeter({ score }: { score: number }) {
  const level = STRENGTH[score];
  return (
    <div className="-mt-1.5 grid gap-1.5" aria-live="polite">
      <div className="auth2-strength" aria-hidden="true">
        {STRENGTH.map((_, slot) => (
          <span key={slot}>
            <motion.i
              style={{ background: level.color }}
              initial={false}
              animate={{ scaleX: slot <= score ? 1 : 0 }}
              transition={{ duration: 0.35, ease: EASE_STANDARD, delay: slot * 0.04 }}
            />
          </span>
        ))}
      </div>
      <span className="auth2-strength-label">Password strength: <b style={{ color: level.color }}>{level.label}</b></span>
    </div>
  );
}

