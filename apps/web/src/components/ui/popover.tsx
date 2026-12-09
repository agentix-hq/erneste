import * as React from 'react';
import * as Primitive from '@radix-ui/react-popover';
import { cn } from '../../lib/utils';

export const Popover = Primitive.Root;
export const PopoverPortal = Primitive.Portal;

export const PopoverTrigger = React.forwardRef<
  React.ComponentRef<typeof Primitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof Primitive.Trigger>
>(({ className, ...props }, ref) => (
  <Primitive.Trigger
    ref={ref}
    className={cn(
      'rounded focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]',
      className,
    )}
    {...props}
  />
));
PopoverTrigger.displayName = 'PopoverTrigger';

export const PopoverContent = React.forwardRef<
  React.ComponentRef<typeof Primitive.Content>,
  React.ComponentPropsWithoutRef<typeof Primitive.Content>
>(({ className, style, ...props }, ref) => (
  <Primitive.Content
    ref={ref}
    data-slot="popover-content"
    style={{ ...style, zIndex: 1000 }}
    className={cn(
      'z-[1200] rounded-lg border border-[var(--border)] bg-[var(--side)] text-[var(--text)] shadow-lg',
      className,
    )}
    {...props}
  />
));
PopoverContent.displayName = 'PopoverContent';
