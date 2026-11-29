import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Loader2, Search } from "lucide-react";
import { useDebounce } from "../../hooks/useDebounce.js";
import { cn } from '../../utils/cn.js';

/*
 * Floating panels (Dropdown, Menu) render in a portal positioned against the
 * trigger, so they are never clipped by scrolling containers, and they follow
 * the theme instead of the OS-styled native <select> list.
 */

const usePopover = () => {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; up: boolean }>({ top: 0, left: 0, width: 0, up: false });

  const place = useCallback(() => {
    const r = trigger.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom;
    const up = below < 280 && r.top > below;
    setPos({ top: up ? r.top - 6 : r.bottom + 6, left: Math.min(r.left, window.innerWidth - Math.max(r.width, 200) - 8), width: r.width, up });
  }, []);

  useLayoutEffect(() => { if (open) place(); }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!panel.current?.contains(t) && !trigger.current?.contains(t)) setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, place]);

  const close = useCallback(() => { setOpen(false); trigger.current?.focus(); }, []);
  return { open, setOpen, close, trigger, panel, pos };
};

const Floating = ({ pos, panelRef, minWidth, children, id, role, label }: {
  pos: { top: number; left: number; width: number; up: boolean }; panelRef: React.RefObject<HTMLDivElement | null>;
  minWidth?: number; children: ReactNode; id: string; role: 'listbox' | 'menu'; label: string;
}) => createPortal(
  <div
    ref={panelRef}
    id={id}
    role={role}
    aria-label={label}
    className="fixed z-[120] max-h-72 overflow-hidden rounded-ui border border-line bg-surface shadow-2xl"
    style={{ top: pos.top, left: pos.left, minWidth: Math.max(pos.width, minWidth ?? 0), transform: pos.up ? 'translateY(-100%)' : undefined }}
  >
    {children}
  </div>,
  document.body,
);

export interface DropdownOption<T extends string | number> {
  value: T;
  label: string;
  description?: string;
  icon?: ReactNode;
  disabled?: boolean;
}

export interface DropdownProps<T extends string | number> {
  value: T | null | undefined;
  options: DropdownOption<T>[];
  onChange: (value: T) => void;
  /** Accessible name (also used as the visible label when `showLabel`). */
  label: string;
  placeholder?: string;
  /** Show a search box (defaults on for 8+ options). */
  searchable?: boolean;
  disabled?: boolean;
  size?: 'sm' | 'md';
  className?: string;
  /** Icon shown before the selected label. */
  leadingIcon?: ReactNode;
  /**
   * Server-side search: called with the debounced query (300ms) instead of
   * filtering locally. Pair with `loading` while results are fetched.
   */
  onSearch?: (query: string) => void;
  loading?: boolean;
  /** Label for a value not in `options` (e.g. before remote results load). */
  selectedLabel?: string;
  emptyText?: string;
}

/** Themed single-select dropdown (replacement for native <select>). */
export function Dropdown<T extends string | number>({
  value, options, onChange, label, placeholder = "Select…", searchable, disabled, size = "md", className, leadingIcon,
  onSearch, loading = false, selectedLabel, emptyText = "No matches",
}: DropdownProps<T>) {
  const { open, setOpen, close, trigger, panel, pos } = usePopover();
  const listId = useId();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const showSearch = searchable ?? (Boolean(onSearch) || options.length >= 8);
  const debounced = useDebounce(query, 300);
  useEffect(() => { if (open && onSearch) onSearch(debounced.trim()); }, [debounced, open, onSearch]);
  const selected = options.find((o) => o.value === value);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q && !onSearch ? options.filter((o) => o.label.toLowerCase().includes(q) || o.description?.toLowerCase().includes(q)) : options;
  }, [options, query, onSearch]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
  }, [open, options, value]);

  const choose = (o: DropdownOption<T> | undefined) => {
    if (!o || o.disabled) return;
    onChange(o.value);
    close();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setOpen(true); return; }
    if (!open) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(filtered.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(filtered[active]); }
    else if (e.key === 'Tab') setOpen(false);
  };

  useEffect(() => {
    if (open) panel.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open, panel]);

  return (
    <>
      <button
        ref={trigger}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={label}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onKey}
        className={cn(
          'inline-flex w-full items-center gap-2 rounded-ui border bg-background/60 text-left text-ink transition-colors disabled:cursor-not-allowed disabled:opacity-60',
          open ? 'border-primary ring-2 ring-primary/20' : 'border-line hover:border-ink/25',
          size === 'sm' ? 'min-h-9 px-2.5 text-[0.8125rem]' : 'min-h-10 px-3 text-sm',
          className,
        )}
      >
        {leadingIcon ?? selected?.icon}
        <span className={cn('min-w-0 flex-1 truncate', !selected && !selectedLabel && "text-muted")}>{selected?.label ?? selectedLabel ?? placeholder}</span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted transition-transform', open && 'rotate-180')} aria-hidden />
      </button>

      {open && (
        <Floating pos={pos} panelRef={panel} minWidth={200} id={listId} role="listbox" label={label}>
          {showSearch && (
            <div className="relative border-b border-line p-2">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" aria-hidden />
              <input
                autoFocus
                value={query}
                onChange={(e) => { setQuery(e.target.value); setActive(0); }}
                onKeyDown={onKey}
                placeholder="Search…"
                aria-label={`Search ${label.toLowerCase()}`}
                className="w-full rounded-[calc(var(--radius-ui)-2px)] bg-background/60 py-1.5 pl-7 pr-2 text-sm text-ink placeholder:text-muted/70 focus:outline-none"
              />
            </div>
          )}
          <div className="custom-scrollbar max-h-60 overflow-y-auto p-1">
            {loading && <p className="flex items-center justify-center gap-2 px-3 py-6 text-sm text-muted"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Searching…</p>}
            {!loading && filtered.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted">{emptyText}</p>}
            {filtered.map((o, i) => {
              const isSelected = o.value === value;
              return (
                <div
                  key={String(o.value)}
                  role="option"
                  aria-selected={isSelected}
                  aria-disabled={o.disabled}
                  data-index={i}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(o)}
                  className={cn('flex cursor-pointer items-center gap-2.5 rounded-[calc(var(--radius-ui)-2px)] px-3 py-2 text-sm',
                    i === active && 'bg-ink/[0.07]', o.disabled && 'cursor-not-allowed opacity-50', isSelected ? 'text-ink' : 'text-ink/85')}
                >
                  {o.icon && <span className="shrink-0 text-muted">{o.icon}</span>}
                  <span className="min-w-0 flex-1">
                    <span className={cn('block truncate', isSelected && 'font-medium')}>{o.label}</span>
                    {o.description && <span className="block truncate text-xs text-muted">{o.description}</span>}
                  </span>
                  {isSelected && <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden />}
                </div>
              );
            })}
          </div>
        </Floating>
      )}
    </>
  );
}

