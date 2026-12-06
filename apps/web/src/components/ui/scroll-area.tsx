import * as React from 'react';
import * as Primitive from '@radix-ui/react-scroll-area';
import { cn } from '../../lib/utils';

export const ScrollArea = React.forwardRef<
  React.ComponentRef<typeof Primitive.Root>,
  React.ComponentPropsWithoutRef<typeof Primitive.Root>
>(({ children, className, ...props }, ref) => (
  <Primitive.Root
    ref={ref}
    className={cn('relative overflow-hidden', className)}
    {...props}
  >
    <Primitive.Viewport className="size-full rounded-[inherit]">
      {children}
    </Primitive.Viewport>
    <Primitive.Scrollbar
      orientation="vertical"
      className="flex w-2 touch-none p-0.5"
    >
      <Primitive.Thumb className="flex-1 rounded-full bg-[var(--muted)]" />
    </Primitive.Scrollbar>
  </Primitive.Root>
));
ScrollArea.displayName = 'ScrollArea';
