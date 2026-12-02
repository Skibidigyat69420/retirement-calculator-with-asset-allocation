import type React from 'react';
import { motion } from 'framer-motion';
import { cn } from '../../lib/utils';
import { fadeUp, stagger } from '../../lib/motion';

export interface PageHeaderProps {
  title: string;
  description?: string;
  eyebrow?: string;
  actions?: React.ReactNode;
  variant?: 'standard' | 'hero' | 'compact';
}

const titleStyles = {
  standard: 'text-[clamp(1.5rem,2vw,2rem)] leading-[1.15] font-semibold tracking-tight text-ink',
  hero: 'font-display text-[clamp(2rem,3.4vw,3.5rem)] leading-[1.04] text-ink',
  compact: 'text-lg font-semibold tracking-tight text-ink',
};

/**
 * Page title block. Eyebrow, title, description and actions arrive in a
 * short cascade, and the rule underneath draws in, so every page opens
 * with the same calm, recognisable gesture.
 */
export const PageHeader = ({
  title,
  description,
  eyebrow,
  actions,
  variant = 'standard',
}: PageHeaderProps) => {
  return (
    <motion.div
      initial="hidden"
      animate="show"
      variants={stagger(0.07)}
      className={cn(
        'relative flex flex-col gap-4',
        variant === 'compact' ? 'pb-4 mb-4' : 'pb-7 mb-8',
      )}
    >
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div className="min-w-0">
          {eyebrow && <motion.div variants={fadeUp} className="eyebrow mb-2">{eyebrow}</motion.div>}
          <motion.h1 variants={fadeUp} className={titleStyles[variant]}>{title}</motion.h1>
          {description && (
            <motion.p variants={fadeUp} className="mt-2 max-w-[68ch] text-sm sm:text-[15px] text-muted leading-relaxed">
              {description}
            </motion.p>
          )}
        </div>
        {actions && (
          <motion.div variants={fadeUp} className="shrink-0 flex flex-wrap items-center gap-2 sm:pb-0.5">{actions}</motion.div>
        )}
      </div>
      {variant === 'standard' && (
        <motion.span
          aria-hidden="true"
          className="page-header-rule"
          variants={{ hidden: { scaleX: 0 }, show: { scaleX: 1, transition: { duration: 0.7, ease: [0.16, 1, 0.3, 1] } } }}
        />
      )}
    </motion.div>
  );
};
