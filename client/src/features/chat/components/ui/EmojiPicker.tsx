import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Clock, Smile, Leaf, Coffee, Trophy, Plane, Lightbulb, Heart, Flag, Search, X } from 'lucide-react';
import {
  loadEmojiData, searchEmoji, recordEmojiUse, getFrequentEmoji, getSkinTone, setSkinTone, nativeFor,
  DEFAULT_FREQUENT, type EmojiDataset, type EmojiEntry,
} from './emoji/emojiData.js';

interface EmojiPickerProps {
  /** Insert the glyph. `keepOpen` is true when the user Shift-clicked / Shift-Entered. */
  onSelect: (emoji: string, keepOpen?: boolean) => void;
  onClose: () => void;
  userId?: string;
}

const COLS = 8;
const CELL = 40;
const HEADER_H = 30;
const TONES = ['✋', '✋🏻', '✋🏼', '✋🏽', '✋🏾', '✋🏿'];
const CAT_ICONS: Record<string, React.ComponentType<{ size?: number }>> = {
  frequent: Clock, people: Smile, nature: Leaf, foods: Coffee, activity: Trophy, places: Plane, objects: Lightbulb, symbols: Heart, flags: Flag,
};

type Row =
  | { kind: 'header'; catId: string; label: string }
  | { kind: 'emojis'; catId: string; items: EmojiEntry[]; start: number };

/**
 * Emoji picker: instant ranked search (name / keyword / shortcode), category
 * tabs with scroll-spy, a floating sticky category header, "Frequently used"
 * (recency × frequency, per user), remembered skin tone, full keyboard
 * navigation, hover preview, and a virtualized grid. Popover on desktop,
 * bottom sheet on phones.
 */
