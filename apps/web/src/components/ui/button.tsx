import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';
import * as React from 'react';
export const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-md focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)] disabled:opacity-50',
  {
    variants: {
      variant: {
        default: 'primary',
        terracotta: 'primary',
        secondary: 'secondary bg-[var(--card)] hover:bg-[var(--border)]',
        outline: 'border border-[var(--border)] hover:bg-[var(--card)]',
        ghost: 'ghost hover:bg-[var(--card)]',
        destructive: 'destructive bg-red-800 text-white hover:bg-red-700',
      },
      size: {
        default: 'px-3 py-2',
        sm: 'px-2 py-1 text-xs',
        lg: 'px-4 py-2.5',
        icon: 'size-8 p-0',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);
export const Button = React.forwardRef<
  HTMLButtonElement,
  React.ComponentPropsWithoutRef<'button'> & VariantProps<typeof buttonVariants>
>(({ className, variant, size, ...props }, ref) => (
  <button
    ref={ref}
    className={cn(buttonVariants({ variant, size }), className)}
    {...props}
  />
));
Button.displayName = 'Button';
