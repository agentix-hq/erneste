import type * as React from 'react';
import { cn } from '../../lib/utils';

export type MarkerStatus = 'idle' | 'waiting' | 'streaming' | 'error' | 'done';

const dotStyles: Record<MarkerStatus, string> = {
  idle: 'bg-[var(--muted-foreground)]/50',
  waiting: 'bg-amber-500 animate-pulse',
  streaming: 'bg-emerald-500 animate-pulse',
  error: 'bg-red-500',
  done: 'bg-emerald-500/80',
};

const pillStyles: Record<MarkerStatus, string> = {
  idle: 'text-[var(--muted-foreground)]',
  waiting: 'text-amber-600 dark:text-amber-400 bg-amber-500/10 border-amber-500/20',
  streaming: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
  error: 'text-red-600 dark:text-red-400 bg-red-500/10 border-red-500/20',
  done: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
};

export function Marker({
  status = 'idle',
  label,
  compact = false,
  className,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & {
  status?: MarkerStatus;
  label?: string;
  compact?: boolean;
}) {
  return (
    <span
      data-slot="marker"
      data-status={status}
      className={cn(
        'inline-flex items-center gap-1.5 text-xs font-medium leading-none select-none',
        !compact && label && 'rounded-full border px-2 py-0.5',
        !compact && label && pillStyles[status],
        className,
      )}
      {...props}
    >
      <span
        data-slot="marker-dot"
        aria-hidden="true"
        className={cn('size-2 shrink-0 rounded-full', dotStyles[status])}
      />
      {label ? <span data-slot="marker-label">{label}</span> : null}
    </span>
  );
}
