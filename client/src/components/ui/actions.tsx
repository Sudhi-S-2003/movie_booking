import type { ButtonHTMLAttributes } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '../../utils/cn.js';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';
export type ButtonSize = 'sm' | 'md' | 'lg';

/** Button classes, also for links styled as buttons (`<Link className={buttonClass()}>`). */
export const buttonClass = (variant: ButtonVariant = 'primary', size: ButtonSize = 'md') =>
  cn('inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[var(--radius-button,var(--radius-ui))] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50', {
    'min-h-8 px-3 text-[0.8125rem]': size === 'sm',
    'min-h-10 px-4 text-sm': size === 'md',
    'min-h-12 px-6 text-[0.9375rem]': size === 'lg',
    'bg-button text-button-fg shadow-sm hover:brightness-110': variant === 'primary',
    'border border-line bg-surface-2 text-ink hover:bg-ink/10': variant === 'secondary',
    'bg-rose-600 text-white hover:bg-rose-500': variant === 'danger',
    'text-muted hover:bg-ink/5 hover:text-ink': variant === 'ghost',
  });

export const Button = ({ variant = 'primary', size = 'md', loading, block, className, children, disabled, ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize; loading?: boolean; block?: boolean }) => (
  <button type="button" {...rest} disabled={disabled || loading} className={cn(buttonClass(variant, size), block && 'w-full', className)}>
    {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
    {children}
  </button>
);
