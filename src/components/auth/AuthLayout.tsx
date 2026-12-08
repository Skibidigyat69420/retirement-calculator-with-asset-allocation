import { forwardRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { Eye, EyeOff, LineChart, Lock, ScrollText, Users, type LucideIcon } from 'lucide-react';
import { BrandLogo } from '../layout/BrandMark';
import { AuthShowcase, type AuthVisualMode } from './AuthShowcase';
import { EASE_STANDARD, fadeUp, stagger } from '../../lib/motion';
import { cn } from '../../lib/utils';

const HEADLINE = ['A', 'clearer', 'view', 'of'];
const YEAR = new Date().getFullYear();

const FEATURES: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: Users, title: 'Every household', text: 'Profiles, goals and balance sheets in one place.' },
  { icon: LineChart, title: 'Plans that update', text: 'Projections and allocations recalculate as you work.' },
  { icon: ScrollText, title: 'Policy on record', text: 'Risk reviews, IPS sign-off and decision history.' },
];

/** Split layout shared by sign-in, sign-up, password recovery and onboarding. */
export function AuthLayout({ children, footer, visualMode = 'sign-in' }: { children: ReactNode; footer?: ReactNode; visualMode?: AuthVisualMode }) {
  return (
    <main className="auth2">
      <section className="auth2-story">
        <div className="auth2-backdrop" aria-hidden="true">
          <span className="auth2-orb auth2-orb-a" />
          <span className="auth2-orb auth2-orb-b" />
          <span className="auth2-orb auth2-orb-c" />
          <span className="auth2-grid" />
        </div>

        <motion.div className="auth2-story-inner" initial="hidden" animate="show" variants={stagger(0.08, 0.05)}>
          <motion.div variants={fadeUp} className="auth2-brand">
            <BrandLogo surface="on-light" height={30} />
            <span className="sr-only">SoundThesis Capital</span>
          </motion.div>

          <div className="auth2-story-grid">
            <div>
              <motion.p variants={fadeUp} className="auth2-kicker">Advisory workspace</motion.p>
              <h1 className="auth2-headline">
                {HEADLINE.map((word, index) => (
                  <motion.span
                    key={word}
                    className="auth2-word"
                    initial={{ opacity: 0, y: '0.6em', filter: 'blur(6px)' }}
                    animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                    transition={{ duration: 0.6, delay: 0.15 + index * 0.08, ease: EASE_STANDARD }}
                  >
                    {word}{' '}
                  </motion.span>
                ))}
                <motion.span
                  className="auth2-word auth2-accent"
                  initial={{ opacity: 0, y: '0.6em', filter: 'blur(6px)' }}
                  animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                  transition={{ duration: 0.7, delay: 0.5, ease: EASE_STANDARD }}
                >
                  wealth.
                  <motion.svg className="auth2-underline" viewBox="0 0 200 12" preserveAspectRatio="none" aria-hidden="true">
                    <motion.path d="M2 8 C 50 2, 120 2, 198 7" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9, delay: 1.0, ease: EASE_STANDARD }} />
                  </motion.svg>
                </motion.span>
              </h1>
              <motion.p variants={fadeUp} className="auth2-lede">
                Plan, document and review every client relationship, from the first risk conversation to a signed investment policy.
              </motion.p>
              <motion.ul variants={stagger(0.08, 0.6)} className="auth2-features">
                {FEATURES.map(({ icon: Icon, title, text }) => (
                  <motion.li key={title} variants={fadeUp}>
                    <span className="auth2-feature-icon"><Icon size={16} strokeWidth={1.7} /></span>
                    <span><strong>{title}</strong><small>{text}</small></span>
                  </motion.li>
                ))}
              </motion.ul>
            </div>
            <AuthShowcase mode={visualMode} />
          </div>
        </motion.div>
      </section>

      <section className="auth2-panel">
        <motion.div
          className="auth2-card"
          initial={{ opacity: 0, y: 18, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.6, ease: EASE_STANDARD, delay: 0.1 }}
        >
          {children}
        </motion.div>
        <footer className="auth2-footer">
          {footer ?? <><span><Lock size={12} aria-hidden="true" /> Encrypted, practice-isolated workspace</span><span>© {YEAR} SoundThesis Capital</span></>}
        </footer>
      </section>
    </main>
  );
}

interface AuthInputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  icon: LucideIcon;
  hint?: ReactNode;
  revealable?: boolean;
}

/** Labelled input with a leading icon and, for passwords, a show/hide toggle and caps-lock hint. */
export const AuthInput = forwardRef<HTMLInputElement, AuthInputProps>(function AuthInput({ label, icon: Icon, hint, revealable, type, className, onKeyUp, onBlur, ...props }, ref) {
  const [visible, setVisible] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const inputType = revealable ? (visible ? 'text' : 'password') : type;
  return (
    <label className={cn('auth2-field', className)}>
      <span className="auth2-field-label">{label}{hint && <span className="auth2-field-hint">{hint}</span>}</span>
      <span className="auth2-input">
        <Icon size={16} strokeWidth={1.7} className="auth2-input-icon" aria-hidden="true" />
        <input
          ref={ref}
          type={inputType}
          {...props}
          onKeyUp={(event) => { if (revealable) setCapsLock(event.getModifierState('CapsLock')); onKeyUp?.(event); }}
          onBlur={(event) => { setCapsLock(false); onBlur?.(event); }}
        />
        {revealable && (
          <button type="button" className="auth2-reveal" onClick={() => setVisible((value) => !value)} aria-label={visible ? 'Hide password' : 'Show password'} aria-pressed={visible}>
            {visible ? <EyeOff size={16} strokeWidth={1.7} /> : <Eye size={16} strokeWidth={1.7} />}
          </button>
        )}
      </span>
      {revealable && capsLock && <span className="auth2-caps" role="status">Caps Lock is on</span>}
    </label>
  );
});
