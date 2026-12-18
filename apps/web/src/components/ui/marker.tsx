import * as React from 'react';
import { AlertCircle, Bell, Check } from 'lucide-react';
import { cn } from '../../lib/utils';

export type MarkerStatus = 'idle' | 'waiting' | 'streaming' | 'error' | 'done';
export type MarkerVariant = 'default' | 'border' | 'separator';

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

const variantStyles: Record<MarkerVariant, string> = {
  default: 'inline-flex items-center gap-1.5 text-sm text-[var(--muted-foreground)] select-none',
  border: 'flex w-full items-center gap-1.5 border-b border-[var(--border)] pb-1.5 text-sm text-[var(--muted-foreground)] select-none',
  separator:
    'flex w-full items-center gap-3 text-sm text-[var(--muted-foreground)] select-none before:h-px before:flex-1 before:bg-[var(--border)] after:h-px after:flex-1 after:bg-[var(--border)]',
};

function StatusGlyph({ status }: { status: MarkerStatus }) {
  if (status === 'streaming') {
    return (
      <span
        data-slot="marker-spinner"
        aria-hidden="true"
        className="inline-flex size-3.5 shrink-0 items-center justify-center text-[var(--muted)]"
      >
        <svg
          viewBox="0 0 16 16"
          fill="none"
          className="size-3.5 animate-spin"
          style={{ animationDuration: '800ms' }}
        >
          <circle
            cx="8"
            cy="8"
            r="5.5"
            stroke="currentColor"
            strokeWidth="2"
            strokeOpacity="0.2"
          />
          <path
            d="M13.5 8a5.5 5.5 0 1 1-5.5-5.5"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </span>
    );
  }

  if (status === 'waiting') {
    return (
      <span
        data-slot="marker-icon"
        aria-hidden="true"
        className="inline-flex size-3.5 shrink-0 items-center justify-center text-yellow-500"
      >
        <Bell size={13} strokeWidth={1.9} />
      </span>
    );
  }

  if (status === 'error') {
    return (
      <span
        data-slot="marker-icon"
        aria-hidden="true"
        className="inline-flex size-3.5 shrink-0 items-center justify-center text-orange-500"
      >
        <AlertCircle size={13} strokeWidth={1.9} />
      </span>
    );
  }

  if (status === 'done') {
    return (
      <span
        data-slot="marker-icon"
        aria-hidden="true"
        className="inline-flex size-3.5 shrink-0 items-center justify-center text-blue-500"
      >
        <Check size={13} strokeWidth={2.1} />
      </span>
    );
  }

  return (
    <span
      data-slot="marker-dot"
      aria-hidden="true"
      className="inline-flex size-3.5 shrink-0 items-center justify-center text-[var(--muted)]"
    >
      <span className="size-1.5 rounded-full bg-current opacity-35" />
    </span>
  );
}

export function Marker({
  variant = 'default',
  status,
  label,
  compact = false,
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & {
  variant?: MarkerVariant;
  status?: MarkerStatus;
  label?: string;
  compact?: boolean;
}) {
  // Status indicator usage when `status` is passed without composable children
  if (status && !children) {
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
        {compact ? (
          <StatusGlyph status={status} />
        ) : (
          <span
            data-slot="marker-dot"
            aria-hidden="true"
            className={cn('size-2 shrink-0 rounded-full', dotStyles[status])}
          />
        )}
        {label ? <span data-slot="marker-label">{label}</span> : null}
      </span>
    );
  }

  return (
    <span
      data-slot="marker"
      data-variant={variant}
      className={cn(variantStyles[variant], className)}
      {...props}
    >
      {children}
    </span>
  );
}

export function MarkerIcon({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      data-slot="marker-icon"
      aria-hidden="true"
      className={cn('inline-flex shrink-0 items-center justify-center', className)}
      {...props}
    >
      {children}
    </span>
  );
}

export function MarkerContent({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLSpanElement>) {
  return (
    <span data-slot="marker-content" className={cn('truncate', className)} {...props}>
      {children}
    </span>
  );
}
