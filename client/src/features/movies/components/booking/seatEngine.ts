/**
 * Pure seat-selection logic for the booking page (no React, easy to test).
 *
 * Layout model (from the screen document):
 *   rows:    { type: 'row', name: 'A', columns } | { type: 'space' }   (aisle between rows)
 *   columns: { type: 'seat', name: '1', priceGroup } | { type: 'space' } (aisle within a row)
 * A seat id is "<row>-<seat>", e.g. "A-10".
 */
import { normalizeTier, PRICE_MAP } from './constants.js';

export interface LayoutColumn { type: 'seat' | 'space'; name?: string; priceGroup?: string }
export interface LayoutRow { type: 'row' | 'space'; name?: string; columns?: LayoutColumn[] }
export interface PricingOverride { tier?: string; price?: number }

export const seatIdOf = (row: string, seat: string) => `${row}-${seat}`;

/** Ticket price per tier: showtime overrides first, then the platform defaults (mirrors the server). */
export const tierPrices = (overrides: PricingOverride[] | undefined): Record<string, number> => {
  const prices: Record<string, number> = { ...PRICE_MAP };
  for (const o of overrides ?? []) {
    if (o.tier && typeof o.price === 'number') prices[normalizeTier(o.tier)] = o.price;
  }
  return prices;
};

/** Tier of every seat in the layout. */
export const seatTiers = (layout: LayoutRow[] | undefined): Map<string, string> => {
  const map = new Map<string, string>();
  for (const row of layout ?? []) {
    if (row.type !== 'row' || !row.name) continue;
    for (const col of row.columns ?? []) {
      if (col.type === 'seat' && col.name) map.set(seatIdOf(row.name, col.name), normalizeTier(col.priceGroup ?? ''));
    }
  }
  return map;
};

/**
 * Seats of a row grouped into contiguous blocks (split by aisles). Selection
 * never spans an aisle, and the "single gap" rule is applied per block.
 */
export const rowBlocks = (row: LayoutRow): string[][] => {
  const blocks: string[][] = [];
  let current: string[] = [];
  for (const col of row.columns ?? []) {
    if (col.type === 'seat' && col.name && row.name) current.push(seatIdOf(row.name, col.name));
    else if (current.length) { blocks.push(current); current = []; }
  }
  if (current.length) blocks.push(current);
  return blocks;
};

/**
 * True when taking `taken` would strand a single free seat between two
 * unavailable seats (or between one and the block edge) in that block — the
 * classic "don't leave one empty seat" rule that keeps shows sellable.
 */
export const leavesSingleGap = (block: string[], isFree: (id: string) => boolean, taken: Set<string>): boolean => {
  const free = block.map((id) => isFree(id) && !taken.has(id));
  for (let i = 0; i < free.length; i++) {
    if (!free[i]) continue;
    const leftBlocked = i === 0 || !free[i - 1];
    const rightBlocked = i === free.length - 1 || !free[i + 1];
    // Only complain about gaps this selection creates: a neighbour must be one we take.
    const touchesSelection = taken.has(block[i - 1] ?? '') || taken.has(block[i + 1] ?? '');
    if (leftBlocked && rightBlocked && touchesSelection && block.length > 1) return true;
  }
  return false;
};

/**
 * Best block of `count` consecutive free seats containing `clicked`, in the
 * same aisle block. Prefers windows that keep the clicked seat central and
 * don't strand a single empty seat. Returns null when nothing fits.
 */
export const findBlock = (layout: LayoutRow[] | undefined, clicked: string, count: number, isFree: (id: string) => boolean): string[] | null => {
  const rowName = clicked.slice(0, clicked.indexOf('-'));
  const row = (layout ?? []).find((r) => r.type === 'row' && r.name === rowName);
  if (!row) return null;
  const block = rowBlocks(row).find((b) => b.includes(clicked));
  if (!block) return null;
  const idx = block.indexOf(clicked);

  const candidates: { seats: string[]; score: number }[] = [];
  for (let start = Math.max(0, idx - count + 1); start <= idx; start++) {
    const seats = block.slice(start, start + count);
    if (seats.length < count || !seats.every(isFree)) continue;
    const centre = start + (count - 1) / 2;
    const gapPenalty = leavesSingleGap(block, isFree, new Set(seats)) ? 100 : 0;
    candidates.push({ seats, score: gapPenalty + Math.abs(centre - idx) });
  }
  candidates.sort((a, b) => a.score - b.score);
  return candidates[0]?.seats ?? null;
};

/**
 * Largest run of consecutive free seats (≤ `max`) containing `clicked`, kept
 * as centred on it as possible. Used when a full party doesn't fit together:
 * pick what fits here, then the user taps elsewhere for the rest.
 */
export const findBestRun = (layout: LayoutRow[] | undefined, clicked: string, max: number, isFree: (id: string) => boolean): string[] => {
  const block = blockOf(layout, clicked);
  const idx = block.indexOf(clicked);
  if (idx < 0 || !isFree(clicked)) return [];
  let lo = idx, hi = idx;
  while (lo > 0 && isFree(block[lo - 1]!)) lo--;
  while (hi < block.length - 1 && isFree(block[hi + 1]!)) hi++;
  const run = block.slice(lo, hi + 1);
  if (run.length <= max) return run;
  const at = idx - lo;
  const start = Math.min(Math.max(0, at - Math.floor((max - 1) / 2)), run.length - max);
  return run.slice(start, start + max);
};

/** The aisle block a seat belongs to (for the single-gap check on manual picks). */
export const blockOf = (layout: LayoutRow[] | undefined, seatId: string): string[] => {
  const rowName = seatId.slice(0, seatId.indexOf('-'));
  const row = (layout ?? []).find((r) => r.type === 'row' && r.name === rowName);
  return row ? rowBlocks(row).find((b) => b.includes(seatId)) ?? [] : [];
};

export interface TierSection { tier: string; price: number; rows: LayoutRow[] }

/** Consecutive rows of the same tier, front of the house first. */
export const tierSections = (layout: LayoutRow[] | undefined, prices: Record<string, number>): TierSection[] => {
  const sections: TierSection[] = [];
  for (const row of layout ?? []) {
    if (row.type !== 'row') continue;
    const first = (row.columns ?? []).find((c) => c.type === 'seat');
    if (!first) continue;
    const tier = normalizeTier(first.priceGroup ?? '');
    const last = sections[sections.length - 1];
    if (last && last.tier === tier) last.rows.push(row);
    else sections.push({ tier, price: prices[tier] ?? prices.standard ?? 0, rows: [row] });
  }
  return sections;
};
