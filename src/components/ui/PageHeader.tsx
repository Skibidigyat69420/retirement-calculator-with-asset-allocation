import type React from 'react';
import { cn } from '../../lib/utils';

export interface PageHeaderProps {
  title: string;
  description?: string;
  eyebrow?: string;
  actions?: React.ReactNode;
  variant?: 'standard' | 'hero' | 'compact';
}

const titleStyles = {
  standard: 'font-display text-[clamp(1.75rem,2.2vw,2.125rem)] leading-[1.15] text-ink',
  hero: 'font-display text-[clamp(2rem,3vw,2.75rem)] leading-[1.08] text-ink',
  compact: 'text-lg font-semibold text-ink',
};

export const PageHeader = ({
  title,
  description,
  eyebrow,
  actions,
  variant = 'standard',
}: PageHeaderProps) => (
  <div
    className={cn(
      'flex flex-col gap-4',
      variant === 'compact' ? 'pb-4 mb-4' : 'pb-6 mb-8 border-b border-border',
    )}
  >
    <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <div className="eyebrow mb-1.5">{eyebrow}</div>}
        <h1 className={titleStyles[variant]}>{title}</h1>
        {description && (
          <p className="mt-2 max-w-[66ch] text-[14.5px] text-muted leading-relaxed">{description}</p>
        )}
      </div>
      {actions && <div className="shrink-0 flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  </div>
);
