import { memo } from 'react';
import { formatINR, getTierColor, TIER_LABELS } from './constants.js';
import type { TierSection } from './seatEngine.js';

/** Seat states and tier prices. */
export const SeatLegend = memo(({ sections }: { sections: TierSection[] }) => {
  const tiers = [...new Map(sections.map((s) => [s.tier, s.price])).entries()];
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted">
      {tiers.map(([tier, price]) => (
        <span key={tier} className="flex items-center gap-1.5">
          <span className={`h-3.5 w-3.5 rounded-[3px] border ${getTierColor(tier).ring}`} aria-hidden />
          {TIER_LABELS[tier] ?? tier} · {formatINR(price)}
        </span>
      ))}
      <span className="flex items-center gap-1.5"><span className="h-3.5 w-3.5 rounded-[3px] bg-primary" aria-hidden />Selected</span>
      <span className="flex items-center gap-1.5"><span className="h-3.5 w-3.5 rounded-[3px] border border-dashed border-amber-400/60" aria-hidden />Being booked</span>
      <span className="flex items-center gap-1.5"><span className="h-3.5 w-3.5 rounded-[3px] bg-ink/[0.08]" aria-hidden />Sold</span>
    </div>
  );
});
SeatLegend.displayName = 'SeatLegend';
