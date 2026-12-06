import * as React from 'react';
import { Command as Primitive } from 'cmdk';
import { cn } from '../../lib/utils';

export const Command = React.forwardRef<
  React.ComponentRef<typeof Primitive>,
  React.ComponentPropsWithoutRef<typeof Primitive>
>(({ className, ...props }, ref) => (
  <Primitive
    ref={ref}
    className={cn('overflow-hidden', className)}
    {...props}
  />
));
Command.displayName = 'Command';

export const CommandInput = React.forwardRef<
  React.ComponentRef<typeof Primitive.Input>,
  React.ComponentPropsWithoutRef<typeof Primitive.Input>
>(({ className, ...props }, ref) => (
  <Primitive.Input
    ref={ref}
    className={cn(
      'w-full rounded px-2 py-2 focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]',
      className,
    )}
    {...props}
  />
));
CommandInput.displayName = 'CommandInput';

export const CommandList = React.forwardRef<
  React.ComponentRef<typeof Primitive.List>,
  React.ComponentPropsWithoutRef<typeof Primitive.List>
>(({ className, ...props }, ref) => (
  <Primitive.List
    ref={ref}
    className={cn('overflow-y-auto', className)}
    {...props}
  />
));
CommandList.displayName = 'CommandList';

export const CommandItem = React.forwardRef<
  React.ComponentRef<typeof Primitive.Item>,
  React.ComponentPropsWithoutRef<typeof Primitive.Item>
>(({ className, ...props }, ref) => (
  <Primitive.Item
    ref={ref}
    className={cn(
      'rounded px-3 text-[var(--text)] data-[disabled=true]:opacity-50',
      className,
    )}
    {...props}
  />
));
CommandItem.displayName = 'CommandItem';

export const CommandEmpty = React.forwardRef<
  React.ComponentRef<typeof Primitive.Empty>,
  React.ComponentPropsWithoutRef<typeof Primitive.Empty>
>(({ className, ...props }, ref) => (
  <Primitive.Empty
    ref={ref}
    className={cn('px-3 py-4 text-[var(--muted)]', className)}
    {...props}
  />
));
CommandEmpty.displayName = 'CommandEmpty';

export const CommandGroup = React.forwardRef<
  React.ComponentRef<typeof Primitive.Group>,
  React.ComponentPropsWithoutRef<typeof Primitive.Group>
>(({ className, ...props }, ref) => (
  <Primitive.Group
    ref={ref}
    className={cn(
      '[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-[var(--muted)]',
      className,
    )}
    {...props}
  />
));
CommandGroup.displayName = 'CommandGroup';