export const EmojiPicker = memo(({ onSelect, onClose, userId }: EmojiPickerProps) => {
  const reduce = useReducedMotion();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [data, setData] = useState<EmojiDataset | null>(null);
  const [error, setError] = useState(false);
  const [q, setQ] = useState('');
  const [tone, setTone] = useState(getSkinTone);
  const [toneOpen, setToneOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [hover, setHover] = useState<EmojiEntry | null>(null);
  const [currentCat, setCurrentCat] = useState('frequent');
  const [frequentIds, setFrequentIds] = useState(() => getFrequentEmoji(userId));

  useEffect(() => {
    let alive = true;
    loadEmojiData().then((d) => alive && setData(d)).catch(() => alive && setError(true));
    searchRef.current?.focus();
    return () => { alive = false; };
  }, []);

  // Close on outside click (deferred so the opening click doesn't count).
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) onClose();
    };
    const id = setTimeout(() => document.addEventListener('mousedown', handler), 0);
    return () => { clearTimeout(id); document.removeEventListener('mousedown', handler); };
  }, [onClose]);

  // Build flat rows: header + chunks of COLS emoji per category.
  const { rows, flat } = useMemo(() => {
    const rows: Row[] = [];
    const flat: EmojiEntry[] = [];
    if (!data) return { rows, flat };
    const push = (catId: string, label: string, list: EmojiEntry[]) => {
      if (list.length === 0) return;
      rows.push({ kind: 'header', catId, label });
      for (let i = 0; i < list.length; i += COLS) {
        rows.push({ kind: 'emojis', catId, items: list.slice(i, i + COLS), start: flat.length });
        flat.push(...list.slice(i, i + COLS));
      }
    };
    if (q.trim()) {
      push('search', 'Search results', searchEmoji(data, q));
    } else {
      const ids = frequentIds.length ? frequentIds : DEFAULT_FREQUENT;
      push('frequent', 'Frequently used', ids.map((id) => data.byId.get(id)).filter((x): x is EmojiEntry => !!x));
      data.categories.forEach((c) => push(c.id, c.label, c.emojis));
    }
    return { rows, flat };
  }, [data, q, frequentIds]);

  useEffect(() => { setActive(0); scrollRef.current?.scrollTo({ top: 0 }); }, [q]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => (rows[i]?.kind === 'header' ? HEADER_H : CELL),
    overscan: 6,
  });

  // Scroll-spy: the category of the first visible row.
  const items = virtualizer.getVirtualItems();
  const scrollTop = virtualizer.scrollOffset ?? 0;
  useEffect(() => {
    const first = items.find((it) => it.end > scrollTop + 1);
    const row = first ? rows[first.index] : undefined;
    if (row && row.catId !== currentCat) setCurrentCat(row.catId);
  }, [items, scrollTop, rows, currentCat]);

  const jumpTo = (catId: string) => {
    const idx = rows.findIndex((r) => r.kind === 'header' && r.catId === catId);
    if (idx >= 0) virtualizer.scrollToIndex(idx, { align: 'start' });
  };

  const pick = useCallback((e: EmojiEntry, keepOpen: boolean) => {
    recordEmojiUse(e.id, userId);
    onSelect(nativeFor(e, tone), keepOpen);
    if (keepOpen) setFrequentIds(getFrequentEmoji(userId));
    else onClose();
  }, [onSelect, onClose, tone, userId]);

  const ensureVisible = (flatIdx: number) => {
    const rowIdx = rows.findIndex((r) => r.kind === 'emojis' && flatIdx >= r.start && flatIdx < r.start + r.items.length);
    if (rowIdx >= 0) virtualizer.scrollToIndex(rowIdx, { align: 'auto' });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose(); return; }
    if (!flat.length) return;
    const move = (d: number) => {
      e.preventDefault();
      const next = Math.max(0, Math.min(flat.length - 1, active + d));
      setActive(next);
      setHover(flat[next] ?? null);
      ensureVisible(next);
    };
    if (e.key === 'ArrowRight') move(1);
    else if (e.key === 'ArrowLeft' && (e.target as HTMLElement).tagName !== 'INPUT') move(-1);
    else if (e.key === 'ArrowDown') move(COLS);
    else if (e.key === 'ArrowUp') move(-COLS);
    else if (e.key === 'Enter') {
      e.preventDefault();
      const em = flat[active];
      if (em) pick(em, e.shiftKey);
    }
  };

  const preview = hover ?? flat[active] ?? null;
  const tabs = ['frequent', ...(data?.categories.map((c) => c.id) ?? [])];
  const stickyLabel = rows.find((r) => r.kind === 'header' && r.catId === currentCat);

  return (
    <motion.div
      ref={wrapperRef}
      role="dialog"
      aria-label="Emoji picker"
      onKeyDown={onKeyDown}
      initial={reduce ? false : { opacity: 0, y: 6, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.98 }}
      transition={{ duration: 0.14, ease: 'easeOut' }}
      className="z-50 flex flex-col overflow-hidden border border-line bg-surface shadow-2xl
        max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:h-[min(70dvh,440px)] max-sm:rounded-t-2xl
        sm:absolute sm:bottom-full sm:left-0 sm:mb-2 sm:h-[420px] sm:w-[352px] sm:rounded-2xl sm:origin-bottom-left"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      {/* Search + skin tone */}
      <div className="flex shrink-0 items-center gap-2 border-b border-line p-2">
        <label className="relative min-w-0 flex-1">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
          <input
            ref={searchRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search emoji"
            aria-label="Search emoji"
            className="w-full rounded-ui border border-line bg-background/60 py-1.5 pl-8 pr-7 text-sm text-ink placeholder:text-muted/70 focus:border-primary focus:outline-none"
          />
          {q && (
            <button type="button" onClick={() => setQ('')} aria-label="Clear search" className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted hover:text-ink">
              <X size={13} />
            </button>
          )}
        </label>
        <div className="relative">
          <button
            type="button"
            onClick={() => setToneOpen((o) => !o)}
            aria-label="Skin tone"
            aria-expanded={toneOpen}
            className="flex h-8 w-8 items-center justify-center rounded-ui text-lg hover:bg-surface-2"
          >
            {TONES[tone]}
          </button>
          {toneOpen && (
            <div className="absolute right-0 top-full z-10 mt-1 flex gap-0.5 rounded-ui border border-line bg-surface p-1 shadow-lg">
              {TONES.map((t, i) => (
                <button
                  key={i}
                  type="button"
                  aria-label={`Skin tone ${i}`}
                  onClick={() => { setTone(i); setSkinTone(i); setToneOpen(false); }}
                  className={`flex h-8 w-8 items-center justify-center rounded text-lg hover:bg-surface-2 ${i === tone ? 'bg-primary/10' : ''}`}
                >
                  {t}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Category tabs */}
      {!q.trim() && (
        <div className="flex shrink-0 justify-between border-b border-line px-1" role="tablist" aria-label="Emoji categories">
          {tabs.map((id) => {
            const Icon = CAT_ICONS[id] ?? Smile;
            const on = currentCat === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={on}
                aria-label={id === 'frequent' ? 'Frequently used' : data?.categories.find((c) => c.id === id)?.label ?? id}
                onClick={() => jumpTo(id)}
                className={`relative flex h-9 flex-1 items-center justify-center transition-colors ${on ? 'text-primary' : 'text-muted hover:text-ink'}`}
              >
                <Icon size={16} />
                {on && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-primary" />}
              </button>
            );
          })}
        </div>
      )}

      {/* Grid */}
      <div className="relative min-h-0 flex-1">
        {stickyLabel && stickyLabel.kind === 'header' && (
          <div className="pointer-events-none absolute inset-x-0 top-0 z-10 bg-surface/95 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted backdrop-blur">
            {stickyLabel.label}
          </div>
        )}
        <div ref={scrollRef} className="custom-scrollbar h-full overflow-y-auto px-1.5" role="grid" aria-label="Emoji">
          {error && <p className="p-6 text-center text-sm text-muted">Could not load emoji.</p>}
          {!data && !error && (
            <div className="grid grid-cols-8 gap-1 p-2 pt-8">
              {Array.from({ length: 48 }).map((_, i) => <div key={i} className="h-8 w-8 animate-pulse rounded-lg bg-surface-2" />)}
            </div>
          )}
          {data && flat.length === 0 && <p className="p-6 text-center text-sm text-muted">No emoji found</p>}
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {items.map((vi) => {
              const row = rows[vi.index];
              if (!row) return null;
              return (
                <div key={vi.key} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: vi.size, transform: `translateY(${vi.start}px)` }}>
                  {row.kind === 'header' ? (
                    <div className="px-1.5 pt-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">{row.label}</div>
                  ) : (
                    <div className="grid grid-cols-8" role="row">
                      {row.items.map((em, j) => {
                        const idx = row.start + j;
                        return (
                          <button
                            key={em.id}
                            type="button"
                            role="gridcell"
                            tabIndex={-1}
                            aria-label={em.name}
                            onClick={(e) => pick(em, e.shiftKey)}
                            onMouseEnter={() => { setHover(em); setActive(idx); }}
                            className={`flex h-10 items-center justify-center rounded-lg text-[24px] leading-none transition-transform duration-100 hover:scale-110 ${idx === active ? 'bg-primary/12 ring-1 ring-primary/30' : 'hover:bg-surface-2'}`}
                          >
                            {nativeFor(em, tone)}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Preview */}
      <div className="flex h-11 shrink-0 items-center gap-2.5 border-t border-line px-3">
        {preview ? (
          <>
            <span className="text-2xl leading-none">{nativeFor(preview, tone)}</span>
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-ink">{preview.name}</p>
              <p className="truncate text-[11px] text-muted">:{preview.id}:</p>
            </div>
            <span className="ml-auto hidden text-[10px] text-muted sm:inline">Shift+click to keep open</span>
          </>
        ) : (
          <span className="text-xs text-muted">Pick an emoji</span>
        )}
      </div>
    </motion.div>
  );
});

EmojiPicker.displayName = 'EmojiPicker';
