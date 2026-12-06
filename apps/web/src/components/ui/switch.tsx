import * as React from 'react';
import * as Primitive from '@radix-ui/react-switch';
import { cn } from '../../lib/utils';

export const Switch = React.forwardRef<
  React.ComponentRef<typeof Primitive.Root>,
  React.ComponentPropsWithoutRef<typeof Primitive.Root>
>(({ className, ...props }, ref) => (
  <Primitive.Root
    ref={ref}
    className={cn(
      'inline-flex items-center focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 disabled:opacity-50',
      className,
    )}
    {...props}
  >
    <Primitive.Thumb />
  </Primitive.Root>
));
Switch.displayName = 'Switch';
