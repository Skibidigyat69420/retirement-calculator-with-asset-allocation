import type React from 'react';
import type { LucideIcon } from 'lucide-react';
import { motion } from 'framer-motion';
import { cn } from '../../lib/utils';
import { fadeUp, stagger } from '../../lib/motion';

export interface EmptyStateProps {
  title: string;
  description?: string;
  action?: React.ReactNode;
  icon?: LucideIcon;
  /** Serif display title, for hero moments. */
  display?: boolean;
  className?: string;
}

export const EmptyState = ({
  title,
  description,
  action,
  icon: Icon,
  display = false,
  className,
}: EmptyStateProps) => {
  return (
    <motion.div
      initial="hidden"
      animate="show"
      variants={stagger(0.08, 0.05)}
      className={cn('empty-state relative overflow-hidden rounded-lg border border-border bg-surface', className)}
    >
      {/* Soft halo and drifting rings give an empty page a sense of invitation. */}
      <div className="empty-state-halo" aria-hidden="true" />

      <div className="relative py-16 sm:py-24 px-6 flex flex-col items-center text-center">
        {Icon && (
          <motion.div variants={fadeUp} className="empty-state-icon mb-5">
            <span className="empty-state-ring" aria-hidden="true" />
            <span className="empty-state-ring empty-state-ring-delayed" aria-hidden="true" />
            <span className="relative grid place-items-center size-12 rounded-xl border border-border bg-raised text-accent-strong shadow-[var(--shadow-raised)]">
              <Icon size={22} strokeWidth={1.6} aria-hidden="true" />
            </span>
          </motion.div>
        )}
        <motion.h2
          variants={fadeUp}
          className={cn(
            'text-ink',
            display ? 'font-display text-3xl' : 'text-xl font-semibold tracking-tight',
          )}
        >
          {title}
        </motion.h2>
        {description && (
          <motion.p variants={fadeUp} className="mt-2 text-sm text-muted leading-relaxed max-w-md mx-auto">{description}</motion.p>
        )}
        {action && <motion.div variants={fadeUp} className="mt-6">{action}</motion.div>}
      </div>
    </motion.div>
  );
};
