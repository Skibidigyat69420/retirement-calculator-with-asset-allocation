import type React from 'react';
import { motion, type HTMLMotionProps } from 'framer-motion';
import { fadeUp, stagger } from '../../lib/motion';

type DivProps = Omit<HTMLMotionProps<'div'>, 'variants' | 'initial' | 'animate' | 'whileInView'>;

/** Fades and lifts its content in once, when it first scrolls into view. */
export function Reveal({ children, delay = 0, ...props }: DivProps & { children: React.ReactNode; delay?: number }) {
  return (
    <motion.div
      {...props}
      initial="hidden"
      whileInView="show"
      viewport={{ once: true, margin: '0px 0px -8% 0px' }}
      variants={fadeUp}
      transition={{ delay }}
    >
      {children}
    </motion.div>
  );
}

/** Reveals its <StaggerItem> children one after another on mount. */
export function Stagger({ children, gap = 0.06, delay = 0, ...props }: DivProps & { children: React.ReactNode; gap?: number; delay?: number }) {
  return (
    <motion.div {...props} initial="hidden" animate="show" variants={stagger(gap, delay)}>
      {children}
    </motion.div>
  );
}

export function StaggerItem({ children, ...props }: Omit<HTMLMotionProps<'div'>, 'variants'> & { children: React.ReactNode }) {
  return <motion.div {...props} variants={fadeUp}>{children}</motion.div>;
}
