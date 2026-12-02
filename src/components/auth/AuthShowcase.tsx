import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CalendarClock, CheckCircle2, FileCheck2, ShieldCheck } from 'lucide-react';
import { AnimatedNumber } from '../ui/AnimatedNumber';
import { EASE_STANDARD } from '../../lib/motion';

/**
 * The visual half of the sign-in screens: a living, clearly illustrative
 * preview of what the workspace produces. It cycles through sample
 * households so the page has gentle, continuous motion, and pauses under
 * reduced motion (via MotionConfig) without losing any information.
 */
const SAMPLES = [
  {
    household: 'Mehta household',
    stage: 'Retirement in 14 years',
    corpus: 52_400_000,
    success: 86,
    risk: 'Balanced',
    allocation: [58, 27, 9, 6],
    curve: [8, 12, 17, 22, 29, 36, 44, 53, 61, 70, 78, 86],
  },
  {
    household: 'Iyer family',
    stage: 'Education + retirement goals',
    corpus: 31_800_000,
    success: 78,
    risk: 'Moderate',
    allocation: [44, 38, 11, 7],
    curve: [10, 13, 16, 21, 25, 31, 36, 42, 48, 55, 61, 67],
  },
  {
    household: 'Kapoor & Sen',
    stage: 'Early retirement at 52',
    corpus: 88_900_000,
    success: 91,
    risk: 'Growth',
    allocation: [67, 19, 8, 6],
    curve: [6, 10, 15, 22, 30, 39, 49, 58, 68, 77, 86, 94],
  },
] as const;

const ALLOCATION_LABELS = ['Equity', 'Debt', 'Gold', 'Cash'] as const;
const ALLOCATION_CLASSES = ['bg-[var(--showcase-equity)]', 'bg-[var(--showcase-debt)]', 'bg-[var(--showcase-gold)]', 'bg-[var(--showcase-cash)]'];

const W = 320;
const H = 120;

function paths(curve: readonly number[]) {
  const step = W / (curve.length - 1);
  const points = curve.map((value, index) => [index * step, H - (value / 100) * (H - 10) - 4] as const);
  const line = points.map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  return { line, area: `${line} L${W},${H} L0,${H} Z`, end: points[points.length - 1] };
}

const formatCrore = (value: number) => `₹${(value / 10_000_000).toFixed(2)} Cr`;

