import type { Transition, Variants } from 'framer-motion';

/**
 * Shared motion vocabulary. Keep entrances short and directional (fade +
 * small rise); never animate figures while a user is editing them. All of
 * this collapses automatically under `prefers-reduced-motion` via the
 * root <MotionConfig reducedMotion="user">.
 */
export const EASE_STANDARD = [0.16, 1, 0.3, 1] as const;
export const EASE_EMPHASIS = [0.22, 1, 0.36, 1] as const;

export const springSoft: Transition = { type: 'spring', stiffness: 420, damping: 34, mass: 0.8 };

export const fadeUp: Variants = {
  hidden: { opacity: 0, y: 12 },
  show: { opacity: 1, y: 0, transition: { duration: 0.45, ease: EASE_STANDARD } },
};

export const fadeIn: Variants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { duration: 0.4, ease: EASE_STANDARD } },
};

export const stagger = (staggerChildren = 0.06, delayChildren = 0): Variants => ({
  hidden: {},
  show: { transition: { staggerChildren, delayChildren } },
});