export interface MenuItem {
  label: string;
  onSelect: () => void;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
}

/** Action menu opened from any trigger (e.g. a "more" icon button). */
export const Menu = ({ trigger: renderTrigger, items, label, align = 'end' }: {
  trigger: (props: { onClick: () => void; 'aria-expanded': boolean; 'aria-haspopup': 'menu' }) => ReactNode;
  items: MenuItem[];
  label: string;
  align?: 'start' | 'end';
}) => {
  const { open, setOpen, close, trigger, panel, pos } = usePopover();
  const id = useId();
  const wrapper = useRef<HTMLSpanElement>(null);

  // The trigger is user-rendered: measure the wrapper instead.
  useLayoutEffect(() => {
    (trigger as React.MutableRefObject<HTMLElement | null>).current = wrapper.current?.firstElementChild as HTMLElement | null;
  });

  const width = 200;
  const placed = align === 'end' ? { ...pos, left: Math.max(8, pos.left + pos.width - width) } : pos;

  return (
    <>
      <span ref={wrapper} className="inline-flex">
        {renderTrigger({ onClick: () => setOpen((o) => !o), 'aria-expanded': open, 'aria-haspopup': 'menu' })}
      </span>
      {open && (
        <Floating pos={{ ...placed, width }} panelRef={panel} id={id} role="menu" label={label}>
          <div className="p-1" onKeyDown={(e) => { if (e.key === 'Escape') close(); }}>
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => { close(); item.onSelect(); }}
                className={cn('flex w-full items-center gap-2.5 rounded-[calc(var(--radius-ui)-2px)] px-3 py-2 text-left text-sm transition-colors disabled:opacity-50',
                  item.danger ? 'text-rose-400 hover:bg-rose-500/10' : 'text-ink/90 hover:bg-ink/[0.07]')}
              >
                {item.icon && <span className="shrink-0">{item.icon}</span>}
                {item.label}
              </button>
            ))}
          </div>
        </Floating>
      )}
    </>
  );
};

export interface AsyncDropdownProps<T extends string | number> extends Omit<DropdownProps<T>, 'options' | 'onSearch' | 'loading'> {
  /**
   * Fetch options for a query. Called with the query debounced by 300ms; the
   * signal aborts superseded requests, and stale responses are ignored.
   */
  loadOptions: (query: string, signal: AbortSignal) => Promise<DropdownOption<T>[]>;
  /** Don't hit the server until the query has this many characters (0 = load on open). */
  minChars?: number;
}

/**
 * Dropdown backed by a server search. Debounced, cancels in-flight requests,
 * caches results per query for the lifetime of the component.
 */
export function AsyncDropdown<T extends string | number>({ loadOptions, minChars = 0, emptyText, ...rest }: AsyncDropdownProps<T>) {
  const [options, setOptions] = useState<DropdownOption<T>[]>([]);
  const [loading, setLoading] = useState(false);
  const [lastQuery, setLastQuery] = useState('');
  const cache = useRef(new Map<string, DropdownOption<T>[]>());
  const inflight = useRef<AbortController | null>(null);
  const loader = useRef(loadOptions);
  loader.current = loadOptions;

  const search = useCallback((query: string) => {
    setLastQuery(query);
    inflight.current?.abort();
    if (query.length < minChars) { setOptions([]); setLoading(false); return; }
    const cached = cache.current.get(query);
    if (cached) { setOptions(cached); setLoading(false); return; }
    const controller = new AbortController();
    inflight.current = controller;
    setLoading(true);
    loader.current(query, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        cache.current.set(query, result);
        setOptions(result);
      })
      .catch(() => { if (!controller.signal.aborted) setOptions([]); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
  }, [minChars]);

  useEffect(() => () => inflight.current?.abort(), []);

  const hint = lastQuery.length < minChars ? `Type at least ${minChars} characters` : (emptyText ?? 'No matches');
  return <Dropdown {...rest} options={options} onSearch={search} loading={loading} searchable emptyText={hint} />;
}