export function AuthShowcase() {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setIndex((current) => (current + 1) % SAMPLES.length), 6500);
    return () => window.clearInterval(timer);
  }, []);
  const sample = SAMPLES[index];
  const { line, area, end } = useMemo(() => paths(sample.curve), [sample]);
  const ring = 2 * Math.PI * 26;

  return (
    <div className="showcase" aria-label="Illustrative preview of a client plan">
      <motion.div
        className="showcase-card"
        initial={{ opacity: 0, y: 24, rotateX: 8 }}
        animate={{ opacity: 1, y: 0, rotateX: 0 }}
        transition={{ duration: 0.9, ease: EASE_STANDARD, delay: 0.25 }}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="showcase-label">Retirement outlook</div>
            <AnimatePresence mode="wait">
              <motion.div
                key={sample.household}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.35, ease: EASE_STANDARD }}
              >
                <div className="showcase-household">{sample.household}</div>
                <div className="showcase-stage">{sample.stage}</div>
              </motion.div>
            </AnimatePresence>
          </div>
          <div className="showcase-ring" aria-label={`Goal success probability ${sample.success}%`}>
            <svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">
              <circle cx="32" cy="32" r="26" className="showcase-ring-track" />
              <motion.circle
                cx="32" cy="32" r="26"
                className="showcase-ring-value"
                strokeDasharray={ring}
                initial={{ strokeDashoffset: ring }}
                animate={{ strokeDashoffset: ring * (1 - sample.success / 100) }}
                transition={{ duration: 1.1, ease: EASE_STANDARD }}
              />
            </svg>
            <span><AnimatedNumber value={sample.success} />%</span>
          </div>
        </div>

        <div className="mt-5">
          <div className="showcase-label">Projected corpus at retirement</div>
          <div className="showcase-figure"><AnimatedNumber value={sample.corpus} format={formatCrore} /></div>
        </div>

        <svg className="showcase-chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="showcase-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--showcase-line)" stopOpacity="0.32" />
              <stop offset="100%" stopColor="var(--showcase-line)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0.25, 0.5, 0.75].map((ratio) => <line key={ratio} x1="0" x2={W} y1={H * ratio} y2={H * ratio} className="showcase-grid" />)}
          <line x1="0" x2={W} y1={H * 0.22} y2={H * 0.22} className="showcase-target" />
          <motion.path d={area} fill="url(#showcase-fill)" animate={{ d: area }} transition={{ duration: 0.9, ease: EASE_STANDARD }} />
          <motion.path
            d={line}
            className="showcase-line"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1, d: line }}
            transition={{ pathLength: { duration: 1.6, ease: EASE_STANDARD, delay: 0.5 }, d: { duration: 0.9, ease: EASE_STANDARD } }}
          />
          <motion.circle r="4" className="showcase-dot" animate={{ cx: end[0] - 2, cy: end[1] }} initial={{ cx: end[0] - 2, cy: end[1] }} transition={{ duration: 0.9, ease: EASE_STANDARD }} />
        </svg>
        <div className="showcase-axis"><span>Today</span><span>Target</span><span>Retirement</span></div>

        <div className="mt-5">
          <div className="flex items-center justify-between">
            <span className="showcase-label">Strategic allocation</span>
            <AnimatePresence mode="wait">
              <motion.span key={sample.risk} className="showcase-pill" initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.92 }} transition={{ duration: 0.3 }}>
                {sample.risk} risk budget
              </motion.span>
            </AnimatePresence>
          </div>
          <div className="showcase-allocation" aria-hidden="true">
            {sample.allocation.map((weight, slot) => (
              <motion.span key={ALLOCATION_LABELS[slot]} className={ALLOCATION_CLASSES[slot]} animate={{ flexGrow: weight }} initial={{ flexGrow: weight }} transition={{ duration: 0.9, ease: EASE_STANDARD }} />
            ))}
          </div>
          <div className="showcase-legend">
            {ALLOCATION_LABELS.map((label, slot) => (
              <span key={label}><i className={ALLOCATION_CLASSES[slot]} />{label} <b><AnimatedNumber value={sample.allocation[slot]} />%</b></span>
            ))}
          </div>
        </div>
      </motion.div>

      {/* Floating proof points drift gently around the card. */}
      <FloatingChip className="showcase-chip-one" delay={0.9} icon={<CheckCircle2 size={14} />} text="Risk profile reviewed" />
      <FloatingChip className="showcase-chip-two" delay={1.1} icon={<FileCheck2 size={14} />} text="IPS ratified by client" />
      <FloatingChip className="showcase-chip-three" delay={1.3} icon={<CalendarClock size={14} />} text="Next review in 42 days" />

      <div className="showcase-dots" role="tablist" aria-label="Sample households">
        {SAMPLES.map((item, slot) => (
          <button key={item.household} type="button" role="tab" aria-selected={slot === index} aria-label={`Show ${item.household}`} onClick={() => setIndex(slot)}>
            {slot === index && <motion.span layoutId="showcase-dot" className="showcase-dot-active" transition={{ type: 'spring', stiffness: 500, damping: 36 }} />}
          </button>
        ))}
      </div>
      <p className="showcase-note"><ShieldCheck size={12} aria-hidden="true" /> Illustrative sample figures, not client data.</p>
    </div>
  );
}

function FloatingChip({ className, delay, icon, text }: { className: string; delay: number; icon: ReactNode; text: string }) {
  return (
    <motion.div
      className={`showcase-chip-anchor ${className}`}
      initial={{ opacity: 0, y: 14, scale: 0.94 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.55, delay, ease: EASE_STANDARD }}
    >
      <motion.div
        className="showcase-chip"
        animate={{ y: [0, -6, 0] }}
        transition={{ duration: 6, delay: delay + 0.6, repeat: Infinity, ease: 'easeInOut' }}
      >
        <span className="showcase-chip-icon">{icon}</span>{text}
      </motion.div>
    </motion.div>
  );
}
