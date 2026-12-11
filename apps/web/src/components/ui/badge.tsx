import * as React from 'react';
import { cn } from '../../lib/utils';

export const Badge = React.forwardRef<
  HTMLSpanElement,
  React.ComponentPropsWithoutRef<'span'>
>(({ className, ...props }, ref) => (
  <span
    ref={ref}
    className={cn(
      'inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 text-[11px] font-medium text-[var(--muted)]',
      className,
    )}
    {...props}
  />
));
Badge.displayName = 'Badge';
