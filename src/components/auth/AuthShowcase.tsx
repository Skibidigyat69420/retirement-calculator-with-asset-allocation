import { AnimatePresence, motion } from 'framer-motion';
import { EASE_STANDARD } from '../../lib/motion';

export type AuthVisualMode = 'sign-in' | 'sign-up' | 'reset' | 'recovery';

const MODE: Record<AuthVisualMode, { progress: number; label: string; state: string }> = {
  'sign-in': { progress: 0.9, label: 'Established plan', state: 'On track' },
  'sign-up': { progress: 0.38, label: 'New planning journey', state: 'First milestone' },
  reset: { progress: 0.58, label: 'Secure account recovery', state: 'Protected access' },
  recovery: { progress: 0.72, label: 'Secure account recovery', state: 'Restoring access' },
};

const PATH = 'M42 314 C116 314 126 253 188 253 S272 185 334 185 S396 108 478 82';
const MILESTONES = [
  { x: 118, y: 276, label: 'Build', icon: 'home' },
  { x: 265, y: 206, label: 'Protect', icon: 'shield' },
  { x: 405, y: 135, label: 'Retire', icon: 'sun' },
] as const;

/** A lightweight, code-native plan canvas—no stock or generated artwork. */
export function AuthShowcase({ mode }: { mode: AuthVisualMode }) {
  const view = MODE[mode];
  const recovery = mode === 'reset' || mode === 'recovery';

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.figure
        key={mode}
        className="auth2-plan-canvas"
        aria-label={view.label}
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -10 }}
        transition={{ duration: 0.42, ease: EASE_STANDARD }}
      >
        <div className="auth2-plan-canvas__paper" aria-hidden="true" />
        <div className="auth2-plan-canvas__header"><span>{view.label}</span><i>{view.state}</i></div>

        <svg className="auth2-plan-canvas__map" viewBox="0 0 520 360" role="img" aria-label={`${view.label}: Build, protect and retire milestones`}>
          <defs><linearGradient id="plan-path" x1="0" x2="1"><stop offset="0%" stopColor="#A94D73" /><stop offset="100%" stopColor="#D39A53" /></linearGradient></defs>
          <path className="auth2-plan-canvas__path-base" d={PATH} />
          <motion.path className="auth2-plan-canvas__path-progress" d={PATH} pathLength={1} initial={{ pathLength: 0 }} animate={{ pathLength: view.progress }} transition={{ duration: 1.1, ease: EASE_STANDARD }} />
          {MILESTONES.map(({ x, y, label, icon }, index) => {
            const active = view.progress >= [0.24, 0.52, 0.78][index];
            return (
              <g key={label} className={active ? 'is-active' : ''}>
                <circle className="auth2-plan-canvas__milestone-halo" cx={x} cy={y} r="25" />
                <circle className="auth2-plan-canvas__milestone" cx={x} cy={y} r="14" />
                {icon === 'home' && <path className="auth2-plan-canvas__icon" d={`M${x - 7} ${y} L${x} ${y - 6} L${x + 7} ${y} V${y + 7} H${x - 7} Z M${x - 2} ${y + 7} V${y + 2} H${x + 2} V${y + 7}`} />}
                {icon === 'shield' && <path className="auth2-plan-canvas__icon" d={`M${x} ${y - 8} L${x + 7} ${y - 5} V${y} C${x + 7} ${y + 5} ${x + 3} ${y + 8} ${x} ${y + 9} C${x - 3} ${y + 8} ${x - 7} ${y + 5} ${x - 7} ${y} V${y - 5} Z`} />}
                {icon === 'sun' && <><circle className="auth2-plan-canvas__icon" cx={x} cy={y} r="4" /><path className="auth2-plan-canvas__icon" d={`M${x} ${y - 11} V${y - 7} M${x} ${y + 7} V${y + 11} M${x - 11} ${y} H${x - 7} M${x + 7} ${y} H${x + 11}`} /></>}
                <text className="auth2-plan-canvas__milestone-label" x={x} y={y + 39}>{label}</text>
              </g>
            );
          })}
        </svg>

        <div className="auth2-plan-canvas__sheets" aria-hidden="true">
          <div className="auth2-plan-sheet auth2-plan-sheet--allocation"><span>Allocation</span><div><i style={{ flexBasis: '54%' }} /><i style={{ flexBasis: '29%' }} /><i style={{ flexBasis: '17%' }} /></div></div>
          <div className="auth2-plan-sheet auth2-plan-sheet--projection"><span>{recovery ? 'Account security' : 'Plan trajectory'}</span><svg viewBox="0 0 130 42"><path d="M2 35 C25 30 29 33 45 24 S69 26 82 16 S106 18 128 5" /></svg></div>
        </div>
        <figcaption>{recovery ? 'A private workspace, restored securely.' : 'Build clarity into every financial decision.'}</figcaption>
      </motion.figure>
    </AnimatePresence>
  );
}
