import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';
import type { ComponentProps } from 'react';
export const buttonVariants = cva('', { variants: { variant: { default:'primary', terracotta:'primary', secondary:'secondary', outline:'outline', ghost:'ghost', destructive:'destructive' }, size: { default:'', sm:'sm', lg:'lg', icon:'icon' } }, defaultVariants: { variant:'default', size:'default' } });
export function Button({className,variant,size,...props}: ComponentProps<'button'> & VariantProps<typeof buttonVariants>) { return <button className={cn(buttonVariants({variant,size}),className)} {...props}/>; }
