import * as React from 'react';
import * as Primitive from '@radix-ui/react-switch';
import { cn } from '../../lib/utils';

export const Switch = React.forwardRef<
  React.ComponentRef<typeof Primitive.Root>,
  React.ComponentPropsWithoutRef<typeof Primitive.Root>
>(({ className, ...props }, ref) => (
  <Primitive.Root
    ref={ref}
    data-slot="switch"
    className={cn(
      'peer m-0! inline-flex h-[1.15rem]! w-8! shrink-0 cursor-pointer items-center rounded-full! border! border-transparent! p-0! shadow-xs transition-all outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-[var(--accent)]! data-[state=unchecked]:bg-[var(--border)]!',
      className,
    )}
    {...props}
  >
    <Primitive.Thumb
      data-slot="switch-thumb"
      className="pointer-events-none block! size-4! rounded-full! bg-white! ring-0 transition-transform data-[state=checked]:translate-x-[calc(100%-2px)]! data-[state=unchecked]:translate-x-0!"
    />
  </Primitive.Root>
));
Switch.displayName = 'Switch';
