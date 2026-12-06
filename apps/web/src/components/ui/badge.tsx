import * as React from 'react';
import { cn } from '../../lib/utils';

export const Badge = React.forwardRef<
  HTMLSpanElement,
  React.ComponentPropsWithoutRef<'span'>
>(({ className, ...props }, ref) => (
  <span
    ref={ref}
    className={cn(
      'inline-flex rounded bg-[var(--card)] px-2 py-0.5 text-xs',
      className,
    )}
    {...props}
  />
));
Badge.displayName = 'Badge';
