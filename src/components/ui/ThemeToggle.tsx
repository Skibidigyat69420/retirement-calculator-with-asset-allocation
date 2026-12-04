import { useId } from 'react';
import { motion } from 'framer-motion';
import { Monitor, Moon, Sun } from 'lucide-react';
import { cn } from '../../lib/utils';
import { useTheme, type ThemePreference } from '../../lib/theme';

interface ThemeToggleProps {
  /** 'segmented' shows Light/Dark/System; 'icon' cycles through all three. */
  variant?: 'segmented' | 'icon';
  /** Segmented only: stretch to the container with equal-width options. */
  block?: boolean;
  className?: string;
}

const OPTIONS: { value: ThemePreference; label: string; icon: typeof Sun }[] = [
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'system', label: 'System', icon: Monitor },
];

/** Persistent Light / Dark / System theme control. */
export const ThemeToggle = ({ variant = 'segmented', block = false, className }: ThemeToggleProps) => {
  const { theme, resolved, setTheme } = useTheme();
  const layoutId = useId();

  if (variant === 'icon') {
    const currentIndex = OPTIONS.findIndex((o) => o.value === theme);
    const next = OPTIONS[(currentIndex + 1) % OPTIONS.length];
    const ActiveIcon = OPTIONS.find((o) => o.value === (theme === 'system' ? resolved : theme))?.icon ?? Sun;
    return (
      <button
        type="button"
        onClick={() => setTheme(next.value)}
        title={`Theme: ${theme}. Switch to ${next.label}`}
        aria-label={`Theme: ${theme}. Switch to ${next.label}`}
        className={cn(
          'p-2 min-h-9 min-w-9 flex items-center justify-center rounded-md text-muted hover:text-ink hover:bg-sunken transition-colors',
          className,
        )}
      >
        <ActiveIcon size={16} strokeWidth={1.6} />
      </button>
    );
  }

  return (
    <div
      role="group"
      aria-label="Color theme"
      className={cn(
        block
          ? 'grid w-full grid-cols-3 gap-0.5 p-0.5 rounded-lg border border-border bg-sunken'
          : 'inline-flex items-center gap-0.5 p-0.5 rounded-lg border border-border bg-sunken',
        className,
      )}
    >
      {OPTIONS.map(({ value, label, icon: Icon }) => {
        const active = theme === value;
        return (
          <button
            key={value}
            type="button"
            onClick={() => setTheme(value)}
            aria-pressed={active}
            title={label}
            className={cn(
              'relative flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-medium transition-colors duration-150 cursor-pointer',
              block && 'justify-center py-1.5',
              active ? 'text-ink' : 'text-muted hover:text-ink',
            )}
          >
            {active && (
              <motion.span
                layoutId={`theme-${layoutId}`}
                className="absolute inset-0 rounded-md bg-raised border border-border-subtle"
                transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                aria-hidden="true"
              />
            )}
            <span className="relative z-10 flex items-center gap-1.5">
              <Icon size={13} strokeWidth={1.6} aria-hidden="true" />
              <span className={block ? undefined : 'hidden sm:inline'}>{label}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
};
