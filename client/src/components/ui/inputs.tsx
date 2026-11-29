import { useId, type InputHTMLAttributes, type ReactNode } from 'react';
import { Search, X } from 'lucide-react';
import { cn } from '../../utils/cn.js';

/** Search field with icon and clear button. */
export const SearchInput = ({ value, onChange, placeholder = 'Search…', label, className, autoFocus, ...rest }:
  Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & { value: string; onChange: (v: string) => void; label?: string }) => (
  <div className={cn('relative w-full', className)}>
    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
    <input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={label ?? placeholder.replace(/…$/, '')}
      autoFocus={autoFocus}
      {...rest}
      className="w-full rounded-ui border border-line bg-background/60 py-2.5 pl-9 pr-9 text-sm text-ink placeholder:text-muted/70 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 [&::-webkit-search-cancel-button]:hidden"
    />
    {value && (
      <button type="button" onClick={() => onChange('')} aria-label="Clear search" className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-muted hover:bg-ink/10 hover:text-ink">
        <X className="h-3.5 w-3.5" aria-hidden />
      </button>
    )}
  </div>
);

export interface Option<T extends string | number> { value: T; label: ReactNode; icon?: ReactNode }

/** Segmented control: pick one of a few options. */
export function SegmentedControl<T extends string | number>({ value, options, onChange, label, size = 'md', className }: {
  value: T; options: Option<T>[]; onChange: (v: T) => void; label: string; size?: 'sm' | 'md'; className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn('inline-flex max-w-full overflow-x-auto rounded-ui border border-line bg-surface-2/60 p-1 no-scrollbar', className)}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn('flex items-center gap-1.5 whitespace-nowrap rounded-[calc(var(--radius-ui)-3px)] transition-colors',
            size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-sm',
            value === o.value ? 'bg-surface font-medium text-ink shadow-sm' : 'text-muted hover:text-ink')}
        >
          {o.icon}{o.label}
        </button>
      ))}
    </div>
  );
}

/** Underline tabs. Controlled; render the active panel yourself. */
export function Tabs<T extends string>({ value, tabs, onChange, label, className }: {
  value: T; tabs: { value: T; label: ReactNode; count?: number }[]; onChange: (v: T) => void; label: string; className?: string;
}) {
  return (
    <div role="tablist" aria-label={label} className={cn('no-scrollbar flex gap-1 overflow-x-auto border-b border-line', className)}>
      {tabs.map((t) => (
        <button
          key={t.value}
          role="tab"
          type="button"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={cn('flex items-center gap-2 whitespace-nowrap border-b-2 px-3 pb-2.5 pt-1 text-sm transition-colors',
            value === t.value ? 'border-primary font-medium text-ink' : 'border-transparent text-muted hover:text-ink')}
        >
          {t.label}
          {t.count !== undefined && <span className="rounded-full bg-ink/10 px-1.5 text-xs tabular-nums text-muted">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** On/off switch with a visible label. */
export const Switch = ({ checked, onChange, label, description, disabled }: {
  checked: boolean; onChange: (v: boolean) => void; label: string; description?: string; disabled?: boolean;
}) => {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <label htmlFor={id} className="min-w-0 cursor-pointer">
        <span className="block text-sm font-medium text-ink">{label}</span>
        {description && <span className="mt-0.5 block text-xs text-muted">{description}</span>}
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn('relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50', checked ? 'bg-primary' : 'bg-ink/20')}
      >
        <span className={cn('absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform', checked && 'translate-x-5')} />
      </button>
    </div>
  );
};

/** Selectable list row (pickers, menus). */
export const ListOption = ({ selected, onClick, icon, title, description, trailing }: {
  selected?: boolean; onClick: () => void; icon?: ReactNode; title: ReactNode; description?: ReactNode; trailing?: ReactNode;
}) => (
  <button
    type="button"
    onClick={onClick}
    aria-pressed={selected}
    className={cn('flex w-full items-center gap-3 rounded-ui border px-3 py-2.5 text-left transition-colors',
      selected ? 'border-primary bg-primary/10' : 'border-transparent hover:bg-ink/5')}
  >
    {icon && <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-ui', selected ? 'bg-primary text-primary-fg' : 'bg-surface-2 text-muted')}>{icon}</span>}
    <span className="min-w-0 flex-1">
      <span className="block truncate text-sm font-medium text-ink">{title}</span>
      {description && <span className="block truncate text-xs text-muted">{description}</span>}
    </span>
    {trailing}
  </button>
);
