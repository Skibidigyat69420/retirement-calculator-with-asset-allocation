import type React from 'react';
import { cn } from '../../lib/utils';

export type BadgeTone =
  | 'positive'
  | 'warning'
  | 'negative'
  | 'info'
  | 'neutral'
  | 'accent'
  | 'brass';

export interface BadgeProps {
  children: React.ReactNode;
  /** Editorial tone. Preferred over the legacy `variant` names. */
  tone?: BadgeTone;
  /** Legacy variant names — mapped onto tones for backwards compatibility. */
  variant?: 'default' | 'gold' | 'navy' | 'outline' | 'success' | 'danger' | 'warning';
  className?: string;
  dot?: boolean;
}

const toneStyles: Record<BadgeTone, string> = {
  positive: 'bg-positive-soft text-positive',
  warning: 'bg-warning-soft text-warning',
  negative: 'bg-negative-soft text-negative',
  info: 'bg-info-soft text-info',
  neutral: 'bg-sunken text-ink-soft',
  accent: 'bg-accent-soft text-accent-strong',
  brass: 'bg-brass-soft text-brass-strong',
};

const toneDot: Record<BadgeTone, string> = {
  positive: 'bg-positive',
  warning: 'bg-warning',
  negative: 'bg-negative',
  info: 'bg-info',
  neutral: 'bg-faint',
  accent: 'bg-accent',
  brass: 'bg-brass',
};

const legacyVariantToTone: Record<NonNullable<BadgeProps['variant']>, BadgeTone> = {
  default: 'neutral',
  gold: 'brass',
  navy: 'accent',
  outline: 'neutral',
  success: 'positive',
  danger: 'negative',
  warning: 'warning',
};

export const Badge = ({
  children,
  tone,
  variant = 'default',
  className,
  dot = true,
}: BadgeProps) => {
  const resolvedTone = tone ?? legacyVariantToTone[variant];
  const isOutline = variant === 'outline' && !tone;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-1.5 py-[3px] rounded-[5px] border border-transparent text-xs font-medium leading-none whitespace-nowrap',
        toneStyles[resolvedTone],
        isOutline && 'bg-transparent',
        className,
      )}
    >
      {dot && (
        <span
          className={cn('w-1.5 h-1.5 rounded-full shrink-0', toneDot[resolvedTone])}
          aria-hidden="true"
        />
      )}
      {children}
    </span>
  );
};
