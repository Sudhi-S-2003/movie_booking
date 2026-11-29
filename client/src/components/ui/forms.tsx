import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { cn } from '../../utils/cn.js';

export const fieldClass = 'w-full rounded-ui border border-line bg-background/60 px-3 py-2.5 text-sm text-ink placeholder:text-muted/70 transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-60';

/** Label + control + hint/error. Wrap any input in it. */
export const Field = ({ label, hint, error, required, children, className }: {
  label: string; hint?: ReactNode; error?: string; required?: boolean; children: ReactNode; className?: string;
}) => (
  <label className={cn('block space-y-1.5', className)}>
    <span className="text-sm font-medium text-ink/90">
      {label}{required && <span className="ml-0.5 text-rose-400" aria-hidden>*</span>}
    </span>
    {children}
    {error ? <span className="block text-xs text-rose-400">{error}</span> : hint && <span className="block text-xs text-muted">{hint}</span>}
  </label>
);

/** Groups related fields under a heading (long forms). */
export const FieldGroup = ({ title, description, children, columns = 1 }: { title: string; description?: string; children: ReactNode; columns?: 1 | 2 }) => (
  <fieldset className="space-y-4 border-t border-line pt-5 first:border-t-0 first:pt-0">
    <legend className="contents">
      <span className="block text-sm font-semibold text-ink">{title}</span>
      {description && <span className="mt-0.5 block text-xs text-muted">{description}</span>}
    </legend>
    <div className={cn('grid gap-4', columns === 2 && 'sm:grid-cols-2')}>{children}</div>
  </fieldset>
);

export const Input = ({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) => <input {...rest} className={cn(fieldClass, className)} />;
export const Textarea = ({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...rest} className={cn(fieldClass, 'min-h-24', className)} />;
export const Select = ({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) => (
  <select {...rest} className={cn(fieldClass, 'pr-8', className)}>{children}</select>
);
