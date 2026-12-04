import type { LucideIcon } from 'lucide-react';
import {
  CheckCircle2,
  AlertTriangle,
  CircleDashed,
  Clock,
  Save,
  Loader2,
  AlertCircle,
  FileEdit,
  Eye,
  Check,
  Archive,
  Circle,
  Play,
  ClipboardCheck,
  Activity,
} from 'lucide-react';
import { cn } from '../../lib/utils';

export type Status =
  | 'on-track'
  | 'needs-review'
  | 'at-risk'
  | 'incomplete'
  | 'stale'
  | 'saved'
  | 'saving'
  | 'error'
  | 'draft'
  | 'review'
  | 'approved'
  | 'archived'
  | 'not-started'
  | 'in-progress'
  | 'ready-for-review'
  | 'active';

interface StatusConfig {
  label: string;
  icon: LucideIcon;
  className: string;
}

const config: Record<Status, StatusConfig> = {
  'on-track': { label: 'On track', icon: CheckCircle2, className: 'bg-positive-soft text-positive' },
  'needs-review': { label: 'Needs review', icon: AlertTriangle, className: 'bg-warning-soft text-warning' },
  'at-risk': { label: 'At risk', icon: AlertTriangle, className: 'bg-negative-soft text-negative' },
  incomplete: { label: 'Incomplete', icon: CircleDashed, className: 'bg-sunken text-muted' },
  stale: { label: 'Stale', icon: Clock, className: 'bg-sunken text-faint' },
  saved: { label: 'Saved', icon: Save, className: 'bg-positive-soft text-positive' },
  saving: { label: 'Saving…', icon: Loader2, className: 'bg-info-soft text-info' },
  error: { label: 'Error', icon: AlertCircle, className: 'bg-negative-soft text-negative' },
  draft: { label: 'Draft', icon: FileEdit, className: 'bg-sunken text-ink-soft' },
  review: { label: 'In review', icon: Eye, className: 'bg-info-soft text-info' },
  approved: { label: 'Approved', icon: Check, className: 'bg-positive-soft text-positive' },
  archived: { label: 'Archived', icon: Archive, className: 'bg-sunken text-faint' },
  'not-started': { label: 'Not started', icon: Circle, className: 'bg-sunken text-muted' },
  'in-progress': { label: 'In progress', icon: Play, className: 'bg-info-soft text-info' },
  'ready-for-review': { label: 'Ready for review', icon: ClipboardCheck, className: 'bg-brass-soft text-brass-strong' },
  active: { label: 'Active', icon: Activity, className: 'bg-accent-soft text-accent-strong' },
};

export interface StatusBadgeProps {
  status: Status;
  className?: string;
}

/** Status chip with icon + label — never color alone. */
export const StatusBadge = ({ status, className }: StatusBadgeProps) => {
  const { label, icon: Icon, className: toneClass } = config[status];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-1.5 py-[3px] rounded-[5px] border-transparent border text-xs font-medium leading-none whitespace-nowrap',
        toneClass,
        className,
      )}
    >
      {status === 'saving'
        ? <Icon size={11} strokeWidth={1.8} aria-hidden="true" className="animate-spin" />
        : <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-80" />}
      {label}
    </span>
  );
};
