import React, { memo, useEffect, useRef, useState } from 'react';
import { ArrowDownAZ, ArrowUpAZ, SlidersHorizontal } from 'lucide-react';
import {
  TYPE_LABELS,
  SORT_BY_LABELS,
  getSortOrderLabel,
  type ConversationFiltersState,
  type ConversationTypeFilter,
  type ConversationSortBy,
  type ConversationSortOrder,
} from '../hooks/useConversationFilters.js';
import { Button, Dropdown, SearchInput } from '../../../../components/ui/index.js';

interface ConversationFiltersProps {
  value:          ConversationFiltersState;
  onChangeQ:      (q: string) => void;
  onChangeType:   (t: ConversationTypeFilter | null) => void;
  onToggleUnread: (unread: boolean) => void;
  onChangeSortBy:    (s: ConversationSortBy) => void;
  onChangeSortOrder: (o: ConversationSortOrder) => void;
  onReset:        () => void;
  isDirty:        boolean;
}

const TYPE_OPTIONS: ReadonlyArray<ConversationTypeFilter> = ['direct', 'group', 'system', 'api'];
const SORT_BY_OPTIONS: ReadonlyArray<ConversationSortBy> = ['activity', 'created', 'name'];

/**
 * Filter bar for the conversation list.
 *
 * Layout:
 *   [ search ................................ x ]
 *   [ Type v ] [ Sort v ] [ order ] [ Unread ] [ Reset ]
 *
 * - Search (`q`) is the only debounced field upstream.
 * - Type is a single-select dropdown; empty = all.
 * - Sort-by + sort-order are two controls — order toggles independently.
 * - "Unread" is a client-side filter (hides rows with 0 unread).
 */
export const ConversationFilters: React.FC<ConversationFiltersProps> = memo(({
  value,
  onChangeQ,
  onChangeType,
  onToggleUnread,
  onChangeSortBy,
  onChangeSortOrder,
  onReset,
  isDirty,
}) => {
  const orderLabel = getSortOrderLabel(value.sortBy, value.sortOrder);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const activeCount = (value.type ? 1 : 0) + (value.unreadOnly ? 1 : 0) + (value.sortBy !== 'activity' || value.sortOrder !== 'desc' ? 1 : 0);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Element;
      // The type / sort dropdowns render their option lists in a portal
      // (outside rootRef). A click there is inside the filter UI: closing on
      // it unmounted the dropdown before the choice registered.
      if (target.closest?.('[role="listbox"], [role="menu"]')) return;
      if (rootRef.current && !rootRef.current.contains(target)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div ref={rootRef} className="relative flex items-center gap-1.5">
      <div className="min-w-0 flex-1">
        <SearchInput value={value.q} onChange={onChangeQ} placeholder="Search conversations…" />
      </div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Filter and sort"
        title="Filter and sort"
        className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-ui border transition-colors ${
          open || activeCount > 0 ? 'border-primary/50 bg-primary/10 text-primary' : 'border-line bg-surface text-muted hover:text-ink hover:bg-surface-2'
        }`}
      >
        <SlidersHorizontal size={15} />
        {activeCount > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-white">
            {activeCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Filter and sort conversations"
          className="absolute right-0 top-full z-30 mt-2 w-72 max-w-[calc(100vw-2rem)] space-y-3 rounded-card border border-line bg-surface p-3 shadow-xl"
        >
          <Dropdown<ConversationTypeFilter | ''>
            label="Type"
            size="sm"
            value={value.type ?? ''}
            onChange={(v) => onChangeType(v || null)}
            options={[
              { value: '', label: 'All types' },
              ...TYPE_OPTIONS.map((t) => ({ value: t, label: TYPE_LABELS[t] })),
            ]}
          />
          <div className="flex items-end gap-1.5">
            <div className="min-w-0 flex-1">
              <Dropdown<ConversationSortBy>
                label="Sort by"
                size="sm"
                value={value.sortBy}
                onChange={onChangeSortBy}
                options={SORT_BY_OPTIONS.map((s) => ({ value: s, label: SORT_BY_LABELS[s] }))}
              />
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onChangeSortOrder(value.sortOrder === 'desc' ? 'asc' : 'desc')}
              title={orderLabel}
              aria-label={`Sort order: ${orderLabel}`}
            >
              {value.sortOrder === 'desc' ? <ArrowDownAZ size={14} /> : <ArrowUpAZ size={14} />}
            </Button>
          </div>
          <label className="flex cursor-pointer items-center justify-between gap-2 text-sm text-ink">
            Unread only
            <input
              type="checkbox"
              className="h-4 w-4 accent-[var(--color-primary)]"
              checked={value.unreadOnly}
              onChange={(e) => onToggleUnread(e.target.checked)}
            />
          </label>
          <div className="flex justify-between border-t border-line pt-2">
            <Button size="sm" variant="ghost" onClick={onReset} disabled={!isDirty}>Reset</Button>
            <Button size="sm" onClick={() => setOpen(false)}>Done</Button>
          </div>
        </div>
      )}
    </div>
  );
});

ConversationFilters.displayName = 'ConversationFilters';
