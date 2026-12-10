import * as React from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  PauseCircle,
  XCircle,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export type StatusTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

const TONE_CLASSES: Record<StatusTone, string> = {
  neutral: 'border-border bg-muted text-muted-foreground',
  info: 'border-info/30 bg-info/10 text-info',
  success: 'border-success/30 bg-success/10 text-success',
  warning: 'border-warning/30 bg-warning/10 text-warning',
  danger: 'border-destructive/30 bg-destructive/10 text-destructive',
};

export function StatusBadge({
  label,
  tone = 'neutral',
  icon,
  className,
}: {
  label: string;
  tone?: StatusTone;
  icon?: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex max-w-full min-w-0 items-center gap-1 whitespace-nowrap shrink-0 rounded-[6px] border px-2 py-0.5 text-[11px] font-medium leading-tight',
        TONE_CLASSES[tone],
        className
      )}
    >
      {icon}
      <span className="truncate">{label}</span>
    </span>
  );
}

export function JobStatusBadge({ status }: { status: string }) {
  switch (status) {
    case 'completed':
      return (
        <StatusBadge
          label="Stored in app"
          tone="success"
          icon={<CheckCircle2 className="h-3 w-3" aria-hidden="true" />}
        />
      );
    case 'downloading':
    case 'merging':
    case 'inspecting':
      return (
        <StatusBadge
          label={status === 'merging' ? 'Merging' : 'Downloading'}
          tone="info"
          icon={<Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
        />
      );
    case 'paused':
      return (
        <StatusBadge
          label="Paused"
          tone="warning"
          icon={<PauseCircle className="h-3 w-3" aria-hidden="true" />}
        />
      );
    case 'queued':
    case 'ready':
      return (
        <StatusBadge
          label="Queued"
          tone="neutral"
          icon={<Clock className="h-3 w-3" aria-hidden="true" />}
        />
      );
    case 'failed':
      return (
        <StatusBadge
          label="Failed"
          tone="danger"
          icon={<AlertTriangle className="h-3 w-3" aria-hidden="true" />}
        />
      );
    case 'canceled':
      return (
        <StatusBadge
          label="Canceled"
          tone="neutral"
          icon={<XCircle className="h-3 w-3" aria-hidden="true" />}
        />
      );
    case 'blocked':
      return (
        <StatusBadge
          label="Blocked"
          tone="danger"
          icon={<Ban className="h-3 w-3" aria-hidden="true" />}
        />
      );
    default:
      return (
        <StatusBadge
          label={status}
          tone="neutral"
          icon={<Download className="h-3 w-3" aria-hidden="true" />}
        />
      );
  }
}
