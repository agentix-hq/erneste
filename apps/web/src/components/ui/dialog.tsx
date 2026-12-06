import * as React from 'react';
import * as Primitive from '@radix-ui/react-dialog';
import { cn } from '../../lib/utils';

export const Dialog = Primitive.Root;
export const DialogPortal = Primitive.Portal;

export const DialogTrigger = React.forwardRef<
  React.ComponentRef<typeof Primitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof Primitive.Trigger>
>(({ className, ...props }, ref) => (
  <Primitive.Trigger
    ref={ref}
    className={cn(
      'focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]',
      className,
    )}
    {...props}
  />
));
DialogTrigger.displayName = 'DialogTrigger';

export const DialogClose = React.forwardRef<
  React.ComponentRef<typeof Primitive.Close>,
  React.ComponentPropsWithoutRef<typeof Primitive.Close>
>(({ className, ...props }, ref) => (
  <Primitive.Close
    ref={ref}
    className={cn(
      'rounded focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]',
      className,
    )}
    {...props}
  />
));
DialogClose.displayName = 'DialogClose';

export const DialogTitle = React.forwardRef<
  React.ComponentRef<typeof Primitive.Title>,
  React.ComponentPropsWithoutRef<typeof Primitive.Title>
>(({ className, ...props }, ref) => (
  <Primitive.Title
    ref={ref}
    className={cn('font-semibold', className)}
    {...props}
  />
));
DialogTitle.displayName = 'DialogTitle';

export const DialogDescription = React.forwardRef<
  React.ComponentRef<typeof Primitive.Description>,
  React.ComponentPropsWithoutRef<typeof Primitive.Description>
>(({ className, ...props }, ref) => (
  <Primitive.Description
    ref={ref}
    className={cn('text-[var(--muted)]', className)}
    {...props}
  />
));
DialogDescription.displayName = 'DialogDescription';

export const DialogOverlay = React.forwardRef<
  React.ComponentRef<typeof Primitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof Primitive.Overlay>
>(({ className, ...props }, ref) => (
  <Primitive.Overlay
    ref={ref}
    className={cn('fixed inset-0 z-50 bg-black/60', className)}
    {...props}
  />
));
DialogOverlay.displayName = 'DialogOverlay';

export const DialogContent = React.forwardRef<
  React.ComponentRef<typeof Primitive.Content>,
  React.ComponentPropsWithoutRef<typeof Primitive.Content>
>(({ className, ...props }, ref) => (
  <Primitive.Content
    ref={ref}
    className={cn('dialogcontent text-[var(--text)]', className)}
    {...props}
  />
));
DialogContent.displayName = 'DialogContent';
